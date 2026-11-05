/**
 * Chat backend.
 *
 * `getChatReply` is the single seam where the RAG pipeline plugs in later:
 * retrieve passages from the scam knowledge base, then have the LLM answer
 * using them. For now it returns a placeholder so the UI can be built and tested.
 */
export async function getChatReply(message) {
  return (
    "Thanks for your question. The scam-knowledge assistant isn't connected yet, " +
    'so this is a placeholder reply.\n\n' +
    `You asked: "${message}"`
  );
}
