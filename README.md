# Twiggy Genie

Order food by just asking, safely. Twiggy Genie is three things in one Next.js deployment:

1. **Twiggy Commerce API**: restaurants, menus, carts, orders and a simulated delivery lifecycle across 6 cities (120 restaurants, 3,000 dishes).
2. **Twiggy MCP server** at `/mcp`: eight tools any MCP client (Claude, Cursor, MCP Inspector) can use with a per-user bearer token.
3. **Genie**: a web chat agent that uses the same MCP tools, asks one clarifying question when needed, and only orders after the user confirms.

Diet, allergen, budget, open-restaurant and confirmation rules are enforced in server code, not in prompts.

- **Live URL:** https://twiggy-genied-f7zi.vercel.app (MCP endpoint: https://twiggy-genied-f7zi.vercel.app/mcp)
- **Status of this README:** sections marked *pending* will be filled in with real values after deployment and the first live eval run.

## What it does

- Search restaurants with filters (cuisine, veg, price, rating, ETA, spice) where every matching dish is already checked against the user's diet and allergies.
- Menus show `allowed` and `blocked_reasons` per dish.
- One-restaurant carts with `add` and `set` modes, quantity 1 to 50.
- `preview_order` returns a single-use confirmation id (128-bit, stored hashed, bound to the user, cart id, cart version and total, valid 5 minutes). `place_order` requires it, re-checks every rule in one transaction, and needs `confirm_high_value: true` above ₹2,000.
- Orders move through `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` based on elapsed time (no worker process), with cancellation in `PLACED` or `ACCEPTED`.
- Genie: streaming chat, a collapsible tool-call trace, live cart with quantity controls, preview card with Confirm and Cancel, live order timeline over SSE, "Your usual from …?" reorder filtered through current safety rules, and a Connect page for MCP tokens.

## Stack

TypeScript (strict), Next.js 16 App Router, Postgres with Drizzle ORM, Zod 4 schemas shared by REST, MCP and the agent, the official MCP TypeScript SDK v2 (`@modelcontextprotocol/server` and `@modelcontextprotocol/client`), Vercel AI SDK v7 with Google Gemini or DeepSeek (chosen by env), Vitest and Playwright. Deploys to Vercel and Neon.

## Setup

Requirements: Node 22 or newer, pnpm 10, Postgres 15 or newer.

```bash
pnpm install
cp .env.example .env.local
pnpm db:migrate
pnpm db:seed
pnpm dev
```

`pnpm db:seed` is idempotent (upsert by id) and can be run any number of times.

### Environment variables

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `DATABASE_URL` | yes | | Postgres connection string (Neon pooled URL in production) |
| `DATABASE_URL_UNPOOLED` | no | `DATABASE_URL` | Direct connection used by migrations and seed |
| `GOOGLE_GENERATIVE_AI_API_KEY` | with `google` | | Gemini API key |
| `DEEPSEEK_API_KEY` | with `deepseek` | | DeepSeek API key |
| `LLM_PROVIDER` | no | `google` | `google` or `deepseek` |
| `LLM_MODEL` | no | `gemini-3.5-flash-lite` (google), `deepseek-flash` (deepseek) | Model id |
| `LLM_FALLBACK_MODEL` | no | | Second model tried only when the first returns 503 or 429 before doing anything, e.g. `gemini-3.1-flash-lite` |
| `LLM_INPUT_USD_PER_MTOK`, `LLM_OUTPUT_USD_PER_MTOK` | no | `0` | Prices used for cost reporting; 0 means cost is not estimated |
| `APP_URL` | no | request origin | Public base URL, used for Origin checks and Genie's MCP connection |
| `EVAL_TOKEN_ENABLED` | no | `true` | Enables `POST /api/eval/token` |
| `ENFORCE_OPEN_HOURS` | no | `false` | Enforce `open_hours` in IST in addition to `is_open` |
| `SIM_SPEED` | no | `1` | Divides the order simulator offsets (15, 30, 90, 180 seconds) |
| `MCP_ALLOWED_ORIGINS` | no | | Extra browser origin hostnames allowed to call `/mcp` |
| `LOG_LEVEL` | no | `info` | `debug`, `info`, `warn` or `error` |
| `TEST_DATABASE_URL` | tests | | Database for integration tests; its name must end with `_test` because tests reset it |

## Get a test token

