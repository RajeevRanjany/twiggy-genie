import { restSearchInput } from "@/domain/contracts/inputs";
import { searchRestaurants } from "@/domain/search/search-service";
import { parseWith, searchParamsObject } from "@/lib/http";
import { getStore, serviceContext } from "@/lib/runtime";
import { authedRoute } from "@/lib/route";

const NUMERIC_PARAMS = ["max_price", "min_rating", "max_eta_minutes", "max_eta", "min_spice", "max_spice", "limit", "page"];
const BOOLEAN_PARAMS = ["veg"];

export const GET = authedRoute({}, async ({ request, auth }) => {
  const raw = searchParamsObject(new URL(request.url).searchParams, NUMERIC_PARAMS, BOOLEAN_PARAMS);
  const { q, max_eta, ...rest } = raw;
  const input = parseWith(restSearchInput, { ...rest, query: rest.query ?? q, max_eta_minutes: rest.max_eta_minutes ?? max_eta });
  return searchRestaurants(getStore().repos, serviceContext(auth.userId), input);
});
