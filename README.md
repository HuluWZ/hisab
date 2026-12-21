# Hisab

An AI bookkeeper for Ethiopian shops that lives in Telegram. The owner types or photographs what happened ("sold 3 textbooks, 1,800 cash", a receipt, a Telebirr statement) and Hisab keeps the books: it records entries, checks its own work, reminds about deadlines, forecasts cash and answers questions. A web dashboard and a Google Sheet show the same data.

The demo shop is an illustrative bookshop with made-up data. No real business is involved.

**Live demo:** <https://hisab-bookkeeper.netlify.app> (sign in with a one-time code from the bot's `/login`)

## What it does

| | |
| --- | --- |
| **Records** | Free text in English or Amharic, receipt photos, Ethiopian-calendar dates, foreign currency with the rate stored on the entry |
| **Checks itself** | Re-adds receipt line items, compares with history, spots duplicates. Anything doubtful goes to a review queue instead of the books |
| **Learns** | A correction becomes a per-shop rule that runs before the model next time |
| **Reconciles** | Matches a Telebirr or bank CSV against the ledger: matched, missing receipt, duplicate, amount mismatch, unknown |
| **Plans** | 30-day cash forecast, payables aging, days of stock left, reorder alerts |
| **Reminds** | Tax-deadline and custom reminders on the Ethiopian calendar, weekly summary, cash-shortfall warnings |
| **Reports** | Dashboard, and a Google Sheet with a Summary tab (net, margin, two charts) that syncs nightly |
| **Roles** | Owner, manager (own branch only), accountant (read-only), enforced in code |

## How it works

```text
Telegram ──> bot ──> agent loop ──> Gemini (function calling)
                        │                  │
                        │           11 tools, one file each
                        ▼
                   services ──> repos ──> Postgres (append-only ledger)

Dashboard (React) ──> /api router ──> the same services <── scheduled jobs
```

- **The model decides, code does.** Gemini picks a tool; everything that touches money is plain code. Tools are zod schemas, converted to Gemini function declarations, so the schema the model sees is the schema that validates its arguments.
- **Replies about the books come from code.** After a write, the tool's own text is sent to the user, not the model's retelling, so the bot cannot claim "recorded" for something that was held.
- **Append-only ledger.** Integer santim only. A database trigger refuses updates and deletes; an undo is a reversing entry. Webhook retries and repeated tool calls are idempotent.
- **The model never writes SQL.** `query_ledger` maps a fixed set of query names to parameterized statements.
- **Roles live in the tool and route definitions**, not in the prompt.
- **APIs:** Gemini (free tier), Telegram Bot API, Google Sheets API, open.er-api.com for exchange rates.

## Setup

