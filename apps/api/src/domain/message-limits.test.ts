import { describe, expect, it } from "vitest";
import { DAILY_MESSAGE_LIMITS, getMessageAllowance, getMoscowUsageDate, getUsageDate } from "./message-limits";

describe("approved daily message allowances", () => {
  it("uses the standard account limit", () => {
    expect(DAILY_MESSAGE_LIMITS.standard).toBe(5000);
    expect(getMessageAllowance(4999, false)).toEqual({ limit: 5000, used: 4999, remaining: 1, canCount: true });
  });

  it("uses the Plus allowance", () => {
    expect(DAILY_MESSAGE_LIMITS.plus).toBe(7500);
    expect(getMessageAllowance(7500, true)).toEqual({ limit: 7500, used: 7500, remaining: 0, canCount: false });
  });

  it("stays blocked after the daily limit is reached", () => {
    expect(getMessageAllowance(5100, false)).toEqual({ limit: 5000, used: 5100, remaining: 0, canCount: false });
  });

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("rejects an invalid daily count: %s", (count) => {
    expect(() => getMessageAllowance(count, false)).toThrow(RangeError);
  });
});

describe("timezone-aware usage date", () => {
  it("preserves the prior Moscow midnight boundary", () => {
    expect(getMoscowUsageDate(Date.parse("2026-12-22T20:59:59.000Z"))).toBe("2026-12-22");
    expect(getMoscowUsageDate(Date.parse("2026-12-22T21:00:00.000Z"))).toBe("2026-12-23");
  });

  it("uses the user's timezone around local midnight", () => {
    expect(getUsageDate(Date.parse("2026-12-23T04:59:59.000Z"), "America/New_York")).toBe("2026-12-22");
    expect(getUsageDate(Date.parse("2026-12-23T05:00:00.000Z"), "America/New_York")).toBe("2026-12-23");
    expect(getUsageDate(Date.parse("2026-12-22T20:59:59.000Z"), "Asia/Tokyo")).toBe("2026-12-23");
  });

  it("rejects invalid timestamps and timezones", () => {
    expect(() => getUsageDate(Number.NaN, "UTC")).toThrow(RangeError);
    expect(() => getUsageDate(Date.now(), "not-a-timezone")).toThrow(RangeError);
    expect(() => getUsageDate(Date.now(), "")).toThrow(RangeError);
  });
});
