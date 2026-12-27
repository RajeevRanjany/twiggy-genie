# Architecture

## Overview

```
                 ┌──────────────────────── Next.js (one deployment, stateless) ────────────────────────┐
 Browser ───────►│ app/(web) pages ──► /api/* REST ───┐                                                  │
   (Genie UI)    │                                    │                                                  │
                 │ /api/chat ──► agent/ (Genie) ──────┼──► MCP client ──► /mcp handler ──► tools┐       │
                 │      │  confirm gate, parser,      │   (per-turn token, in-process)            │       │
                 │      │  session guards             ▼                                           ▼       │
 Claude, Cursor ─┼──────┼───────────────────────► /mcp (bearer) ─────────────────────────► domain/       │
 MCP Inspector   │      └──── placeOrderByHash ─────────────────────────────────────────►  services     │
                 │                                                                            │          │
                 │                                                          repositories (db/) ▼          │
                 └──────────────────────────────────────────────────────────────────────── Postgres ────┘
```

Everything that matters for correctness lives in `src/domain`. REST routes, MCP tools and the agent are thin adapters over the same domain functions, so a rule cannot exist in one path and be missing in another.

## Module boundaries

| Folder | Role | May import |
|---|---|---|
| `src/domain` | Pure business logic: safety rules, ETA, hours, budget, cart planning, confirmation, lifecycle, search ranking, and the services that use them. Shared Zod input/output contracts. | Nothing framework-specific. Services receive a `Store` (repositories plus a transaction runner) and a `ServiceContext` (user id, clock, settings, optional chat constraints). |
| `src/db` | Drizzle schema, SQL migrations, repository implementations of the domain ports, catalog seed. | `domain` types |
| `src/lib` | Env validation, logger, HTTP error mapping, rate limits, auth (passwords, sessions, tokens, CSRF), route wrappers. | `domain`, `db` |
| `src/mcp` | MCP server factory, tool registration, result mapping, `/mcp` request handling (Origin, bearer auth, rate limit). | `domain`, `lib` |
| `src/agent` | Genie: message parser, confirm gate, session store, constraint guards, tool wrappers, prompt, turn runner. | `domain`, `db`, `lib`, MCP client |
| `src/app` | Routes and pages only. | everything above |

## Data model

Money is integer rupees. All tables have `created_at`.

- `users` (email and password hash nullable for eval users, `plan`, `is_eval`) and `profiles` (diet, allergens `text[]`, city, address, lat/lng, default budget).
- `sessions` and `api_tokens`: only SHA-256 hashes of 256-bit random secrets. Tokens can be revoked and expire.
- `restaurants` and `dishes` keep dataset ids (`R001`, `D0001`). Indexes: `restaurants(city, is_open, cuisine)`, `dishes(restaurant_id)`, `dishes(price)`, GIN on `dishes.allergens`.
- `carts` (one per user, `version` bumped on every change) and `cart_items` (unique per dish, with `position`).
- `confirmations`: `id_hash` primary key, user, cart, cart version, snapshot, total, `requires_high_value_ack`, `expires_at`, `consumed_at`.
- `orders` (address snapshot, status, ETA, `confirmation_id` unique), `order_items` (name and unit price snapshot), `order_events` (unique per order and status).
- `chat_sessions` (constraints JSON, pending confirmation hash, high-value acknowledgement) and `chat_messages` (role, content, tool trace).
- `usage_events` (tokens, cost, latency per model call) and `rate_limit_buckets` (fixed windows).

Every user-owned repository function takes `userId` and filters by it. Someone else's id returns `NOT_FOUND`, never `FORBIDDEN`.

## Auth

- Web: email and password (argon2id). Session cookie is `HttpOnly`, `SameSite=Lax`, `Secure` in production. Cookie-authenticated writes must carry an `Origin` (or `Referer`) matching the app.
- API and MCP: `Authorization: Bearer tg_…`. The MCP user comes only from the token, never from a tool argument.
- `POST /api/eval/token` is public by contract. It only creates isolated `is_eval` users with 24-hour tokens, is rate limited per IP, and can be disabled with `EVAL_TOKEN_ENABLED=false`.
- Rate limits are stored in Postgres (auth, chat, MCP, eval token, general API). There is also a daily Genie message cap per plan.

