from __future__ import annotations

import sqlite3
import tomllib
import uuid
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def check(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)



def evolve_account_character(
    db: sqlite3.Connection,
    user_id: int,
    character_id: str,
    from_stage: str,
    to_stage: str,
    cost: int,
    idempotency_key: str,
) -> int:
    db.execute(
        """INSERT OR IGNORE INTO account_coin_ledger (id, user_id, amount, reason, idempotency_key)
        SELECT ?, c.user_id, ?, ?, ? FROM account_characters c
        JOIN account_coin_wallets w ON w.user_id = c.user_id
        WHERE c.id = ? AND c.user_id = ? AND c.is_active = 1 AND c.stage = ?
          AND w.balance >= ?
          AND NOT EXISTS (SELECT 1 FROM account_coin_ledger WHERE idempotency_key = ?)""",
        (str(uuid.uuid4()), -cost, f"evolution:{character_id}:{from_stage}:{to_stage}", idempotency_key,
         character_id, user_id, from_stage, cost, idempotency_key),
    )
    inserted = db.execute("SELECT changes()").fetchone()[0]
    db.execute(
        """UPDATE account_coin_wallets SET balance = balance - ?, updated_at = CURRENT_TIMESTAMP
        WHERE user_id = ? AND balance >= ? AND changes() = 1""",
        (cost, user_id, cost),
    )
    db.execute(
        """UPDATE account_characters SET stage = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND user_id = ? AND is_active = 1 AND stage = ? AND changes() = 1""",
        (to_stage, character_id, user_id, from_stage),
    )
    return inserted


