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

export type MessageUsageScope =
  | { kind: "account"; ownerId: string; usageDate: string; limit: typeof DAILY_MESSAGE_LIMITS.standard }
  | { kind: "group"; ownerId: string; usageDate: string; limit: typeof DAILY_MESSAGE_LIMITS.plus };

export interface MessageUsageContext {
  timestampMs: number;
  isPlus: boolean;
  accountId: string;
  accountTimeZone: string;
  primaryGroupId: string;
  groupTimeZone: string | null;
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

/**
 * Free usage is per Telegram account and rolls over at that account's local midnight.
 * Plus usage is shared across the primary group and rolls over at that group's configured midnight.
 * The caller must pass server-verified Plus entitlement and persisted timezone settings.
 */
export function getMessageUsageScope(context: MessageUsageContext): MessageUsageScope {
  if (!context.accountId.trim() || !context.primaryGroupId.trim()) {
    throw new RangeError("Account and primary group IDs are required");
  }

  if (context.isPlus) {
    if (!context.groupTimeZone) {
      throw new RangeError("The primary group's timezone must be configured for shared Plus usage");
    }
    return {
      kind: "group",
      ownerId: context.primaryGroupId,
      usageDate: getUsageDate(context.timestampMs, context.groupTimeZone),
      limit: DAILY_MESSAGE_LIMITS.plus
    };
  }

  return {
    kind: "account",
    ownerId: context.accountId,
    usageDate: getUsageDate(context.timestampMs, context.accountTimeZone),
    limit: DAILY_MESSAGE_LIMITS.standard
  };
}

/** Backward-compatible helper for legacy callers/tests that still use Moscow midnight. */
export function getMoscowUsageDate(timestampMs: number): string {
  return getUsageDate(timestampMs, "Europe/Moscow");
}

/**
 * Finds the first instant belonging to the next local calendar date.
 * Binary search avoids assuming a fixed UTC offset and handles DST transitions.
 */
export function getNextLocalMidnight(timestampMs: number, timeZone: string): number {
  const currentDate = getUsageDate(timestampMs, timeZone);
  let low = Math.floor(timestampMs);
  let high = low + 48 * 60 * 60 * 1000;

  while (getUsageDate(high, timeZone) === currentDate) {
    high += 24 * 60 * 60 * 1000;
    if (high - low > 96 * 60 * 60 * 1000) {
      throw new RangeError("Could not find the next local midnight");
    }
  }

  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (getUsageDate(middle, timeZone) === currentDate) low = middle;
    else high = middle;
  }
  return high;
}
