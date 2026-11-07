export const MAX_DOCUMENT_CHARACTERS = 1_000_000;
export const MAX_PDF_UPLOAD_BYTES = 10 * 1024 * 1024;
export const MAX_PDF_PAGES = 500;
// Covers JSON Unicode escaping and document metadata, without raising other API limits.
export const MAX_DOCUMENT_JSON_BYTES = MAX_DOCUMENT_CHARACTERS * 6 + 16_384;