def validate_account_owned_schema(db: sqlite3.Connection) -> None:
    db.execute(
        "INSERT INTO account_profiles (user_id, primary_group_id, total_counted_messages, pending_messages) VALUES (1, '-1001234567890', 120, 35)"
    )
    db.execute(
        "INSERT INTO account_profiles (user_id) VALUES (2)"
    )
    check(
        db.execute("SELECT primary_group_id, total_counted_messages, pending_messages FROM account_profiles WHERE user_id = 1").fetchone()
        == ("-1001234567890", 120, 35),
        "Account progress and primary group must be owned by the Telegram account",
    )

    db.executemany(
        "INSERT INTO account_characters (id, user_id, character_id, stage, is_active) VALUES (?, ?, ?, ?, ?)",
        [
            ("char-1", 1, "kitten", "egg", 1),
            ("char-2", 1, "dragon", "baby", 0),
            ("char-3", 2, "dog", "egg", 1),
        ],
    )
    check(
        db.execute("SELECT COUNT(*) FROM account_characters WHERE user_id = 1").fetchone()[0] == 2,
        "An account must be able to keep multiple characters in its collection",
    )
    check(
        db.execute("SELECT COUNT(*) FROM account_characters WHERE user_id = 1 AND is_active = 1").fetchone()[0] == 1,
        "An account may have exactly one active character when one is selected",
    )
    try:
        db.execute(
            "INSERT INTO account_characters (id, user_id, character_id, is_active) VALUES ('char-4', 1, 'panda', 1)"
        )
    except sqlite3.IntegrityError:
        pass
    else:
        raise AssertionError("The schema must prevent two active characters for one account")

    db.execute(
        """INSERT INTO account_character_acquisitions
        (id, user_id, character_instance_id, character_id, source, idempotency_key)
        VALUES ('acq-starter-1', 1, 'char-1', 'kitten', 'starter_selection', 'starter-selection:1')"""
    )
    check(
        db.execute("SELECT character_id, source FROM account_character_acquisitions WHERE user_id = 1").fetchone()
        == ("kitten", "starter_selection"),
        "Starter ownership must have a durable account-owned acquisition history record",
    )
    try:
        db.execute(
            """INSERT INTO account_character_acquisitions
            (id, user_id, character_instance_id, character_id, source, idempotency_key)
            VALUES ('acq-starter-duplicate', 1, 'char-2', 'dragon', 'starter_selection', 'starter-selection:1-retry')"""
        )
    except sqlite3.IntegrityError:
        pass
    else:
        raise AssertionError("An account must have at most one starter-selection acquisition")
    try:
        db.execute(
            """INSERT INTO account_character_acquisitions
            (id, user_id, character_instance_id, character_id, source, idempotency_key)
            VALUES ('acq-idempotency-duplicate', 2, 'char-3', 'dog', 'future_reward', 'starter-selection:1')"""
        )
    except sqlite3.IntegrityError:
        pass
    else:
        raise AssertionError("Character acquisition idempotency keys must be unique")
    try:
        db.execute(
            """INSERT INTO account_character_acquisitions
            (id, user_id, character_instance_id, character_id, source, idempotency_key)
            VALUES ('acq-invalid-user', 99, 'unknown-char', 'ghost', 'future_reward', 'future:invalid-user')"""
        )
    except sqlite3.IntegrityError:
        pass
    else:
        raise AssertionError("Acquisition history must reference a real account")
    db.execute(
        """INSERT INTO account_character_acquisitions
        (id, user_id, character_instance_id, character_id, source, idempotency_key)
        VALUES ('acq-future-source', 1, 'char-2', 'dragon', 'future_reward', 'future-reward:1')"""
    )
    check(
        db.execute("SELECT COUNT(*) FROM account_character_acquisitions WHERE user_id = 1").fetchone()[0] == 2,
        "Acquisition history must support future source types without enabling their grant flows",
    )

    db.execute("INSERT INTO account_coin_wallets (user_id, balance) VALUES (1, 25)")
    db.execute(
        "INSERT INTO account_coin_ledger (id, user_id, amount, reason, idempotency_key) VALUES ('coin-1', 1, 25, 'test_credit', 'test-credit-1')"
    )
    try:
        db.execute("UPDATE account_coin_wallets SET balance = -1 WHERE user_id = 1")
    except sqlite3.IntegrityError:
        pass
    else:
        raise AssertionError("Account Coins balance must never become negative")

    db.execute("UPDATE account_coin_wallets SET balance = 500 WHERE user_id = 1")
    check(
        evolve_account_character(db, 1, "char-1", "egg", "baby", 100, "evolution-test-1") == 1,
        "An active account character should evolve once when the wallet can cover the approved price",
    )
    check(
        db.execute("SELECT stage FROM account_characters WHERE id = 'char-1'").fetchone()[0] == "baby"
        and db.execute("SELECT balance FROM account_coin_wallets WHERE user_id = 1").fetchone()[0] == 400,
        "Evolution must update the account character stage and deduct the matching Coins amount",
    )
    check(
        evolve_account_character(db, 1, "char-1", "egg", "baby", 100, "evolution-test-1") == 0
        and db.execute("SELECT balance FROM account_coin_wallets WHERE user_id = 1").fetchone()[0] == 400,
        "An evolution retry must not deduct Coins twice",
    )
    db.execute("UPDATE account_coin_wallets SET balance = 99 WHERE user_id = 1")
    check(
        evolve_account_character(db, 1, "char-1", "baby", "child", 250, "evolution-test-insufficient") == 0
        and db.execute("SELECT stage FROM account_characters WHERE id = 'char-1'").fetchone()[0] == "baby"
        and db.execute("SELECT balance FROM account_coin_wallets WHERE user_id = 1").fetchone()[0] == 99,
        "An insufficient balance must not change the character stage or wallet",
    )
    db.execute("UPDATE account_characters SET is_active = 0 WHERE user_id = 1 AND is_active = 1")
    db.execute("UPDATE account_characters SET is_active = 1 WHERE id = 'char-2' AND user_id = 1")
    check(
        db.execute("SELECT id FROM account_characters WHERE user_id = 1 AND is_active = 1").fetchone()[0] == "char-2",
        "Active character switching must leave exactly the selected account character active",
    )

    db.execute(
        "INSERT INTO account_daily_message_usage (user_id, usage_date, counted_messages) VALUES (1, '2026-12-23', 5000)"
    )
    check(
        db.execute("SELECT counted_messages FROM account_daily_message_usage WHERE user_id = 1 AND usage_date = '2026-12-23'").fetchone()[0] == 5000,
        "Daily message usage must be scoped to an account and a usage date",
    )
    db.execute(
        "INSERT INTO telegram_group_memberships (user_id, chat_id, chat_title, chat_type) VALUES (1, '-1001234567890', 'HESUMI group', 'supergroup')"
    )
    check(
        db.execute("SELECT chat_title, chat_type FROM telegram_group_memberships WHERE user_id = 1 AND chat_id = '-1001234567890'").fetchone()
        == ("HESUMI group", "supergroup"),
        "Group membership must be scoped to the Telegram account and chat",
    )
    check(
        db.execute("SELECT time_zone FROM account_profiles WHERE user_id = 1").fetchone()[0] == "UTC",
        "Account timezone must have a safe UTC default",
    )
    db.execute("UPDATE account_profiles SET time_zone = 'Europe/Amsterdam', time_zone_set_at = CURRENT_TIMESTAMP WHERE user_id = 1")
    check(
        db.execute("SELECT time_zone FROM account_profiles WHERE user_id = 1").fetchone()[0] == "Europe/Amsterdam",
        "Account timezone must be stored server-side",
    )

    db.execute(
        "INSERT INTO telegram_group_settings (chat_id, time_zone, time_zone_set_by_user_id) VALUES ('-1001234567890', 'Europe/Amsterdam', 1)"
    )
    db.execute(
        "INSERT INTO account_message_usage_state (user_id, time_zone, usage_date, counted_messages, reset_at_ms) VALUES (1, 'Europe/Amsterdam', '2026-12-23', 12, 1798066800000)"
    )
    db.execute(
        "INSERT INTO telegram_group_message_usage_state (chat_id, time_zone, usage_date, counted_messages, reset_at_ms) VALUES ('-1001234567890', 'Europe/Amsterdam', '2026-12-23', 12, 1798066800000)"
    )
    check(
        db.execute("SELECT counted_messages FROM account_message_usage_state WHERE user_id = 1").fetchone()[0] == 12
        and db.execute("SELECT counted_messages FROM telegram_group_message_usage_state WHERE chat_id = '-1001234567890'").fetchone()[0] == 12,
        "Free and Plus usage state must be stored in distinct account and group scopes",
    )

    db.execute(
        """INSERT INTO account_plus_subscriptions
        (id, user_id, provider, status, starts_at, expires_at, telegram_payment_charge_id, idempotency_key)
        VALUES ('plus-1', 1, 'telegram_stars', 'active', '2026-12-01 00:00:00', '2027-01-01 00:00:00', 'stars-charge-1', 'stars-invoice-1')"""
    )
    try:
        db.execute(
            """INSERT INTO account_plus_subscriptions
            (id, user_id, provider, status, starts_at, expires_at, telegram_payment_charge_id, idempotency_key)
            VALUES ('plus-duplicate', 2, 'telegram_stars', 'active', '2026-12-01 00:00:00', '2027-01-01 00:00:00', 'stars-charge-1', 'stars-invoice-2')"""
        )
    except sqlite3.IntegrityError:
        pass
    else:
        raise AssertionError("Telegram Stars payment charge IDs must be unique to prevent duplicate Plus grants")
    db.execute("UPDATE account_profiles SET primary_group_id = '-1001234567890' WHERE user_id = 2")
    db.execute(
        """INSERT INTO account_plus_subscriptions
        (id, user_id, provider, status, starts_at, expires_at, telegram_payment_charge_id, idempotency_key)
        VALUES ('plus-2', 2, 'telegram_stars', 'active', '2026-12-01 00:00:00', '2027-01-01 00:00:00', 'stars-charge-2', 'stars-invoice-2')"""
    )
    try:
        db.execute(
            """INSERT INTO account_plus_subscriptions
            (id, user_id, provider, status, starts_at, expires_at, telegram_payment_charge_id, idempotency_key)
            VALUES ('plus-idempotency-duplicate', 3, 'telegram_stars', 'active', '2026-12-01 00:00:00', '2027-01-01 00:00:00', 'stars-charge-3', 'stars-invoice-2')"""
        )
    except sqlite3.IntegrityError:
        pass
    else:
        raise AssertionError("Telegram Stars idempotency keys must be unique to prevent repeated subscription grants")

    # Telegram Stars order/payment ledger: enforce one charge and one update per paid order.
    wallet_before_stars = db.execute("SELECT balance FROM account_coin_wallets WHERE user_id = 1").fetchone()[0]
    db.execute(
        """INSERT INTO telegram_star_orders
        (id, user_id, payload, amount, currency, status, expires_at, invoice_url)
        VALUES ('stars-order-1', 1, 'hesumi_plus_v1:order-1:secret', 200, 'XTR', 'pending',
                datetime('now', '+15 minutes'), 'https://t.me/$test')"""
    )
    db.execute(
        """INSERT INTO telegram_star_precheckout_queries (query_id, order_id, user_id, approved)
        VALUES ('precheckout-1', 'stars-order-1', 1, 1)"""
    )
    try:
        db.execute(
            "INSERT INTO telegram_star_precheckout_queries (query_id, order_id, user_id, approved) VALUES ('precheckout-duplicate-order', 'stars-order-1', 1, 1)"
        )
    except sqlite3.IntegrityError:
        pass
    else:
        raise AssertionError("A Stars invoice payload must have at most one approved pre-checkout")
    db.execute("SAVEPOINT stars_payment_atomicity")
    db.execute(
        """INSERT OR IGNORE INTO telegram_star_payments
        (id, order_id, user_id, telegram_payment_charge_id, update_id, amount, currency, status)
        SELECT 'stars-payment-1', id, user_id, 'charge-1', 9001, 200, 'XTR', 'paid'
        FROM telegram_star_orders WHERE id = 'stars-order-1' AND status = 'pending'
          AND EXISTS (SELECT 1 FROM telegram_star_precheckout_queries
                      WHERE order_id = 'stars-order-1' AND user_id = 1 AND approved = 1)"""
    )
    db.execute(
        "UPDATE telegram_star_orders SET status = 'paid', paid_at = CURRENT_TIMESTAMP WHERE id = 'stars-order-1' AND status = 'pending' AND changes() = 1"
    )
    db.execute(
        """INSERT INTO account_plus_subscriptions
        (id, user_id, provider, status, starts_at, expires_at, telegram_payment_charge_id, idempotency_key)
        SELECT 'plus-stars-1', 1, 'telegram_stars', 'active', CURRENT_TIMESTAMP,
          datetime(MAX(unixepoch('now'), COALESCE((
            SELECT MAX(unixepoch(expires_at)) FROM account_plus_subscriptions
            WHERE user_id = 1 AND status = 'active' AND expires_at > CURRENT_TIMESTAMP
          ), unixepoch('now'))) + 2592000, 'unixepoch'),
          'charge-1', 'telegram-stars-order:stars-order-1'
        WHERE changes() = 1"""
    )
    db.execute(
        """INSERT INTO account_coin_ledger (id, user_id, amount, reason, idempotency_key)
        SELECT 'plus-coins-1', 1, 250, 'plus_monthly_purchase', 'plus-coins:stars-order-1'
        WHERE changes() = 1"""
    )
    db.execute(
        """INSERT INTO account_coin_wallets (user_id, balance)
        SELECT 1, 250 WHERE changes() = 1
        ON CONFLICT(user_id) DO UPDATE SET balance = account_coin_wallets.balance + 250"""
    )
    db.execute("RELEASE SAVEPOINT stars_payment_atomicity")
    db.commit()
    check(db.execute("SELECT status FROM telegram_star_orders WHERE id = 'stars-order-1'").fetchone()[0] == "paid",
          "A confirmed Stars order must be marked paid")
    check(db.execute("SELECT COUNT(*) FROM telegram_star_payments WHERE telegram_payment_charge_id = 'charge-1'").fetchone()[0] == 1,
          "Telegram charge IDs must be unique")
    check(db.execute("SELECT COUNT(*) FROM account_plus_subscriptions WHERE telegram_payment_charge_id = 'charge-1'").fetchone()[0] == 1,
          "A successful charge must create exactly one Plus entitlement")
    check(db.execute("SELECT amount FROM account_coin_ledger WHERE idempotency_key = 'plus-coins:stars-order-1'").fetchone()[0] == 250,
          "A Plus purchase must grant its approved one-time renewal reward once")
    # A second manual payment during an active period extends from the old expiry.
    old_expiry = db.execute("SELECT expires_at FROM account_plus_subscriptions WHERE telegram_payment_charge_id = 'charge-1'").fetchone()[0]
    db.execute(
        """INSERT INTO telegram_star_orders
        (id, user_id, payload, amount, currency, status, expires_at, invoice_url)
        VALUES ('stars-order-2', 1, 'hesumi_plus_v1:order-2:secret', 200, 'XTR', 'pending',
                datetime('now', '+15 minutes'), 'https://t.me/$test')"""
    )
    db.execute(
        "INSERT INTO telegram_star_precheckout_queries (query_id, order_id, user_id, approved) VALUES ('precheckout-2', 'stars-order-2', 1, 1)"
    )
    db.execute("SAVEPOINT stars_renewal_atomicity")
    db.execute(
        """INSERT OR IGNORE INTO telegram_star_payments
        (id, order_id, user_id, telegram_payment_charge_id, update_id, amount, currency, status)
        SELECT 'stars-payment-2', id, user_id, 'charge-2', 9002, 200, 'XTR', 'paid'
        FROM telegram_star_orders WHERE id = 'stars-order-2' AND status = 'pending'
          AND EXISTS (SELECT 1 FROM telegram_star_precheckout_queries WHERE order_id = 'stars-order-2' AND approved = 1)"""
    )
    db.execute(
        "UPDATE telegram_star_orders SET status = 'paid', paid_at = CURRENT_TIMESTAMP WHERE id = 'stars-order-2' AND status = 'pending' AND changes() = 1"
    )
    db.execute(
        """INSERT INTO account_plus_subscriptions
        (id, user_id, provider, status, starts_at, expires_at, telegram_payment_charge_id, idempotency_key)
        SELECT 'plus-stars-2', 1, 'telegram_stars', 'active', CURRENT_TIMESTAMP,
          datetime(MAX(unixepoch('now'), COALESCE((
            SELECT MAX(unixepoch(expires_at)) FROM account_plus_subscriptions
            WHERE user_id = 1 AND status = 'active' AND expires_at > CURRENT_TIMESTAMP
          ), unixepoch('now'))) + 2592000, 'unixepoch'),
          'charge-2', 'telegram-stars-order:stars-order-2'
        WHERE changes() = 1"""
    )
    db.execute(
        "INSERT INTO account_coin_ledger (id, user_id, amount, reason, idempotency_key) SELECT 'plus-coins-2', 1, 250, 'plus_monthly_purchase', 'plus-coins:stars-order-2' WHERE changes() = 1"
    )
    db.execute(
        "INSERT INTO account_coin_wallets (user_id, balance) SELECT 1, 250 WHERE changes() = 1 ON CONFLICT(user_id) DO UPDATE SET balance = account_coin_wallets.balance + 250"
    )
    db.execute("RELEASE SAVEPOINT stars_renewal_atomicity")
    new_expiry = db.execute("SELECT expires_at FROM account_plus_subscriptions WHERE telegram_payment_charge_id = 'charge-2'").fetchone()[0]
    check(new_expiry > old_expiry, "A manual renewal during an active period must preserve unused days")
    check(db.execute("SELECT balance FROM account_coin_wallets WHERE user_id = 1").fetchone()[0] == wallet_before_stars + 500,
          "Each distinct successful Plus purchase must grant 250 Coins once")
    check(db.execute("SELECT COUNT(*) FROM account_coin_ledger WHERE reason = 'plus_monthly_purchase' AND user_id = 1").fetchone()[0] == 2,
          "Each distinct Plus order must have one idempotent Coins ledger entry")

    # A refund revokes only the entitlement purchased by that charge.
    db.execute(
        "UPDATE telegram_star_payments SET status = 'refunded', refunded_at = CURRENT_TIMESTAMP WHERE telegram_payment_charge_id = 'charge-1' AND status = 'paid'"
    )
    db.execute(
        "UPDATE account_plus_subscriptions SET status = 'revoked', updated_at = CURRENT_TIMESTAMP WHERE telegram_payment_charge_id = 'charge-1' AND status = 'active'"
    )
    check(db.execute("SELECT status FROM account_plus_subscriptions WHERE telegram_payment_charge_id = 'charge-1'").fetchone()[0] == "revoked",
          "A refunded Stars payment must revoke its matching Plus period")
    check(db.execute("SELECT status FROM account_plus_subscriptions WHERE telegram_payment_charge_id = 'charge-2'").fetchone()[0] == "active",
          "Refunding an older charge must not revoke a later separately paid period")
    check(db.execute("SELECT status FROM telegram_star_payments WHERE telegram_payment_charge_id = 'charge-1'").fetchone()[0] == "refunded",
          "Refund history must remain in the payment ledger")

    try:
        db.execute(
            """INSERT INTO telegram_star_payments
            (id, order_id, user_id, telegram_payment_charge_id, update_id, amount, currency, status)
            VALUES ('stars-payment-duplicate', 'stars-order-1', 1, 'charge-1', 9002, 200, 'XTR', 'paid')"""
        )
    except sqlite3.IntegrityError:
        pass
    else:
        raise AssertionError("A Telegram Stars charge cannot be reused")
    try:
        db.execute(
            """INSERT INTO telegram_star_payments
            (id, order_id, user_id, telegram_payment_charge_id, update_id, amount, currency, status)
            VALUES ('stars-payment-duplicate-update', 'stars-order-1', 1, 'charge-2', 9001, 200, 'XTR', 'paid')"""
        )
    except sqlite3.IntegrityError:
        pass
    else:
        raise AssertionError("A Telegram payment update ID cannot be reused")
    try:
        db.execute(
            """INSERT INTO telegram_star_orders
            (id, user_id, payload, amount, currency, status, expires_at)
            VALUES ('stars-order-bad-price', 1, 'bad-price', 199, 'XTR', 'pending', datetime('now', '+15 minutes'))"""
        )
    except sqlite3.IntegrityError:
        pass
    else:
        raise AssertionError("Telegram Stars Plus orders must have the fixed 200 XTR price")

    # Exercise the same conditional UPSERT pattern used by the Worker. SQLite serializes
    # these statements in D1 batches; a repeated update/message cannot consume the counter twice.
    account_counter_sql = """INSERT INTO account_message_usage_state (user_id, time_zone, usage_date, counted_messages, reset_at_ms)
      SELECT ?, ?, ?, 1, ? WHERE changes() = 1
        AND EXISTS (SELECT 1 FROM account_profiles WHERE user_id = ? AND time_zone = ?)
      ON CONFLICT(user_id) DO UPDATE SET
        usage_date = CASE WHEN account_message_usage_state.reset_at_ms <= ? THEN excluded.usage_date ELSE account_message_usage_state.usage_date END,
        counted_messages = CASE WHEN account_message_usage_state.reset_at_ms <= ? THEN 1 ELSE account_message_usage_state.counted_messages + 1 END,
        reset_at_ms = CASE WHEN account_message_usage_state.reset_at_ms <= ? THEN excluded.reset_at_ms ELSE account_message_usage_state.reset_at_ms END,
        time_zone = excluded.time_zone, updated_at = CURRENT_TIMESTAMP
      WHERE CASE WHEN account_message_usage_state.reset_at_ms <= ? THEN 0 ELSE account_message_usage_state.counted_messages END < 5000"""
    # Reset the seed state to verify the exact 5,000-message cap.
    db.execute("DELETE FROM account_message_usage_state WHERE user_id = 1")
    db.execute("UPDATE account_profiles SET total_counted_messages = 0, pending_messages = 0 WHERE user_id = 1")
    now_ms, reset_at = 1000, 9999999999999
    for message_number in range(5001):
        update_id = 700000 + message_number
        message_id = 20000 + message_number
        db.execute("INSERT OR IGNORE INTO telegram_processed_updates (update_id) VALUES (?)", (update_id,))
        db.execute(
            """INSERT OR IGNORE INTO telegram_counted_messages
            (update_id, chat_id, message_id, user_id, usage_scope, usage_date, counted)
            SELECT ?, '-1001234567890', ?, 1, 'account', '2026-12-23', 0 WHERE changes() = 1""",
            (update_id, message_id),
        )
        db.execute(account_counter_sql, (1, "Europe/Amsterdam", "2026-12-23", reset_at, 1, "Europe/Amsterdam", now_ms, now_ms, now_ms, now_ms))
        db.execute("UPDATE telegram_counted_messages SET counted = 1 WHERE update_id = ? AND changes() = 1", (update_id,))
        db.execute(
            "UPDATE account_profiles SET total_counted_messages = total_counted_messages + 1, pending_messages = pending_messages + 1 WHERE user_id = 1 AND changes() = 1"
        )
    check(
        db.execute("SELECT counted_messages FROM account_message_usage_state WHERE user_id = 1").fetchone()[0] == 5000,
        "Free counter must stop exactly at 5,000 without exceeding the cap",
    )
    check(
        db.execute("SELECT total_counted_messages, pending_messages FROM account_profiles WHERE user_id = 1").fetchone() == (5000, 5000),
        "Only messages accepted by the Free counter may increase account progress totals",
    )

    # Repeated Telegram update IDs and duplicate chat/message IDs must be harmless.
    db.execute("INSERT OR IGNORE INTO telegram_processed_updates (update_id) VALUES (700000)")
    db.execute(
        """INSERT OR IGNORE INTO telegram_counted_messages
        (update_id, chat_id, message_id, user_id, usage_scope, usage_date, counted)
        SELECT 900001, '-1001234567890', 20000, 1, 'account', '2026-12-23', 0 WHERE changes() = 1"""
    )
    db.execute(account_counter_sql, (1, "Europe/Amsterdam", "2026-12-23", reset_at, 1, "Europe/Amsterdam", now_ms, now_ms, now_ms, now_ms))
    check(
        db.execute("SELECT counted_messages FROM account_message_usage_state WHERE user_id = 1").fetchone()[0] == 5000,
        "Duplicate update/message delivery must not increase the daily counter",
    )

    db.execute("DELETE FROM telegram_group_message_usage_state WHERE chat_id = '-1001234567890'")
    group_counter_sql = """INSERT INTO telegram_group_message_usage_state (chat_id, time_zone, usage_date, counted_messages, reset_at_ms)
      SELECT ?, ?, ?, 1, ? WHERE changes() = 1
        AND EXISTS (SELECT 1 FROM telegram_group_settings WHERE chat_id = ? AND time_zone = ?)
        AND EXISTS (SELECT 1 FROM account_plus_subscriptions s JOIN account_profiles p ON p.user_id = s.user_id
          WHERE p.primary_group_id = ? AND s.provider = 'telegram_stars' AND s.status = 'active'
            AND s.starts_at <= CURRENT_TIMESTAMP AND s.expires_at > CURRENT_TIMESTAMP)
      ON CONFLICT(chat_id) DO UPDATE SET
        usage_date = CASE WHEN telegram_group_message_usage_state.reset_at_ms <= ? THEN excluded.usage_date ELSE telegram_group_message_usage_state.usage_date END,
        counted_messages = CASE WHEN telegram_group_message_usage_state.reset_at_ms <= ? THEN 1 ELSE telegram_group_message_usage_state.counted_messages + 1 END,
        reset_at_ms = CASE WHEN telegram_group_message_usage_state.reset_at_ms <= ? THEN excluded.reset_at_ms ELSE telegram_group_message_usage_state.reset_at_ms END,
        time_zone = excluded.time_zone, updated_at = CURRENT_TIMESTAMP
      WHERE CASE WHEN telegram_group_message_usage_state.reset_at_ms <= ? THEN 0 ELSE telegram_group_message_usage_state.counted_messages END < 7500"""
    for message_number in range(7501):
        update_id = 800000 + message_number
        message_id = 40000 + message_number
        db.execute("INSERT OR IGNORE INTO telegram_processed_updates (update_id) VALUES (?)", (update_id,))
        db.execute(
            """INSERT OR IGNORE INTO telegram_counted_messages
            (update_id, chat_id, message_id, user_id, usage_scope, usage_date, counted)
            SELECT ?, '-1001234567890', ?, 1, 'group', '2026-12-23', 0 WHERE changes() = 1""",
            (update_id, message_id),
        )
        db.execute(group_counter_sql, ("-1001234567890", "Europe/Amsterdam", "2026-12-23", reset_at, "-1001234567890", "Europe/Amsterdam", "-1001234567890", now_ms, now_ms, now_ms, now_ms))
        db.execute("UPDATE telegram_counted_messages SET counted = 1 WHERE update_id = ? AND changes() = 1", (update_id,))
    check(
        db.execute("SELECT counted_messages FROM telegram_group_message_usage_state WHERE chat_id = '-1001234567890'").fetchone()[0] == 7500,
        "The Plus group counter must stop at 7,500 regardless of how many Plus accounts exist",
    )

    db.execute("INSERT INTO account_blocks (blocker_user_id, blocked_user_id) VALUES (1, 2)")
    check(
        db.execute(
            "SELECT COUNT(*) FROM account_blocks WHERE (blocker_user_id = 1 AND blocked_user_id = 2) OR (blocker_user_id = 2 AND blocked_user_id = 1)"
        ).fetchone()[0] == 1,
        "An account block must exclude the two accounts from mutual matching",
    )
    try:
        db.execute("INSERT INTO account_blocks (blocker_user_id, blocked_user_id) VALUES (1, 1)")
    except sqlite3.IntegrityError:
        pass
    else:
        raise AssertionError("An account must not block itself")
    db.execute("DELETE FROM account_blocks WHERE blocker_user_id = 1 AND blocked_user_id = 2")
    check(db.execute("SELECT COUNT(*) FROM account_blocks").fetchone()[0] == 0, "An account must be able to remove its own block")
    db.execute("INSERT INTO telegram_processed_updates (update_id) VALUES (987654321)")
    try:
        db.execute("INSERT INTO telegram_processed_updates (update_id) VALUES (987654321)")
    except sqlite3.IntegrityError:
        pass
    else:
        raise AssertionError("Telegram update IDs must be unique for idempotent processing")

    check(not db.execute("PRAGMA foreign_key_check").fetchall(), "Account-owned schema must preserve foreign-key integrity")


