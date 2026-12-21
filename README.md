# Hisab

An AI bookkeeper for Ethiopian shops that lives in Telegram. The owner texts what happened ("sold 3 textbooks, 1,800 cash"), sends a receipt photo or uploads a Telebirr statement, and Hisab keeps the books. A web dashboard and a Google Sheet show the same data.

The demo shop is an illustrative bookshop with made-up data. No real business is involved.

- **Telegram bot:** [@HisabBookkeeperBot](https://t.me/HisabBookkeeperBot)
- **Dashboard:** <https://hisab-bookkeeper.netlify.app> (sign in with a one-time code from the bot's `/login`)

## At a glance

| | Evidence |
| --- | --- |
| **Technical execution** | Gemini function-calling agent over 11 tools. The ledger is append-only, enforced by a database trigger. Money logic (verifier, reconciliation, forecast, FX) is plain, unit-tested code. 41 unit and 28 integration tests, and a 26-case eval at 96%. |
| **Delivery quality** | Live bot, dashboard and scheduled jobs. One command runs it locally (`docker compose up`). CI on every push. Env is validated at startup. Roles are enforced in code, and login has a lockout. |
| **Efficiency** | One Gemini call per recorded message, about 3,400 tokens each, median reply 6 s. A per-model daily budget stays under the free tier and falls back to a second model. Everything runs on free tiers. |

## What it does

- **Records** free text in English or Amharic, receipt photos, Ethiopian-calendar dates and foreign currency.
- **Checks itself.** Receipt lines are re-added, amounts compared with history, duplicates spotted. Doubtful entries wait in a review queue, and a correction becomes a per-shop rule.
- **Reconciles** a Telebirr or bank CSV: matched, missing receipt, duplicate, amount mismatch or unknown.
- **Plans and reminds.** 30-day cash forecast, payables aging, stock and reorder alerts, tax-deadline and custom reminders.
- **Reports** on the dashboard and in a Google Sheet (net, margin, charts) that syncs nightly.
- **Roles:** owner, manager (own branch only) and accountant (read-only).

## Architecture

```mermaid
flowchart LR
  O[Shop owner] -->|text, photo, CSV| TG[Telegram]
  TG -->|webhook| BOT[Bot handler]
  BOT --> AG[Agent loop]
  AG <-->|function calling| GM[Gemini]
  AG --> TL[11 tools]
  TL --> SV[Services]
  DASH[React dashboard] --> API[API router] --> SV
  JOB[Scheduled jobs] --> SV
  SV --> DB[(Postgres, append-only ledger)]
  JOB -->|nightly sync| GS[Google Sheets]
  JOB -->|reminders and alerts| TG
```

The model chooses a tool; everything that touches money is plain code. Tool schemas are zod, so the schema the model sees is the one that validates its arguments. The model never writes SQL, and roles live in the tool and route definitions, not the prompt.

## What happens to one message

```mermaid
sequenceDiagram
  participant O as Owner
  participant B as Bot
  participant G as Gemini
  participant V as Verifier
  participant L as Ledger
  O->>B: "sold 3 atlases 1,350 cash"
  B->>G: message and tool schemas
  G-->>B: log_transaction(args, confidence)
  B->>V: score the entry
  alt confident, not a duplicate
    V->>L: post entry
    L-->>B: Logged, entry 156
  else doubtful, duplicate or large
    V->>L: hold in the review queue
    L-->>B: Held for review, item 11
  end
  B-->>O: reply written by code, no second model call
```

- **Replies come from code.** The bot cannot say "recorded" for something that was held, and a write costs one model call.
- **Append-only.** Integer santim, and a trigger refuses updates and deletes. An undo is a reversing entry, and retries are idempotent.
- **Verifier rules:** auto-post needs confidence of at least 0.75, with penalties for line items that don't add up, unusual amounts and duplicates.

## Delivery

```mermaid
flowchart LR
  CORE["Same handlers: handleUpdate, handleApi, jobs"]
  NF["Netlify functions and Neon Postgres"] --> CORE
  DK["docker compose: Postgres and app"] --> CORE
  CI["GitHub Actions: types, unit, integration, web build"] --> CORE
```

Netlify runs the webhook as a background function (so the agent is not cut off at 10 seconds), the API as one function, and four scheduled functions. The same code runs in Docker or locally.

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
npm test                    # 41 unit tests
npm run db:up               # Postgres in Docker, plus the test database
npm run test:integration    # 28 tests: real Postgres, scripted model, stubbed Telegram
npm run eval                # real Gemini on 26 labelled cases (uses free-tier quota)
```

The eval runs 21 messages (English, Amharic, Ethiopian dates, USD, refunds, oversized amounts) and 5 receipt images through the real agent. Latest: **25 of 26 (96%)**, categories 22 of 22. The one miss is a deliberately blurry receipt, read correctly but posted instead of held.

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
- Dashboard login codes are six digits, single use, valid for ten minutes; five wrong guesses lock an address out for ten minutes.
- Voice notes are not supported.