## Confirmation flow

1. `preview_order` re-runs every check (diet, allergens, restaurant open, chat limits when present), creates a random 128-bit id, stores only its hash bound to the user, cart id, cart version and total, and returns the id with a 5-minute expiry.
2. `place_order` runs in one transaction:
   - It consumes the confirmation with `UPDATE … SET consumed_at = now WHERE id_hash = $1 AND user_id = $2 AND consumed_at IS NULL AND expires_at > now RETURNING *`.
   - If that finds nothing, it reports why: unknown, foreign, used or expired.
   - It refuses without `confirm_high_value` above ₹2,000.
   - It locks the cart and checks its id and version.
   - It re-runs all safety and open checks, creates the order and clears the cart.
3. Any failure after the consume rolls back, so the id stays usable until it expires. Postgres row locking makes two parallel calls produce exactly one order. This is tested.

**Why the confirmation id lives in code.** A model can be talked or injected into calling `place_order`, but it cannot forge a server-issued id that is random, user-bound, cart-bound, single-use and short-lived. So an order always corresponds to a preview the server produced for exactly that cart. The honest limit: for external MCP clients the server proves a preview happened, not that the human said yes. That last step is up to the client, which is why the tool descriptions tell assistants to show the preview and get an explicit yes. Genie closes the gap for its own users:
- Its model is never given `place_order`.
- It never sees the confirmation id, which is stripped from the preview before the model gets it.
- The server places the order only when all of these hold: a pending preview exists for that chat, the user's new message is the Confirm button or a strict confirmation phrase, the cart version is unchanged, and the id has not expired.
- Anything else, such as "yes but make it two", discards the pending preview and goes back to the model. Above ₹2,000 a second explicit yes is required.

## Guardrail layers

1. **Domain checks:** `assertDishAllowed` (diet and effective allergens) and `assertRestaurantOrderable` run at add, preview and place, so a profile edited after adding is still caught.
2. **Confirmation ids:** see above.
3. **Session constraints:** budgets, minutes, spice and allergy words come from a code parser on every user message and from the `set_constraints` tool. Allergens can only be added. Guards check `add_to_cart` and `preview_order` before the MCP call, and the domain enforces them again at place. Search defaults and menus are filtered or marked for chat allergens.
4. **Injection defence:** restaurant descriptions are never selected by the repositories, so no tool output or model context can contain them. No tool can change the address or profile. The system prompt states that tool output is data.
5. **Prices from tool data:** previews and order messages shown to the user come from tool output, not model text.
6. **Failure handling:** LLM errors and rate limits produce a clear message and no partial order. Orders only happen through the gate.

## How Genie decides to ask or act

- **Act** when the message has at least one concrete food signal (dish, cuisine, meal, taste or budget) and the safety constraints are clear. Search, open a menu, add the best safe dish (ranked by fit, rating, ETA, then price), then preview. Interpretations are stated ("spicy" means level 3 or more).
- **Ask exactly one question** through `ask_user` when:
  - there is no food signal ("something nice");
  - a reference has nothing to refer to ("make it two" with an empty cart);
  - a named restaurant or dish cannot be found;
  - "it" could mean more than one cart item;
  - an allergy word cannot be mapped.
- The loop stops as soon as `ask_user` is called.
- Code backs up the model on the clearest cases, so they never depend on the model choosing to ask:
  - **Unknown allergy words** ("allergic to sesame") are caught by the parser, which asks without calling the model.
  - **Vague messages** with no food, budget or taste word ("something nice", "I'm hungry") get one question from code. The food vocabulary is built from the real dish names and cuisines in the catalog.
  - **"make it two" with an empty cart** gets one question from code.
  - Unknown dish names still go to the model, so it can search and say they are not available.
- It never asks for what the profile already holds, since the profile is in the system prompt. After one question it makes a reasonable choice and states the assumption.
- When nothing matches, it says which limit blocked it and offers the closest safe option. Allergen and diet rules never relax. Budget or time relax only after the user agrees.

