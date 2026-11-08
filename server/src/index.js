import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnvFile } from 'node:process';

import { createApp } from './app.js';
import { openDb } from './db.js';
import { createDatasetService } from './services/dataset.js';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
try {
  loadEnvFile(path.join(serverDir, '..', '.env'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const production = process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT) || 3000;

const db = openDb(process.env.DATABASE_PATH || path.join(serverDir, 'data', 'scamshield.sqlite'));
const dataset = createDatasetService({ url: process.env.SUPABASE_URL,
  key: process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY });
const app = createApp({
  db,
  dataset,
  production,
  clientDir: path.join(serverDir, '..', 'client', 'dist'),
});

app.listen(port, () => {
  console.log(`ScamShield API listening on http://localhost:${port}`);
});