def apply_migrations(db: sqlite3.Connection) -> None:
    db.execute("PRAGMA foreign_keys = ON")
    migrations = sorted((ROOT / "database" / "migrations").glob("*.sql"))
    check(len(migrations) == 17, f"Expected 17 migrations, found {len(migrations)}")
    for migration in migrations:
        db.executescript(migration.read_text(encoding="utf-8"))
    violations = db.execute("PRAGMA foreign_key_check").fetchall()
    check(not violations, f"Foreign key violations: {violations}")



def validate_worker_config() -> None:
    config_path = ROOT / "apps" / "api" / "wrangler.toml"
    config = tomllib.loads(config_path.read_text(encoding="utf-8"))
    crons = config.get("triggers", {}).get("crons", [])
    check("17 3 * * *" in crons, "Worker must schedule Telegram update cleanup")
    database = config.get("d1_databases", [{}])[0]
    check(database.get("binding") == "DB", "Worker D1 binding must remain DB")
    check(database.get("migrations_dir") == "../../database/migrations", "Worker must use the repository migration directory")


def create_pair(db: sqlite3.Connection, pair_id: str, owner_id: int, pet_id: str, invite_hash: str) -> None:
    db.execute(
        "INSERT INTO pairs (id, invite_code_hash, invite_expires_at) VALUES (?, ?, datetime('now', '+7 days'))",
        (pair_id, invite_hash),
    )
    db.execute("INSERT INTO pair_members (pair_id, user_id, role) VALUES (?, ?, 'owner')", (pair_id, owner_id))
    db.execute(
        "INSERT INTO pets (id, pair_id, name, species, stage) VALUES (?, ?, 'Mochi', 'sproutling', 'egg')",
        (pet_id, pair_id),
    )
    db.execute("INSERT INTO wallets (pair_id, balance) VALUES (?, 0)", (pair_id,))


