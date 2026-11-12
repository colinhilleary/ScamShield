# ScamShield

A RAG chatbot web app that helps older adults spot scams and know what to do if they've been caught by one.
Built for CS 2340 Project 3 (Fall 2026, Section B).

**Stack:** Node.js + Express (API), React + Vite (frontend), all JavaScript. SQLite (built-in `node:sqlite`)
holds users, sessions and the quiz. Chat answers come from the Gemini API. Supabase (Postgres + pgvector)
holds the developer dataset catalog and the chatbot's knowledge base (chunks and their embeddings).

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
work. Chat needs Gemini, and the dataset manager and knowledge base need Supabase, set up in
[Configuration](#configuration).

Demo logins are `demo_enduser`, `demo_developer` and `demo_admin`. The demo password is the default in
[server/scripts/createDemoUsers.js](server/scripts/createDemoUsers.js) (override with `--password`).

Run the tests with `npm test`. They need no keys: they use an in-memory database, a stubbed chat reply and
no Supabase.

### Running the production build

```bash
npm run build     # builds client/dist
npm start         # Express serves the API and the built site on http://localhost:3000
```

Set `NODE_ENV=production` when hosting (secure cookies, trusts the host's proxy). The SQLite file defaults to
`server/data/scamshield.sqlite` (gitignored).

## Configuration

Settings live in a `.env` file in the repo root (copy [.env.example](.env.example)). It is gitignored, so
never commit real keys, and never put a key in client code. The server reads it at startup, so restart
`npm run dev` after changing it.

| Variable | Feature | Notes |
|---|---|---|
| `GEMINI_API_KEY` | Chat answers | Without it chat replies "The chatbot is not configured yet." |
| `GEMINI_MODEL` | Chat answers | Optional. Defaults to `gemini-3.5-flash-lite`. |
| `SUPABASE_URL` | Dataset manager, knowledge base | `https://<project-ref>.supabase.co`: https, no path. |
| `SUPABASE_SECRET_KEY` | Dataset manager, knowledge base | A server secret key (`sb_secret_...`) or the legacy `service_role` key (also accepted as `SUPABASE_SERVICE_ROLE_KEY`). Anon/publishable keys are rejected. |
| `PORT`, `DATABASE_PATH`, `NODE_ENV` | Server | Optional. See `.env.example`. |

### Gemini (chat)

1. Create an API key at <https://aistudio.google.com/apikey>.
2. Put it in `.env` as `GEMINI_API_KEY`.

If the key is wrong, the model name is unavailable, or the usage limit is hit, chat shows a friendly error
instead of a reply.

### Supabase (dataset manager and knowledge base)

One Supabase project (the free tier is enough) holds both, and can be shared by the team.

1. Create a project at <https://supabase.com>.
2. Open **SQL Editor** and run each of these once (paste it in, click **Run**):
   - [supabase/dataset.sql](supabase/dataset.sql): the dataset catalog, the `scamshield_dataset_documents` table
     and the two functions the server calls. The private PDF bucket (`scamshield-dataset-pdfs`) is created
     automatically on the first upload.
   - The files in [server/supabase/migrations/](server/supabase/migrations/), oldest first:
     - `20261111000000_knowledge_base.sql`: the `knowledge_chunks` table, the `knowledge_sources` view and the
       `match_knowledge_chunks` search function.
     - `20261111120000_knowledge_files.sql`: the private `knowledge-files` Storage bucket, which keeps the
       original of each uploaded file so the knowledge base can be reloaded.
3. In the project settings (Project Settings > API), copy the project URL and a **secret** key into `.env`
   (`SUPABASE_URL`, `SUPABASE_SECRET_KEY`).
4. Restart the server and log in as a Developer.

If your team already has a Supabase project that works, don't re-run `supabase/dataset.sql` on it; it would
replace the existing functions. The server talks to Supabase only from the backend, so the secret key never
reaches the browser.

**Dataset manager** (`/dev`): a catalog of source documents (title, category, notes, an "included in dataset"
switch) and each document's original PDF (up to 10 MB).

**Knowledge base**: ingested sources are split into chunks, turned into embeddings and stored in
`knowledge_chunks`. Add a source either way:

- On the website: open <http://localhost:5173/dev/ingest>. Upload a `.pdf`, `.txt` or `.md` file (up to 25 MB)
  or give it a web page URL.
- From the command line: `npm run ingest -- ./docs/money_smart.pdf "Money Smart for Older Adults Resource Guide"`.

To recover from bad or outdated data, Administrators (and Developers) use the **Knowledge base** card on
`/dashboard` or `/dev/ingest`: **Reload** rebuilds a source from its original (web pages are fetched again,
uploaded files are re-read from Storage), **Remove** deletes one source, and **Clear** deletes everything
(you must type `CLEAR`). Files added before the Storage bucket existed can't be reloaded; upload them again.

Embeddings are made on the server with the `all-MiniLM-L6-v2` model (384 numbers per chunk; no API key).
The first ingestion downloads the model (about 90 MB), so it needs internet access and takes longer.

### What is not connected yet

- The dataset catalog (story 5) and the knowledge base (story 6) don't talk to each other. A document added in
  the dataset manager is not ingested, and ingested chunks are not linked to catalog records (so the
  "included in dataset" switch doesn't affect them).
- Chat retrieval is still a placeholder (`server/src/services/ragPipeline.js`), so chat answers don't use the
  knowledge base yet.

## User roles

The three user types from the handout are stored in `users.role`:

| Role | How you get it | Can use |
|---|---|---|
| End User | Anyone, via `/signup` (an account is optional) | Chat, Check a Message, Quiz |
| Developer | Created from the command line | Everything above plus `/dev` and `/dev/ingest` |
| Administrator | Created from the command line | Everything above plus `/dashboard` |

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
    index.js          Loads .env and starts the server
    db.js             SQLite schema + quiz seed
    auth.js           Password hashing, sessions, requireRole, rate limit
    users.js          User creation and validation
    routes/           auth, chat, scanner, quiz, staff, dataset (Supabase catalog), ingest, knowledge
    services/chat.js        getChatReply()  Gemini call
    services/ragPipeline.js retrieveDatasetContext()  <- retrieval plugs in here (placeholder)
    services/dataset.js     Supabase document catalog + PDF storage
    services/scanner.js     analyzeText()   <- scam detector plugs in here (placeholder)
    seed/quizQuestions.js
    ingestion/        Knowledge-base ingestion (Developer story 6):
      Ingestor.js         the interface every ingestion method implements
      FileIngestor.js     method 1: file upload (.pdf, .txt, .md)
      WebPageIngestor.js  method 2: web page scraping
      pipeline.js         clean -> chunk -> embed -> store, for any Ingestor
      embedder.js         text -> 384-number embeddings (all-MiniLM-L6-v2)
      knowledgeBase.js    add a file or web page; reload, remove, clear (used by routes + npm run ingest)
      knowledgeStore.js   the only code that talks to the knowledge base in Supabase (chunks, saved files, searchChunks)
    scripts/ingest.js   npm run ingest
  supabase/migrations/  SQL for the Supabase knowledge base (run once per project)
  scripts/            user:create and user:demo
  test/               node:test suites (npm test)
client/
  src/
    pages/            Chat, Scanner, Quiz, Login, Signup, DevTools, Ingest, Dashboard
    components/       Layout (nav + user bar), RoleRoute, ThemeToggle, FormField, StoryList, DatasetManager,
                      KnowledgeBasePanel
    auth/             AuthContext (current user)
    styles/site.css   Theme variables (light + dark) and shared classes
shared/               Limits used by both client and server
supabase/dataset.sql  One-time Supabase setup for the dataset catalog
```

| Area | Purpose | Handout stories |
|---|---|---|
| Chat | Main chatbot page, answers from Gemini | 1-4 |
| Check a Message | Paste a message, get a scam-likelihood result (placeholder check) | 13 |
| Quiz | Scam aptitude quiz. Questions are in `server/src/seed/quizQuestions.js` | 14 |
| `/dev` | Developer-only: story list and dataset manager | 5-9 |
| `/dev/ingest` | Developer-only: add sources by file upload or web page, see what's in the knowledge base | 6 |
| `/dashboard` | Administrator-only page: clear / reload / remove knowledge-base sources (11); performance and usage logs are stubs | 10-12 |

## API

All requests and responses are JSON, except file uploads. Errors look like `{ "error": "message" }`; sign-up
validation returns `{ "errors": { "field": ["message"] } }`.

| Route | Who | Purpose |
|---|---|---|
| `GET /api/auth/me` | anyone | Current user or `null` |
| `POST /api/auth/signup`, `/login`, `/logout` | anyone | Accounts (sign-up always makes an End User) |
| `POST /api/chat/send` `{message}` | anyone | Chatbot reply, plus `sources` and `answerType` |
| `POST /api/scan` `{text}` | anyone | Scam-likelihood result |
| `GET /api/quiz/questions`, `POST /api/quiz/submit` `{answers}` | anyone | Quiz (answers aren't sent until you submit) |
| `GET /api/dev` | Developer | Developer stories |
| `GET`, `POST /api/dev/documents`; `GET`, `PATCH /api/dev/documents/:id` | Developer | Dataset catalog (Supabase) |
| `POST`, `GET /api/dev/documents/:id/file` | Developer | Upload or download a document's original PDF |
| `POST /api/ingest/upload` (multipart: `file`, `title`) | Developer | Add a .pdf, .txt or .md file to the knowledge base |
| `POST /api/ingest/url` `{url, title}` | Developer | Scrape and add a web page to the knowledge base |
| `GET /api/dashboard` | Administrator | Admin stories |
| `GET /api/knowledge/sources` | Admin, Developer | Sources in the knowledge base |
| `POST /api/knowledge/reload` `{sourceKey?}` | Admin, Developer | Reload one source, or all of them if no `sourceKey` |
| `POST /api/knowledge/remove` `{sourceKey}` | Admin, Developer | Remove one source |
| `POST /api/knowledge/clear` `{confirm: "CLEAR"}` | Admin, Developer | Delete every source |

Sessions use an httpOnly cookie holding a random id, stored in the `sessions` table. State-changing requests
must be `application/json`, which with `SameSite=Lax` cookies protects against cross-site request forgery.
There are two upload exceptions: multipart uploads must also send `X-Requested-With: ScamShield` (the client's
`api.upload()` does), and a raw PDF body is accepted only on `POST /api/dev/documents/:id/file`.

## Working together

- Don't commit to `main` directly. Branch per story (e.g. `story-6-ingestion`), open a pull request, and
  get a teammate to review before merging.
- Pull `main` before you start and merge it into your branch often.
- Schema changes to SQLite go in `SCHEMA` in `server/src/db.js` (use `CREATE TABLE IF NOT EXISTS`; for changes
  to an existing table, add an `ALTER TABLE` step and tell the team, since there is no migration tool yet).
  Changes to the Supabase catalog go in `supabase/dataset.sql`; changes to the knowledge base go in a new file in
  `server/supabase/migrations/`.
- Keep secrets (API keys) out of the repo. Use `.env`, which is gitignored, and update `.env.example` when you
  add a variable.
- `server/data/` is gitignored. Everyone builds their own database with `npm run user:demo`.

## Hosting note

A Node backend can't run on PythonAnywhere. Use a Node host (for example Render, Railway or Fly.io): build
command `npm install && npm run build`, start command `npm start`, persistent storage for `DATABASE_PATH`, and
the variables from `.env.example` set in the host's dashboard (not in a `.env` file).
