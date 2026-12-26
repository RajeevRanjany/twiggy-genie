import { previewOrder } from "@/domain/order/order-service";
import { getStore, serviceContext } from "@/lib/runtime";
import { authedRoute } from "@/lib/route";

export const POST = authedRoute({}, async ({ auth }) => previewOrder(getStore(), serviceContext(auth.userId)));