def accept_invite(db: sqlite3.Connection, pair_id: str, user_id: int, invite_hash: str) -> int:
    db.execute(
        """INSERT OR IGNORE INTO pair_members (pair_id, user_id, role)
        SELECT p.id, ?, 'partner' FROM pairs p
        WHERE p.id = ? AND p.invite_code_hash = ? AND p.status = 'pending'
        AND p.invite_expires_at > CURRENT_TIMESTAMP
        AND (SELECT COUNT(*) FROM pair_members pm WHERE pm.pair_id = p.id) = 1
        AND NOT EXISTS (SELECT 1 FROM pair_members mine WHERE mine.user_id = ?)""",
        (user_id, pair_id, invite_hash, user_id),
    )
    return db.execute("SELECT changes()").fetchone()[0]


def care(db: sqlite3.Connection, pair_id: str, actor_id: int, action: str, key: str) -> int:
    db.execute(
        """INSERT OR IGNORE INTO pet_actions (idempotency_key, pair_id, actor_user_id, action)
        SELECT ?, p.id, ?, ? FROM pairs p
        WHERE p.id = ? AND p.status = 'active'
        AND NOT EXISTS (SELECT 1 FROM pet_actions recent WHERE recent.pair_id = p.id
          AND recent.action = ? AND recent.created_at > datetime('now', '-30 seconds'))
        AND (SELECT COUNT(*) FROM pet_actions daily WHERE daily.pair_id = p.id
          AND daily.created_at >= datetime('now', 'start of day')) < 20""",
        (key, actor_id, action, pair_id, action),
    )
    inserted = db.execute("SELECT changes()").fetchone()[0]
    db.execute(
        """UPDATE pets SET
          hunger = MIN(100, MAX(0, hunger + CASE ? WHEN 'feed' THEN -20 WHEN 'rest' THEN 5 WHEN 'play' THEN 10 ELSE 0 END)),
          happiness = MIN(100, MAX(0, happiness + CASE ? WHEN 'play' THEN 20 WHEN 'feed' THEN 2 ELSE 0 END)),
          energy = MIN(100, MAX(0, energy + CASE ? WHEN 'rest' THEN 25 WHEN 'play' THEN -10 ELSE 0 END)),
          xp = xp + CASE ? WHEN 'play' THEN 4 WHEN 'feed' THEN 3 ELSE 2 END,
          level = MAX(level, CAST((xp + CASE ? WHEN 'play' THEN 4 WHEN 'feed' THEN 3 ELSE 2 END) / 100 AS INTEGER) + 1),
          stage = COALESCE((SELECT es.stage FROM evolution_stages es WHERE es.species = pets.species
            AND es.min_level <= MAX(level, CAST((xp + CASE ? WHEN 'play' THEN 4 WHEN 'feed' THEN 3 ELSE 2 END) / 100 AS INTEGER) + 1)
            ORDER BY es.min_level DESC LIMIT 1), stage),
          updated_at = CURRENT_TIMESTAMP
        WHERE pair_id = (SELECT pair_id FROM pet_actions WHERE idempotency_key = ?) AND changes() = 1""",
        (action, action, action, action, action, action, key),
    )
    db.execute(
        """INSERT OR IGNORE INTO ledger (id, pair_id, actor_user_id, amount, reason, idempotency_key)
        SELECT ?, pair_id, actor_user_id, 1, 'pet_action:' || action, 'pet-action:' || idempotency_key
        FROM pet_actions WHERE idempotency_key = ? AND changes() = 1""",
        (str(uuid.uuid4()), key),
    )
    db.execute(
        """UPDATE wallets SET balance = balance + 1, updated_at = CURRENT_TIMESTAMP
        WHERE pair_id = (SELECT pair_id FROM pet_actions WHERE idempotency_key = ?) AND changes() = 1""",
        (key,),
    )
    return inserted


