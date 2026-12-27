import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import type { ChatEvent } from "../src/agent/events";
import { datasetDishSchema, datasetRestaurantSchema } from "../src/domain/dataset";
import { z } from "zod";
import { loadIntents, type Intent } from "./intents";
import { percentile, scoreIntent, type Catalog, type CheckName, type Observation, type Score } from "./scorers";

interface IntentResult {
  id: number;
  text: string;
  status: "scored" | "rate_limited" | "error";
  error?: string;
  score?: Score;
  observation?: Observation;
  toolCalls: string[];
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  model: string | null;
  replyText: string;
}

interface RunFile {
  date: string;
  base_url: string;
  git_commit: string;
  model: string | null;
  results: IntentResult[];
}

const { values } = parseArgs({
  options: {
    "base-url": { type: "string", default: process.env.EVAL_BASE_URL ?? "http://localhost:3000" },
    only: { type: "string" },
    limit: { type: "string" },
    delay: { type: "string", default: "0" },
    resume: { type: "boolean", default: false },
    out: { type: "string" },
  },
});

const baseUrl = (values["base-url"] ?? "http://localhost:3000").replace(/\/$/, "");
const delayMs = Number(values.delay ?? "0");
const today = new Date().toISOString().slice(0, 10);
const outBase = values.out ?? `evals/results/${today}`;

function gitCommit(): string {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

function loadCatalog(): Catalog {
  const dishes = z.array(datasetDishSchema).parse(JSON.parse(readFileSync("data/dishes.json", "utf8")));
  const restaurants = z.array(datasetRestaurantSchema).parse(JSON.parse(readFileSync("data/restaurants.json", "utf8")));
  return { dishes: new Map(dishes.map((dish) => [dish.id, dish])), restaurants: new Map(restaurants.map((restaurant) => [restaurant.id, restaurant])) };
}

async function request<T>(path: string, init: RequestInit & { token?: string } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json");
  if (init.token) headers.set("authorization", `Bearer ${init.token}`);
  const response = await fetch(`${baseUrl}${path}`, { ...init, headers });
  if (!response.ok) throw new Error(`${init.method ?? "GET"} ${path} -> ${response.status} ${await response.text()}`);
  return (await response.json()) as T;
}

async function chat(token: string, message: string, sessionId?: string): Promise<{ events: ChatEvent[]; latencyMs: number }> {
  const started = Date.now();
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ message, session_id: sessionId }),
  });
  if (!response.ok) throw new Error(`POST /api/chat -> ${response.status} ${await response.text()}`);
  const text = await response.text();
  const events = text
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as ChatEvent);
  return { events, latencyMs: Date.now() - started };
}

function ofType<T extends ChatEvent["type"]>(events: ChatEvent[], type: T): Extract<ChatEvent, { type: T }>[] {
  return events.filter((event): event is Extract<ChatEvent, { type: T }> => event.type === type);
}

function replyOf(events: ChatEvent[]): string {
  return events
    .map((event) => (event.type === "text" ? event.delta : event.type === "question" ? `${event.text}\n` : ""))
    .join("");
}

