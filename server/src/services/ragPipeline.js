/**
 * Integration placeholders for separately assigned stories.
 * Future ingestion must read the source's enabled flag and file_version, then
 * parse/clean/chunk/embed/index that exact PDF revision. Uploads do none of this.
 */
export const RAG_PIPELINE = Object.freeze({
  parsing: 'not_implemented',
  preprocessing: 'not_implemented',
  embeddings: 'not_implemented',
  indexing: 'not_implemented',
  retrieval: 'not_implemented',
});

export async function retrieveDatasetContext(_question) {
  // TODO: Retrieval story owner supplies passages and citation metadata here.
  return { passages: [], implemented: false };
}
