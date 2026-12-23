# Telegram group webhook setup

## What the current webhook does

The Worker accepts Telegram `message` updates at:

`POST /api/telegram/webhook`

It validates Telegram's `X-Telegram-Bot-Api-Secret-Token` header, registers the sender as a HESUMI account, creates the account profile if needed, and records the group/supergroup membership. It stores only Telegram update IDs and group membership metadata; **message text and media are not stored**.

This milestone deliberately does **not** award message progress or apply the daily limit. The exact definition of a countable message and the base message-to-progress formula are still unresolved in the Master Spec.

## Required configuration

Do not commit any real token or secret.

- `BOT_TOKEN`: token received from BotFather; used by Mini App authentication.
- `SESSION_SECRET`: at least 32 random bytes for signed API sessions.
- `TELEGRAM_WEBHOOK_SECRET`: at least 32 random bytes; Telegram sends this in the webhook request header.

For local development, copy `.dev.vars.example` to `.dev.vars` and fill it locally. Keep `.dev.vars` out of Git.

For a deployed Worker, set secrets interactively with Wrangler (after authenticating to the intended Cloudflare account):

```sh
npx wrangler secret put BOT_TOKEN --config apps/api/wrangler.toml
npx wrangler secret put SESSION_SECRET --config apps/api/wrangler.toml
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET --config apps/api/wrangler.toml
```

Never paste these values into a chat, source file, GitHub issue, or commit.

## BotFather and group setup

1. Open BotFather in Telegram and select the HESUMI bot.
2. Run `/setprivacy`, select the bot, and choose **Disable** so the bot can receive ordinary group messages. If the bot is an administrator, Telegram also delivers group messages, but do not grant administrator rights unless another feature actually needs them.
3. Add the bot to each group where HESUMI should discover membership.
4. The bot must be deployed and reachable over HTTPS before setting the webhook.

## Register the webhook

After the Worker is deployed and the D1 migrations are applied, set the webhook URL to:

`https://YOUR-WORKER-DOMAIN/api/telegram/webhook`

Use Telegram's `setWebhook` method and supply the same `TELEGRAM_WEBHOOK_SECRET` value as the `secret_token` parameter. Restrict `allowed_updates` to `["message"]` for the current implementation.

Telegram should return `{"ok":true,"result":true}`. Then send a normal message in a test group and open `GET /api/account` in the Mini App; that group should appear in the account's `groups` list.

## Primary group selection

The authenticated Mini App can call:

`PUT /api/account/primary-group`

with JSON body:

```json
{"chatId":"-1001234567890"}
```

The API accepts only groups already observed for that Telegram account. The selected group can be changed at any time. Message counting is not enabled yet; selecting a group only stores the account preference.

## Current limitations

- No Cloudflare deployment or D1 migration has been performed by this development task.
- The Worker configuration still contains a placeholder D1 database ID.
- The webhook currently handles ordinary group/supergroup `message` updates only.
- It does not store message content, count messages, calculate progress, or enforce the daily message cap.
- BotFather setup, group membership, Cloudflare authentication, and webhook registration require the project owner to perform those account actions.
