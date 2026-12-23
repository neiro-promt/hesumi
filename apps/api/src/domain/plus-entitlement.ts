export interface PlusSubscriptionRecord {
  provider: string;
  status: string;
  startsAt: string;
  expiresAt: string;
}

/** Fail-closed server-side entitlement check; client flags are never inputs. */
export function hasActivePlusSubscription(
  subscriptions: readonly PlusSubscriptionRecord[],
  nowMs = Date.now()
): boolean {
  if (!Number.isFinite(nowMs)) return false;
  return subscriptions.some((subscription) => {
    if (subscription.provider !== "telegram_stars" || subscription.status !== "active") return false;
    const startsAt = Date.parse(subscription.startsAt);
    const expiresAt = Date.parse(subscription.expiresAt);
    return Number.isFinite(startsAt) && Number.isFinite(expiresAt)
      && startsAt <= nowMs && expiresAt > nowMs;
  });
}

/**
 * A group receives the shared Plus pool when at least one account whose
 * current primary group is this chat has an active, unexpired server record.
 * The caller must query subscriptions from D1; never pass client claims.
 */
export function hasActiveGroupPlusSubscription(
  subscriptions: readonly PlusSubscriptionRecord[],
  nowMs = Date.now()
): boolean {
  return hasActivePlusSubscription(subscriptions, nowMs);
}
