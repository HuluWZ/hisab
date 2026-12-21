<p align="center">
  <img src="assets/bot-avatar.png" alt="Hisab" width="96">
</p>

<h1 align="center">Hisab</h1>

<p align="center">
  A Telegram AI bookkeeper for Ethiopian shops.<br>
  Text a sale, photograph a receipt, upload a Telebirr statement. Hisab keeps the books and never changes them silently.
</p>

<p align="center">
  <a href="https://github.com/HuluWZ/hisab/actions/workflows/ci.yml"><img src="https://github.com/HuluWZ/hisab/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/node-22-339933" alt="Node 22">
  <img src="https://img.shields.io/badge/TypeScript-strict-3178c6" alt="TypeScript strict">
  <img src="https://img.shields.io/badge/tests-46%20unit%20%2B%2034%20integration-1f6f5b" alt="Tests">
</p>

<p align="center">
  <a href="https://t.me/HisabBookkeeperBot"><b>Try the bot</b></a> ·
  <a href="https://hisab-bookkeeper.netlify.app"><b>Dashboard</b></a>
</p>

The demo shop is an illustrative bookshop with made-up data. No real business is involved.

## Try it in 60 seconds

Open [@HisabBookkeeperBot](https://t.me/HisabBookkeeperBot), send `/start`, then:

| Send | What happens |
| --- | --- |
| `sold 3 atlases 1,350 cash` | Posted to the ledger: "Logged #…" |
| `sold 1 book 25000` | Held for review (unusual amount). `/approve <id>` posts it |
| A receipt photo | Line items are read and re-added, then posted or held |
| A Telebirr statement CSV | Each line is matched: matched, missing receipt, duplicate, mismatch or unknown |
| `/login` | A one-time code for the [dashboard](https://hisab-bookkeeper.netlify.app) |

## At a glance

| | |
| --- | --- |
| **Technical execution** | Gemini agent with 11 tools. Append-only ledger enforced by the database. Money logic is plain tested code. 46 unit + 34 integration tests, 96% on a 26-case eval. |
| **Delivery quality** | Live bot, dashboard and jobs. `docker compose up` runs it locally. CI runs types, lint, tests and build on every push. |
| **Efficiency** | One Gemini call per write, about 3,400 tokens per message, median reply 6 s. Runs on free tiers. |

## What it does

- **Records** free text in English or Amharic, receipt photos, Ethiopian-calendar dates and foreign currency.
- **Checks itself.** Receipt lines are re-added, amounts compared with history, duplicates spotted. Doubtful entries wait in a review queue, and a correction becomes a per-shop rule.
- **Reconciles** a Telebirr or bank CSV against the ledger.
- **Plans and reminds.** 30-day cash forecast, payables aging, stock and reorder alerts, tax-deadline and custom reminders.
- **Reports** on the dashboard and in a Google Sheet (net, margin, charts) that syncs nightly.
- **Roles:** owner, manager (own branch only) and accountant (read-only).

## Architecture

```mermaid
flowchart TD
  O([Shop owner]) -->|text, photo, CSV| TG[Telegram]
  TG --> AG[Agent loop]
  AG <--> GM[Gemini]
  AG --> SV[Services]
  WEB[Dashboard] --> SV
  JOB[Scheduled jobs] --> SV
  SV --> DB[(Postgres ledger)]
  JOB --> GS[Google Sheets]
```

The model chooses a tool; everything that touches money is plain code. Tool schemas are zod, so the schema the model sees is the one that validates its arguments. The model never writes SQL, and roles live in the tool and route definitions, not the prompt.

## What happens to one message

```mermaid
flowchart TD
  A([Owner: sold 3 atlases, 1,350 cash]) --> B[Gemini picks a tool]
  B --> C{Verifier}
  C -->|confident| D[Post to ledger]
  C -->|doubtful, duplicate, large| E[Hold for review]
  D --> F([Logged, entry 156])
  E --> G([Held for review, item 11])
```

- **Replies come from code.** The bot cannot say "recorded" for something that was held, and a write costs one model call.
- **Append-only.** Integer santim, and a trigger refuses updates and deletes. An undo is a reversing entry, and retries are idempotent.
- **Verifier rules:** auto-post needs confidence of at least 0.75, with penalties for line items that don't add up, unusual amounts and duplicates.

## Delivery

```mermaid
flowchart TD
  CODE[Same handlers] --> NF[Netlify + Neon]
  CODE --> DK[Docker Compose]
  CODE --> CI[GitHub Actions]
```

Netlify runs the webhook as a background function (so the agent is not cut off at 10 seconds), the API as one function, and four scheduled functions. CI runs the type check, ESLint, both test suites and the web build on every push.

## Design decisions

- **Netlify + Neon over a container host.** Both are free and need no patching. The Docker image runs the same handlers anywhere else.
- **Append-only ledger enforced by the database**, so no bug or direct query can rewrite history.
- **Code writes the reply, not the model.** It costs one call per write and removes a whole class of "the bot said it saved it" errors.
- **Deterministic money logic.** The verifier, reconciliation, forecast and currency conversion are unit-tested functions. The model only picks tools.
- **The model is behind a function**, so tests script it and never need an API key.
- **Cut on purpose:** voice notes, per-owner Google accounts, bank-specific statement parsers.

## Run it

Requires Node 22. Copy `.env.example` to `.env`; startup validates every variable and reports all problems at once.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` | Bot from @BotFather; secret is 16+ chars |
| `GEMINI_API_KEY` | Google AI Studio key |
| `SESSION_SECRET` | 32+ chars, signs dashboard sessions |
| `TELEGRAM_MODE` | `polling` (local) or `webhook` (public URL) |
| `GOOGLE_*` | Optional, for the Sheets export (`npm run google-auth`) |
| `POSTGRES_*`, `DB_PORT`, `TEST_DATABASE_URL` | Local Docker Postgres and the test database |

```bash
docker compose up --build   # Postgres and app on http://localhost:8888
npm run seed                # demo history; then message the bot /start and /login
```

Without Docker: `npm install`, `npm run migrate`, `npm run poll`, `npm run web:dev`.
Netlify: `netlify.toml` is included; set the variables, deploy, then call `setWebhook` with `TELEGRAM_WEBHOOK_SECRET` as `secret_token`.

A bot can have a webhook or polling, not both. Polling removes any registered webhook, so do not run it locally while the hosted deployment is live.

## Tests

```bash
npm run lint                # ESLint (typescript-eslint)
npm test                    # 46 unit tests
npm run db:up               # Postgres in Docker, plus the test database
npm run test:integration    # 34 tests: real Postgres, scripted model, stubbed Telegram
npm run eval                # real Gemini on 26 labelled cases (uses free-tier quota)
```

The eval runs 21 messages (English, Amharic, Ethiopian dates, USD, refunds, oversized amounts) and 5 receipt images through the real agent. Latest: **25 of 26 (96%)** on amount, kind and outcome. The one miss is a deliberately blurry receipt, read correctly but posted instead of held. Category wording matched on 20 of 22 (free text, so it varies run to run; it was 22 of 22 on the previous run).

## Layout

```text
src/config      env validation (zod)       src/tools    one file per agent tool
src/core        errors, logger, clock      src/agent    model and tool loop
src/domain      pure logic, no I/O         src/bot      Telegram handler, commands
src/repos       SQL, per table group       src/http     API router, sessions
src/services    posting, review, reports   src/jobs     scheduled jobs
src/infra       Gemini, Telegram, Sheets, FX, Postgres
netlify/        thin wrappers around the same handlers
test/, demo-data/, db/, web/, scripts/, eval/
```

## Known limits

- Tax deadlines in `config/deadlines.json` are marked unverified. Hisab only reminds; it never computes tax.
- Exchange rates come from a free indicative API, not the National Bank of Ethiopia; the rate and source are stored on each entry.
- Statement parsing handles a simple CSV; real bank formats would need adapters.
- All Google Sheets are created in one authorized Google account.
- Dashboard login codes are six digits, single use, valid for ten minutes; five wrong guesses lock an address out for ten minutes. A code is not tied to one user, so a production version would ask for the Telegram id as well. The lockout keys on the client address: Netlify's header on the hosted site, the socket address under Docker (behind a reverse proxy that would be the proxy's address, so it needs mapping).
- Editing the amount of a held foreign-currency entry on approval does not recompute its exchange-rate record, and a statement upload is not wrapped in one transaction.
- Voice notes are not supported.
- Known tidy-ups, found in review and left alone because the code is correct: the santim conversion and the "ETB" default are repeated across a few files, role lists and 28/30-day windows are written in several places, and a few exports are unused.
