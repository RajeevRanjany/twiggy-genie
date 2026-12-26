import { cancelOrder } from "@/domain/order/order-service";
import { getStore, serviceContext } from "@/lib/runtime";
import { authedRoute } from "@/lib/route";

export const POST = authedRoute<{ id: string }>({}, async ({ params, auth }) => cancelOrder(getStore(), serviceContext(auth.userId), params.id));
