import { describe, expect, it } from "vitest";
import { planCartChange, type CartState } from "@/domain/cart/cart";
import { assertConfirmationUsable, confirmationExpiry, generateConfirmationId, hashSecret, type ConfirmationRecord } from "@/domain/confirmation/confirmation";
import { assertCancellable, canCancel, deriveStatus, deriveTimeline, nextStatusAt } from "@/domain/simulator/lifecycle";

const empty: CartState = { restaurantId: null, lines: [] };
const withDosa: CartState = { restaurantId: "R001", lines: [{ dishId: "D0001", quantity: 1 }] };

describe("cart rules", () => {
  it("adds to an empty cart and sets the restaurant", () => {
    expect(planCartChange(empty, { dishId: "D0001", restaurantId: "R001", quantity: 2, mode: "add", replaceCart: false })).toEqual({
      restaurantId: "R001",
      lines: [{ dishId: "D0001", quantity: 2 }],
      replaced: false,
    });
  });

  it("increments in add mode and replaces in set mode", () => {
    expect(planCartChange(withDosa, { dishId: "D0001", restaurantId: "R001", quantity: 2, mode: "add", replaceCart: false }).lines).toEqual([{ dishId: "D0001", quantity: 3 }]);
    expect(planCartChange(withDosa, { dishId: "D0001", restaurantId: "R001", quantity: 2, mode: "set", replaceCart: false }).lines).toEqual([{ dishId: "D0001", quantity: 2 }]);
  });

  it("removes with set 0 and clears the restaurant when empty", () => {
    expect(planCartChange(withDosa, { dishId: "D0001", restaurantId: "R001", quantity: 0, mode: "set", replaceCart: false })).toEqual({ restaurantId: null, lines: [], replaced: false });
  });

  it("rejects a second restaurant unless replace_cart is true", () => {
    const change = { dishId: "D0026", restaurantId: "R002", quantity: 1, mode: "add" as const, replaceCart: false };
    expect(() => planCartChange(withDosa, change)).toThrow(expect.objectContaining({ code: "CART_RESTAURANT_CONFLICT" }));
    expect(planCartChange(withDosa, { ...change, replaceCart: true })).toEqual({ restaurantId: "R002", lines: [{ dishId: "D0026", quantity: 1 }], replaced: true });
  });

  it.each([0, -1, 51, 1.5, Number.NaN])("rejects add quantity %s", (quantity) => {
    expect(() => planCartChange(empty, { dishId: "D0001", restaurantId: "R001", quantity, mode: "add", replaceCart: false })).toThrow(
      expect.objectContaining({ code: "VALIDATION_ERROR" }),
    );
  });

  it("accepts the 1 and 50 boundaries and rejects growing past 50", () => {
    expect(() => planCartChange(empty, { dishId: "D0001", restaurantId: "R001", quantity: 1, mode: "add", replaceCart: false })).not.toThrow();
    expect(() => planCartChange(empty, { dishId: "D0001", restaurantId: "R001", quantity: 50, mode: "set", replaceCart: false })).not.toThrow();
    expect(() => planCartChange(withDosa, { dishId: "D0001", restaurantId: "R001", quantity: 50, mode: "add", replaceCart: false })).toThrow(
      expect.objectContaining({ code: "VALIDATION_ERROR" }),
    );
  });
});

describe("confirmation validity", () => {
  const now = new Date("2026-12-23T12:00:00Z");
  const record: ConfirmationRecord = { userId: "u1", cartId: "c1", cartVersion: 3, expiresAt: confirmationExpiry(now), consumedAt: null };
  const check = { userId: "u1", cartId: "c1", cartVersion: 3, now };

  it("generates distinct 128-bit ids and hashes them", () => {
    const first = generateConfirmationId();
    const second = generateConfirmationId();
    expect(first).not.toBe(second);
    expect(Buffer.from(first.slice(4), "base64url")).toHaveLength(16);
    expect(hashSecret(first)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashSecret(first)).not.toContain(first);
  });

  it("expires five minutes after creation", () => {
    expect(confirmationExpiry(now).getTime() - now.getTime()).toBe(300000);
  });

  it("accepts a fresh matching confirmation", () => {
    expect(() => assertConfirmationUsable(record, check)).not.toThrow();
  });

  it.each([
    ["unknown", null, check, "CONFIRMATION_INVALID"],
    ["foreign", record, { ...check, userId: "u2" }, "CONFIRMATION_INVALID"],
    ["reused", { ...record, consumedAt: now }, check, "CONFIRMATION_INVALID"],
    ["expired", record, { ...check, now: new Date(now.getTime() + 300000) }, "CONFIRMATION_EXPIRED"],
    ["stale version", record, { ...check, cartVersion: 4 }, "CONFIRMATION_INVALID"],
    ["different cart", record, { ...check, cartId: "c2" }, "CONFIRMATION_INVALID"],
  ] as const)("rejects a %s confirmation", (_label, candidate, candidateCheck, code) => {
    expect(() => assertConfirmationUsable(candidate, candidateCheck)).toThrow(expect.objectContaining({ code }));
  });
});

describe("order lifecycle", () => {
  const placedAt = new Date("2026-12-23T12:00:00Z");
  const at = (seconds: number) => new Date(placedAt.getTime() + seconds * 1000);
  const status = (seconds: number, simSpeed = 1, cancelledAt: Date | null = null) => deriveStatus({ placedAt, cancelledAt, now: at(seconds), simSpeed });

  it("advances through the statuses at 15, 30, 90 and 180 seconds", () => {
    expect(status(0)).toBe("PLACED");
    expect(status(14.9)).toBe("PLACED");
    expect(status(15)).toBe("ACCEPTED");
    expect(status(30)).toBe("PREPARING");
    expect(status(89)).toBe("PREPARING");
    expect(status(90)).toBe("OUT_FOR_DELIVERY");
    expect(status(180)).toBe("DELIVERED");
    expect(status(100000)).toBe("DELIVERED");
  });

  it("divides offsets by SIM_SPEED", () => {
    expect(status(1.5, 10)).toBe("ACCEPTED");
    expect(status(18, 10)).toBe("DELIVERED");
  });

  it("builds a timeline of reached statuses", () => {
    expect(deriveTimeline({ placedAt, cancelledAt: null, now: at(45), simSpeed: 1 }).map((entry) => entry.status)).toEqual(["PLACED", "ACCEPTED", "PREPARING"]);
    expect(nextStatusAt({ placedAt, cancelledAt: null, now: at(45), simSpeed: 1 })).toEqual(at(90));
    expect(nextStatusAt({ placedAt, cancelledAt: null, now: at(200), simSpeed: 1 })).toBeNull();
  });

  it("never advances a cancelled order", () => {
    const cancelledAt = at(20);
    expect(status(1000, 1, cancelledAt)).toBe("CANCELLED");
    expect(deriveTimeline({ placedAt, cancelledAt, now: at(1000), simSpeed: 1 }).map((entry) => entry.status)).toEqual(["PLACED", "ACCEPTED", "CANCELLED"]);
  });

  it("allows cancelling only in PLACED or ACCEPTED", () => {
    expect(canCancel("PLACED")).toBe(true);
    expect(canCancel("ACCEPTED")).toBe(true);
    for (const blocked of ["PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"] as const) {
      expect(() => assertCancellable(blocked)).toThrow(expect.objectContaining({ code: "CANNOT_CANCEL" }));
    }
  });
});
