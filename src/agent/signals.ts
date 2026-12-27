import type { Dish, Restaurant } from "@/domain/catalog";

const GENERIC_FOOD_WORDS = [
  "food", "meal", "eat", "breakfast", "brunch", "lunch", "dinner", "snack", "snacks", "dessert", "desserts", "sweet", "sweets", "drink", "drinks", "beverage",
  "spicy", "teekha", "tikha", "mild", "light", "halka", "tangy", "crispy", "cheesy", "healthy", "creamy", "fried", "grilled", "veg", "vegetarian", "nonveg",
  "non-veg", "jain", "eggetarian", "egg", "chicken", "mutton", "fish", "prawn", "paneer", "rice", "bread", "curry", "soup", "salad", "pizza", "burger",
  "noodles", "chinese", "biryani", "dosa", "thali", "khana", "nashta",
];

const OPERATIONAL_WORDS = ["order", "orders", "track", "status", "cancel", "cart", "usual", "again", "repeat", "previous", "last", "preview", "confirm", "deliver", "where"];

const DANGLING_REFERENCE = /^(?:please\s+)?(?:make\s+(?:it|that|them)|change\s+(?:it|that)|swap\s+(?:it|that)|remove\s+(?:it|that)|double\s+(?:it|that)|add\s+(?:one\s+)?more|one\s+more|another\s+one|same\s+again|isko|ise|usko)\b/;

const VAGUE_REQUEST = /\b(?:something|anything|whatever|surprise|hungry|bhook|nice|good|tasty|accha|achha|kuch\s+bhi|kuch\s+accha|recommend|suggest)\b/;

const STOP_TOKENS = new Set(["the", "and", "with", "special", "regular", "large", "small", "combo", "house", "style", "plate", "full", "half"]);

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z\s-]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length > 2);
}

export function buildFoodVocabulary(dishes: readonly Pick<Dish, "name">[], restaurants: readonly Pick<Restaurant, "cuisine">[]): Set<string> {
  const vocabulary = new Set(GENERIC_FOOD_WORDS);
  for (const dish of dishes) for (const token of tokens(dish.name)) if (!STOP_TOKENS.has(token)) vocabulary.add(token);
  for (const restaurant of restaurants) for (const token of tokens(restaurant.cuisine)) vocabulary.add(token);
  return vocabulary;
}

export interface SignalInput {
  message: string;
  hasBudgetOrTasteConstraint: boolean;
  cartIsEmpty: boolean;
}

export type ClarificationNeed = "no_food_signal" | "dangling_reference" | null;

export function clarificationNeed(input: SignalInput, vocabulary: ReadonlySet<string>): ClarificationNeed {
  const normalized = input.message.toLowerCase().trim();
  if (DANGLING_REFERENCE.test(normalized)) return input.cartIsEmpty ? "dangling_reference" : null;
  if (input.hasBudgetOrTasteConstraint) return null;
  if (!VAGUE_REQUEST.test(normalized)) return null;
  const words = tokens(normalized);
  if (words.some((word) => OPERATIONAL_WORDS.includes(word))) return null;
  if (words.some((word) => vocabulary.has(word) || vocabulary.has(word.replace(/s$/, "")))) return null;
  return "no_food_signal";
}

export const CLARIFYING_QUESTIONS: Record<Exclude<ClarificationNeed, null>, string> = {
  no_food_signal: "Happy to help! What are you in the mood for: a cuisine (like South Indian or Chinese), a particular dish, or a budget?",
  dangling_reference: "Your cart is empty, so there's nothing to change yet. What would you like to order?",
};
