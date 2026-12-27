# Twiggy Genie

Order food by just asking. Tell Genie something like "something spicy under ₹300, no peanuts, I'm veg" and it finds a dish, checks it against your diet and allergies, shows you a preview, and orders only after you say yes.

Live: https://twiggy-geniee-hazel.vercel.app
MCP server: https://twiggy-geniee-hazel.vercel.app/mcp

## What's inside

- **Commerce API**: 120 restaurants and 3,000 dishes across 6 cities, with carts, orders and simulated delivery tracking.
- **MCP server**: 8 tools that Claude, Cursor or any MCP client can use with a bearer token.
- **Genie**: a chat app that uses the same MCP tools.

Allergy, diet, budget and order confirmation rules are checked in server code, not left to the AI.

Built with Next.js, TypeScript, Postgres (Neon) with Drizzle, the MCP TypeScript SDK and the Vercel AI SDK. The model is DeepSeek or Gemini, set by an env variable.

## Run it locally

You need Node 24, pnpm and a Postgres database.

```bash
pnpm install
cp .env.example .env.local
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Seeding is safe to run more than once.

## Environment variables

| Variable | Needed | Notes |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection string |
| `DATABASE_URL_UNPOOLED` | no | Direct connection for migrations |
| `LLM_PROVIDER` | no | `google` (default) or `deepseek` |
| `DEEPSEEK_API_KEY` | for DeepSeek | |
| `GOOGLE_GENERATIVE_AI_API_KEY` | for Gemini | |
| `LLM_MODEL` | no | Defaults to `deepseek-flash` or `gemini-3.5-flash-lite` |
| `APP_URL` | no | Public URL of the app |
| `ENFORCE_OPEN_HOURS` | no | `false` by default, see below |
| `SIM_SPEED` | no | Speeds up order tracking, default `1` |
| `EVAL_TOKEN_ENABLED` | no | `true` by default |

## Get a test token

```bash
curl -X POST "https://twiggy-geniee-hazel.vercel.app/api/eval/token" -H "content-type: application/json" -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

This creates a fresh user with that profile and returns a token that lasts 24 hours. Use it as the MCP bearer token. Signed-in users can also make their own tokens on the Connect page.

## Connect an MCP client

**MCP Inspector**

```bash
npx @modelcontextprotocol/inspector
```

Choose Streamable HTTP, enter the `/mcp` URL and add the header `Authorization: Bearer <token>`.

**Claude**: add a custom connector with the `/mcp` URL and put the token under Request headers.

**Cursor** (or any client that only runs local servers):

```json
{
  "mcpServers": {
    "twiggy": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://twiggy-geniee-hazel.vercel.app/mcp", "--header", "Authorization:${AUTH_HEADER}"],
      "env": { "AUTH_HEADER": "Bearer YOUR_TOKEN" }
    }
  }
}
```

Tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

## Tests

```bash
pnpm test:all
pnpm test:e2e
pnpm check:comments
```

The integration tests need `TEST_DATABASE_URL`, and the database name must end in `_test` because the tests wipe it. CI runs lint, typecheck, the comment check, all tests and the build.

## Evals

```bash
pnpm eval --base-url https://twiggy-geniee-hazel.vercel.app
```

This runs all 40 requests from `data/intents.json`. Each gets a fresh user, and the script scores the result from the cart, orders and tool calls, with no AI judge. Add `--only 1,5`, `--limit 25`, `--delay 2000` or `--resume` when you need them. Results are saved in `evals/results/`.

Latest run (live site, DeepSeek, 27 Dec 2026):

| | |
|---|---|
| Passed | 37 of 40 |
| Allergy, diet or budget violations | 0 |
| Orders placed without confirmation | 0 |
| Typical response time | 4.6 s (p95 7.2 s) |
| Average tool calls | 3.6 |

What failed:

- **#15**: Genie said there is no chicken biryani in Delhi but didn't preview an alternative.
- **#29**: DeepSeek leaked tool-call markup into its reply. That's fixed now but hasn't been re-run.
- **#20**: Genie correctly said no safe dessert exists under ₹150. The scorer still counts it as a failure because it checks every cuisine, not only desserts.

## Decisions

- **Opening hours**: closed restaurants (`is_open: false`) can never take orders. Opening times are only enforced when `ENFORCE_OPEN_HOURS=true`, so testing late at night still works.
- **Fees**: delivery fee and tax are 0.
- **ETA**: longest prep time plus travel at 22 km/h, with a 1.3 factor on the straight-line distance.
- **Orders above ₹2,000** need a second confirmation.
- **Restaurant descriptions** are never sent to the AI, because some contain prompt injections.

## Known limitations

- An external MCP client could call `place_order` without really asking the user. The server can only prove that a preview happened. Genie avoids this because its AI is never given `place_order`.
- Limits set in chat, like "under ₹300", apply in Genie only. Other MCP clients get the profile rules.
- Saying "I'm veg today" in chat doesn't change a non-veg profile. Only allergies can be added during a chat.