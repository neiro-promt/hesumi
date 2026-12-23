export const DAILY_MESSAGE_LIMITS = {
  standard: 5000,
  plus: 7500
} as const;

export interface MessageAllowance {
  limit: number;
  used: number;
  remaining: number;
  canCount: boolean;
}

/**
 * Computes the approved account-wide daily allowance.
 * It does not decide whether a Telegram update qualifies as a countable message.
 */
export function getMessageAllowance(dailyCount: number, hasPlus: boolean): MessageAllowance {
  if (!Number.isSafeInteger(dailyCount) || dailyCount < 0) {
    throw new RangeError("Daily message count must be a non-negative safe integer");
  }

  const limit = hasPlus ? DAILY_MESSAGE_LIMITS.plus : DAILY_MESSAGE_LIMITS.standard;
  const remaining = Math.max(0, limit - dailyCount);
  return {
    limit,
    used: dailyCount,
    remaining,
    canCount: dailyCount < limit
  };
}

/**
 * Returns the YYYY-MM-DD usage bucket in Moscow time.
 * This keeps the reset boundary independent of the Worker region's timezone.
 */
export function getMoscowUsageDate(timestampMs: number): string {
  if (!Number.isFinite(timestampMs)) {
    throw new RangeError("Timestamp must be finite");
  }

  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Moscow",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date(timestampMs));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}
