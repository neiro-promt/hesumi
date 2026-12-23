# Telegram group webhook setup

## What the current branch implements

The Worker accepts Telegram message updates at POST /api/telegram/webhook.

It validates the X-Telegram-Bot-Api-Secret-Token header, registers real senders and group membership, and counts eligible messages only in each sender's selected primary group. The final D1 batch reserves the update ID and chat/message pair, increments the selected counter below its cap, marks the event counted, and updates account total/pending messages. Message text, captions, file IDs, media metadata and forwarded origins are never persisted.

- Free: 5,000 messages per account per local day.
- Plus: 7,500 messages per primary group per local day, shared by every member. A group receives this pool when at least one account whose current primary group is that group has an active server-side Telegram Stars entitlement. Additional Plus subscribers do not multiply the pool.
- Free resets at the account's saved IANA timezone midnight. Plus resets at the group administrator-confirmed IANA timezone midnight.
- Changing a timezone preserves the currently consumed count and changes the next reset boundary only.
- Counted messages update total/pending message counters. No XP, Coins, ELO or achievements are granted because the base message-to-progress formula is not approved.

This describes code in the working branch. It is not a statement that a Worker is deployed or that Telegram currently delivers updates to it.

## Required configuration

Do not commit any real token or secret.

- BOT_TOKEN: token received from BotFather; used for Mini App authentication and getChatMember administrator verification.
- SESSION_SECRET: at least 32 random bytes for signed API sessions.
- TELEGRAM_WEBHOOK_SECRET: at least 32 random bytes; Telegram sends this in the webhook request header.
- TELEGRAM_API_MODE: optional; use `test` only with a bot created in Telegram's dedicated test environment. Leave unset or set to `production` for the live Bot API.
- SUPPORT_CONTACT: support contact displayed by the `/paysupport` command; configure a real contact before selling Plus publicly.
- WEB_APP_ORIGINS: comma-separated exact frontend origins (for example `https://hesumi-test.pages.dev`); browser preflight requests are allowed only for listed origins.

For local development, copy .dev.vars.example to apps/api/.dev.vars and fill it locally. Keep .dev.vars out of Git.

For a deployed Worker, set secrets interactively with Wrangler after authenticating to the intended Cloudflare account:

```sh
npx wrangler secret put BOT_TOKEN --config apps/api/wrangler.toml
npx wrangler secret put SESSION_SECRET --config apps/api/wrangler.toml
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET --config apps/api/wrangler.toml
```

Never paste these values into a chat, source file, GitHub issue, or commit.

## BotFather and group setup

1. Open BotFather and select the HESUMI bot.
2. Run `/setcommands` and add `paysupport - Вопросы по оплате HESUMI Plus` so users can discover the payment-support command.
3. Run `/setprivacy`, select the bot and choose Disable so it can receive ordinary group messages. Alternatively, grant the bot administrator rights. After changing Privacy Mode, remove and re-add the bot to the group.
4. Add the bot to each group where HESUMI should count messages.
4. For group timezone configuration, the bot must be an administrator so Telegram getChatMember can reliably verify the requesting user's status.
5. The bot must be deployed and reachable over HTTPS before setting the webhook.

Telegram does not provide chat history through the Bot API for backfilling messages sent before the bot was added. HESUMI counts only updates Telegram actually delivers. Bot messages, commands, service events, anonymous/channel senders and inline-bot-generated messages are excluded.

## Register the webhook

After the Worker is deployed and D1 migrations are applied, set the webhook URL to:

https://YOUR-WORKER-DOMAIN/api/telegram/webhook

Use Telegram setWebhook and supply the same TELEGRAM_WEBHOOK_SECRET value as secret_token. Set `allowed_updates` to `["message","pre_checkout_query"]`. The `message` update is required for group counting and also carries private-chat `successful_payment` and `refunded_payment` service messages. `pre_checkout_query` is required to validate Stars invoices before Telegram accepts payment.

Telegram should return {"ok":true,"result":true}. Then send a normal message in a test group and open GET /api/account in the Mini App; the group should appear in the account's groups list and eligible messages should begin counting after the user selects it as primary.

## Account timezone

