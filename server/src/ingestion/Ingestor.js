// The single interface every ingestion method implements (Strategy pattern).
// pipeline.js only ever calls load(), so it never needs to know whether
// the text came from an uploaded file, a scraped web page, or a future source.

export class RawDocument {
  /**
   * @param {string} text      the extracted text
   * @param {string} source    human-readable name, shown to users as the citation
   * @param {object} metadata  where it came from: sourceKey and sourceType (stored as their own
   *                           columns), plus page, url, etc. (stored in the metadata JSON column).
   */
  constructor(text, source, metadata = {}) {
    this.text = text;
    this.source = source;
    this.metadata = metadata;
  }
}

export class Ingestor {
  sourceType = "unknown"; // subclasses override, e.g. "file_upload"

  constructor() {
    // JavaScript has no abstract keyword, so block direct use of the base class
    if (new.target === Ingestor) {
      throw new Error("Ingestor is abstract; use a subclass");
    }
  }

  /**
   * A stable identifier for the whole source (a file name or a URL).
   * The pipeline uses it to replace old chunks when a source is re-ingested.
   * @returns {string}
   */
  get sourceKey() {
    throw new Error(`${this.constructor.name} must implement sourceKey`);
  }

  /** @returns {Promise<RawDocument[]>} */
  async load() {
    throw new Error(`${this.constructor.name} must implement load()`);
  }
}