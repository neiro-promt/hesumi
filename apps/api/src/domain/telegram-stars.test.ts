import { describe, expect, it } from "vitest";
import {
  PLUS_CURRENCY,
  PLUS_PERIOD_DAYS,
  PLUS_PERIOD_SECONDS,
  PLUS_PRICE_STARS,
  getManualRenewalExpiry,
  isValidTelegramStarsPayment,
  isValidTelegramStarsPreCheckout
} from "./telegram-stars";

const validOrder = {
  telegramId: "123456789",
  expectedTelegramId: "123456789",
  orderAmount: 200,
  orderCurrency: "XTR",
  orderStatus: "pending",
  expiresAt: "2026-12-23 13:00:00",
  invoiceIssued: true,
  paymentAmount: 200,
  paymentCurrency: "XTR",
  nowMs: Date.parse("2026-12-23T12:00:00Z")
};

describe("Telegram Stars Plus terms", () => {
  it("uses a one-time 200 XTR payment for 30 days", () => {
    expect(PLUS_PRICE_STARS).toBe(200);
    expect(PLUS_CURRENCY).toBe("XTR");
    expect(PLUS_PERIOD_DAYS).toBe(30);
    expect(PLUS_PERIOD_SECONDS).toBe(2_592_000);
  });

  it("accepts a valid pre-checkout for the order owner", () => {
    expect(isValidTelegramStarsPreCheckout(validOrder)).toBe(true);
  });

  it.each([
    ["wrong Telegram account", { telegramId: "987654321" }],
    ["wrong order owner", { expectedTelegramId: "987654321" }],
    ["wrong amount", { paymentAmount: 199 }],
    ["wrong currency", { paymentCurrency: "USD" }],
    ["wrong order currency", { orderCurrency: "USD" }],
    ["wrong stored amount", { orderAmount: 150 }],
    ["already paid order", { orderStatus: "paid" }],
    ["expired order", { expiresAt: "2026-12-23 11:00:00" }],
    ["invoice was not issued", { invoiceIssued: false }]
  ])("rejects pre-checkout with %s", (_label, patch) => {
    expect(isValidTelegramStarsPreCheckout({ ...validOrder, ...patch })).toBe(false);
  });

  it("validates a successful payment against the account, amount, currency, charge and approved checkout", () => {
    expect(isValidTelegramStarsPayment({
      telegramId: "123456789",
      expectedTelegramId: "123456789",
      orderAmount: 200,
      orderCurrency: "XTR",
      paymentAmount: 200,
      paymentCurrency: "XTR",
      payloadMatches: true,
      chargeId: "telegram-charge-1",
      approvedPreCheckout: true
    })).toBe(true);
  });

  it.each([
    ["different payer", { telegramId: "987654321" }],
    ["wrong amount", { paymentAmount: 100 }],
    ["wrong currency", { paymentCurrency: "USD" }],
    ["wrong payload", { payloadMatches: false }],
    ["missing charge", { chargeId: "" }],
    ["unapproved pre-checkout", { approvedPreCheckout: false }]
  ])("rejects successful payment with %s", (_label, patch) => {
    expect(isValidTelegramStarsPayment({
      telegramId: "123456789",
      expectedTelegramId: "123456789",
      orderAmount: 200,
      orderCurrency: "XTR",
      paymentAmount: 200,
      paymentCurrency: "XTR",
      payloadMatches: true,
      chargeId: "telegram-charge-1",
      approvedPreCheckout: true,
      ...patch
    })).toBe(false);
  });

  it("preserves unused paid days when a user manually renews early", () => {
    const now = Date.parse("2026-12-23T12:00:00Z");
    const activeExpiry = Date.parse("2027-01-10T12:00:00Z");
    expect(getManualRenewalExpiry(now, activeExpiry)).toBe(Date.parse("2027-02-09T12:00:00Z"));
  });

  it("starts a fresh period when the previous Plus period has expired", () => {
    const now = Date.parse("2026-12-23T12:00:00Z");
    const expired = Date.parse("2026-12-01T12:00:00Z");
    expect(getManualRenewalExpiry(now, expired)).toBe(now + PLUS_PERIOD_SECONDS * 1000);
  });

  it("starts the first period at the successful payment time", () => {
    const now = Date.parse("2026-12-23T12:00:00Z");
    expect(getManualRenewalExpiry(now, null)).toBe(now + PLUS_PERIOD_SECONDS * 1000);
  });
});
