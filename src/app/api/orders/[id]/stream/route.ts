import { getOrder } from "@/domain/order/order-service";
import { getStore, serviceContext } from "@/lib/runtime";
import { authedRoute } from "@/lib/route";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const POLL_INTERVAL_MS = 1000;
const STREAM_LIFETIME_MS = 55_000;
const TERMINAL_STATUSES = new Set(["DELIVERED", "CANCELLED"]);

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

export const GET = authedRoute<{ id: string }>({}, async ({ request, params, auth }) => {
  const repos = getStore().repos;
  const first = await getOrder(repos, serviceContext(auth.userId), params.id);
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      controller.enqueue(encoder.encode("retry: 2000\n\n"));
      send("status", first);
      let lastStatus = first.status;
      const deadline = Date.now() + STREAM_LIFETIME_MS;
      while (!TERMINAL_STATUSES.has(lastStatus) && Date.now() < deadline && !request.signal.aborted) {
        await sleep(POLL_INTERVAL_MS, request.signal);
        if (request.signal.aborted) break;
        try {
          const order = await getOrder(repos, serviceContext(auth.userId), params.id);
          if (order.status !== lastStatus) {
            lastStatus = order.status;
            send("status", order);
          }
        } catch {
          send("error", { message: "Could not refresh the order status." });
          break;
        }
      }
      if (TERMINAL_STATUSES.has(lastStatus)) send("done", { status: lastStatus });
      controller.close();
    },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", connection: "keep-alive" } });
});
