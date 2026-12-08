import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

import { QUIZ_QUESTIONS } from './seed/quizQuestions.js';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    email         TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL DEFAULT 'end_user'
                  CHECK (role IN ('end_user', 'developer', 'administrator')),
    created_at    TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id         TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS quiz_questions (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    scenario    TEXT NOT NULL,
    is_scam     INTEGER NOT NULL,
    explanation TEXT NOT NULL,
    position    INTEGER NOT NULL DEFAULT 0,
    topic       TEXT,
    difficulty  INTEGER
  );


  CREATE TABLE IF NOT EXISTS chat_logs (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at       INTEGER NOT NULL,
    user_id          INTEGER REFERENCES users(id) ON DELETE SET NULL,
    response_ms      INTEGER NOT NULL
    -- plus the columns in CHAT_LOG_COLUMNS below, added by upgradeChatLogs
  );
  CREATE INDEX IF NOT EXISTS chat_logs_created_at ON chat_logs (created_at);

`;

// Columns added to chat_logs after it was first created. CREATE TABLE IF NOT EXISTS never changes a table that
// already exists, so they are added here, to new and older databases alike. Older rows get NULL in them.
const CHAT_LOG_COLUMNS = {
  http_status: 'INTEGER', // the chat answer's HTTP status: 200, or the error (400 and up)
  question: 'TEXT', // a short, redacted summary of the question (usageLogs.js summarizeQuestion)
  intent: 'TEXT', // the question type the prompt was built for (prompts/intents.js)
};

function upgradeChatLogs(db) {
  const existing = new Set(db.prepare('PRAGMA table_info(chat_logs)').all().map((column) => column.name));
  for (const [name, type] of Object.entries(CHAT_LOG_COLUMNS)) {
    if (!existing.has(name)) db.exec(`ALTER TABLE chat_logs ADD COLUMN ${name} ${type}`);
  }
}

// The adaptive quiz added topic and difficulty to quiz_questions; older databases get the columns here.
const QUIZ_COLUMNS = { topic: 'TEXT', difficulty: 'INTEGER' };

/**
 * Make quiz_questions match the question pool in seed/quizQuestions.js. The pool is part of the code, not data
 * people edit on the site, so when it changes (or an older database still has the old quiz) the table is
 * replaced with the current pool. When nothing changed, nothing is written.
 */
function syncQuizQuestions(db) {
  const existing = new Set(db.prepare('PRAGMA table_info(quiz_questions)').all().map((column) => column.name));
  for (const [name, type] of Object.entries(QUIZ_COLUMNS)) {
    if (!existing.has(name)) db.exec(`ALTER TABLE quiz_questions ADD COLUMN ${name} ${type}`);
  }

  const rows = db.prepare(
    'SELECT topic, difficulty, is_scam, scenario, explanation FROM quiz_questions ORDER BY position, id',
  ).all();
  const upToDate = rows.length === QUIZ_QUESTIONS.length
    && rows.every((row, i) => {
      const [topic, difficulty, isScam, scenario, explanation] = QUIZ_QUESTIONS[i];
      return row.topic === topic && row.difficulty === difficulty && row.is_scam === (isScam ? 1 : 0)
        && row.scenario === scenario && row.explanation === explanation;
    });
  if (upToDate) return;

  const insert = db.prepare(
    `INSERT INTO quiz_questions (topic, difficulty, is_scam, scenario, explanation, position)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  db.exec('BEGIN');
  try {
    db.exec('DELETE FROM quiz_questions');
    QUIZ_QUESTIONS.forEach(([topic, difficulty, isScam, scenario, explanation], i) => {
      insert.run(topic, difficulty, isScam ? 1 : 0, scenario, explanation, i + 1);
    });
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

const DEFAULT_DB_PATH = fileURLToPath(new URL('../data/scamshield.sqlite', import.meta.url));

/** Open the app's database: DATABASE_PATH if set, otherwise server/data/scamshield.sqlite. */
export function openAppDb() {
  return openDb(process.env.DATABASE_PATH || DEFAULT_DB_PATH);
}

/** Open (and create, if needed) the SQLite database. Pass ':memory:' for tests. */
export function openDb(file = ':memory:') {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  upgradeChatLogs(db);
  syncQuizQuestions(db);
  return db;
}
