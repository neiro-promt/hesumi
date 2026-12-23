-- An invoice payload can authorize at most one payment attempt.
-- Rejected pre-checkout queries remain auditable; only approved rows consume the order.
CREATE UNIQUE INDEX idx_telegram_star_precheckout_one_approved_per_order
  ON telegram_star_precheckout_queries(order_id)
  WHERE approved = 1;
