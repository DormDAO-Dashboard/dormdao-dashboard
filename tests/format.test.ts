import { describe, expect, test } from "vitest";
import { portfolioPct, signedUsd, winLoss } from "@/lib/predictions/format";

describe("portfolioPct", () => {
  test("signs and rounds to one decimal so the sign carries the meaning", () => {
    expect(portfolioPct(8.44)).toBe("+8.4%");
    expect(portfolioPct(-3.25)).toBe("−3.3%");
    expect(portfolioPct(0)).toBe("0.0%");
    expect(portfolioPct(-0.04)).toBe("0.0%");
  });

  test("shows a dash for unknown, never zero", () => {
    expect(portfolioPct(null)).toBe("—");
  });
});

describe("signedUsd", () => {
  test("signs dollar amounts", () => {
    expect(signedUsd(12.4)).toBe("+$12.40");
    expect(signedUsd(-7.1)).toBe("−$7.10");
    expect(signedUsd(0)).toBe("$0.00");
    expect(signedUsd(null)).toBe("—");
    expect(signedUsd(-0.001)).toBe("$0.00");
  });
});

describe("winLoss", () => {
  test("formats a known record and dashes an unknown one", () => {
    expect(winLoss(4, 2)).toBe("4–2");
    expect(winLoss(null, null)).toBe("—");
  });
});
