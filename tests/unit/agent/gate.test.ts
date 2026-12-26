import { describe, expect, it } from "vitest";
import { decideGate, type PendingPreview } from "@/agent/gate";

const pending: PendingPreview = { confirmationHash: "hash", requiresHighValue: false, highValueAcknowledged: false };
const highValue: PendingPreview = { ...pending, requiresHighValue: true };

describe("confirm gate", () => {
  it("never places without a pending preview, even on yes or the Confirm button", () => {
    expect(decideGate(null, "yes", null)).toEqual({ kind: "agent", discardPending: false });
    expect(decideGate(null, "", "confirm")).toEqual({ kind: "agent", discardPending: false });
  });

  it("places on a strict yes or the Confirm button", () => {
    expect(decideGate(pending, "yes", null)).toEqual({ kind: "place", confirmHighValue: false });
    expect(decideGate(pending, "haan", null)).toEqual({ kind: "place", confirmHighValue: false });
    expect(decideGate(pending, "anything", "confirm")).toEqual({ kind: "place", confirmHighValue: false });
  });

  it("treats 'yes but make it two' as an edit that discards the preview", () => {
    expect(decideGate(pending, "yes but make it two", null)).toEqual({ kind: "agent", discardPending: true });
    expect(decideGate(pending, "add a raita", null)).toEqual({ kind: "agent", discardPending: true });
  });

  it("declines on a plain no or the Cancel button", () => {
    expect(decideGate(pending, "no", null)).toEqual({ kind: "decline" });
    expect(decideGate(pending, "yes", "cancel")).toEqual({ kind: "decline" });
  });

  it("asks a second time above ₹2,000 and only then places with the high value flag", () => {
    expect(decideGate(highValue, "yes", null)).toEqual({ kind: "ask_high_value_again" });
    expect(decideGate({ ...highValue, highValueAcknowledged: true }, "yes", null)).toEqual({ kind: "place", confirmHighValue: true });
  });
});
