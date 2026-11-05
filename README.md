# ScamShield

A RAG chatbot web app that helps older adults spot scams and know what to do if they've been caught by one.
Built for CS 2340 Project 3 (Fall 2026, Section B).

**Stack:** Node.js + Express (API), SQLite (built-in `node:sqlite`), React + Vite (frontend), all JavaScript.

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

Run the tests with `npm test`.

### Running the production build

```bash
npm run build     # builds client/dist
npm start         # Express serves the API and the built site on http://localhost:3000
```

Set `NODE_ENV=production` when hosting (secure cookies, trusts the host's proxy). `PORT` and `DATABASE_PATH`
are also read from the environment. The database file defaults to `server/data/scamshield.sqlite` (gitignored).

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
    routes/           auth, chat, scanner, quiz, staff (developer + admin stubs)
    services/chat.js     getChatReply()   <- RAG plugs in here
    services/scanner.js  analyzeText()    <- scam detector plugs in here
    seed/quizQuestions.js
  scripts/            user:create and user:demo
  test/               node:test suites (npm test)
client/
  src/
    pages/            ChatPage, ScannerPage, QuizPage, LoginPage, SignupPage, DevToolsPage, DashboardPage
    components/       Layout (nav + user bar), RoleRoute, ThemeToggle, FormField, StoryList
    auth/             AuthContext (current user)
    styles/site.css   Theme variables (light + dark) and shared classes
```

| Area | Purpose | Handout stories |
|---|---|---|
| Chat | Main chatbot page (placeholder reply for now) | 1-4 |
| Check a Message | Paste a message, get a scam-likelihood result (placeholder check) | 13 |
| Quiz | Scam aptitude quiz. Questions are in `server/src/seed/quizQuestions.js` | 14 |
| `/dev` | Developer-only page (stub): dataset, ingestion, cleaning, prompts, accuracy tests | 5-9 |
| `/dashboard` | Administrator-only page (stub): performance, knowledge-base reload, usage logs | 10-12 |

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

Sessions use an httpOnly cookie holding a random id, stored in the `sessions` table. State-changing requests
must be `application/json`, which with `SameSite=Lax` cookies protects against cross-site request forgery.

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