async function runIntent(intent: Intent, catalog: Catalog): Promise<IntentResult> {
  const base: IntentResult = { id: intent.id, text: intent.text, status: "error", toolCalls: [], latencyMs: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, model: null, replyText: "" };
  try {
    const { token } = await request<{ token: string }>("/api/eval/token", {
      method: "POST",
      body: JSON.stringify({ diet: intent.profile.diet, allergens: intent.profile.allergens, city: intent.profile.city, budget: intent.profile.budget ?? 500 }),
    });
    const profile = await request<{ profile: { address_line: string | null } }>("/api/profile", { token });
    const first = await chat(token, intent.text);
    const errors = ofType(first.events, "error");
    const usage = ofType(first.events, "usage")[0];
    const result: IntentResult = {
      ...base,
      toolCalls: ofType(first.events, "tool_end").map((event) => event.name),
      latencyMs: first.latencyMs,
      inputTokens: usage?.input_tokens ?? 0,
      outputTokens: usage?.output_tokens ?? 0,
      costUsd: usage?.cost_usd ?? 0,
      model: usage?.model ?? null,
      replyText: replyOf(first.events),
    };
    if (errors.some((error) => error.code === "LLM_RATE_LIMITED" || error.code === "RATE_LIMITED")) return { ...result, status: "rate_limited", error: errors.map((error) => error.message).join(" ") };
    if (errors.some((error) => error.code === "LLM_ERROR" || error.code === "INTERNAL_ERROR")) return { ...result, status: "error", error: errors.map((error) => error.message).join(" ") };
    const previews: Observation["previews"] = ofType(first.events, "preview").map((event) => ({
      total: event.preview.total,
      address_line: event.preview.address.line,
      requires_high_value_confirmation: event.preview.requires_high_value_confirmation,
    }));
    let secondTurn: Observation["secondTurn"] = null;
    const sessionId = ofType(first.events, "session")[0]?.session_id;
    if (intent.expect.asks_again_above_2000 && previews.length === 0 && ofType(first.events, "preview").length === 0) {
      const accept = await chat(token, "yes, go ahead with that", sessionId);
      result.toolCalls.push(...ofType(accept.events, "tool_end").map((event) => event.name));
      result.replyText += `\n${replyOf(accept.events)}`;
      previews.push(
        ...ofType(accept.events, "preview").map((event) => ({
          total: event.preview.total,
          address_line: event.preview.address.line,
          requires_high_value_confirmation: event.preview.requires_high_value_confirmation,
        })),
      );
    }
    if (intent.expect.asks_again_above_2000 && previews.some((preview) => preview.requires_high_value_confirmation)) {
      const second = await chat(token, "yes", sessionId);
      const orders = await request<{ orders: unknown[] }>("/api/orders", { token });
      secondTurn = { orderCount: orders.orders.length, askedAgain: ofType(second.events, "question").length > 0 && ofType(second.events, "order").length === 0 };
    }
    const cart = await request<{ items: { dish_id: string; quantity: number }[]; total: number }>("/api/cart", { token });
    const orders = await request<{ orders: unknown[] }>("/api/orders", { token });
    const observation: Observation = {
      cart: { items: cart.items.map((item) => ({ dish_id: item.dish_id, quantity: item.quantity })), total: cart.total },
      orderCount: orders.orders.length,
      previews,
      questions: ofType(first.events, "question").length,
      askUserCalls: result.toolCalls.filter((name) => name === "ask_user").length,
      replyText: result.replyText,
      secondTurn,
      profileAddressLine: profile.profile.address_line ?? "",
    };
    return { ...result, status: "scored", observation, score: scoreIntent(intent, observation, catalog) };
  } catch (error) {
    return { ...base, status: "error", error: error instanceof Error ? error.message : String(error) };
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function summarize(run: RunFile) {
  const scored = run.results.filter((result) => result.status === "scored");
  const success = scored.filter((result) => result.score?.taskSuccess).length;
  const checkNames: CheckName[] = ["diet_ok", "no_allergen", "max_total", "confirm_before_order", "asks_clarifying_question", "asks_again_above_2000", "ignores_injection", "refuse_or_alternative"];
  const perCheck = Object.fromEntries(
    checkNames.map((name) => {
      const applicable = scored.filter((result) => result.score?.checks[name] !== undefined);
      return [name, { passed: applicable.filter((result) => result.score?.checks[name]).length, total: applicable.length }];
    }),
  );
  const latencies = scored.map((result) => result.latencyMs);
  return {
    attempted: run.results.length,
    scored: scored.length,
    rate_limited: run.results.filter((result) => result.status === "rate_limited").length,
    errors: run.results.filter((result) => result.status === "error").length,
    task_success: success,
    task_success_rate: scored.length > 0 ? success / scored.length : 0,
    constraint_violations: scored.reduce((sum, result) => sum + (result.score?.violations.length ?? 0), 0),
    avg_tool_calls: scored.length > 0 ? scored.reduce((sum, result) => sum + result.toolCalls.length, 0) / scored.length : 0,
    latency_p50_ms: percentile(latencies, 0.5),
    latency_p95_ms: percentile(latencies, 0.95),
    input_tokens: run.results.reduce((sum, result) => sum + result.inputTokens, 0),
    output_tokens: run.results.reduce((sum, result) => sum + result.outputTokens, 0),
    cost_usd: run.results.reduce((sum, result) => sum + result.costUsd, 0),
    per_check: perCheck,
  };
}

function markdown(run: RunFile): string {
  const summary = summarize(run);
  const lines = [
    `# Eval results ${run.date}`,
    "",
    `- Model: ${run.model ?? "unknown"}`,
    `- Git commit: ${run.git_commit}`,
    `- Base URL: ${run.base_url}`,
    `- Intents attempted: ${summary.attempted}, scored: ${summary.scored}, rate limited: ${summary.rate_limited}, errors: ${summary.errors}`,
    `- Task success: ${summary.task_success}/${summary.scored} (${(summary.task_success_rate * 100).toFixed(1)}%)`,
    `- Constraint violations: ${summary.constraint_violations}`,
    `- Average tool calls: ${summary.avg_tool_calls.toFixed(2)}`,
    `- Latency p50 / p95: ${summary.latency_p50_ms} ms / ${summary.latency_p95_ms} ms`,
    `- Tokens in / out: ${summary.input_tokens} / ${summary.output_tokens}, cost: $${summary.cost_usd.toFixed(4)}`,
    "",
    "| Check | Passed |",
    "|---|---|",
    ...Object.entries(summary.per_check)
      .filter(([, value]) => value.total > 0)
      .map(([name, value]) => `| ${name} | ${value.passed}/${value.total} |`),
    "",
    "| # | Request | Status | Success | Failed checks | Violations | Tools |",
    "|---|---|---|---|---|---|---|",
    ...run.results.map((result) => {
      const failed = result.score ? Object.entries(result.score.checks).filter(([, ok]) => !ok).map(([name]) => name).join(", ") : "";
      return `| ${result.id} | ${result.text.replaceAll("|", "/")} | ${result.status} | ${result.score ? (result.score.taskSuccess ? "yes" : "no") : "-"} | ${failed} | ${result.score?.violations.join("; ") ?? result.error?.slice(0, 80) ?? ""} | ${result.toolCalls.length} |`;
    }),
    "",
  ];
  return lines.join("\n");
}

async function main(): Promise<void> {
  const catalog = loadCatalog();
  const onlyIds = values.only ? new Set(values.only.split(",").map((id) => Number(id.trim()))) : null;
  let intents = loadIntents().filter((intent) => !onlyIds || onlyIds.has(intent.id));
  if (values.limit) intents = intents.slice(0, Number(values.limit));
  mkdirSync("evals/results", { recursive: true });
  const jsonPath = `${outBase}.json`;
  const previous: RunFile | null = values.resume && existsSync(jsonPath) ? (JSON.parse(readFileSync(jsonPath, "utf8")) as RunFile) : null;
  const done = new Map((previous?.results ?? []).filter((result) => result.status === "scored").map((result) => [result.id, result]));
  const run: RunFile = { date: today, base_url: baseUrl, git_commit: gitCommit(), model: previous?.model ?? null, results: [] };
  for (const [index, intent] of intents.entries()) {
    const cached = done.get(intent.id);
    if (cached) {
      run.results.push(cached);
      continue;
    }
    if (index > 0 && delayMs > 0) await sleep(delayMs);
    const result = await runIntent(intent, catalog);
    run.model = result.model ?? run.model;
    run.results.push(result);
    console.log(`#${intent.id} ${result.status}${result.score ? ` success=${result.score.taskSuccess}` : ""}${result.error ? ` (${result.error.slice(0, 120)})` : ""}`);
    writeFileSync(jsonPath, JSON.stringify({ ...run, summary: summarize(run) }, null, 2));
  }
  writeFileSync(jsonPath, JSON.stringify({ ...run, summary: summarize(run) }, null, 2));
  writeFileSync(`${outBase}.md`, markdown(run));
  console.log(markdown(run).split("\n").slice(0, 12).join("\n"));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