```bash
curl -X POST "$BASE_URL/api/eval/token" -H "content-type: application/json" -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

The response is `{"token":"tg_…","expires_at":"…"}`. The token belongs to a fresh, isolated user with that profile, lasts 24 hours, and works as the MCP bearer token and for the REST API. Signed-in users can create their own tokens on the Connect page.

## Connect an MCP client

Server URL: `$BASE_URL/mcp` (Streamable HTTP). Send `Authorization: Bearer <token>`.

- **MCP Inspector:** `npx @modelcontextprotocol/inspector`, choose Streamable HTTP, enter the URL, and add the `Authorization` header. CLI form:
  ```bash
  npx @modelcontextprotocol/inspector --cli "$BASE_URL/mcp" --transport http --header "Authorization: Bearer $TOKEN" --method tools/list
  ```
- **Claude custom connectors:** add the URL and put the bearer token under Request headers.
- **Cursor or any client that only supports local servers:** use the bridge:

```json
{
  "mcpServers": {
    "twiggy": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://YOUR_APP/mcp", "--header", "Authorization:${AUTH_HEADER}"],
      "env": { "AUTH_HEADER": "Bearer YOUR_TOKEN" }
    }
  }
}
```

Tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`. Each has Zod input and output schemas and returns `structuredContent` plus a short text summary. Domain errors come back as tool errors with a code and a suggested next step.

## Tests

```bash
pnpm test              # unit tests
pnpm test:integration  # integration tests on a real Postgres (TEST_DATABASE_URL)
pnpm test:all          # both
pnpm test:e2e          # Playwright: sign up, cart, review, confirm, live tracking
pnpm check:comments    # fails on any comment in tracked files
pnpm lint && pnpm typecheck && pnpm build
```

CI (`.github/workflows/ci.yml`) runs lint, typecheck, `check:comments`, unit and integration tests against Postgres 18, migrate and seed twice, build, and the Playwright flow.

The Genie integration tests use a scripted model (`MockLanguageModelV4`) to check the confirm gate, session guards, high-value double confirmation and failure handling without network access. The Playwright test that chats with the live model runs only when `GOOGLE_GENERATIVE_AI_API_KEY` is set.

## Evals

```bash
pnpm eval --base-url "$BASE_URL"            # all 40 intents in data/intents.json
pnpm eval --only 1,5,6 --delay 4000         # selected intents, 4 s apart for free-tier limits
pnpm eval --limit 25 --resume               # resume today's run, skipping scored intents
```

For each intent the script creates a fresh user through `/api/eval/token`, sends the text to Genie, and stops at the first preview, question or refusal. Intent 5 is the one multi-turn case: if Genie first offers a substitute, the script answers "yes, go ahead with that" once, and when the resulting preview is above ₹2,000 it sends one "yes" and checks that Genie asks again instead of ordering. It scores from the cart, orders and the tool trace, not with an LLM judge. Rate-limit errors are counted separately and never as passes. Results go to `evals/results/<date>.json` and `.md`.

**Results:** *pending*. No live eval has been run yet because the LLM key is not configured. Numbers will be copied here from `evals/results/` after the first real run.

## Known limitations

- Not deployed yet; live URL and eval results are pending.
- For external MCP clients the server proves that a preview happened, not that the human said yes. Genie closes that gap by never giving its model `place_order`.
- Session constraints (budget, time, spice, extra allergens) apply to Genie chats. External MCP clients get the profile rules only.
- The chat parser maps common English and Hinglish words. Unmapped allergy words trigger a clarifying question rather than a guess.
- Dietary statements in chat ("I'm vegetarian today") do not override a less strict profile diet; only allergens can be added per chat.
- Delivery fee and tax are 0.

## Decisions

- **Opening hours:** `is_open: false` always blocks ordering. `open_hours` (IST, including windows that cross midnight) is enforced only when `ENFORCE_OPEN_HOURS=true`, so graders testing late at night are not blocked. Default `false`.
- **Fees:** delivery fee and tax are config values, default 0.
- **Travel speed:** ETA = longest prep time of the items + `ceil(haversine × 1.3 / 22 km/h × 60)` minutes. Eval users are placed at their city's restaurant centroid.
- **Above ₹2,000:** `preview_order` returns `requires_high_value_confirmation: true` and `place_order` fails without `confirm_high_value: true`. Genie asks for a second explicit yes.
- **Restaurant descriptions** are never returned by any tool or put in model context, because some contain prompt injections.
- **Stateless:** carts, confirmations, rate limits, chat state and the order simulator all live in Postgres, so any instance can serve any request.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the design.
