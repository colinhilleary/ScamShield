// Ingestion method 1: direct file upload (PDF, .txt, .md).
import fs from "node:fs/promises"; // built in: read files from disk (script use)
import path from "node:path";      // built in: get the extension and file name
// pdfjs-dist: Mozilla's PDF engine (the one in Firefox). The legacy build runs in Node.
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

import { Ingestor, RawDocument } from "./Ingestor.js";

const TEXT_EXTENSIONS = new Set([".txt", ".md"]);

export class FileIngestor extends Ingestor {
  sourceType = "file_upload";

  /**
   * @param {object} file
   * @param {Buffer} file.buffer    the file's bytes (multer gives you req.file.buffer)
   * @param {string} file.fileName  original name, used for the extension and as the key
   * @param {string} [file.title]   display name for citations; defaults to the file name
   */
  constructor({ buffer, fileName, title }) {
    super();
    if (!FileIngestor.isSupported(fileName)) {
      throw new Error(`Unsupported file type: ${fileName}`);
    }
    this.buffer = buffer;
    this.fileName = path.basename(fileName);
    this.title = title || this.fileName;
  }

  static isSupported(fileName) {
    const ext = path.extname(fileName).toLowerCase();
    return ext === ".pdf" || TEXT_EXTENSIONS.has(ext);
  }

  // Convenience for scripts: build an ingestor straight from a path on disk
  static async fromPath(filePath, title) {
    const buffer = await fs.readFile(filePath);
    return new FileIngestor({ buffer, fileName: filePath, title });
  }

  get sourceKey() {
    return `file:${this.fileName}`;
  }

  async load() {
    const ext = path.extname(this.fileName).toLowerCase();
    return ext === ".pdf" ? this.#loadPdf() : this.#loadText();
  }

  #baseMetadata() {
    return { sourceType: this.sourceType, sourceKey: this.sourceKey, fileName: this.fileName };
  }

  // Plain text: one document for the whole file; the pipeline chunks it later
  #loadText() {
    const text = this.buffer.toString("utf8");
    return text.trim() ? [new RawDocument(text, this.title, this.#baseMetadata())] : [];
  }

  // PDF: one document per page, so every chunk can cite its page number
  async #loadPdf() {
    const loadingTask = getDocument({ data: new Uint8Array(this.buffer), verbosity: 0 });
    const pdf = await loadingTask.promise;
    const documents = [];

    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      // Each item is a run of text; hasEOL marks the end of a line
      const text = content.items.map((item) => item.str + (item.hasEOL ? "\n" : "")).join("");

      if (text.trim()) {
        documents.push(new RawDocument(text, this.title, { ...this.#baseMetadata(), page: pageNumber }));
      }
    }

    await loadingTask.destroy(); // free pdf.js memory
    return documents; // image-only (scanned) pages produce no text and are skipped
  }
}