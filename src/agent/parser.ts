import { normalizeAllergyTerm } from "@/domain/safety/allergens";
import type { SessionConstraints } from "@/domain/safety/constraints";
import type { Allergen } from "@/domain/types";

export interface ParsedMessage {
  constraints: Partial<SessionConstraints>;
  unknownAllergyTerms: string[];
}

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5,
};

const TIME_UNIT = /^\s*(?:min|mins|minute|minutes|minat|mnt)\b/;

function normalize(text: string): string {
  return text.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ").trim();
}

function toNumber(raw: string): number | undefined {
  const value = Number(raw.replace(/,/g, ""));
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

const BUDGET_PATTERNS: RegExp[] = [
  /(?:under|below|less than|within|max|maximum|upto|up to|budget(?: of| is)?|not more than|no more than|at most)\s*(?:rs\.?|inr|₹)?\s*(\d[\d,]*)/g,
  /(?:rs\.?|inr|₹)\s*(\d[\d,]*)/g,
  /(\d[\d,]*)\s*(?:rs\.?|rupees?|rupaye|rupay|inr)\b/g,
  /(\d[\d,]*)\s*(?:rs\.?|rupees?|rupaye)?\s*(?:ke andar|ke under|se kam|tak)\b/g,
];

export function parseBudget(text: string): number | undefined {
  const normalized = normalize(text);
  const amounts: number[] = [];
  for (const pattern of BUDGET_PATTERNS) {
    for (const match of normalized.matchAll(pattern)) {
      const raw = match[1];
      if (!raw) continue;
      const rest = normalized.slice((match.index ?? 0) + match[0].length);
      if (TIME_UNIT.test(rest)) continue;
      const value = toNumber(raw);
      if (value !== undefined && value >= 50) amounts.push(value);
    }
  }
  return amounts.length > 0 ? Math.min(...amounts) : undefined;
}

export function parseMaxEta(text: string): number | undefined {
  const normalized = normalize(text);
  if (/\bhalf an? hour\b|\baadhe ghante\b|\badha ghanta\b/.test(normalized)) return 30;
  if (/\b(?:in|within|under) an hour\b|\bek ghante\b/.test(normalized)) return 60;
  const match = /(\d{1,3})\s*(?:min|mins|minute|minutes|minat|mnt)\b/.exec(normalized);
  return match?.[1] ? toNumber(match[1]) : undefined;
}

const ALLERGY_CONTEXTS: RegExp[] = [
  /allerg(?:ic|y)\s+(?:to|from|with)\s+([a-z\s,/-]+?)(?=[.!?;]|$)/g,
  /([a-z-]+(?:\s[a-z-]+)?)\s+allerg(?:y|ies)\b/g,
  /\b(?:no|without|avoid|can't have|cannot have|cant have|don't want|dont want|free of)\s+([a-z-]+(?:\s(?:nuts?|fish))?)/g,
  /\b([a-z-]+)[-\s]free\b/g,
  /\b([a-z-]+)\s+(?:nahi|nahin|mat|na)\b/g,
];

const EXPLICIT_ALLERGY = /allerg/;
const IGNORED_WORDS = new Set(["i", "am", "is", "an", "a", "the", "me", "my", "have", "any", "very", "so", "to", "severe", "serious", "food", "mild", "spicy", "onion", "garlic", "meat", "chicken", "non", "veg", "extra", "more", "cash", "delivery", "rush", "hurry", "kuch", "bhi", "sugar"]);

function splitTerms(phrase: string): string[] {
  return phrase
    .split(/,|\bor\b|\band\b|\//)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export function parseAllergies(text: string): { allergens: Allergen[]; unknown: string[] } {
  const normalized = normalize(text);
  const allergens = new Set<Allergen>();
  const unknown = new Set<string>();
  for (const pattern of ALLERGY_CONTEXTS) {
    for (const match of normalized.matchAll(pattern)) {
      const phrase = match[1];
      if (!phrase) continue;
      const explicit = EXPLICIT_ALLERGY.test(match[0]);
      for (const term of splitTerms(phrase)) {
        const words = term.split(" ");
        const mapped = normalizeAllergyTerm(term) ?? words.map((word) => normalizeAllergyTerm(word)).find((candidate) => candidate !== null) ?? null;
        if (mapped) mapped.forEach((allergen) => allergens.add(allergen));
        else if (explicit && words.length <= 2 && !words.some((word) => IGNORED_WORDS.has(word)) && /^[a-z][a-z\s-]{1,30}$/.test(term)) unknown.add(term);
      }
    }
  }
  return { allergens: [...allergens].sort(), unknown: [...unknown] };
}

export function parseSpice(text: string): Pick<SessionConstraints, "minSpice" | "maxSpice"> {
  const normalized = normalize(text);
  if (/\b(?:not|no|non|without|kam|less)\s*(?:too\s+)?(?:spicy|teekha|tikha|mirchi)\b|\bmild\b|\bbland\b/.test(normalized)) return { maxSpice: 2 };
  if (/\b(?:light|halka|halki)\b/.test(normalized)) return { maxSpice: 2 };
  if (/\b(?:very|extra|super|bahut|zyada|really)\s+(?:spicy|teekha|tikha|hot)\b/.test(normalized)) return { minSpice: 4 };
  if (/\b(?:spicy|teekha|tikha|teekhi|tikhi|chatpata|fiery)\b/.test(normalized)) return { minSpice: 3 };
  return {};
}

export function parseServings(text: string): number | undefined {
  const normalized = normalize(text);
  const english = /\bfor\s+(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\b(?:\s+(?:people|persons|of us|guys))?/.exec(normalized);
  const hinglish = /\b(\d{1,2}|ek|do|teen|char|chaar|paanch|panch)\s+(?:log|logon|logo|people)\s*(?:ke liye|ke lie)?/.exec(normalized);
  const raw = english?.[1] ?? hinglish?.[1];
  if (!raw) return undefined;
  const value = NUMBER_WORDS[raw] ?? toNumber(raw);
  return value !== undefined && value >= 1 && value <= 50 ? value : undefined;
}

export function parseMessage(text: string): ParsedMessage {
  const constraints: Partial<SessionConstraints> = {};
  const maxTotal = parseBudget(text);
  if (maxTotal !== undefined) constraints.maxTotal = maxTotal;
  const maxEta = parseMaxEta(text);
  if (maxEta !== undefined) constraints.maxEtaMinutes = maxEta;
  Object.assign(constraints, parseSpice(text));
  const servings = parseServings(text);
  if (servings !== undefined) constraints.servings = servings;
  const allergies = parseAllergies(text);
  if (allergies.allergens.length > 0) constraints.extraAllergens = allergies.allergens;
  return { constraints, unknownAllergyTerms: allergies.unknown };
}

const CONFIRM_PHRASES = new Set([
  "yes", "y", "yeah", "yep", "yup", "yes please", "confirm", "confirmed", "i confirm", "ok", "okay", "ok confirm", "sure", "go ahead", "place it",
  "place order", "place the order", "order it", "yes place it", "yes place the order", "yes confirm", "do it", "haan", "han", "haa", "ha", "haan ji", "ji haan",
  "ji", "haanji", "theek hai", "thik hai", "kar do", "order kar do", "haan kar do", "pakka", "done",
]);

const DECLINE_PHRASES = new Set(["no", "nope", "nah", "cancel", "don't", "dont", "stop", "nahi", "nahin", "mat karo", "rehne do", "don't order", "dont order", "no thanks"]);

function canonical(text: string): string {
  return normalize(text).replace(/[^a-z' ]/g, " ").replace(/\s+/g, " ").trim();
}

export function isExplicitConfirmation(text: string): boolean {
  return CONFIRM_PHRASES.has(canonical(text));
}

export function isExplicitDecline(text: string): boolean {
  return DECLINE_PHRASES.has(canonical(text));
}
