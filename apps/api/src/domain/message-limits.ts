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

/** Computes an allowance. Plus entitlement must be determined server-side. */
export function getMessageAllowance(dailyCount: number, hasPlus: boolean): MessageAllowance {
  if (!Number.isSafeInteger(dailyCount) || dailyCount < 0) {
    throw new RangeError("Daily message count must be a non-negative safe integer");
  }

  const limit = hasPlus ? DAILY_MESSAGE_LIMITS.plus : DAILY_MESSAGE_LIMITS.standard;
  const remaining = Math.max(0, limit - dailyCount);
  return { limit, used: dailyCount, remaining, canCount: dailyCount < limit };
}

/** Returns the YYYY-MM-DD usage bucket in a validated IANA timezone. */
export function getUsageDate(timestampMs: number, timeZone: string): string {
  if (!Number.isFinite(timestampMs)) throw new RangeError("Timestamp must be finite");
  if (typeof timeZone !== "string" || timeZone.length > 64 || !timeZone.trim()) {
    throw new RangeError("A valid IANA timezone is required");
  }

  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(new Date(timestampMs));
  } catch {
    throw new RangeError("Invalid IANA timezone");
  }
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

/** Backward-compatible helper until the group/account timezone policy is finalized. */
export function getMoscowUsageDate(timestampMs: number): string {
  return getUsageDate(timestampMs, "Europe/Moscow");
}
