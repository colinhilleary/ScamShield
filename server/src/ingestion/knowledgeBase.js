// Everything a developer or administrator does with the dataset, in one place: add a file or a web page,
// edit a document, replace its file, reload it, remove it, or clear everything. The catalog
// (services/dataset.js) keeps the documents and their original files; the pipeline does the actual
// load -> clean -> chunk -> embed -> store work; this file decides what to feed it and records the result.
import path from "node:path";

import { DatasetError } from "../errors.js";
import { checkRevision, createDatasetService } from "../services/dataset.js";
import { SupabaseError } from "../supabase/client.js";
import { embed as defaultEmbed, EmbeddingError } from "./embedder.js";
import { FileIngestor } from "./FileIngestor.js";
import * as knowledgeStore from "./knowledgeStore.js";
import { ingest, prepare } from "./pipeline.js";
import { kindOf } from "./preprocess.js";
import { WebPageIngestor } from "./WebPageIngestor.js";

export const CONTENT_TYPES = { ".pdf": "application/pdf", ".txt": "text/plain", ".md": "text/markdown" };

/** A document couldn't be reloaded, but the dataset itself is fine (its old passages are kept). */
export class ReloadError extends Error {}

/** 'failed' if the last processing failed, 'processed' once it has worked, otherwise 'unprocessed'. */
export function statusOf(document) {
  if (document.process_error) return "failed";
  return document.processed_at ? "processed" : "unprocessed";
}

const withStatus = (document) => ({ ...document, status: statusOf(document) });

const PREVIEW_MAX_CHARS = 60_000; // per text shown in the preview; the rest is cut so the page stays fast
const PREVIEW_MAX_PASSAGES = 100;

/** One text for the preview, with "page N" markers between the pages of a PDF. */
function previewText(documents) {
  const text = documents
    .map((doc) => (doc.metadata?.page ? `--- page ${doc.metadata.page} ---\n${doc.text}` : doc.text))
    .join("\n\n");
  return { text: text.slice(0, PREVIEW_MAX_CHARS), truncated: text.length > PREVIEW_MAX_CHARS };
}

/**
 * @param {object} [options]  every part can be swapped out, so tests run without Supabase or the embedding model
 * @param {ReturnType<typeof createDatasetService>} [options.catalog]
 * @param {typeof knowledgeStore} [options.chunks]  the chunk store: assertConfigured, replaceSource
 * @param {(texts: string[]) => Promise<number[][]>} [options.embed]
 * @param {(file: object) => import("./Ingestor.js").Ingestor} [options.makeFileIngestor]
 * @param {(url: string, options: object) => import("./Ingestor.js").Ingestor} [options.makeWebIngestor]
 */
