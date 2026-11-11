# ScamShield

A RAG chatbot web app that helps older adults spot scams and know what to do if they've been caught by one.
Built for CS 2340 Project 3 (Fall 2026, Section B).

**Stack:** Node.js + Express (API), SQLite (built-in `node:sqlite`) for users and sessions, Supabase
(Postgres + pgvector) for the chatbot's knowledge base, React + Vite (frontend), all JavaScript.

> The original Django version lives on the `main` branch.

## Quick start

Requires **Node.js 22.13 or newer** (24 LTS recommended) and Git.

```bash
git clone <repo-url>
cd <repo-folder>

npm install
npm run user:demo      # one demo user per role (local development only)
npm run dev
```

Open <http://localhost:5173/>. `npm run dev` starts two servers:

| Server | Port | What it does |
|---|---|---|
| Vite (React) | 5173 | The website, with hot reload. Forwards `/api` calls to Express. |
| Express | 3000 | The API, database, and logins. |

Demo logins are `demo_enduser`, `demo_developer` and `demo_admin`. The demo password is the default in
[server/scripts/createDemoUsers.js](server/scripts/createDemoUsers.js) (override with `--password`).

Run the tests with `npm test` (they don't need Supabase).

### Knowledge base (Supabase)

Ingested sources are split into chunks, turned into embeddings and stored in Supabase. Everything else in
the app works without it; only the knowledge-base pages (`/dev/ingest`, the Knowledge base card on
`/dashboard`) and `npm run ingest` need it.

1. Create a project at <https://supabase.com> (the free tier is enough). One project can be shared by the team.
2. In the dashboard, open **SQL Editor** and run each file in
   [server/supabase/migrations/](server/supabase/migrations/), oldest first (paste it in, click **Run**):
   - `20261111000000_knowledge_base.sql`: the `knowledge_chunks` table, the `knowledge_sources` view and the
     `match_knowledge_chunks` search function.
   - `20261111120000_knowledge_files.sql`: the private `knowledge-files` Storage bucket, which keeps the
     original of each uploaded file so the knowledge base can be reloaded.
3. Copy `server/.env.example` to `server/.env` and fill in `SUPABASE_URL` and `SUPABASE_SECRET_KEY` (Project
   Settings > API). The secret key is for the server only; never put it in `client/` code or commit it.
4. Restart `npm run dev`, log in as a developer and add a source at <http://localhost:5173/dev/ingest>, or
   from the command line: `npm run ingest -- ./docs/money_smart.pdf "Money Smart for Older Adults Resource Guide"`.

To recover from bad or outdated data, Administrators (and Developers) use the **Knowledge base** card on
`/dashboard` or `/dev/ingest`: **Reload** rebuilds a source from its original (web pages are fetched again,
uploaded files are re-read from Storage), **Remove** deletes one source, and **Clear** deletes everything
(you must type `CLEAR`). Files added before the Storage bucket existed can't be reloaded; upload them again.

Embeddings are made on the server with the `all-MiniLM-L6-v2` model (384 numbers per chunk; no API key).
The first ingestion downloads the model (about 90 MB), so it takes longer.

### Running the production build

```bash
npm run build     # builds client/dist
npm start         # Express serves the API and the built site on http://localhost:3000
```

Set `NODE_ENV=production` when hosting (secure cookies, trusts the host's proxy). `PORT` and `DATABASE_PATH`
are also read from the environment, as are `SUPABASE_URL` and `SUPABASE_SECRET_KEY` (locally from
`server/.env`). The database file defaults to `server/data/scamshield.sqlite` (gitignored).

## User roles

The three user types from the handout are stored in `users.role`:

| Role | How you get it | Can use |
|---|---|---|
| End User | Anyone, via `/signup` (an account is optional) | Chat, Check a Message, Quiz |
| Developer | Created from the command line | Everything above plus `/dev` |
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
    index.js          Starts the server
    db.js             SQLite schema + quiz seed
    auth.js           Password hashing, sessions, requireRole, rate limit
    users.js          User creation and validation
    routes/           auth, chat, scanner, quiz, staff (developer + admin stubs), ingest, knowledge
    services/chat.js     getChatReply()   <- RAG plugs in here
    services/scanner.js  analyzeText()    <- scam detector plugs in here
    seed/quizQuestions.js
    ingestion/        Knowledge-base ingestion (Developer story 6):
      Ingestor.js         the interface every ingestion method implements
      FileIngestor.js     method 1: file upload (.pdf, .txt, .md)
      WebPageIngestor.js  method 2: web page scraping
      pipeline.js         clean -> chunk -> embed -> store, for any Ingestor
      embedder.js         text -> 384-number embeddings (all-MiniLM-L6-v2)
      knowledgeBase.js    add a file or web page; reload, remove, clear (used by routes + npm run ingest)
      knowledgeStore.js   the only code that talks to Supabase (chunks, saved files, searchChunks)
    scripts/ingest.js   npm run ingest
  supabase/migrations/  SQL for the Supabase knowledge base (run once per project)
  scripts/            user:create and user:demo
  test/               node:test suites (npm test)
client/
  src/
    pages/            ChatPage, ScannerPage, QuizPage, LoginPage, SignupPage, DevToolsPage, IngestPage, DashboardPage
    components/       Layout (nav + user bar), RoleRoute, ThemeToggle, FormField, StoryList, KnowledgeBasePanel
    auth/             AuthContext (current user)
    styles/site.css   Theme variables (light + dark) and shared classes
```

| Area | Purpose | Handout stories |
|---|---|---|
| Chat | Main chatbot page (placeholder reply for now) | 1-4 |
| Check a Message | Paste a message, get a scam-likelihood result (placeholder check) | 13 |
| Quiz | Scam aptitude quiz. Questions are in `server/src/seed/quizQuestions.js` | 14 |
| `/dev` | Developer-only page (stub): dataset, ingestion, cleaning, prompts, accuracy tests | 5-9 |
| `/dev/ingest` | Developer-only: add sources by file upload or web page, see what's in the knowledge base | 6 |
| `/dashboard` | Administrator-only page: clear / reload / remove knowledge-base sources (11); performance and usage logs are stubs | 10-12 |

## API

All requests and responses are JSON. Errors look like `{ "error": "message" }`; sign-up validation returns
`{ "errors": { "field": ["message"] } }`.

| Route | Who | Purpose |
|---|---|---|
| `GET /api/auth/me` | anyone | Current user or `null` |
| `POST /api/auth/signup`, `/login`, `/logout` | anyone | Accounts (sign-up always makes an End User) |
| `POST /api/chat/send` `{message}` | anyone | Chatbot reply |
| `POST /api/scan` `{text}` | anyone | Scam-likelihood result |
| `GET /api/quiz/questions`, `POST /api/quiz/submit` `{answers}` | anyone | Quiz (answers aren't sent until you submit) |
| `GET /api/dev` | Developer | Developer stories |
| `GET /api/dashboard` | Administrator | Admin stories |
| `GET /api/knowledge/sources` | Admin, Developer | Sources in the knowledge base |
| `POST /api/knowledge/reload` `{sourceKey?}` | Admin, Developer | Reload one source, or all of them if no `sourceKey` |
| `POST /api/knowledge/remove` `{sourceKey}` | Admin, Developer | Remove one source |
| `POST /api/knowledge/clear` `{confirm: "CLEAR"}` | Admin, Developer | Delete every source |
| `POST /api/ingest/upload` (multipart: `file`, `title`) | Developer | Add a .pdf, .txt or .md file |
| `POST /api/ingest/url` `{url, title}` | Developer | Scrape and add a web page |

Sessions use an httpOnly cookie holding a random id, stored in the `sessions` table. State-changing requests
must be `application/json`, which with `SameSite=Lax` cookies protects against cross-site request forgery.
The one exception is file upload, which is multipart and must also send `X-Requested-With: ScamShield`.

## Working together

- Don't commit to `main` directly. Branch per story (e.g. `story-6-ingestion`), open a pull request, and
  get a teammate to review before merging.
- Pull `main` before you start and merge it into your branch often.
- Schema changes go in `SCHEMA` in `server/src/db.js` (use `CREATE TABLE IF NOT EXISTS`; for changes to an
  existing table, add an `ALTER TABLE` step and tell the team, since there is no migration tool yet).
- Keep secrets (API keys) out of the repo. Use environment variables or a `.env` file, which is gitignored.
- `server/data/` is gitignored. Everyone builds their own database with `npm run user:demo`.

## Hosting note

A Node backend can't run on PythonAnywhere. Use a Node host (for example Render, Railway or Fly.io): build
command `npm install && npm run build`, start command `npm start`, and persistent storage for `DATABASE_PATH`.
Set `SUPABASE_URL` and `SUPABASE_SECRET_KEY` in the host's environment variables.
