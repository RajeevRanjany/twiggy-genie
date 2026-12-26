import { findUsual } from "@/domain/order/usual";
import { getStore, serviceContext } from "@/lib/runtime";
import { authedRoute } from "@/lib/route";

export const GET = authedRoute({}, async ({ auth }) => ({ usual: await findUsual(getStore().repos, serviceContext(auth.userId)) }));
