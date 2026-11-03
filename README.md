# ScamShield

A RAG chatbot web app that helps older adults spot scams and know what to do if they've been caught by one.
Built for CS 2340 Project 3 (Fall 2026, Section B).

## Quick start

Requires Python 3.12 and Git.

```bash
git clone <repo-url>
cd <repo-folder>

python -m venv .venv
.venv\Scripts\activate          # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt

python manage.py migrate
python manage.py create_demo_users   # one demo user per role (DEBUG only)
python manage.py runserver
```

Open <http://127.0.0.1:8000/>. Demo logins are `demo_enduser`, `demo_developer` and `demo_admin`.
The demo password is the `--password` default in
[accounts/management/commands/create_demo_users.py](accounts/management/commands/create_demo_users.py)
(for local development only).

Run the tests with `python manage.py test`.

## User roles

The three user types from the handout live on `accounts.User.role`:

| Role | How you get it | Can use |
|---|---|---|
| End User | Anyone, via `/accounts/signup/` (an account is optional) | Chat, Check a Message, Quiz |
| Developer | Set by an administrator (Django admin at `/admin/`) | Everything above plus `/dev/` |
| Administrator | Set by an administrator, or `createsuperuser` | Everything above plus `/dashboard/` |

Chat, scanner and quiz are public, so no login is needed to use them. To protect a new page, wrap its
view with `@role_required(User.Role.DEVELOPER)` or `@role_required(User.Role.ADMINISTRATOR)` from
`accounts.decorators`.

## Project layout

| App | Purpose | Handout stories |
|---|---|---|
| `chat` | Main chatbot page. `chat/services.py: get_chat_reply()` is the placeholder where RAG plugs in | 1-4 |
| `scanner` | Paste a message, get a scam-likelihood result. `scanner/services.py: analyze_text()` is a placeholder | 13 |
| `quiz` | Scam aptitude quiz (questions are editable in the Django admin) | 14 |
| `devtools` | Developer-only page (stub): dataset, ingestion, cleaning, prompts, accuracy tests | 5-9 |
| `dashboard` | Administrator-only page (stub): performance, knowledge-base reload, usage logs | 10-12 |
| `accounts` | Custom user model with roles, login, signup | n/a |

Shared templates and styles are in `templates/` and `static/css/site.css` (light and dark themes via CSS
variables). Use the existing variables and classes so the site keeps one look.

## Working together

- Don't commit to `main` directly. Branch per story (e.g. `story-6-ingestion`), open a pull request, and
  get a teammate to review before merging.
- Pull `main` before you start and rebase or merge it into your branch often.
- If you change a model, commit the migration with it. If two migrations conflict after a merge, run
  `python manage.py makemigrations --merge`.
- Keep secrets (API keys) out of the repo. Use environment variables or a `.env` file, which is gitignored.
- `db.sqlite3` is gitignored. Everyone builds their own with `migrate`.
