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

  CREATE TABLE IF NOT EXISTS knowledge_documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    source_url TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
    revision INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );

  CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_chunks USING fts5(
    document_id UNINDEXED, revision UNINDEXED, position UNINDEXED,
    title, category, content, tokenize = 'porter unicode61'
  );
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

/** Open (and create, if needed) the SQLite database. Pass ':memory:' for tests. */
export function openDb(file = ':memory:') {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  seedQuizQuestions(db);
  return db;
}
