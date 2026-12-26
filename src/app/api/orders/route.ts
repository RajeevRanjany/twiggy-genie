import { placeOrderInput } from "@/domain/contracts/inputs";
import { listOrders, placeOrder } from "@/domain/order/order-service";
import { parseWith, readJson } from "@/lib/http";
import { getStore, serviceContext } from "@/lib/runtime";
import { authedRoute } from "@/lib/route";

export const GET = authedRoute({}, async ({ auth }) => ({ orders: await listOrders(getStore().repos, serviceContext(auth.userId)) }));

export const POST = authedRoute({}, async ({ request, auth }) => {
  const input = parseWith(placeOrderInput, await readJson(request));
  const placed = await placeOrder(getStore(), serviceContext(auth.userId), input);
  return Response.json(placed, { status: 201 });
});
