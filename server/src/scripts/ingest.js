// Command-line ingestion, handy for seeding the knowledge base. Run from the repo root
// (paths are relative to server/, and Supabase settings are read from server/.env):
//   npm run ingest -- ./docs/money_smart.pdf "Money Smart for Older Adults Resource Guide"
//   npm run ingest -- https://www.ncoa.org/article/understanding-deepfakes-what-older-adults-need-to-know/
//   npm run ingest -- --list sources.txt      (one path or URL per line)
import fs from "node:fs/promises";

import { FileIngestor } from "../ingestion/FileIngestor.js";
import { WebPageIngestor } from "../ingestion/WebPageIngestor.js";
import { ingest } from "../ingestion/pipeline.js";

// The only place that decides which concrete strategy to use
async function makeIngestor(target, title) {
  return /^https?:\/\//i.test(target)
    ? new WebPageIngestor(target, { title })
    : FileIngestor.fromPath(target, title);
}

async function run(target, title) {
  try {
    const result = await ingest(await makeIngestor(target, title));
    console.log(`OK    ${result.chunks} chunks  ${result.source}`);
  } catch (err) {
    console.error(`FAIL  ${target}\n      ${err.message}`);
    process.exitCode = 1;
  }
}

const [first, second] = process.argv.slice(2);

if (!first) {
  console.log("Usage: npm run ingest -- <file-or-url> [title] | --list <file>");
} else if (first === "--list") {
  const lines = (await fs.readFile(second, "utf8")).split("\n").map((l) => l.trim());
  for (const line of lines.filter((l) => l && !l.startsWith("#"))) await run(line);
} else {
  await run(first, second);
}