Requires Node 22. Copy `.env.example` to `.env` and fill it in. Startup validates every variable and prints all problems at once.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string (Neon pooled URL in production) |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` | Bot from @BotFather; secret is 16+ chars |
| `GEMINI_API_KEY` | Google AI Studio key |
| `SESSION_SECRET` | 32+ chars, signs dashboard sessions |
| `GEMINI_MODEL`, `GEMINI_FALLBACK_MODEL`, `GEMINI_DAILY_BUDGET` | Model choice and a per-model daily call cap under the free tier |
| `PORT`, `TELEGRAM_MODE` | Docker server port; `polling` (local) or `webhook` (public URL) |
| `GOOGLE_*` | Optional, for the Sheets export (`npm run google-auth`) |
| `POSTGRES_*`, `DB_PORT`, `TEST_DATABASE_URL` | Local Docker Postgres and the integration-test database |

### Run with Docker

```bash
docker compose up --build
```

Starts Postgres and the app: bot (long polling), API, dashboard on <http://localhost:8888> and the scheduler. Message the bot `/start`, then `/login` for a dashboard code, and `npm run seed` for demo history.

A bot can have a webhook or polling, not both. Polling mode removes any registered webhook, so use `TELEGRAM_MODE=webhook` if the hosted deployment is live.

### Run without Docker

```bash
npm install
npm run migrate     # apply db/schema.sql to DATABASE_URL
npm run poll        # bot, long polling
npm run web:dev     # dashboard on :5173, proxies /api to PORT
```

### Deploy to Netlify + Neon

`netlify.toml` is included. The Telegram webhook is a background function (so the agent is not cut off at 10 seconds), the API is one function, and four scheduled functions run the jobs. Set the variables above in the Netlify site, deploy, then register the webhook with `setWebhook` using `TELEGRAM_WEBHOOK_SECRET` as `secret_token`.

## Tests

```bash
npm test                    # 41 unit tests, no services needed
npm run db:up               # Postgres in Docker (also creates <POSTGRES_DB>_test)
npm run test:integration    # 28 tests: real Postgres, scripted model, stubbed Telegram
npm run eval                # real Gemini on 26 labelled cases (uses free-tier quota)
```

- **Unit:** money, Ethiopian calendar, reconciliation, forecast, verifier, CSV parser, sheet formulas, env validation, errors, tool schemas and role policy.
- **Integration:** the append-only trigger, idempotency, duplicate and large-entry holds, learned rules, branch scoping, every API role rule, login codes, and the full bot flow.
- **Eval:** 21 messages (English, Amharic, Ethiopian dates, USD, refunds, vague and oversized amounts) and 5 receipt images, run through the real agent in a throwaway shop.

| Latest eval (final code) | Result |
| --- | --- |
| Extraction, hold and clarify behaviour | 25 / 26 (96%) |
| Category | 22 / 22 |

The one miss is a deliberately blurry receipt: the model read it correctly and posted it instead of holding it. That is a confidence-calibration miss, not a wrong amount.

## Layout

```text
src/config      env validation (zod)
src/core        errors, logger, clock, hashing
src/domain      pure logic, no I/O
src/repos       SQL, one module per table group
src/services    ledger posting, review, reports
src/infra       Gemini, Telegram, Sheets, FX, Postgres
src/tools       one file per agent tool, plus the registry
src/agent       model and tool loop
src/bot         Telegram handler and commands
src/http        API router and sessions
src/jobs        scheduled jobs
src/server      Docker entry point
netlify/        thin wrappers around the same handlers
test/           integration tests
demo-data/      labelled messages, receipts, a sample statement CSV
```

## Design decisions

- **Netlify + Neon over a container host.** Both are free, nothing needs patching, and scheduled jobs and the webhook run on the platform. The Docker image runs the same handlers anywhere else.
- **Append-only ledger enforced by the database**, not by application code, so no bug or direct query can rewrite history. Reversals keep the audit trail.
- **A background function for the webhook.** Telegram gets an immediate answer, and the agent is not limited by the 10-second function cap.
- **One `pg` driver everywhere.** The same code talks to Neon, Docker Postgres and the test database.
- **Ports and adapters for the model.** The agent takes an `Llm` function, so tests script the model and never need a key.
- **Money logic is deterministic.** Reconciliation matching, the verifier, forecasts and currency conversion are plain functions with unit tests; the model only chooses tools and phrases questions.
- **Cut on purpose:** voice notes, per-owner Google accounts, bank-specific statement parsers.

## Efficiency

- A message that records something costs **one Gemini call**: the tool result is the reply. Questions and summaries cost two.
- Across 127 handled messages during development: about 3,400 tokens per message and 1.35 tool calls on average. Median reply time was 6 seconds; the 90th percentile was 30 seconds, which comes from free-tier rate limiting and the fallback model.
- A per-model daily call budget (`GEMINI_DAILY_BUDGET`) keeps the app under the free-tier cap and switches to the fallback model before Google would refuse.
- The model sees a handful of rows at most; totals and matching are computed in SQL and code, not by the model.

## Known limits

- Tax deadlines in `config/deadlines.json` are marked unverified until checked against Ministry of Revenues guidance. Hisab only reminds; it never computes tax.
- Exchange rates come from a free indicative API, not the National Bank of Ethiopia. The rate and its source are stored on each converted entry and can be overridden.
- Statement parsing handles a simple CSV (date, amount, description); real bank formats would need adapters.
- All Google Sheets are created in one authorized Google account. A multi-shop product would let each owner connect their own.
- Dashboard login codes are six digits, single use and valid for ten minutes. Five wrong guesses lock an address out for ten minutes. Netlify gives the client address, so behind another proxy the limiter would need that header mapped.
- Voice notes are not supported.
