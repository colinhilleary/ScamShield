// Command-line ingestion, handy for seeding the dataset. Run from the repo root
// (paths are relative to server/, and Supabase settings are read from the repo-root .env):
//   npm run ingest -- ./docs/money_smart.pdf "Money Smart for Older Adults Resource Guide"
//   npm run ingest -- https://www.ncoa.org/article/understanding-deepfakes-what-older-adults-need-to-know/
//   npm run ingest -- --list sources.txt      (one path or URL per line)
// Each source becomes a document in the dataset, just like adding it on the Developer Tools page.
import fs from "node:fs/promises";

import { createKnowledgeBase } from "../ingestion/knowledgeBase.js";

const knowledge = createKnowledgeBase();

// The only place that decides which ingestion method to use. Files keep their originals,
// so the document can be reloaded later from the website.
async function add(target, title) {
  if (/^https?:\/\//i.test(target)) return knowledge.addUrl({ url: target, title });
  return knowledge.addFile({ buffer: await fs.readFile(target), fileName: target, title });
}

async function run(target, title) {
  try {
    const { document, chunks } = await add(target, title);
    console.log(`OK    ${chunks} chunks  ${document.title}`);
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
