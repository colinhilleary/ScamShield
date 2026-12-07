// Limits and fixed values shared by the server and the React app, so the two can't drift apart.
export const MAX_FILE_MB = 25;
export const MAX_FILE_BYTES = MAX_FILE_MB * 1024 * 1024;
export const MAX_DOCUMENT_NOTES = 2000;
// Check a Message (End User story 13): the longest message that can be checked.
export const MAX_SCAN_TEXT = 10000;

// Chat (End User story 1): the longest question, and how much of the conversation the server keeps.
export const MAX_CHAT_MESSAGE = 2000;
export const MAX_HISTORY_MESSAGES = 10;
export const MAX_HISTORY_TEXT_LENGTH = 4000;

// What an administrator types to confirm clearing the whole knowledge base (Administrator story 11).
export const CLEAR_CONFIRMATION = 'CLEAR';
