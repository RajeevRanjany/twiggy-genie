import type { Dish, Restaurant, UserProfile } from "../catalog";
import { SEARCH_LIMITS, type RestSearchInput, type SearchRestaurantsInput } from "../contracts/inputs";
import type { MenuView, RestaurantSummary, SearchResult } from "../contracts/outputs";
import { DomainError } from "../errors";
import { etaMinutes } from "../eta/eta";
import { isRestaurantOrderable } from "../hours/open-hours";
import type { Repositories, ServiceContext } from "../ports";
import { checkedAgainst, requireProfile } from "../profile";
import { EMPTY_CONSTRAINTS } from "../safety/constraints";
import { describeBlockReason, evaluateDish } from "../safety/dish-safety";
import { compareOptions, dishMatchesFilters, normalizeText, queryTokens, textMatches } from "./ranking";

type SearchFilters = SearchRestaurantsInput & Partial<Pick<RestSearchInput, "city" | "page">>;

interface ScoredRestaurant {
  restaurant: Restaurant;
  orderable: boolean;
  dishes: { dish: Dish; eta: number }[];
}

function restaurantNameMatches(restaurant: Restaurant, query: string | undefined): boolean {
  return query !== undefined && normalizeText(restaurant.name) === normalizeText(query);
}

function cuisineMatches(restaurant: Restaurant, query: string | undefined): boolean {
  const tokens = queryTokens(query);
  return tokens.length > 0 && textMatches(restaurant.cuisine, tokens);
}

function sameText(a: string, b: string): boolean {
  return normalizeText(a) === normalizeText(b);
}

function matchingDishesFor(restaurant: Restaurant, dishes: Dish[], profile: UserProfile, filters: SearchFilters, context: ServiceContext) {
  const constraints = context.constraints ?? EMPTY_CONSTRAINTS;
  const wholeRestaurantMatches = restaurantNameMatches(restaurant, filters.query) || cuisineMatches(restaurant, filters.query);
  const maxPrice = [filters.max_price, constraints.maxTotal].filter((value): value is number => value !== undefined);
  return dishes
    .filter((dish) => evaluateDish(profile, constraints, dish).allowed)
    .filter((dish) => !filters.veg || dish.vegType === "veg")
    .filter((dish) =>
      dishMatchesFilters(dish, {
        maxPrice: maxPrice.length > 0 ? Math.min(...maxPrice) : undefined,
        minSpice: filters.min_spice ?? constraints.minSpice,
        maxSpice: filters.max_spice ?? constraints.maxSpice,
        query: wholeRestaurantMatches ? undefined : filters.query,
      }),
    )
    .map((dish) => ({ dish, eta: etaMinutes(restaurant, profile, [dish.prepMinutes]) }))
    .filter(({ eta }) => {
      const maxEta = filters.max_eta_minutes ?? constraints.maxEtaMinutes;
      return maxEta === undefined || eta <= maxEta;
    })
    .sort((a, b) => compareOptions({ constraintFit: 0, rating: a.dish.rating, etaMinutes: a.eta, price: a.dish.price }, { constraintFit: 0, rating: b.dish.rating, etaMinutes: b.eta, price: b.dish.price }));
}