export function createKnowledgeBase({
  catalog = createDatasetService(),
  chunks = knowledgeStore,
  embed = defaultEmbed,
  makeFileIngestor = (file) => new FileIngestor(file),
  makeWebIngestor = (url, options) => new WebPageIngestor(url, options),
} = {}) {
  const run = (ingestor, documentId) => ingest(ingestor, { embed, store: chunks, documentId });

  /** Ingest a new source, creating (or finding) its catalog document once it has been read. */
  async function ingestNew(ingestor, details) {
    let document;
    const result = await run(ingestor, async ({ source }) => {
      document = await catalog.ensure(details(source));
      return document.id;
    });
    return { document, result };
  }

  /** Keep the uploaded original, so the document can be reloaded or downloaded later. */
  function attachOriginal(document, ingestor, buffer) {
    return catalog.attachFile(document, {
      filename: ingestor.fileName,
      bytes: buffer,
      contentType: CONTENT_TYPES[path.extname(ingestor.fileName).toLowerCase()],
    });
  }

  /** Record the result of processing, and return the document as the API shows it. */
  async function finish(documentId, result) {
    const document = await catalog.setProcessing(documentId, { chunkCount: result.chunks });
    return { document: withStatus(document), chunks: result.chunks, cleaning: result.cleaning };
  }

  /** Reload a document from its original (see kb.reload), given the stored row. */
  async function reloadDocument(document) {
    const { id } = document;
    try {
      let ingestor;
      if (document.source_type === "url") {
        if (!document.source_url) throw new ReloadError("This document has no web address to read.");
        ingestor = makeWebIngestor(document.source_url, { title: document.title });
      } else {
        const stored = await catalog.downloadFile(document);
        if (!stored) throw new ReloadError("Its original file wasn't stored. Upload it again.");
        ingestor = makeFileIngestor({ buffer: stored.bytes, fileName: stored.filename, title: document.title });
      }
      return await finish(id, await run(ingestor, id));
    } catch (error) {
      await catalog.setProcessing(id, { error: error.message }).catch(() => {});
      throw error;
    }
  }

  const kb = {
    async list() {
      return (await catalog.list()).map(withStatus);
    },

    async get(id) {
      return withStatus(await catalog.get(id));
    },

    /**
     * Ingestion method 1: add an uploaded file as a document, keeping the original so it can be reloaded.
     * Adding a file with the same name again replaces that document's passages.
     * @param {{ buffer: Buffer, fileName: string, title?: string, category?: string, description?: string, enabled?: boolean }} file
     */
    async addFile({ buffer, fileName, title, category, description, enabled }) {
      const ingestor = makeFileIngestor({ buffer, fileName, title });
      const { document, result } = await ingestNew(ingestor, () => ({
        sourceKey: ingestor.sourceKey, sourceType: "file", title: ingestor.title, category, description, enabled,
      }));
      await attachOriginal(document, ingestor, buffer);
      return finish(document.id, result);
    },

    /** Ingestion method 2: scrape a web page and add it as a document. */
    async addUrl({ url, title, category, description, enabled }) {
      const ingestor = makeWebIngestor(url, { title });
      const { document, result } = await ingestNew(ingestor, (source) => ({
        sourceKey: ingestor.sourceKey, sourceType: "url", title: title || source, sourceUrl: ingestor.url, category, description, enabled,
      }));
      return finish(document.id, result);
    },

    /** Change a document's title, category, notes, web address or included switch. `body.revision` is required. */
    async update(id, body) {
      return withStatus(await catalog.update(id, body));
    },

    /** Swap a document's file for a new one and reprocess it. `revision` must be the one the editor last saw. */
    async replaceFile(id, { buffer, fileName, revision }) {
      const document = await catalog.get(id);
      if (document.source_type === "url") throw new DatasetError(400, "A web page has no file to replace.");
      checkRevision(revision, document);

      const ingestor = makeFileIngestor({ buffer, fileName, title: document.title });
      const result = await run(ingestor, id);
      await attachOriginal(document, ingestor, buffer);
      return finish(id, result);
    },

    /**
     * Rebuild a document's passages from its original: re-read the stored file, or fetch the web page again.
     * If that fails the existing passages are left alone and the failure is shown on the document.
     */
    async reload(id) {
      return reloadDocument(await catalog.get(id));
    },

    /**
     * Reload every document, one at a time. A document that fails (page gone, no stored file) is reported and
     * keeps its old passages; a problem with Supabase or the embedding model stops the whole reload, since
     * every other document would fail the same way.
     * @returns {Promise<Array<{ id: number, title: string, ok: boolean, chunks?: number, error?: string }>>}
     */
    async reloadAll() {
      const results = [];
      for (const document of await catalog.list()) {
        try {
          const { chunks: count } = await reloadDocument(document);
          results.push({ id: document.id, title: document.title, ok: true, chunks: count });
        } catch (error) {
          if (error instanceof SupabaseError || error instanceof EmbeddingError) throw error;
          results.push({ id: document.id, title: document.title, ok: false, error: error.message });
        }
      }
      return results;
    },

    /** Remove a document, its stored file and its passages. */
    async remove(id) {
      const document = await catalog.remove(id);
      return { id, title: document.title, chunks: document.chunk_count };
    },

    /** Delete every document, passage and stored file. */
    clearAll() {
      return catalog.clear();
    },

    /**
     * The stored original of a document the caller has already looked up (with get).
     * @returns {Promise<{ bytes: Buffer, filename: string } | null>} null if no file was stored
     */
    downloadFile(document) {
      return catalog.downloadFile(document);
    },

    /**
     * Developer story 7: show what cleaning would do to a file, a web page or pasted text, without adding
     * anything. Nothing is embedded or stored, so this works even when Supabase isn't set up.
     * Give exactly one of `file`, `url` or `text` (`format: "markdown"` treats pasted text as Markdown).
     */
    async preview({ file, url, text, format }) {
      let ingestor;
      if (file) ingestor = makeFileIngestor({ buffer: file.buffer, fileName: file.fileName });
      else if (url) ingestor = makeWebIngestor(url, {});
      else ingestor = makeFileIngestor({ buffer: Buffer.from(text), fileName: format === "markdown" ? "pasted.md" : "pasted.txt" });

      const { source, loaded, documents, rows, report } = await prepare(ingestor);
      const before = previewText(loaded);
      const after = previewText(documents);
      return {
        source,
        kind: kindOf(loaded[0]),
        report,
        before: before.text,
        after: after.text,
        truncated: before.truncated || after.truncated || rows.length > PREVIEW_MAX_PASSAGES,
        passageCount: rows.length,
        passages: rows.slice(0, PREVIEW_MAX_PASSAGES).map((row) => ({ text: row.content, page: row.metadata.page ?? null })),
      };
    },
  };

  return kb;
}
