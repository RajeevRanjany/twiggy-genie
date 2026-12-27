import { describe, expect, it } from "vitest";
import { stripProviderMarkup } from "@/agent/sanitize";

describe("stripProviderMarkup", () => {
  it("removes leaked tool-call markup and everything after it", () => {
    expect(stripProviderMarkup('Here you go. <｜｜DSML｜｜ calls> <｜｜DSML｜｜ invoke name="preview_order"> </｜｜DSML｜｜ invoke>')).toBe("Here you go.");
    expect(stripProviderMarkup("<｜｜DSML｜｜ calls>")).toBe("");
  });

  it("leaves normal text alone", () => {
    expect(stripProviderMarkup("Total ₹272 < ₹300, confirm?")).toBe("Total ₹272 < ₹300, confirm?");
  });
});