export async function searchRestaurants(repos: Repositories, context: ServiceContext, filters: SearchFilters): Promise<SearchResult> {
  const profile = await requireProfile(repos.profiles, context.userId);
  const restaurants = (await repos.catalog.listRestaurants({ city: filters.city ?? profile.city, minRating: filters.min_rating })).filter(
    (restaurant) => filters.cuisine === undefined || sameText(restaurant.cuisine, filters.cuisine),
  );
  const dishes = await repos.catalog.listDishesForRestaurants(restaurants.map((restaurant) => restaurant.id));
  const dishesByRestaurant = Map.groupBy(dishes, (dish) => dish.restaurantId);
  const scored: ScoredRestaurant[] = restaurants
    .map((restaurant) => ({
      restaurant,
      orderable: isRestaurantOrderable(restaurant, { now: context.now, enforceOpenHours: context.settings.enforceOpenHours }),
      dishes: matchingDishesFor(restaurant, dishesByRestaurant.get(restaurant.id) ?? [], profile, filters, context),
    }))
    .filter((entry) => entry.dishes.length > 0)
    .sort(
      (a, b) =>
        Number(b.orderable) - Number(a.orderable) ||
        compareOptions(
          { constraintFit: a.dishes.length, rating: a.restaurant.rating, etaMinutes: a.dishes[0]?.eta ?? 0, price: a.dishes[0]?.dish.price ?? 0 },
          { constraintFit: b.dishes.length, rating: b.restaurant.rating, etaMinutes: b.dishes[0]?.eta ?? 0, price: b.dishes[0]?.dish.price ?? 0 },
        ),
    );
  const limit = filters.limit ?? SEARCH_LIMITS.defaultLimit;
  const offset = ((filters.page ?? 1) - 1) * limit;
  return {
    restaurants: scored.slice(offset, offset + limit).map((entry) => ({
      id: entry.restaurant.id,
      name: entry.restaurant.name,
      cuisine: entry.restaurant.cuisine,
      rating: entry.restaurant.rating,
      is_open: entry.orderable,
      eta_minutes: Math.min(...entry.dishes.map(({ eta }) => eta)),
      matching_dishes: entry.dishes.slice(0, SEARCH_LIMITS.maxMatchingDishes).map(({ dish, eta }) => ({
        id: dish.id,
        name: dish.name,
        veg_type: dish.vegType,
        spice_level: dish.spiceLevel,
        allergens: dish.allergens,
        price: dish.price,
        rating: dish.rating,
        eta_minutes: eta,
      })),
    })),
    total_matches: scored.length,
    checked_against: checkedAgainst(profile, context),
  };
}

export function summarizeRestaurant(restaurant: Restaurant, profile: UserProfile, dishes: readonly Dish[], context: ServiceContext): RestaurantSummary {
  const fastestPrep = dishes.length > 0 ? Math.min(...dishes.map((dish) => dish.prepMinutes)) : 0;
  return {
    id: restaurant.id,
    name: restaurant.name,
    city: restaurant.city,
    cuisine: restaurant.cuisine,
    rating: restaurant.rating,
    is_open: isRestaurantOrderable(restaurant, { now: context.now, enforceOpenHours: context.settings.enforceOpenHours }),
    price_band: restaurant.priceBand,
    eta_minutes: etaMinutes(restaurant, profile, [fastestPrep]),
  };
}

export async function getMenu(repos: Repositories, context: ServiceContext, restaurantId: string): Promise<MenuView> {
  const profile = await requireProfile(repos.profiles, context.userId);
  const restaurant = await repos.catalog.findRestaurant(restaurantId);
  if (!restaurant) throw new DomainError("NOT_FOUND", `No restaurant with id ${restaurantId}. Use search_restaurants to find valid ids.`, { restaurant_id: restaurantId });
  const dishes = await repos.catalog.listDishesForRestaurants([restaurant.id]);
  const constraints = context.constraints ?? EMPTY_CONSTRAINTS;
  return {
    restaurant: summarizeRestaurant(restaurant, profile, dishes, context),
    dishes: dishes.map((dish) => {
      const safety = evaluateDish(profile, constraints, dish);
      return {
        id: dish.id,
        name: dish.name,
        veg_type: dish.vegType,
        jain_friendly: dish.jainFriendly,
        spice_level: dish.spiceLevel,
        allergens: dish.allergens,
        price: dish.price,
        prep_minutes: dish.prepMinutes,
        rating: dish.rating,
        allowed: safety.allowed,
        blocked_reasons: safety.reasons.map(describeBlockReason),
      };
    }),
    checked_against: checkedAgainst(profile, context),
  };
}
