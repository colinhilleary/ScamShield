// Knowledge-base operations used by the routes and scripts: add sources, and the
// Administrator's clear / reload / remove (story 11). The pipeline does the actual
// clean -> chunk -> embed -> store work; this file decides what to feed it.
import { embed as defaultEmbed, EmbeddingError } from "./embedder.js";
import { FileIngestor } from "./FileIngestor.js";
import * as supabaseStore from "./knowledgeStore.js";
import { ingest } from "./pipeline.js";
import { WebPageIngestor } from "./WebPageIngestor.js";

const CONTENT_TYPES = { ".pdf": "application/pdf", ".txt": "text/plain", ".md": "text/markdown" };

/** The source asked for isn't in the knowledge base. */
export class SourceNotFoundError extends Error {}

/** A source couldn't be reloaded, but the knowledge base itself is fine (its old chunks are kept). */
export class ReloadError extends Error {}

/**
 * Ingestion method 1: add an uploaded file, and keep the original so it can be reloaded later.
 * @param {{ buffer: Buffer, fileName: string, title?: string }} file
 */
export async function addFile(file, { embed = defaultEmbed, store = supabaseStore } = {}) {
  const ingestor = new FileIngestor(file);
  const result = await ingest(ingestor, { embed, store });
  const ext = ingestor.fileName.slice(ingestor.fileName.lastIndexOf(".")).toLowerCase();
  await store.saveOriginalFile(ingestor.sourceKey, file.buffer, CONTENT_TYPES[ext]);
  return result;
}

/** Ingestion method 2: scrape and add a web page. */
export async function addWebPage(url, { title } = {}, { embed = defaultEmbed, store = supabaseStore } = {}) {
  return ingest(new WebPageIngestor(url, { title }), { embed, store });
}

/**
 * Rebuild one source's chunks from its original: re-scrape the web page, or
 * re-read the saved file. If it fails, the source's existing chunks are left alone.
 */
export async function reloadSource(sourceKey, { embed = defaultEmbed, store = supabaseStore } = {}) {
  const source = await store.getSource(sourceKey);
  if (!source) throw new SourceNotFoundError("That source isn't in the knowledge base.");

  let ingestor;
  if (source.sourceType === "web_scrape" && source.url) {
    ingestor = new WebPageIngestor(source.url, { title: source.source });
  } else if (source.sourceType === "file_upload" && source.fileName) {
    const buffer = await store.loadOriginalFile(sourceKey);
    if (!buffer) {
      throw new ReloadError("Its original file wasn't saved (it was added before reloading existed). Upload it again.");
    }
    ingestor = new FileIngestor({ buffer, fileName: source.fileName, title: source.source });
  } else {
    throw new ReloadError(`Sources of type "${source.sourceType}" can't be reloaded.`);
  }
  return ingest(ingestor, { embed, store });
}

/**
 * Reload every source, one at a time. A source that fails (page gone, no saved file)
 * is reported and keeps its old chunks; a problem with Supabase or the embedding
 * model stops the whole reload, since every other source would fail the same way.
 *
 * @returns {Promise<Array<{ sourceKey: string, source: string, ok: boolean, chunks?: number, error?: string }>>}
 */
export async function reloadAll({ embed = defaultEmbed, store = supabaseStore } = {}) {
  const results = [];
  for (const source of await store.listSources()) {
    try {
      const { chunks } = await reloadSource(source.sourceKey, { embed, store });
      results.push({ sourceKey: source.sourceKey, source: source.source, ok: true, chunks });
    } catch (err) {
      if (err instanceof supabaseStore.KnowledgeStoreError || err instanceof EmbeddingError) throw err;
      results.push({ sourceKey: source.sourceKey, source: source.source, ok: false, error: err.message });
    }
  }
  return results;
}

/** Remove one source (chunks + saved file). */
export async function removeSource(sourceKey, { store = supabaseStore } = {}) {
  const chunks = await store.removeSource(sourceKey);
  if (chunks === 0) throw new SourceNotFoundError("That source isn't in the knowledge base.");
  return { sourceKey, chunks };
}

/** Delete everything: all chunks and all saved files. */
export function clearAll({ store = supabaseStore } = {}) {
  return store.clearAll();
}

export function listSources({ store = supabaseStore } = {}) {
  return store.listSources();
}
