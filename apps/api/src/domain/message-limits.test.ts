import { describe, expect, it } from "vitest";
import { DAILY_MESSAGE_LIMITS, getMessageAllowance, getMoscowUsageDate } from "./message-limits";

describe("approved daily message allowances", () => {
  it("uses the standard account limit", () => {
    expect(DAILY_MESSAGE_LIMITS.standard).toBe(5000);
    expect(getMessageAllowance(4999, false)).toEqual({
      limit: 5000,
      used: 4999,
      remaining: 1,
      canCount: true
    });
  });

  it("uses the Plus account limit", () => {
    expect(DAILY_MESSAGE_LIMITS.plus).toBe(7500);
    expect(getMessageAllowance(7500, true)).toEqual({
      limit: 7500,
      used: 7500,
      remaining: 0,
      canCount: false
    });
  });

  it("stays blocked after the daily limit is reached", () => {
    expect(getMessageAllowance(5100, false)).toEqual({
      limit: 5000,
      used: 5100,
      remaining: 0,
      canCount: false
    });
  });

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("rejects an invalid daily count: %s", (count) => {
    expect(() => getMessageAllowance(count, false)).toThrow(RangeError);
  });
});

describe("Moscow daily usage date", () => {
  it("uses the previous date one second before Moscow midnight", () => {
    expect(getMoscowUsageDate(Date.parse("2026-12-22T20:59:59.000Z"))).toBe("2026-12-22");
  });

  it("switches the usage bucket exactly at 00:00 Moscow time", () => {
    expect(getMoscowUsageDate(Date.parse("2026-12-22T21:00:00.000Z"))).toBe("2026-12-23");
  });

  it("rejects non-finite timestamps", () => {
    expect(() => getMoscowUsageDate(Number.NaN)).toThrow(RangeError);
  });
});
