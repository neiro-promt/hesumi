import { describe, expect, it } from "vitest";
import { hasActiveGroupPlusSubscription, hasActivePlusSubscription } from "./plus-entitlement";

const now = Date.parse("2026-12-23T12:00:00.000Z");
const active = {
  provider: "telegram_stars",
  status: "active",
  startsAt: "2026-12-01T00:00:00.000Z",
  expiresAt: "2027-01-01T00:00:00.000Z"
};

describe("server-authoritative Plus entitlement", () => {
  it("accepts an active unexpired Telegram Stars record", () => {
    expect(hasActivePlusSubscription([active], now)).toBe(true);
  });

  it("fails closed when the subscription has expired", () => {
    expect(hasActivePlusSubscription([{ ...active, expiresAt: "2026-12-23T11:59:59.000Z" }], now)).toBe(false);
  });

  it("does not activate a future subscription early", () => {
    expect(hasActivePlusSubscription([{ ...active, startsAt: "2026-12-23T12:00:01.000Z" }], now)).toBe(false);
  });

  it("rejects revoked or unknown-provider records", () => {
    expect(hasActivePlusSubscription([{ ...active, status: "revoked" }], now)).toBe(false);
    expect(hasActivePlusSubscription([{ ...active, provider: "client_flag" }], now)).toBe(false);
  });

  it("fails closed on malformed dates and invalid clock values", () => {
    expect(hasActivePlusSubscription([{ ...active, expiresAt: "not-a-date" }], now)).toBe(false);
    expect(hasActivePlusSubscription([active], Number.NaN)).toBe(false);
  });

  it("exposes one shared group entitlement even with multiple active subscriptions", () => {
    expect(hasActiveGroupPlusSubscription([active, { ...active, startsAt: "2026-12-10T00:00:00.000Z" }], now)).toBe(true);
  });

  it("does not trust a client-supplied Plus boolean (the function accepts only server records)", () => {
    expect(hasActivePlusSubscription([], now)).toBe(false);
  });
});
