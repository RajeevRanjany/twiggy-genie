import { getOrder } from "@/domain/order/order-service";
import { getStore, serviceContext } from "@/lib/runtime";
import { authedRoute } from "@/lib/route";

export const GET = authedRoute<{ id: string }>({}, async ({ params, auth }) => getOrder(getStore().repos, serviceContext(auth.userId), params.id));
