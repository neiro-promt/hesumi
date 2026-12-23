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
2. Run /setprivacy, select the bot and choose Disable so it can receive ordinary group messages. Alternatively, grant the bot administrator rights. After changing Privacy Mode, remove and re-add the bot to the group.
3. Add the bot to each group where HESUMI should count messages.
4. For group timezone configuration, the bot must be an administrator so Telegram getChatMember can reliably verify the requesting user's status.
5. The bot must be deployed and reachable over HTTPS before setting the webhook.

Telegram does not provide chat history through the Bot API for backfilling messages sent before the bot was added. HESUMI counts only updates Telegram actually delivers. Bot messages, commands, service events, anonymous/channel senders and inline-bot-generated messages are excluded.

## Register the webhook

After the Worker is deployed and D1 migrations are applied, set the webhook URL to:

https://YOUR-WORKER-DOMAIN/api/telegram/webhook

Use Telegram setWebhook and supply the same TELEGRAM_WEBHOOK_SECRET value as secret_token. Set allowed_updates to ["message"] for this implementation.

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

Migration 0015 creates the server-owned subscription table with unique Telegram payment charge IDs and idempotency keys. The actual Telegram Stars invoice/checkout, pre_checkout_query validation, verified successful_payment processing, subscription renewal and pricing are not implemented. The table remains empty until a real payment flow is built. No fake entitlement, paid provider, or payment service was added.

## Current limitations and owner actions

- No Cloudflare deployment or production D1 migration has been performed by this development task.
- The Worker configuration still contains a placeholder D1 database ID.
- The owner must create/verify the Cloudflare D1 database, back it up, and explicitly approve production migration/deployment.
- The owner must set Worker secrets, deploy the Worker, and register the Telegram webhook through Bot API.
- The owner must configure BotFather Privacy Mode and add the bot to groups.
- A group administrator must set each group's timezone in the Mini App.
- Real Telegram delivery and getChatMember checks require the real BOT_TOKEN and group administrator rights; CI uses mocks and in-memory SQLite.
- Telegram Stars payments require a separately approved price/period and a real invoice/payment flow. Until that is implemented, all accounts remain Free.
- The XP conversion formula remains unresolved; counted messages accumulate as pending only.
