export const PLUS_PRICE_STARS = 200;
export const PLUS_CURRENCY = "XTR";
export const PLUS_PERIOD_SECONDS = 30 * 24 * 60 * 60;
export const PLUS_PERIOD_DAYS = 30;
export const PLUS_ORDER_TTL_SECONDS = 15 * 60;

export interface TelegramStarsOrderCheck {
  telegramId: string;
  expectedTelegramId: string;
  orderAmount: number;
  orderCurrency: string;
  orderStatus: string;
  expiresAt: string;
  invoiceIssued: boolean;
  paymentAmount: number;
  paymentCurrency: string;
  nowMs?: number;
}

export function isValidTelegramStarsPreCheckout(input: TelegramStarsOrderCheck): boolean {
  const expiryMs = Date.parse(input.expiresAt.includes("Z") ? input.expiresAt : input.expiresAt.replace(" ", "T") + "Z");
  return input.telegramId === input.expectedTelegramId
    && input.orderAmount === PLUS_PRICE_STARS
    && input.orderCurrency === PLUS_CURRENCY
    && input.paymentAmount === PLUS_PRICE_STARS
    && input.paymentCurrency === PLUS_CURRENCY
    && input.orderStatus === "pending"
    && input.invoiceIssued
    && Number.isFinite(expiryMs)
    && expiryMs > (input.nowMs ?? Date.now());
}

export function isValidTelegramStarsPayment(input: {
  telegramId: string;
  expectedTelegramId: string;
  orderAmount: number;
  orderCurrency: string;
  paymentAmount: number;
  paymentCurrency: string;
  payloadMatches: boolean;
  chargeId: string;
  approvedPreCheckout: boolean;
}): boolean {
  return input.telegramId === input.expectedTelegramId
    && input.orderAmount === PLUS_PRICE_STARS
    && input.orderCurrency === PLUS_CURRENCY
    && input.paymentAmount === PLUS_PRICE_STARS
    && input.paymentCurrency === PLUS_CURRENCY
    && input.payloadMatches
    && input.chargeId.length > 0
    && input.approvedPreCheckout;
}

export function getManualRenewalExpiry(nowMs: number, currentExpiryMs: number | null): number {
  return Math.max(nowMs, currentExpiryMs ?? nowMs) + PLUS_PERIOD_SECONDS * 1000;
}