def complete_daily_quest(db: sqlite3.Connection, pair_id: str, actor_id: int, code: str, action: str, key: str) -> int:
    db.execute(
        """INSERT OR IGNORE INTO quest_completions (id, quest_id, pair_id, completed_by, idempotency_key)
        SELECT ?, q.id, pm.pair_id, ?, ? FROM quests q
        JOIN pair_members pm ON pm.user_id = ? JOIN pairs p ON p.id = pm.pair_id
        WHERE q.code = ? AND q.active = 1 AND p.status = 'active'
        AND (? IS NULL OR EXISTS (SELECT 1 FROM pet_actions pa WHERE pa.pair_id = pm.pair_id
          AND pa.action = q.required_action AND pa.created_at >= datetime('now', 'start of day')))""",
        (str(uuid.uuid4()), actor_id, key, actor_id, code, action),
    )
    inserted = db.execute("SELECT changes()").fetchone()[0]
    db.execute(
        """UPDATE pets SET
          xp = xp + (SELECT q.reward_xp FROM quests q JOIN quest_completions qc ON qc.quest_id = q.id WHERE qc.idempotency_key = ?),
          level = MAX(level, CAST((xp + (SELECT q.reward_xp FROM quests q JOIN quest_completions qc ON qc.quest_id = q.id WHERE qc.idempotency_key = ?)) / 100 AS INTEGER) + 1),
          stage = COALESCE((SELECT es.stage FROM evolution_stages es WHERE es.species = pets.species
            AND es.min_level <= MAX(level, CAST((xp + (SELECT q.reward_xp FROM quests q JOIN quest_completions qc ON qc.quest_id = q.id WHERE qc.idempotency_key = ?)) / 100 AS INTEGER) + 1)
            ORDER BY es.min_level DESC LIMIT 1), stage),
          updated_at = CURRENT_TIMESTAMP
        WHERE pair_id = (SELECT pair_id FROM quest_completions WHERE idempotency_key = ?) AND changes() = 1""",
        (key, key, key, key),
    )
    db.execute(
        """INSERT OR IGNORE INTO ledger (id, pair_id, actor_user_id, amount, reason, idempotency_key)
        SELECT ?, qc.pair_id, qc.completed_by, q.reward_coins, 'quest:' || q.code,
          'quest-reward:' || qc.idempotency_key
        FROM quest_completions qc JOIN quests q ON q.id = qc.quest_id
        WHERE qc.idempotency_key = ? AND changes() = 1""",
        (str(uuid.uuid4()), key),
    )
    db.execute(
        """UPDATE wallets SET balance = balance + (SELECT q.reward_coins FROM quests q
          JOIN quest_completions qc ON qc.quest_id = q.id WHERE qc.idempotency_key = ?),
          updated_at = CURRENT_TIMESTAMP
        WHERE pair_id = (SELECT pair_id FROM quest_completions WHERE idempotency_key = ?) AND changes() = 1""",
        (key, key),
    )
    return inserted



