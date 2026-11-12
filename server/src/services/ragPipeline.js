/**
 * Retrieval for the chat (End User story 1): find the knowledge-base passages that
 * are closest in meaning to a question. Ingestion (Developer story 6) fills the
 * knowledge base; see server/src/ingestion/.
 */
import { embed } from '../ingestion/embedder.js';
import { assertConfigured, searchChunks } from '../ingestion/knowledgeStore.js';

export const MATCH_COUNT = 5;
// Chunks less similar than this are left out, so a greeting or an off-topic question
// doesn't pull in unrelated passages. all-MiniLM-L6-v2 similarities are fairly low, even
// for good matches; tune this against real questions once the knowledge base has data.
export const MIN_SIMILARITY = 0.3;

/**
 * Build the retrieval step. The defaults use the real embedding model and Supabase;
 * tests pass fakes.
 *
 * The retriever resolves to { passages, status }, where status is
 *   'not_configured'  Supabase isn't set up on this server
 *   'connected'       the search ran (passages may still be empty: nothing matched)
 *   'unavailable'     the search failed; the chat still answers with general guidance
 * It never rejects, so a knowledge-base outage can't break the chat.
 */
export function createRetriever({
  isConfigured = () => { try { assertConfigured(); return true; } catch { return false; } },
  embedQuestion = async (question) => (await embed([question]))[0],
  search = searchChunks,
} = {}) {
  return async function retrieveDatasetContext(question) {
    if (!isConfigured()) return { passages: [], status: 'not_configured' };
    try {
      const rows = await search(await embedQuestion(question), MATCH_COUNT);
      const passages = rows.filter((row) => row.similarity >= MIN_SIMILARITY).map((row) => ({
        source_key: row.source_key,
        title: row.source,
        source_url: row.metadata?.url ?? '',
        page: row.metadata?.page,
        content: row.content,
        similarity: row.similarity,
      }));
      return { passages, status: 'connected' };
    } catch (error) {
      console.error('Knowledge base search failed:', error.message);
      return { passages: [], status: 'unavailable' };
    }
  };
}

export const retrieveDatasetContext = createRetriever();
