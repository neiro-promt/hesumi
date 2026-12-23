# Telegram Stars — HESUMI Plus payments

## Product terms

- Product: HESUMI Plus.
- Price: 200 Telegram Stars (`XTR`).
- Period: 30 days (2,592,000 seconds).
- Payment type: one-time invoice. `subscription_period` is intentionally omitted, so Telegram automatic recurring billing is not enabled.
- The user must initiate every extension manually.
- The approved Plus purchase reward of 250 Coins is credited once per paid order using an idempotent account ledger entry.

## Flow

1. An authenticated Mini App request (`POST /api/plus/invoice`) uses the existing server session created from verified Telegram `initData`.
2. The Worker creates a random order ID and high-entropy invoice payload, stores a pending 200 XTR order with a 15-minute expiry, then calls Telegram `createInvoiceLink`.
3. The invoice link is returned to the Mini App and opened with `Telegram.WebApp.openInvoice`.
4. Telegram sends `pre_checkout_query` to the webhook. The Worker checks payload, account Telegram ID, fixed amount, XTR currency, pending order state, expiry and that the invoice link was issued. It stores the approval before calling `answerPreCheckoutQuery` within Telegram's 10-second deadline. A partial unique index allows at most one approved pre-checkout per order; duplicate delivery of the same query ID is idempotent, while a second distinct approved query for that invoice is rejected.
5. Telegram sends a `message.successful_payment` service message after a successful charge. The Worker verifies private chat, sender account, payload, approved pre-checkout, amount, currency and Telegram charge ID.
6. A single D1 batch inserts the payment ledger row, marks the order paid, inserts the Plus entitlement with an expiry 30 days after the later of now or the existing active expiry, records the 250-Coins ledger credit, and updates the account wallet. Unique constraints on order, charge ID, update ID and idempotency keys prevent duplicate delivery from extending Plus or awarding Coins twice.
7. `GET /api/account` reports only a server-confirmed active entitlement and returns recent payment history. The Mini App does not set Plus locally.

## Renewal and expiry

- A second manual purchase during an active period extends from the current maximum active `expires_at`; unused days are preserved.
- A purchase after expiry starts a fresh 30-day period at payment processing time.
- Entitlement checks require provider `telegram_stars`, status `active`, `starts_at <= now` and `expires_at > now`. Expired rows do not grant Plus even if their stored status has not yet been rewritten.
- No recurring Stars invoice or automatic debit is created.

## Refunds

- Telegram Bot API supports `refundStarPayment(user_id, telegram_payment_charge_id)`.
- An authenticated administrator can request a refund through `POST /api/admin/plus/refund`.
- The Worker marks the payment refunded and revokes only the Plus entitlement tied to that charge. A later independent paid period remains intact.
- Incoming `message.refunded_payment` service updates are also processed idempotently.
- If Telegram confirms a refund but local D1 reconciliation fails, the admin endpoint returns a retryable 503 instead of falsely reporting completion. The webhook refund update can complete reconciliation; verify the payment ledger and entitlement before closing the support case.
- Refunds currently do not reverse the 250-Coins purchase reward at all: both unspent and spent Coins remain in the account. No clawback or negative-balance rule is implemented. This is an unresolved economy/support policy and must be explicitly decided before public sales.

## Payment support
Telegram's digital-goods guidance requires bots and Mini Apps to support payment questions through `/paysupport`. The webhook responds to this private-chat command with the configured `SUPPORT_CONTACT`. Set a real, monitored support contact before public sales; without it the bot can only report that support is not configured.

## Webhook configuration

The webhook must be registered with a strong `secret_token` and `allowed_updates` containing at least:
- `message` — includes `successful_payment` and `refunded_payment` service messages.
- `pre_checkout_query` — required to validate the order before payment.

Continue to include any other update types HESUMI already needs. Do not configure `allowed_updates` to only group messages. Webhook URL, secret and Bot API token are runtime secrets; never commit them.

## Test and launch limitations

- Migrations `0016_telegram_stars_checkout.sql` and `0017_telegram_star_single_use_precheckout.sql` are additive and have not been applied to production.
- Automated tests and SQLite schema/transaction validation do not replace payment testing with Telegram's dedicated test environment. The Worker supports that environment through `TELEGRAM_API_MODE=test`.
- Before launch, configure the test bot/webhook and exercise success, cancellation, duplicate delivery, renewal, expiry and refund end-to-end.
- Telegram Stars payments for digital goods/services must use XTR; no external payment provider or bank-card flow is used.
- `createInvoiceLink` is used because Mini App opens invoice links; the order is a one-time purchase, not a recurring Telegram subscription.