def purchase_item(db: sqlite3.Connection, pair_id: str, actor_id: int, code: str, key: str) -> int:
    db.execute(
        """INSERT OR IGNORE INTO shop_purchases (idempotency_key, pair_id, actor_user_id, item_id, price_coins)
        SELECT ?, pm.pair_id, ?, i.id, i.price_coins FROM items i
        JOIN pair_members pm ON pm.user_id = ? JOIN pairs p ON p.id = pm.pair_id
        JOIN wallets w ON w.pair_id = p.id
        WHERE i.code = ? AND i.active = 1 AND p.status = 'active' AND w.balance >= i.price_coins
        AND (i.stackable = 1 OR NOT EXISTS (SELECT 1 FROM pair_inventory owned
          WHERE owned.pair_id = pm.pair_id AND owned.item_id = i.id))""",
        (key, actor_id, actor_id, code),
    )
    inserted = db.execute("SELECT changes()").fetchone()[0]
    db.execute(
        """UPDATE wallets SET balance = balance - (SELECT price_coins FROM shop_purchases WHERE idempotency_key = ?),
          updated_at = CURRENT_TIMESTAMP
        WHERE pair_id = (SELECT pair_id FROM shop_purchases WHERE idempotency_key = ?) AND changes() = 1
          AND balance >= (SELECT price_coins FROM shop_purchases WHERE idempotency_key = ?)""",
        (key, key, key),
    )
    db.execute(
        """INSERT INTO pair_inventory (pair_id, item_id, quantity)
        SELECT pair_id, item_id, 1 FROM shop_purchases WHERE idempotency_key = ? AND changes() = 1
        ON CONFLICT(pair_id, item_id) DO UPDATE SET quantity = pair_inventory.quantity + 1""",
        (key,),
    )
    db.execute(
        """INSERT OR IGNORE INTO ledger (id, pair_id, actor_user_id, amount, reason, idempotency_key)
        SELECT ?, sp.pair_id, sp.actor_user_id, -sp.price_coins, 'shop_purchase:' || i.code,
          'shop:' || sp.idempotency_key FROM shop_purchases sp JOIN items i ON i.id = sp.item_id
        WHERE sp.idempotency_key = ? AND sp.price_coins > 0 AND changes() = 1""",
        (str(uuid.uuid4()), key),
    )
    return inserted


def equip_item(db: sqlite3.Connection, actor_id: int, code: str) -> int:
    db.execute(
        """INSERT INTO pet_equipment (pair_id, slot, item_id)
        SELECT pi.pair_id, i.slot, i.id FROM items i JOIN pair_inventory pi ON pi.item_id = i.id
        JOIN pair_members pm ON pm.pair_id = pi.pair_id JOIN pairs p ON p.id = pi.pair_id
        WHERE pm.user_id = ? AND p.status = 'active' AND i.code = ? AND i.active = 1
          AND i.category IN ('clothing', 'accessory') AND i.slot IS NOT NULL AND pi.quantity > 0
        ON CONFLICT(pair_id, slot) DO UPDATE SET item_id = excluded.item_id, equipped_at = CURRENT_TIMESTAMP""",
        (actor_id, code),
    )
    return db.execute("SELECT changes()").fetchone()[0]



def place_furniture(db: sqlite3.Connection, actor_id: int, code: str, x: int, y: int, layer: int = 0, rotation: int = 0) -> int:
    db.execute(
        """INSERT INTO room_placements (id, pair_id, item_id, x, y, layer, rotation)
        SELECT ?, pi.pair_id, i.id, ?, ?, ?, ? FROM items i
        JOIN pair_inventory pi ON pi.item_id = i.id JOIN pair_members pm ON pm.pair_id = pi.pair_id
        JOIN pairs p ON p.id = pi.pair_id
        WHERE pm.user_id = ? AND p.status = 'active' AND i.code = ? AND i.category = 'furniture' AND pi.quantity > 0
        ON CONFLICT(pair_id, item_id) DO UPDATE SET x = excluded.x, y = excluded.y,
          layer = excluded.layer, rotation = excluded.rotation, updated_at = CURRENT_TIMESTAMP""",
        (str(uuid.uuid4()), x, y, layer, rotation, actor_id, code),
    )
    return db.execute("SELECT changes()").fetchone()[0]


def set_room_theme(db: sqlite3.Connection, pair_id: str, code: str, slot: str) -> int:
    item = db.execute(
        """SELECT i.id FROM items i JOIN pair_inventory pi ON pi.item_id = i.id AND pi.pair_id = ?
        WHERE i.code = ? AND i.category = ?""",
        (pair_id, code, slot),
    ).fetchone()
    if not item:
        return 0
    column = "wallpaper_item_id" if slot == "wallpaper" else "flooring_item_id"
    db.execute(
        f"INSERT INTO room_settings (pair_id, {column}) VALUES (?, ?) ON CONFLICT(pair_id) DO UPDATE SET {column} = excluded.{column}, updated_at = CURRENT_TIMESTAMP",
        (pair_id, item[0]),
    )
    return db.execute("SELECT changes()").fetchone()[0]



def evaluate_achievements(db: sqlite3.Connection, pair_id: str) -> None:
    for _ in range(3):
        stats = db.execute(
            """SELECT
              (SELECT COUNT(*) FROM pet_actions WHERE pair_id = ? AND action = 'feed') AS feed_actions,
              (SELECT COUNT(*) FROM pet_actions WHERE pair_id = ? AND action = 'play') AS play_actions,
              (SELECT COUNT(*) FROM pet_actions WHERE pair_id = ? AND action = 'rest') AS rest_actions,
              (SELECT COUNT(*) FROM pet_actions WHERE pair_id = ?) AS total_care,
              (SELECT COUNT(*) FROM quest_completions WHERE pair_id = ?) AS quests_completed,
              (SELECT COUNT(*) FROM pair_friendships WHERE status = 'accepted' AND (requester_pair_id = ? OR addressee_pair_id = ?)) AS friends,
              (SELECT level FROM pets WHERE pair_id = ?) AS pet_level""",
            (pair_id, pair_id, pair_id, pair_id, pair_id, pair_id, pair_id, pair_id),
        ).fetchone()
        db.execute(
            """INSERT OR IGNORE INTO pair_achievements (pair_id, achievement_id)
            SELECT ?, a.id FROM achievements a WHERE a.active = 1 AND
            CASE a.metric WHEN 'feed_actions' THEN ? WHEN 'play_actions' THEN ?
              WHEN 'rest_actions' THEN ? WHEN 'total_care' THEN ? WHEN 'quests_completed' THEN ?
              WHEN 'friends' THEN ? WHEN 'pet_level' THEN ? ELSE 0 END >= a.threshold""",
            (pair_id, *stats),
        )
        inserted = db.execute("SELECT changes()").fetchone()[0]
        db.execute(
            """UPDATE pets SET
              xp = xp + (SELECT COALESCE(SUM(a.reward_xp),0) FROM achievements a JOIN pair_achievements pa ON pa.achievement_id=a.id WHERE pa.pair_id=? AND pa.rewarded=0),
              level = MAX(level, CAST((xp + (SELECT COALESCE(SUM(a.reward_xp),0) FROM achievements a JOIN pair_achievements pa ON pa.achievement_id=a.id WHERE pa.pair_id=? AND pa.rewarded=0))/100 AS INTEGER)+1),
              stage = COALESCE((SELECT es.stage FROM evolution_stages es WHERE es.species=pets.species AND es.min_level<=MAX(level,CAST((xp+(SELECT COALESCE(SUM(a.reward_xp),0) FROM achievements a JOIN pair_achievements pa ON pa.achievement_id=a.id WHERE pa.pair_id=? AND pa.rewarded=0))/100 AS INTEGER)+1) ORDER BY es.min_level DESC LIMIT 1),stage),
              updated_at=CURRENT_TIMESTAMP WHERE pair_id=? AND changes()>0""",
            (pair_id, pair_id, pair_id, pair_id),
        )
        db.execute(
            """UPDATE wallets SET balance=balance+(SELECT COALESCE(SUM(a.reward_coins),0) FROM achievements a JOIN pair_achievements pa ON pa.achievement_id=a.id WHERE pa.pair_id=? AND pa.rewarded=0),
            updated_at=CURRENT_TIMESTAMP WHERE pair_id=? AND changes()=1""",
            (pair_id, pair_id),
        )
        db.execute(
            """INSERT OR IGNORE INTO ledger(id,pair_id,actor_user_id,amount,reason,idempotency_key)
            SELECT ?,pa.pair_id,NULL,a.reward_coins,'achievement:'||a.code,'achievement:'||pa.pair_id||':'||a.code
            FROM pair_achievements pa JOIN achievements a ON a.id=pa.achievement_id
            WHERE pa.pair_id=? AND pa.rewarded=0 AND a.reward_coins>0 AND changes()=1""",
            (str(uuid.uuid4()), pair_id),
        )
        db.execute("UPDATE pair_achievements SET rewarded=1 WHERE pair_id=? AND rewarded=0", (pair_id,))
        if inserted == 0:
            break
    db.commit()



