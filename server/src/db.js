import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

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
    position    INTEGER NOT NULL DEFAULT 0
  );

  -- Administrator story 12: one row per chat question. The question text itself is not stored.
  CREATE TABLE IF NOT EXISTS chat_logs (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at       INTEGER NOT NULL,
    user_id          INTEGER REFERENCES users(id) ON DELETE SET NULL,
    response_ms      INTEGER NOT NULL,
    http_status      INTEGER NOT NULL,
    retrieval_status TEXT,
    source_count     INTEGER NOT NULL DEFAULT 0,
    message_length   INTEGER NOT NULL,
    intent           TEXT
  );
  CREATE INDEX IF NOT EXISTS chat_logs_created_at ON chat_logs (created_at);

`;

function seedQuizQuestions(db) {
  const { count } = db.prepare('SELECT COUNT(*) AS count FROM quiz_questions').get();
  if (count > 0) return;
  const insert = db.prepare(
    'INSERT INTO quiz_questions (scenario, is_scam, explanation, position) VALUES (?, ?, ?, ?)',
  );
  QUIZ_QUESTIONS.forEach(([scenario, isScam, explanation], i) => {
    insert.run(scenario, isScam ? 1 : 0, explanation, i + 1);
  });
}

const ADDED_COLUMNS = [
  ['chat_logs', 'intent', 'TEXT'],
];

function addMissingColumns(db) {
  for (const [table, column, type] of ADDED_COLUMNS) {
    const exists = db.prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name = ?`).get(column);
    if (!exists) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
}

export function openDb(file = ':memory:') {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  addMissingColumns(db);
  seedQuizQuestions(db);
  return db;
}