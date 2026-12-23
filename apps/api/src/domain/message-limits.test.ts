import { describe, expect, it } from "vitest";
import {
  DAILY_MESSAGE_LIMITS,
  getMessageAllowance,
  getMessageUsageScope,
  getMoscowUsageDate,
  getNextLocalMidnight,
  getUsageDate
} from "./message-limits";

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

  it("finds the next local midnight across daylight-saving transitions", () => {\n    const spring = getNextLocalMidnight(Date.parse("2026-03-28T12:00:00.000Z"), "Europe/Amsterdam");\n    expect(new Date(spring).toISOString()).toBe("2026-03-28T23:00:00.000Z");\n    const autumn = getNextLocalMidnight(Date.parse("2026-10-25T10:00:00.000Z"), "Europe/Amsterdam");\n    expect(new Date(autumn).toISOString()).toBe("2026-10-25T23:00:00.000Z");\n  });\n\n  it("rejects invalid timestamps and timezones", () => {
    expect(() => getUsageDate(Number.NaN, "UTC")).toThrow(RangeError);
    expect(() => getUsageDate(Date.now(), "not-a-timezone")).toThrow(RangeError);
    expect(() => getUsageDate(Date.now(), "")).toThrow(RangeError);
  });
});

describe("approved free and Plus rollover policy", () => {
  const timestampMs = Date.parse("2026-12-23T05:00:00.000Z");

  it("uses the account's own timezone and per-account limit for free users", () => {
    expect(getMessageUsageScope({
      timestampMs,
      isPlus: false,
      accountId: "user-1",
      accountTimeZone: "America/New_York",
      primaryGroupId: "-100group",
      groupTimeZone: "Asia/Tokyo"
    })).toEqual({
      kind: "account",
      ownerId: "user-1",
      usageDate: "2026-12-23",
      limit: 5000
    });
  });

  it("uses one shared group counter and group timezone for Plus users", () => {
    const firstPlusMember = getMessageUsageScope({
      timestampMs,
      isPlus: true,
      accountId: "user-1",
      accountTimeZone: "America/New_York",
      primaryGroupId: "-100group",
      groupTimeZone: "Europe/Amsterdam"
    });
    const secondPlusMember = getMessageUsageScope({
      timestampMs,
      isPlus: true,
      accountId: "user-2",
      accountTimeZone: "Asia/Tokyo",
      primaryGroupId: "-100group",
      groupTimeZone: "Europe/Amsterdam"
    });

    expect(firstPlusMember).toEqual({
      kind: "group",
      ownerId: "-100group",
      usageDate: "2026-12-23",
      limit: 7500
    });
    expect(secondPlusMember).toEqual(firstPlusMember);
  });

  it("does not silently fall back when a Plus group has no timezone configured", () => {
    expect(() => getMessageUsageScope({
      timestampMs,
      isPlus: true,
      accountId: "user-1",
      accountTimeZone: "UTC",
      primaryGroupId: "-100group",
      groupTimeZone: null
    })).toThrow("The primary group's timezone must be configured");
  });

  it("rejects missing account or primary group identifiers", () => {
    expect(() => getMessageUsageScope({
      timestampMs,
      isPlus: false,
      accountId: "",
      accountTimeZone: "UTC",
      primaryGroupId: "-100group",
      groupTimeZone: null
    })).toThrow(RangeError);
  });
});