def apply_needs_decay(db: sqlite3.Connection, pair_id: str) -> int:
    db.execute(
        """UPDATE pets SET
          hunger = MAX(0, hunger - CAST((julianday('now') - julianday(COALESCE(last_needs_update_at, created_at))) * 24 AS INTEGER) * 4),
          happiness = MAX(0, happiness - CAST((julianday('now') - julianday(COALESCE(last_needs_update_at, created_at))) * 24 AS INTEGER)),
          energy = MIN(100, energy + CAST((julianday('now') - julianday(COALESCE(last_needs_update_at, created_at))) * 24 AS INTEGER) * 2),
          last_needs_update_at = datetime(COALESCE(last_needs_update_at, created_at), '+' || CAST((julianday('now') - julianday(COALESCE(last_needs_update_at, created_at))) * 24 AS INTEGER) || ' hours'),
          updated_at = CURRENT_TIMESTAMP
        WHERE pair_id = ? AND CAST((julianday('now') - julianday(COALESCE(last_needs_update_at, created_at))) * 24 AS INTEGER) > 0""",
        (pair_id,),
    )
    return db.execute("SELECT changes()").fetchone()[0]


def main() -> None:
    db = sqlite3.connect(":memory:")
    validate_worker_config()
    apply_migrations(db)

    db.execute("INSERT INTO users (id, telegram_id, first_name) VALUES (1, '1001', 'Owner'), (2, '1002', 'Partner'), (3, '1003', 'Other')")
    validate_account_owned_schema(db)
    pair_id = str(uuid.uuid4())
    create_pair(db, pair_id, 1, str(uuid.uuid4()), "invite-hash")
    db.execute("UPDATE pets SET xp = 97, hunger = 50, happiness = 80, energy = 20, last_needs_update_at = datetime('now', '-3 hours') WHERE pair_id = ?", (pair_id,))
    check(apply_needs_decay(db, pair_id) == 1, "Elapsed pet needs should decay on access")
    check(db.execute("SELECT hunger, happiness, energy FROM pets WHERE pair_id = ?", (pair_id,)).fetchone() == (38, 77, 26), "Needs should decay/recover at the configured hourly rates")
    check(apply_needs_decay(db, pair_id) == 0, "Repeated reads within the same hour must not decay twice")

    check(accept_invite(db, pair_id, 2, "invite-hash") == 1, "Partner invitation should be accepted")
    db.execute(
        "UPDATE pairs SET status = 'active', activated_at = CURRENT_TIMESTAMP, invite_code_hash = NULL WHERE id = ? AND (SELECT COUNT(*) FROM pair_members WHERE pair_id = ?) = 2",
        (pair_id, pair_id),
    )
    check(db.execute("SELECT status FROM pairs WHERE id = ?", (pair_id,)).fetchone()[0] == "active", "Pair should become active")

    action_key = str(uuid.uuid4())
    check(care(db, pair_id, 2, "feed", action_key) == 1, "First care action should be inserted")
    check(care(db, pair_id, 2, "feed", action_key) == 0, "Retry must not insert a duplicate care action")
    pet = db.execute("SELECT hunger, xp, level, stage FROM pets WHERE pair_id = ?", (pair_id,)).fetchone()
    check(pet == (18, 100, 2, "baby"), f"Care action should update needs and trigger evolution: {pet}")
    check(db.execute("SELECT balance FROM wallets WHERE pair_id = ?", (pair_id,)).fetchone()[0] == 1, "Care retry must not duplicate coins")

    day = db.execute("SELECT date('now')").fetchone()[0]
    quest_key = f"quest:{pair_id}:daily_feed:{day}"
    check(complete_daily_quest(db, pair_id, 1, "daily_feed", "feed", quest_key) == 1, "First daily quest claim should succeed")
    check(complete_daily_quest(db, pair_id, 2, "daily_feed", "feed", quest_key) == 0, "Second pair member must not claim the same daily quest twice")
    pet = db.execute("SELECT xp, level, stage FROM pets WHERE pair_id = ?", (pair_id,)).fetchone()
    wallet = db.execute("SELECT balance FROM wallets WHERE pair_id = ?", (pair_id,)).fetchone()[0]
    check(pet == (105, 2, "baby"), f"Quest XP should be granted once: {pet}")
    check(wallet == 4, f"Quest coins should be granted once: {wallet}")
    check(db.execute("SELECT COUNT(*) FROM quest_completions WHERE pair_id = ?", (pair_id,)).fetchone()[0] == 1, "Only one daily quest completion should exist")

    other_pair = str(uuid.uuid4())
    create_pair(db, other_pair, 3, str(uuid.uuid4()), "other-invite")
    check(accept_invite(db, other_pair, 1, "other-invite") == 0, "A user must not join a second pair")
    check(db.execute("SELECT COUNT(*) FROM pair_members WHERE user_id = 1").fetchone()[0] == 1, "Pair membership must remain isolated")
    check(not db.execute("PRAGMA foreign_key_check").fetchall(), "Foreign keys must remain valid")

    db.executemany(
        "INSERT INTO items (id, code, name, category, slot, price_coins, stackable) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [
            ("item-hat", "straw-hat", "Straw Hat", "accessory", "head", 2, 0),
            ("item-cookie", "berry-cookie", "Berry Cookie", "consumable", None, 1, 1),
            ("item-lamp", "moon-lamp", "Moon Lamp", "furniture", None, 0, 0),
            ("item-wallpaper", "cloud-wallpaper", "Cloud Wallpaper", "wallpaper", None, 0, 0),
        ],
    )
    purchase_key = str(uuid.uuid4())
    check(purchase_item(db, pair_id, 1, "straw-hat", purchase_key) == 1, "First shop purchase should succeed")
    check(purchase_item(db, pair_id, 1, "straw-hat", purchase_key) == 0, "Purchase retry must be idempotent")
    check(purchase_item(db, pair_id, 2, "straw-hat", str(uuid.uuid4())) == 0, "A non-stackable item must not be purchased twice")
    check(equip_item(db, 2, "straw-hat") == 1, "Owned wearable item should equip")
    check(db.execute("SELECT slot, item_id FROM pet_equipment WHERE pair_id = ?", (pair_id,)).fetchone() == ("head", "item-hat"), "Equipment slot should contain the owned hat")

    check(purchase_item(db, pair_id, 2, "berry-cookie", str(uuid.uuid4())) == 1, "First stackable purchase should succeed")
    check(purchase_item(db, pair_id, 1, "berry-cookie", str(uuid.uuid4())) == 1, "Second stackable purchase should succeed")
    check(db.execute("SELECT quantity FROM pair_inventory WHERE pair_id = ? AND item_id = 'item-cookie'", (pair_id,)).fetchone()[0] == 2, "Stackable items should increment quantity")
    check(purchase_item(db, pair_id, 1, "moon-lamp", str(uuid.uuid4())) == 1, "Free furniture purchase should succeed")
    check(purchase_item(db, pair_id, 1, "cloud-wallpaper", str(uuid.uuid4())) == 1, "Free wallpaper purchase should succeed")
    check(place_furniture(db, 2, "moon-lamp", 3, 4, 1, 90) == 1, "Owned furniture should be placeable")
    check(place_furniture(db, 1, "moon-lamp", 5, 6, 2, 180) == 1, "Furniture placement should update instead of duplicating")
    placement = db.execute("SELECT x, y, layer, rotation FROM room_placements WHERE pair_id = ?", (pair_id,)).fetchone()
    check(placement == (5, 6, 2, 180), f"Furniture placement should be updated: {placement}")
    check(set_room_theme(db, pair_id, "cloud-wallpaper", "wallpaper") == 1, "Owned wallpaper should be applicable")
    check(db.execute("SELECT wallpaper_item_id FROM room_settings WHERE pair_id = ?", (pair_id,)).fetchone()[0] == "item-wallpaper", "Room theme should reference owned wallpaper")
    check(db.execute("SELECT balance FROM wallets WHERE pair_id = ?", (pair_id,)).fetchone()[0] == 0, "Wallet must never become negative")
    check(not db.execute("PRAGMA foreign_key_check").fetchall(), "Foreign keys must remain valid after inventory and room operations")

    db.execute("UPDATE pairs SET status = 'active' WHERE id = ?", (other_pair,))
    db.execute("INSERT INTO pair_friend_codes (pair_id, code_hash) VALUES (?, ?), (?, ?)", (pair_id, "friend-hash-a", other_pair, "friend-hash-b"))
    low, high = sorted((pair_id, other_pair))
    db.execute(
        """INSERT INTO pair_friendships (id, pair_low_id, pair_high_id, requester_pair_id, addressee_pair_id, requested_by_user_id)
        VALUES (?, ?, ?, ?, ?, ?)""",
        (str(uuid.uuid4()), low, high, pair_id, other_pair, 1),
    )
    friendship_id = db.execute("SELECT id FROM pair_friendships WHERE pair_low_id = ? AND pair_high_id = ?", (low, high)).fetchone()[0]
    db.execute(
        "UPDATE pair_friendships SET status = 'accepted', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND addressee_pair_id = ? AND status = 'pending'",
        (friendship_id, other_pair),
    )
    check(db.execute("SELECT status FROM pair_friendships WHERE id = ?", (friendship_id,)).fetchone()[0] == "accepted", "The invited pair should be able to accept")
    db.execute(
        """INSERT OR IGNORE INTO pair_friendships (id, pair_low_id, pair_high_id, requester_pair_id, addressee_pair_id, requested_by_user_id)
        VALUES (?, ?, ?, ?, ?, ?)""",
        (str(uuid.uuid4()), low, high, other_pair, pair_id, 3),
    )
    check(db.execute("SELECT changes()").fetchone()[0] == 0, "Reverse duplicate friendship must be blocked")
    db.execute("UPDATE pair_friend_codes SET code_hash = 'friend-hash-a-rotated' WHERE pair_id = ?", (pair_id,))
    check(db.execute("SELECT COUNT(*) FROM pair_friend_codes WHERE code_hash = 'friend-hash-a'").fetchone()[0] == 0, "Rotating a friend code must invalidate the previous hash")
    check(not db.execute("PRAGMA foreign_key_check").fetchall(), "Foreign keys must remain valid after social operations")

    evaluate_achievements(db, pair_id)
    evaluate_achievements(db, other_pair)
    first_pair_achievements = db.execute(
        "SELECT COUNT(*) FROM pair_achievements WHERE pair_id = ? AND rewarded = 1", (pair_id,)
    ).fetchone()[0]
    check(first_pair_achievements == 2, f"First pair should unlock feed and friend achievements, got {first_pair_achievements}")
    check(db.execute("SELECT xp FROM pets WHERE pair_id = ?", (pair_id,)).fetchone()[0] == 120, "Achievement XP should be granted")
    check(db.execute("SELECT balance FROM wallets WHERE pair_id = ?", (pair_id,)).fetchone()[0] == 7, "Achievement coins should be granted")
    check(db.execute("SELECT COUNT(*) FROM pair_achievements WHERE pair_id = ? AND rewarded = 1", (other_pair,)).fetchone()[0] == 1, "Friend achievement should also reward the invited pair")
    before = db.execute("SELECT xp FROM pets WHERE pair_id = ?", (pair_id,)).fetchone()[0]
    evaluate_achievements(db, pair_id)
    check(db.execute("SELECT xp FROM pets WHERE pair_id = ?", (pair_id,)).fetchone()[0] == before, "Achievement rewards must not repeat")

    leaderboard = db.execute(
        """SELECT p.id, pet.level, pet.xp FROM pairs p JOIN pets pet ON pet.pair_id=p.id
        WHERE p.status='active' AND (p.id=? OR p.id IN (
          SELECT CASE WHEN requester_pair_id=? THEN addressee_pair_id ELSE requester_pair_id END
          FROM pair_friendships WHERE status='accepted' AND (requester_pair_id=? OR addressee_pair_id=?)
        )) ORDER BY pet.level DESC, pet.xp DESC""",
        (pair_id, pair_id, pair_id, pair_id),
    ).fetchall()
    check(len(leaderboard) == 2 and leaderboard[0][0] == pair_id, "Friends leaderboard should include the pair and its accepted friend")

    check(not db.execute("PRAGMA foreign_key_check").fetchall(), "Foreign keys must remain valid after achievement operations")

    db.execute(
        "UPDATE users SET is_banned = 1, banned_reason = 'integration test', banned_at = CURRENT_TIMESTAMP WHERE id = 2"
    )
    check(db.execute("SELECT is_banned, banned_reason FROM users WHERE id = 2").fetchone() == (1, "integration test"), "Suspension state should persist")
    db.execute("UPDATE users SET is_banned = 0, banned_reason = NULL, banned_at = NULL WHERE id = 2")
    db.execute(
        "INSERT INTO admin_audit_log (id, admin_telegram_id, action, target_type, target_id, reason) VALUES (?, '1001', 'unban_user', 'user', '1002', 'integration test')",
        (str(uuid.uuid4()),),
    )
    check(db.execute("SELECT COUNT(*) FROM admin_audit_log WHERE target_id = '1002'").fetchone()[0] == 1, "Admin actions should be auditable")
    check(not db.execute("PRAGMA foreign_key_check").fetchall(), "Foreign keys must remain valid after moderation operations")
    print("D1/config checks passed: 17 migrations, account profiles/timezones/characters/acquisition history/wallets, Free 5,000 and shared Plus 7,500 counter caps, subscription idempotency, Telegram update/message deduplication and cleanup schedule, plus legacy pair flows, care, quests, shop, rooms, social, achievements, leaderboard and moderation.")


if __name__ == "__main__":
    main()
