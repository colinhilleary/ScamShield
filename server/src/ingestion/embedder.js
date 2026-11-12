// Turns text into embeddings (lists of numbers that capture meaning), so similar
// passages can be found later. Runs locally on the server: no API key or cost.
//
// Model: all-MiniLM-L6-v2, 384 numbers per text. The first call downloads the model
// (about 90 MB) into node_modules/@huggingface/transformers/.cache, or into EMBEDDING_CACHE_DIR if that is
// set (point it at a persistent disk on a host whose disk is wiped on every deploy).
// IMPORTANT: the chatbot must embed questions with this same model, and the
// `vector(384)` column in server/supabase/migrations must match EMBEDDING_DIMENSIONS.
import { env, pipeline } from "@huggingface/transformers";

export const EMBEDDING_MODEL = "Xenova/all-MiniLM-L6-v2";
export const EMBEDDING_DIMENSIONS = 384;
const BATCH_SIZE = 32; // texts per model call; keeps memory use modest

if (process.env.EMBEDDING_CACHE_DIR) env.cacheDir = process.env.EMBEDDING_CACHE_DIR;

export class EmbeddingError extends Error {}

let extractorPromise; // load the model once, on first use

function getExtractor() {
  extractorPromise ??= pipeline("feature-extraction", EMBEDDING_MODEL, { dtype: "fp32" }).catch((err) => {
    extractorPromise = undefined; // let the next request retry (e.g. after a network blip)
    throw new EmbeddingError(`Could not load the embedding model: ${err.message}`, { cause: err });
  });
  return extractorPromise;
}

/**
 * Load the model now instead of on the first question, so nobody waits for it. Safe to call more than once,
 * and while a question is already loading it. Rejects with an EmbeddingError if the model can't be loaded.
 */
export async function warmUp() {
  await getExtractor();
}

/**
 * @param {string[]} texts
 * @returns {Promise<number[][]>} one normalized 384-number vector per text
 */
export async function embed(texts) {
  const extractor = await getExtractor();
  const vectors = [];
  for (let start = 0; start < texts.length; start += BATCH_SIZE) {
    // Mean pooling + normalization: the standard way to get one vector per sentence from this model
    const output = await extractor(texts.slice(start, start + BATCH_SIZE), { pooling: "mean", normalize: true });
    vectors.push(...output.tolist());
  }
  return vectors;
}
