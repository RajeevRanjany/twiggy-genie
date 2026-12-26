import { getMenuInput } from "@/domain/contracts/inputs";
import { getMenu } from "@/domain/search/search-service";
import { parseWith } from "@/lib/http";
import { getStore, serviceContext } from "@/lib/runtime";
import { authedRoute } from "@/lib/route";

export const GET = authedRoute<{ id: string }>({}, async ({ params, auth }) => {
  const input = parseWith(getMenuInput, { restaurant_id: params.id });
  return getMenu(getStore().repos, serviceContext(auth.userId), input.restaurant_id);
});