The Mini App detects the device's IANA timezone on first use and saves it to the account profile if the user has not configured one previously. The default is UTC until then. The user can change it in the account settings using PUT /api/account/timezone with:

```json
{"timeZone":"Europe/Amsterdam"}
```

Valid values are IANA timezone identifiers, not numeric UTC offsets. DST transitions are handled by calculating the next actual local midnight. A timezone change preserves the current consumed count until the next midnight in the new timezone.

## Group timezone

A Telegram group administrator chooses the timezone in the Mini App for the current primary group. The API calls Telegram getChatMember and accepts only creator or administrator status. Ordinary members receive 403. The group timezone is stored separately from account timezone.

When an active Plus entitlement exists in a group but the group timezone has not been configured, the webhook returns 503 without reserving the update ID so Telegram can retry after the administrator finishes setup. It does not silently switch the group to UTC, Moscow or a personal Free counter.

## Plus entitlement boundary

The Worker checks account_plus_subscriptions in D1, never a client flag. An entitlement is active only when provider is telegram_stars, status is active, starts_at is not in the future and expires_at is later than the current server time. Expired, revoked, malformed or absent records do not activate Plus.

Migration 0015 creates the server-owned subscription table. Migration 0016 adds one-time Telegram Stars orders, pre-checkout approvals and a payment ledger. Migration 0017 limits each order to one approved pre-checkout query. HESUMI Plus costs 200 XTR for 30 days. The Worker creates a one-time invoice link, validates pre-checkout, and grants Plus only after the verified successful_payment service update. Early manual renewals preserve unused days. Automatic recurring billing is intentionally disabled. The same atomic payment transaction grants the approved 250-Coins purchase reward. Telegram refundStarPayment is available through the authenticated admin refund endpoint; refunded_payment service updates revoke only the entitlement associated with that charge.

## Current limitations and owner actions

- No Cloudflare deployment or production D1 migration has been performed by this development task.
- The Worker configuration still contains a placeholder D1 database ID.
- The owner must create/verify the Cloudflare D1 database, back it up, and explicitly approve production migration/deployment.
- The owner must set Worker secrets, deploy the Worker, and register the Telegram webhook through Bot API.
- The owner must configure BotFather Privacy Mode and add the bot to groups.
- A group administrator must set each group's timezone in the Mini App.
- Real Telegram delivery and getChatMember checks require the appropriate BOT_TOKEN and group administrator rights; CI uses mocks and in-memory SQLite.
- Telegram's dedicated test environment uses a separate bot/account and Bot API method path `/bot<TOKEN>/test/<METHOD>`; set `TELEGRAM_API_MODE=test` only on the test Worker. Never use a test-environment token with the production API or vice versa.
- Configure `SUPPORT_CONTACT` and test `/paysupport` before public Plus sales.
- Telegram Stars checkout is implemented in the branch but not yet verified with a real Telegram test bot. Before launch, configure the test environment and exercise invoice creation, pre-checkout approval/decline, successful payment, duplicate delivery, early renewal, expiry and refund end-to-end.
- The XP conversion formula remains unresolved; counted messages accumulate as pending only.


## Telegram Stars setup and test
1. Keep the same bot token and webhook secret. Re-register the webhook with both `message` and `pre_checkout_query` in `allowed_updates`.
2. The owner must first apply migration `0016_telegram_stars_checkout.sql` to a non-production/test D1 database and deploy a test Worker; neither action was performed in this development task.
3. Open the Mini App from the Telegram test environment and use HESUMI Plus → 200 ⭐. The API creates an invoice link; the Mini App opens it through Telegram WebApp.
4. Verify a successful payment creates one payment ledger row, one 30-day entitlement, and one 250-Coins ledger credit. Retry the same webhook update and verify no additional period or Coins are granted.
5. Make a second manual purchase before expiry and verify the new expiration is exactly 30 days after the previous active expiry. Repeat after expiry and verify a new period begins at successful payment processing time.
6. Exercise a refund with a test transaction and verify the matching charge's entitlement becomes revoked. Do not issue production refunds as a test.

Telegram's pre-checkout deadline is 10 seconds. The Worker persists the approved pre-checkout result before answering Telegram and returns a retryable error if it cannot complete the Bot API response.
