# ScamShield

A RAG chatbot web app that helps older adults spot scams and know what to do if they've been caught by one.
Built for CS 2340 Project 3 (Fall 2026, Section B).

**Stack:** Node.js + Express (API), React + Vite (frontend), all JavaScript. SQLite (built-in `node:sqlite`)
holds users, sessions and the quiz. Supabase (Postgres + pgvector) holds the chatbot's dataset: the documents,
their original files and their searchable passages. Chat answers come from the Gemini API.

> The original Django version is in the git history, before the "Convert ScamShield from Django to
> Node/Express and React" commit.

## Quick start

Requires **Node.js 22.13 or newer** (24 LTS recommended) and Git.

```bash
git clone <repo-url>
cd <repo-folder>

npm install
cp .env.example .env   # Windows: copy .env.example .env  (then fill in keys, see Configuration)
npm run user:demo      # one demo user per role (local development only)
npm run dev
```

Open <http://localhost:5173/>. `npm run dev` starts two servers:

| Server | Port | What it does |
|---|---|---|
| Vite (React) | 5173 | The website, with hot reload. Forwards `/api` calls to Express. |
| Express | 3000 | The API, database, and logins. |

The site runs with no keys at all: login, the quiz, the message checker and the developer/admin pages all
work. Chat needs a Gemini key, plus Supabase with documents in the dataset to answer from them; the dataset
needs Supabase. All are set up in [Configuration](#configuration). When the server starts it prints which of
these are configured, and says what to fix if the Supabase tables are missing.

Demo logins are `demo_enduser`, `demo_developer` and `demo_admin`. The demo password is the default in
[server/scripts/createDemoUsers.js](server/scripts/createDemoUsers.js) (override with `--password`).

Run the tests with `npm test`. They need no keys: they use an in-memory database, a stubbed chat reply, stubbed
retrieval and a fake Supabase, and the SQL migrations are run against an in-process Postgres (PGlite, with pgvector).

### Running the production build

```bash
npm run build     # builds client/dist
npm start         # Express serves the API and the built site on http://localhost:3000
```

Set `NODE_ENV=production` when hosting (secure cookies, trusts the host's proxy). The SQLite file defaults to
`server/data/scamshield.sqlite` (gitignored).

## Configuration

Settings live in a `.env` file in the repo root (copy [.env.example](.env.example)). It is gitignored, so
never commit real keys, and never put a key in client code. The npm commands load this file at startup,
so restart `npm run dev` after changing it.

| Variable | Feature | Notes |
|---|---|---|
| `GEMINI_API_KEY` | Chat answers, Check a Message | Without it chat replies "The chatbot is not configured yet." and Check a Message uses its rules only. |
| `GEMINI_MODEL` | Chat answers, Check a Message | Optional. Defaults to `gemini-3.5-flash-lite`. |
| `SUPABASE_URL` | Dataset and system performance | `https://<project-ref>.supabase.co`: https, no path. |
| `SUPABASE_SECRET_KEY` | Dataset and system performance | A server secret key (`sb_secret_...`) or the legacy `service_role` key (also accepted as `SUPABASE_SERVICE_ROLE_KEY`). Anon/publishable keys are rejected. |
| `EMBEDDING_CACHE_DIR` | Dataset, chat | Optional. Where the embedding model is downloaded. Point it at a persistent disk on a host that wipes its disk on each deploy. |
| `PORT`, `DATABASE_PATH`, `NODE_ENV` | Server | Optional. See `.env.example`. |

### Gemini (chat)

1. Create an API key at <https://aistudio.google.com/apikey>.
2. Put it in `.env` as `GEMINI_API_KEY`.

If the key is wrong, the model name is unavailable, or the usage limit is hit, chat shows a friendly error
instead of a reply.

### Supabase

One Supabase project (the free tier is enough, and the team can share one) holds the whole dataset. The
**catalog** has one row per document (a file or a web page) with its title, category, notes, "used by the
chatbot" switch, stored original file and processing status. The **passages** the chatbot searches are linked to
their document, so switching a document off, renaming it or removing it takes effect in the chatbot at once.

Setup:

1. Create a project at <https://supabase.com>.
2. Open **SQL Editor** and run these files, **once each, in this order** (paste each one in and click **Run**):

   | File | Creates |
   |---|---|
   | [20261111000000_knowledge_base.sql](server/supabase/migrations/20261111000000_knowledge_base.sql) | the pgvector extension, the `knowledge_chunks` table and its indexes |
   | [20261111120000_knowledge_files.sql](server/supabase/migrations/20261111120000_knowledge_files.sql) | the private `knowledge-files` Storage bucket, which keeps each document's original file |
   | [20261112000000_dataset_catalog.sql](server/supabase/migrations/20261112000000_dataset_catalog.sql) | the `scamshield_dataset_documents` catalog, its document functions, and backend access to both dataset tables |
   | [20261112000100_link_knowledge_to_catalog.sql](server/supabase/migrations/20261112000100_link_knowledge_to_catalog.sql) | the link from every passage to its document, and the `match_knowledge_chunks` search function (enabled documents only) |
   | [20261204000000_api_performance.sql](server/supabase/migrations/20261204000000_api_performance.sql) | the private `scamshield_api_performance` table and the administrator dashboard summary function |

3. In the project settings, copy the project URL and a **secret** key into `.env` (`SUPABASE_URL`,
   `SUPABASE_SECRET_KEY`). The key is for the server only; the backend talks to Supabase and the secret key
   never reaches the browser.
4. Restart `npm run dev` and check the start-up lines say `Dataset (Supabase): configured`.

**Upgrading a project that already ran the first two files** (and perhaps the old `supabase/dataset.sql`): run
the remaining files. Sources already ingested get a catalog row automatically. Their original files aren't linked,
so upload a file again to make it reloadable. The old `scamshield-dataset-pdfs` bucket is no longer used and can
be deleted from the Supabase dashboard.

If the first four migrations are already installed, run `20261204000000_api_performance.sql` and restart the
server. On startup, ScamShield copies the last 30 days of any earlier SQLite performance measurements into
Supabase. A restart after a partial import safely picks up any remaining rows.

If an existing project's backend reports a permission error on either dataset table, rerun
`20261112000000_dataset_catalog.sql` in the SQL Editor to apply the `service_role` grants.

### The dataset (adding and managing documents)

Log in as a Developer and open **Developer Tools** (`/dev`). Under **Dataset**:

- **Add a file:** a `.pdf`, `.txt` or `.md` (up to 25 MB).
- **Add a website link:** the page's main text is kept; menus, ads and footers are dropped.
- Each document can have a title (used in the chatbot's citations), a category and notes. Adding the same file
  name or web address again replaces that document's passages.
- A document card shows its status (processed with N passages, failed with the reason, or not processed) and
  lets you **switch it off** (the chatbot stops using it, nothing is deleted), **edit** it, **replace its file**,
  **reload** it, **download** the stored original, or **remove** it.

Or from the command line (each one becomes a document, just like on the website):

```bash
npm run ingest -- ./docs/money_smart.pdf "Money Smart for Older Adults Resource Guide"
npm run ingest -- https://www.ncoa.org/article/understanding-deepfakes-what-older-adults-need-to-know/
```

Each document is read, cleaned, split into chunks, embedded and stored. **Reload** rebuilds a document's passages
from its stored file (or fetches the web page again), and keeps the old passages if that fails.

Administrators see the **Knowledge base** card on `/dashboard`: reload or remove any document, reload everything,
or **Clear** the whole dataset (type `CLEAR` to confirm; Administrators only).

Embeddings are made on the server with the `all-MiniLM-L6-v2` model (384 numbers per chunk; no API key). The
model is downloaded the first time it is needed (about 90 MB). When Supabase is configured the server loads it in
the background at start-up, so the first question and the first upload don't wait for it.

### Cleaning and preprocessing (Developer story 7)

Before a document is chunked and embedded, `preprocessDocuments()` in `server/src/ingestion/preprocess.js`
cleans it. Every rule comes from something we found in our real sources:

| Rule | Applies to | Why |
|---|---|---|
| Remove running headers and footers (a short line in the top or bottom 3 lines that repeats on at least half the pages, page numbers ignored) | PDFs | "Money Smart for Older Adults Resource Guide" was glued onto 104 of 105 pages |
| Remove lines that are only a page number | PDFs | |
| Remove table-of-contents lines (`Investment Fraud ........ 21`) and their heading | all files | They match almost any question but answer none |
| Turn bullet symbols (`•`, `▪`, and `¡`, Money Smart's bullet) into `- ` list items | all | 285 of them in Money Smart |
| Rejoin lines broken mid-sentence, keeping headings, list items, paragraph ends and Markdown code blocks | files | 58% of Money Smart's lines were hard-wrapped |
| Remove a short line repeated on the page (jump-link menus), keeping its last copy | web pages | The FTC page lists its headings twice |
| Cut a trailing "Related Articles" / "You may also like" / "Subscribe" section | web pages | NCOA pages end with links to other articles |
| Refuse a bot-check page ("Checking your browser…", 422 error) instead of storing it | web pages | PubMed Central sometimes sends one |
| Normalize ligatures, odd spaces and invisible characters (NFKC) | all | |
| Drop passages that are duplicates or too short to mean anything (under 60 characters or 8 words), always keeping at least one | all | |

Chunks now overlap from the start of a sentence (or at least a word), never halfway through a word.

**What it changed** on the Money Smart PDF, with the real embedding model and 10 typical questions:

| | Before | After |
|---|---|---|
| Passages | 214 | 195 |
| Passages carrying the running header | 104 | 0 |
| Passages starting halfway through a word | 50 | 0 |
| Passages under 120 characters | 14 | 2 |
| Junk results in the top 5 (contents page, fragments) | 14 of 50 | 0 of 50 |
| Average similarity of the best result | 0.655 | 0.684 |

**Seeing it work:**

- Adding, replacing or reloading a document shows what cleaning did ("Cleaning removed 104 repeated headers and
  24 table-of-contents lines, rejoined 1,434 broken lines…"). The API returns the counts as `cleaning`.
- **Preview cleaning** on `/dev` takes a file, a website link or pasted text and shows each rule's count with
  examples, the text before and after, and the passages the chatbot would search. Nothing is saved, and it works
  without Supabase. Sample files to try are in `server/docs/samples/`.

Limitations: an ad placed *before* a "Related Articles" heading is not removed, and a word hyphenated across a
line break is always re-joined ("decision-" + "making" becomes "decisionmaking").

### Chat retrieval

When someone asks a question, the server embeds it with the same model used for ingestion, asks the dataset for
the 5 closest passages (`searchChunks()`), keeps the ones with a similarity of at least `MIN_SIMILARITY` (0.3),
and gives them to Gemini as numbered sources to cite. Only documents that are switched on are searched, and
citations use the document's current title. The code is in `server/src/services/ragPipeline.js`.

The chat response includes `sources`, `answerType` (`with_sources` or `general`) and `retrievalStatus`:

| `retrievalStatus` | Meaning |
|---|---|
| `connected` | The search ran. `answerType` is `general` if nothing matched well enough. |
| `not_configured` | Supabase isn't set up on this server. |
| `unavailable` | The search failed or took longer than 8 seconds (Supabase or the embedding model). |

Retrieval never breaks the chat: in the last two cases the user still gets a general answer.

**Conversation memory.** The chat page sends the earlier questions and answers with each new question (the last
10, not the greeting or failed replies), and Gemini sees them as the conversation so far. The dataset is searched
with the previous question plus the new one, so a follow-up like "What should I do next?" still finds the right
passages. Nothing is stored on the server: refreshing the page starts a new conversation.

**Privacy.** Card numbers, ID numbers, one-time codes and long account numbers are removed from the question and
the earlier turns (`shared/redact.js`) before they reach Gemini or the dataset search.

**Citations.** Each source under an answer is a link: a web page opens in a new tab, and a file is downloaded
from `/api/sources/:id/file` (no login needed, only for documents that are switched on).

**Accuracy check (Developer story 9).** `server/src/services/chatQuestions.js` holds known questions answered by
the documents in `server/docs/samples/`, plus off-topic and safety questions. The check asks each one through the
same steps as the chat and scores two things separately:

- **Retrieval:** an on-topic question must find its expected document; an off-topic one must find nothing.
- **Answer:** it must contain the key facts listed for the question and cite the expected source as `[n]`;
  an off-topic answer must not cite anything.

Run it from **Developer Tools → Accuracy check** (`/dev#accuracy`), where the results appear one by one ("Show answer"
opens Gemini's reply), or with `npm run eval:chat` in the terminal, which prints the reply of each miss and exits
with 1 if any question missed. It needs Gemini and Supabase, with the
sample documents ingested and switched on, and waits 4 s between questions (`CHAT_EVAL_DELAY_MS` for the
terminal). If Gemini fails, the question is retried once; if it fails again it's shown as "Not scored" and left
out of the totals, since a busy Gemini says nothing about accuracy. `npm test` checks the scoring offline
(`server/test/accuracy.test.js`). Run it after changing the prompt, `MIN_SIMILARITY` or the dataset, and add a
question whenever the chat gets one wrong.

### Check a Message (End User story 13)

`POST /api/scan` checks a pasted message in four steps (`server/src/services/scanner.js`):

1. **Rules, in plain code.** About 20 phrase rules (`services/scan/rules.js`: gift cards, wire transfers, secrecy,
   asking for a code, threats, urgency...) and link checks (`services/scan/links.js`: look-alike addresses such as
   `paypa1-login.com` or `paypal.com.account-check.net`, bare IP addresses, shortened links, look-alike letters,
   unusual endings like `.xyz`). Phone numbers are noted but don't raise the level on their own.
2. **Privacy.** Card numbers (checked with the Luhn checksum), ID numbers, one-time codes and long account numbers
   are removed (`shared/redact.js`, the same as the chat) before anything leaves the server. Nothing is stored.
3. **AI judgment.** The knowledge base is searched for passages like the message, and Gemini answers in a fixed
   JSON shape: a level, a one-sentence summary, and up to five reasons, each quoting the message and citing sources.
4. **Safety net.** The result is never lower than the rules allow: if the rules find a strong sign (a gift-card
   demand, say), Gemini can't call it low risk. Weak signs alone ("urgent") don't set a floor. If Gemini is
   unavailable, rate-limited or answers badly, the rules decide alone and the result says `method: "rules"`.

The page shows the level, the reasons, the message with each warning sign highlighted and numbered, what to do
next (by level, plus "Already paid, clicked or shared something?"), the sources, and **Ask about this message**,
which opens the chat with the message filled in (redacted the same way).

**Screenshots.** **Upload a screenshot** (or pasting an image into the box) reads the text on the person's own
device with tesseract.js (`client/src/screenshot.js`), so the picture is never uploaded and Gemini never sees
anything the redaction hasn't cleaned. The text goes into the box for the person to check and fix, then the usual
check runs. The reader is loaded only when it's first used; the browser then downloads its engine and English data
(a few MB) from the jsDelivr CDN and caches them. Wrapped lines are rejoined so phrases split across lines still match.

**Labelled messages.** `server/test/fixtures/scanMessages.js` holds 24 real-style messages (14 scams, 10 legitimate).
`npm test` checks every one against the rules alone. `npm run eval:scan` runs the full check with Gemini and prints
each result with its level, method and time (it waits 4 s between messages for the free-tier rate limit; set
`SCAN_EVAL_DELAY_MS` to change that). When the checker gets a message wrong, add it to the file.

### Known limitations

- The retrieval similarity cutoff (`MIN_SIMILARITY`) is an untuned starting value. Check it against real
  questions once the dataset has data.
- Documents added before story 7 keep their old passages until they are reloaded (**Reload all** on `/dashboard`).

## User roles

The three user types from the handout are stored in `users.role`:

| Role | How you get it | Can use |
|---|---|---|
| End User | Anyone, via `/signup` (an account is optional) | Chat, Check a Message, Quiz |
| Developer | Created from the command line | Everything above plus `/dev` (the dataset) |
| Administrator | Created from the command line | Everything above plus `/dashboard`; clearing the whole dataset |

Create a Developer or Administrator:

```bash
npm run user:create -- --username jane --password "a long password" --role developer
```

Chat, scanner and quiz are public, so no login is needed to use them. To protect a new API route, add
`requireRole(ROLES.DEVELOPER)` (from `server/src/auth.js`). To protect a new page, wrap it in
`<RoleRoute role="developer">` in `client/src/App.jsx`. Always do both: the server is the real lock.

## Project layout

```
server/
  src/
    app.js            Express app (middleware, routes, serves client/dist)
    index.js          Starts the server, logs which features are configured
    db.js             SQLite schema + quiz question sync (from seed/quizQuestions.js)
    auth.js           Password hashing, sessions, requireRole, rate limit
    users.js          User creation and validation
    routes/           auth, chat, scanner, quiz, staff, documents
    supabase/client.js      the one Supabase client: key check, request timeout, plain-language errors
    services/gemini.js       generateText() / generateJson(): every Gemini call (key check, timeout, errors as
                             GeminiError reasons). Chat and scanner use it; Gemini-written quiz questions will too.
    services/chat.js         getChatReply()  the chat prompt, and its message for each GeminiError reason
    services/ragPipeline.js  retrieveDatasetContext()  embeds the question, searches the dataset
    services/dataset.js      the document catalog and the stored original files
    services/scanner.js      createScanner()  scam check: rules + links + Gemini (End User story 13)
    services/scan/           rules.js, links.js, judge.js (the Gemini prompt and JSON shape)
    services/quiz.js         chooseNextQuestion(), buildReport()  the adaptive quiz (End User story 14)
    seed/quizQuestions.js    the quiz's question pool and topics (with the advice shown for each topic)
    ingestion/        Reading documents into the dataset (Developer story 6):
      Ingestor.js         the interface every ingestion method implements
      FileIngestor.js     method 1: file upload (.pdf, .txt, .md)
      WebPageIngestor.js  method 2: web page scraping
      pipeline.js         load -> clean -> chunk -> embed -> store, for any Ingestor
      embedder.js         text -> 384-number embeddings (all-MiniLM-L6-v2), warm-up, cache folder
      knowledgeBase.js    add a file or link; edit, replace, reload, remove, clear (routes + npm run ingest)
      knowledgeStore.js   the passages in Supabase: replace a document's chunks, searchChunks
    scripts/ingest.js   npm run ingest
  supabase/migrations/  SQL for Supabase (run once each, in order: see Supabase above)
  scripts/            user:create and user:demo
  test/               node:test suites (npm test), including the migrations on PGlite
client/
  src/
    pages/            Chat, Scanner, Quiz, Login, Signup, DevTools, Dashboard
    components/       Layout (header, nav, "think you've been scammed?" footer), RoleRoute, ThemeToggle,
                      ShieldMark, RichText (chat answer formatting), FormField,
                      DatasetManager, AddDocumentForm, DocumentCard, KnowledgeBasePanel
    auth/             AuthContext (current user)
    styles/site.css   Design tokens (colour, type, spacing; light + dark) and shared classes. Fonts are
                      self-hosted from npm: Public Sans (body) and Source Serif 4 (headings)
shared/               Code used by both client and server: limits (datasetLimits.js), redaction
```

| Area | Purpose | Handout stories |
|---|---|---|
| Chat | Main chatbot page: Gemini answers, using dataset passages when it finds good matches | 1-4 |
| Check a Message | Paste a message or upload a screenshot, get a scam-likelihood result with highlighted warning signs and next steps | 13 |
| Quiz | Adaptive scam quiz: 10 questions, one at a time, from a pool sorted into topics. It covers every topic, then asks more about the ones you get wrong, and ends with what you're good at and what to work on. Questions and topics are in `server/src/seed/quizQuestions.js` | 14 |
| `/dev` | Developer-only: the dataset (add files and links, manage documents), the cleaning preview, prompts by question type, and the accuracy check | 5-9 |
| `/dashboard` | Administrator-only: monitor system performance, reload or clear the knowledge base, and view chat usage logs | 10-12 |

The **System performance** panel refreshes every 30 seconds and shows request volume, average and 95th-percentile
server response times, and HTTP 5xx counts and rates. Use the API-area breakdown and recent error statuses to see
where errors occurred. The panel also counts replies that used general guidance after a knowledge base search
failed. Supabase retains 30 days of completed API request measurements, excluding the performance endpoint.

The **Usage logs** panel shows daily question counts, average response time, failed answers, and short,
redacted question summaries with the user ID when available.

## API

All requests and responses are JSON, except file uploads and downloads. Errors look like `{ "error": "message" }`;
sign-up validation returns `{ "errors": { "field": ["message"] } }`.

| Route | Who | Purpose |
|---|---|---|
| `GET /api/auth/me` | anyone | Current user or `null` |
| `POST /api/auth/signup`, `/login`, `/logout` | anyone | Accounts (sign-up always makes an End User) |
| `POST /api/chat/send` `{message, history?}` | anyone | Chatbot reply, plus `sources`, `answerType` and `retrievalStatus`. `history` is the earlier conversation, oldest first: `[{role: "user" \| "assistant", text}]` (the server keeps the last 10, each trimmed to 4,000 characters) |
| `GET /api/sources/:id/file` | anyone | Download the original file of a cited document (only while it is switched on) |
| `POST /api/scan` `{text}` | anyone | `{text, level, label, summary, method, reasons: [{text, quote, sources}], highlights: [{start, end, reason}], sources}`. `level` is `low`, `medium` or `high`; `method` is `ai` or `rules`; `highlights` are character offsets into the returned `text` (the trimmed message), pointing at `reasons[reason]` |
| `GET /api/quiz/questions` | anyone | The quiz's length and topics (no questions) |
| `POST /api/quiz/next` `{answers: [{id, answer}]}` | anyone | Adaptive quiz: send every answer so far (`answer` is `scam` or `legit`; `[]` starts). Returns `last` (feedback on the latest answer), then `next` (the next question, without its answer) or, once `done`, `report` (score, summary, `topics`, `strengths`, `toWorkOn` with tips) and `review` |
| `GET /api/dev/prompts`, `POST /api/dev/prompts/preview` `{message}` | Developer | Every question type, and the prompt a question would get (story 8) |
| `POST /api/dev/accuracy` | Developer | Run the accuracy check (story 9); streams one JSON result per line |
| `GET /api/documents` | Developer, Administrator | Every document with its status |
| `POST /api/documents/upload` (multipart: `file`, optional `title`, `category`, `description`, `enabled`) | Developer, Administrator | Add a .pdf, .txt or .md file |
| `POST /api/documents/url` `{url, title?, category?, description?, enabled?}` | Developer, Administrator | Scrape and add a web page |
| `GET`, `PATCH`, `DELETE /api/documents/:id` | Developer, Administrator | Read, edit (`PATCH` needs the document's `revision`) or remove a document |
| `POST /api/documents/:id/file` (multipart: `file`, `revision`) | Developer, Administrator | Replace the stored file and reprocess |
| `GET /api/documents/:id/file` | Developer, Administrator | Download the stored original |
| `POST /api/documents/:id/reload`, `POST /api/documents/reload` | Developer, Administrator | Reload one document, or all of them |
| `POST /api/documents/clear` `{confirm: "CLEAR"}` | Administrator | Delete every document, passage and stored file |
| `POST /api/documents/preview` (multipart `file`, or `{url}`, or `{text, format?: "markdown"}`) | Developer, Administrator | Show what cleaning does, without saving anything |
| `GET /api/dashboard/logs?days=7` | Administrator | Usage logs: question counts, response times, failures and recent questions (story 12) |
| `GET /api/dashboard/performance?days=7` | Administrator | API latency, server errors, and chat retrieval fallbacks over a rolling 1–30 day window |

Sessions use an httpOnly cookie holding a random id, stored in the `sessions` table. State-changing requests
must be `application/json`, which with `SameSite=Lax` cookies protects against cross-site request forgery.
The one exception is file upload, which is multipart and must also send `X-Requested-With: ScamShield` (the
client's `api.upload()` does). Send `{}` as the body of a `DELETE` or any other write with nothing to say.

## Working together

- Don't commit to `main` directly. Branch per story (e.g. `story-6-ingestion`), open a pull request, and
  get a teammate to review before merging.
- Pull `main` before you start and merge it into your branch often.
- Schema changes to SQLite go in `SCHEMA` in `server/src/db.js` (use `CREATE TABLE IF NOT EXISTS`; for changes
  to an existing table, add an `ALTER TABLE` step and tell the team, since there is no migration tool yet).
  Changes to Supabase go in a **new** timestamped file in `server/supabase/migrations/` (never edit one that
  has been run), written so it is safe to run again, with a test in `server/test/sql.test.js`. Tell the team to
  run it.
- Keep secrets (API keys) out of the repo. Use `.env`, which is gitignored, and update `.env.example` when you
  add a variable.
- `server/data/` is gitignored. Everyone builds their own database with `npm run user:demo`.

## Hosting note

A Node backend can't run on PythonAnywhere. Use a Node host (for example Render, Railway or Fly.io): build
command `npm install && npm run build`, start command `npm start`, persistent storage for `DATABASE_PATH`, and
the variables from `.env.example` set in the host's dashboard (not in a `.env` file).

The embedding model is used by both uploads and chat. It is downloaded into `node_modules` the first time it is
needed, so on a host with a temporary disk it is downloaded again after each deploy. Set `EMBEDDING_CACHE_DIR`
to a folder on a persistent disk to keep it. The server loads the model in the background at start-up. A question
that arrives before it is ready waits at most 8 seconds, then is answered without the dataset.
