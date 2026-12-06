import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createApp } from './app.js';
import { openAppDb } from './db.js';
import { warmUp } from './ingestion/embedder.js';
import { createPerformanceStore } from './performance.js';
import { findSetupProblem } from './services/dataset.js';
import { isConfigured as supabaseConfigured } from './supabase/client.js';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const production = process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT) || 3000;

const db = openAppDb();
const performanceStore = createPerformanceStore();
const app = createApp({
  db,
  production,
  clientDir: path.join(serverDir, '..', 'client', 'dist'),
  performanceStore,
});

app.listen(port, () => {
  console.log(`ScamShield API listening on http://localhost:${port}`);
  reportFeatures();
});

/** Say at start-up which optional features are on, so a missing key or migration doesn't surface as a mystery later. */
async function reportFeatures() {
  console.log(`  Chat answers (Gemini):  ${process.env.GEMINI_API_KEY ? 'configured' : 'not configured: set GEMINI_API_KEY'}`);
  if (!supabaseConfigured()) {
    console.log('  Dataset (Supabase):     not configured: set SUPABASE_URL and SUPABASE_SECRET_KEY');
    return;
  }
  performanceStore.importLegacy(db).catch((error) => {
    console.warn('Could not import earlier API performance measurements:', error.message);
  });
  // Load the embedding model now, in the background, so the first question and the first upload don't wait for it.
  // It doesn't depend on the schema check below, so the two run side by side.
  warmUp().then(
    () => console.log('  Embedding model:        ready'),
    (error) => console.warn(`  Embedding model:        could not be loaded yet (${error.message}); it will be retried on first use`),
  );

  const problem = await findSetupProblem();
  console.log(`  Dataset (Supabase):     ${problem ? `PROBLEM: ${problem}` : 'configured'}`);
}
