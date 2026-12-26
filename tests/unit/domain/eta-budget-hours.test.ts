import { describe, expect, it } from "vitest";
import { budgetWarnings, assertWithinSessionBudget, isOverBudget, orderTotal, requiresHighValueConfirmation } from "@/domain/budget/budget";
import { CITY_CENTROIDS } from "@/domain/config";
import { etaMinutes, haversineKm, travelMinutes } from "@/domain/eta/eta";
import { assertRestaurantOrderable, isRestaurantOrderable, isWithinOpenHours } from "@/domain/hours/open-hours";

function ist(hhmm: string): Date {
  return new Date(`2026-12-23T${hhmm}:00+05:30`);
}

describe("ETA", () => {
  const r001 = { lat: 13.04221, lng: 77.61355 };

  it("computes haversine distance in kilometres", () => {
    expect(haversineKm(r001, CITY_CENTROIDS.Bengaluru)).toBeCloseTo(8.734, 2);
    expect(haversineKm({ lat: 19.076, lng: 72.8777 }, { lat: 28.7041, lng: 77.1025 })).toBeCloseTo(1153.24, 0);
  });

  it("applies the 1.3 road factor and 22 km/h, rounding travel up", () => {
    expect(travelMinutes(r001, CITY_CENTROIDS.Bengaluru)).toBe(31);
  });

  it("adds the longest prep time to the travel time", () => {
    expect(etaMinutes(r001, CITY_CENTROIDS.Bengaluru, [10, 25, 15])).toBe(56);
  });

  it("is just prep time when the user is at the restaurant", () => {
    expect(etaMinutes(r001, r001, [12])).toBe(12);
  });
});

describe("budget and totals", () => {
  it("sums unit price times quantity with zero default fees", () => {
    expect(orderTotal([{ unitPrice: 343, quantity: 2 }, { unitPrice: 100, quantity: 1 }])).toBe(786);
    expect(orderTotal([])).toBe(0);
  });

  it("requires high value confirmation strictly above 2000", () => {
    expect(requiresHighValueConfirmation(2000)).toBe(false);
    expect(requiresHighValueConfirmation(2001)).toBe(true);
  });

  it("treats a session budget as a hard limit", () => {
    expect(() => assertWithinSessionBudget(300, 300)).not.toThrow();
    expect(() => assertWithinSessionBudget(301, 300)).toThrow(expect.objectContaining({ code: "BUDGET_EXCEEDED" }));
    expect(() => assertWithinSessionBudget(5000, undefined)).not.toThrow();
  });

  it("warns when the profile default budget is exceeded", () => {
    expect(isOverBudget(501, 500)).toBe(true);
    expect(isOverBudget(500, 500)).toBe(false);
    expect(isOverBudget(9999, null)).toBe(false);
    expect(budgetWarnings(2500, 500).map((warning) => warning.code)).toEqual(["over_budget", "high_value"]);
    expect(budgetWarnings(400, 500)).toEqual([]);
  });
});

describe("open hours in IST", () => {
  it("handles a same-day window with an exclusive close", () => {
    expect(isWithinOpenHours("10:00-23:00", ist("09:59"))).toBe(false);
    expect(isWithinOpenHours("10:00-23:00", ist("10:00"))).toBe(true);
    expect(isWithinOpenHours("10:00-23:00", ist("22:59"))).toBe(true);
    expect(isWithinOpenHours("10:00-23:00", ist("23:00"))).toBe(false);
  });

  it("handles a window that crosses midnight", () => {
    expect(isWithinOpenHours("18:00-02:00", ist("17:59"))).toBe(false);
    expect(isWithinOpenHours("18:00-02:00", ist("18:00"))).toBe(true);
    expect(isWithinOpenHours("18:00-02:00", ist("23:59"))).toBe(true);
    expect(isWithinOpenHours("18:00-02:00", ist("00:30"))).toBe(true);
    expect(isWithinOpenHours("18:00-02:00", ist("01:59"))).toBe(true);
    expect(isWithinOpenHours("18:00-02:00", ist("02:00"))).toBe(false);
    expect(isWithinOpenHours("18:00-02:00", ist("12:00"))).toBe(false);
  });

  it("uses IST regardless of the server time zone", () => {
    expect(isWithinOpenHours("10:00-23:00", new Date("2026-12-23T04:30:00Z"))).toBe(true);
    expect(isWithinOpenHours("10:00-23:00", new Date("2026-12-23T17:30:00Z"))).toBe(false);
  });

  it("always rejects is_open=false and only checks hours when enforced", () => {
    const closed = { id: "R999", name: "Closed", isOpen: false, openHours: "10:00-23:00" };
    const lateNight = { id: "R998", name: "Late", isOpen: true, openHours: "18:00-02:00" };
    expect(() => assertRestaurantOrderable(closed, { now: ist("12:00"), enforceOpenHours: false })).toThrow(expect.objectContaining({ code: "RESTAURANT_CLOSED" }));
    expect(isRestaurantOrderable(lateNight, { now: ist("12:00"), enforceOpenHours: false })).toBe(true);
    expect(isRestaurantOrderable(lateNight, { now: ist("12:00"), enforceOpenHours: true })).toBe(false);
    expect(() => assertRestaurantOrderable(lateNight, { now: ist("12:00"), enforceOpenHours: true })).toThrow(expect.objectContaining({ code: "RESTAURANT_CLOSED" }));
    expect(() => assertRestaurantOrderable(lateNight, { now: ist("01:00"), enforceOpenHours: true })).not.toThrow();
  });
});
