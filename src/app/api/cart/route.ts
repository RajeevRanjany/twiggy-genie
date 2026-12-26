import { addToCart, clearCart, viewCart } from "@/domain/cart/cart-service";
import { addToCartInput } from "@/domain/contracts/inputs";
import { parseWith, readJson } from "@/lib/http";
import { getStore, serviceContext } from "@/lib/runtime";
import { authedRoute } from "@/lib/route";

export const GET = authedRoute({}, async ({ auth }) => viewCart(getStore().repos, serviceContext(auth.userId)));

export const POST = authedRoute({}, async ({ request, auth }) => {
  const input = parseWith(addToCartInput, await readJson(request));
  return addToCart(getStore(), serviceContext(auth.userId), input);
});

export const DELETE = authedRoute({}, async ({ auth }) => clearCart(getStore(), serviceContext(auth.userId)));