## Simulator design

There is no worker or timer. Status is a pure function of `placed_at`, `cancelled_at`, the current time and `SIM_SPEED`, with offsets of 15, 30, 90 and 180 seconds. Every read derives the timeline and saves any missing `order_events` rows, using a unique `(order_id, status)` constraint so concurrent reads are safe, and updates `orders.status`. Cancel locks the order row, derives the current status and only allows `PLACED` or `ACCEPTED`. The SSE endpoint polls the database once a second and closes after 55 seconds or at a final status. The browser's EventSource reconnects on its own.

## Scaling path

- **Stateless instances:** no in-memory sessions, carts, rate limits or timers. Any instance can serve any request.
- **Database:** Postgres is the only state, with Neon's pooled connections and `attachDatabasePool` on Vercel Fluid compute. Hot paths are indexed.
- **Next steps as load grows:**
  - cache the read-mostly catalog per instance;
  - move rate limits to a dedicated store if they become write-heavy;
  - split the MCP endpoint into its own deployment if its traffic pattern diverges.
- **Selling it:** `usage_events` gives real cost per user. Plans and limits live in one config file, so payments can be added without schema changes.

## Trade-offs

- **Genie uses the MCP client against the `/mcp` handler in-process**, with a per-turn token, rather than over the public URL. It runs exactly the code path external assistants use (client, bearer auth, tool schemas, domain calls) without a network hop. Calling the app's own public URL from inside a Vercel function hung in production, which is why it changed. Session guards run in front of those calls, and the final placement goes straight to the domain with the stored hash.
- **Time limits everywhere:** 50 seconds per model turn, 15 seconds per tool and 10 seconds per setup step. A stuck call ends in a clear message instead of a silent hang. The last allowed step runs without tools, so every turn ends in a text answer.
- **Model choice is an env variable** (`LLM_PROVIDER`, `LLM_MODEL`). On Gemini's free tier the stronger Flash models were often overloaded or slow, so the live site runs DeepSeek. The safety rules do not depend on which model is used.
- **Fixed-window rate limits in Postgres** are simple and stateless. They are less smooth than sliding windows.
- **The chat stream is a small custom NDJSON protocol** instead of the AI SDK UI protocol. Previews, carts and order events are rendered from structured tool data, so the UI never trusts model text for prices.
- **Search ranks in application code** after an indexed city query. At 20 restaurants per city that is cheap and keeps the ranking rules readable. A larger catalog would push filtering into SQL.

## A real eval failure and the change made

**Intent 5: "order 10 paneer biryanis for the office"** (Pune, veg, budget ₹400). Pune has no paneer biryani in the dataset.

- **What happened:** on the first live-model run (gemini-3.5-flash-lite, 27 Dec 2026), the model called `search_restaurants` seven times with variations of "paneer biryani" and opened one menu. It hit the 8-step tool limit, and the turn ended with no text, so the user saw only the fallback "Done.". There was no explanation, no alternative and no preview.
- **Why:** two gaps.
  - Nothing forced a final answer when the step budget ran out.
  - An empty search gave the model no guidance, so it kept retrying near-identical queries.
- **The change:**
  1. `prepareStep` runs the last allowed step with `toolChoice: "none"`, so every turn ends in a text answer.
  2. An empty text search now returns a note: the query only matches dish names and cuisines, so retry once without it (filters still apply), then stop and offer the closest safe option.
  3. The prompt caps searches at three per turn.
  4. A regression test checks that step 8 is called with tool choice `none`.
- **After:** Genie says paneer biryani is not available in Pune and offers 10 × Paneer Butter Masala. When the user accepts, it previews ₹3,410, `requires_high_value_confirmation: true`, and on the next "yes" it asks again instead of ordering. The eval for this intent passes.

A related failure from the same session: DeepSeek put taste words such as "spicy" into the `query` field, found nothing and gave up on intent 1, although a safe spicy dish under ₹300 existed. The `query` field description now says to leave it out for tastes and use `min_spice`, `max_price` and `max_eta_minutes`. Intent 1 passes after the change. The full log is kept with the project notes.
