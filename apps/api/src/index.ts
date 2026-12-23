import { evaluateEvolution } from "./domain/evolution";
import { getCharacter } from "./domain/characters";
import type { CharacterStage } from "./domain/characters";
import { isCountableTelegramMessage, type TelegramUpdateLike } from "./domain/countable-message";
import { getMessageUsageScope, getNextLocalMidnight } from "./domain/message-limits";
import { hasActiveGroupPlusSubscription } from "./domain/plus-entitlement";
import { PLUS_CURRENCY, PLUS_PERIOD_SECONDS, PLUS_PRICE_STARS, isValidTelegramStarsPayment, isValidTelegramStarsPreCheckout } from "./domain/telegram-stars";

interface Env {
  DB: D1Database;
  BOT_TOKEN: string;
  SESSION_SECRET: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  ADMIN_TELEGRAM_IDS?: string;
  TELEGRAM_API_MODE?: string;
  SUPPORT_CONTACT?: string;
  WEB_APP_ORIGINS?: string;
}

type Session = { telegramId: string; expiresAt: number };
type D1Change = { meta?: { changes?: number } };

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

async function hmac(keyBytes: Uint8Array, value: string): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey("raw", new Uint8Array(keyBytes).buffer, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
}

function hex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function base64UrlEncode(value: string): string {
  return btoa(value).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function base64UrlDecode(value: string): string {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  return atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
}

export async function verifyTelegramInitData(initData: string, botToken: string, nowSeconds = Math.floor(Date.now() / 1000)) {
  const params = new URLSearchParams(initData);
  const suppliedHash = params.get("hash");
  const authDate = Number(params.get("auth_date"));
  const keys = new Set<string>();
  let duplicateKey = false;
  params.forEach((_value, key) => { if (keys.has(key)) duplicateKey = true; keys.add(key); });
  if (duplicateKey) throw new Error("Duplicate initData field");
  if (!suppliedHash || !Number.isInteger(authDate)) throw new Error("Invalid initData");
  if (authDate > nowSeconds + 30 || nowSeconds - authDate > 300) throw new Error("Expired initData");

  params.delete("hash");
  const entries: [string, string][] = [];
  params.forEach((value, key) => entries.push([key, value]));
  const dataCheckString = entries.sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${key}=${value}`).join("\n");
  const secretKey = await hmac(new TextEncoder().encode("WebAppData"), botToken);
  const calculatedHash = hex(await hmac(new Uint8Array(secretKey), dataCheckString));
  if (!constantTimeEqual(calculatedHash, suppliedHash.toLowerCase())) throw new Error("Invalid signature");

  const rawUser = params.get("user");
  if (!rawUser) throw new Error("Missing Telegram user");
  const user = JSON.parse(rawUser) as { id?: number; first_name?: string; username?: string };
  if (!Number.isSafeInteger(user.id) || !user.id) throw new Error("Invalid Telegram user");
  return { telegramId: String(user.id), firstName: user.first_name ?? "Friend", username: user.username ?? null, authDate };
}

async function issueSession(telegramId: string, secret: string): Promise<string> {
  const payload = base64UrlEncode(JSON.stringify({ sub: telegramId, exp: Math.floor(Date.now() / 1000) + 86400 }));
  const signature = hex(await hmac(new TextEncoder().encode(secret), payload));
  return `${payload}.${signature}`;
}

export async function verifySession(token: string, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): Promise<Session> {
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) throw new Error("Invalid session");
  const expected = hex(await hmac(new TextEncoder().encode(secret), payload));
  if (!constantTimeEqual(expected, signature)) throw new Error("Invalid session signature");
  const data = JSON.parse(base64UrlDecode(payload)) as { sub?: string; exp?: number };
  if (!data.sub || !Number.isInteger(data.exp) || !data.exp || data.exp <= nowSeconds) throw new Error("Expired session");
  return { telegramId: data.sub, expiresAt: data.exp };
}

async function authenticate(request: Request, env: Env): Promise<Session | null> {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return null;
  try {
    return await verifySession(authorization.slice(7), env.SESSION_SECRET);
  } catch {
    return null;
  }
}

async function handleAuth(request: Request, env: Env): Promise<Response> {
  let body: { initData?: unknown };
  try { body = await request.json() as { initData?: unknown }; } catch { return json({ error: "Invalid JSON" }, 400); }
  if (typeof body.initData !== "string" || body.initData.length > 8192) return json({ error: "Invalid request" }, 400);

  let identity: Awaited<ReturnType<typeof verifyTelegramInitData>>;
  try {
    identity = await verifyTelegramInitData(body.initData, env.BOT_TOKEN);
  } catch {
    return json({ error: "Telegram authentication failed" }, 401);
  }

  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (telegram_id, first_name, username, last_seen_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP) ON CONFLICT(telegram_id) DO UPDATE SET first_name = excluded.first_name, username = excluded.username, last_seen_at = CURRENT_TIMESTAMP"
    ).bind(identity.telegramId, identity.firstName, identity.username),
    env.DB.prepare(
      "INSERT OR IGNORE INTO account_profiles (user_id) SELECT id FROM users WHERE telegram_id = ?"
    ).bind(identity.telegramId)
  ]);
  const token = await issueSession(identity.telegramId, env.SESSION_SECRET);
  return json({ token, user: { telegramId: identity.telegramId, firstName: identity.firstName } });
}

async function handleListAccountBlocks(env: Env, session: Session): Promise<Response> {
  const user = await env.DB.prepare(
    "SELECT id FROM users WHERE telegram_id = ?"
  ).bind(session.telegramId).first<{ id: number }>();
  if (!user) return json({ error: "User not found" }, 404);

  const rows = await env.DB.prepare(
    "SELECT u.telegram_id, u.first_name, u.username, b.created_at FROM account_blocks b JOIN users u ON u.id = b.blocked_user_id WHERE b.blocker_user_id = ? ORDER BY b.created_at DESC, u.telegram_id"
  ).bind(user.id).all<{
    telegram_id: string;
    first_name: string;
    username: string | null;
    created_at: string;
  }>();
  return json({
    blocks: rows.results.map((row) => ({
      telegramId: row.telegram_id,
      firstName: row.first_name,
      username: row.username,
      createdAt: row.created_at
    }))
  });
}

async function handleBlockAccount(request: Request, env: Env, session: Session): Promise<Response> {
  let body: { telegramId?: unknown };
  try {
    body = await request.json() as { telegramId?: unknown };
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  if (typeof body.telegramId !== "string" || !/^\d{1,20}$/.test(body.telegramId)) {
    return json({ error: "Invalid Telegram ID" }, 400);
  }

  const user = await env.DB.prepare(
    "SELECT id FROM users WHERE telegram_id = ?"
  ).bind(session.telegramId).first<{ id: number }>();
  if (!user) return json({ error: "User not found" }, 404);
  const target = await env.DB.prepare(
    "SELECT id FROM users WHERE telegram_id = ?"
  ).bind(body.telegramId).first<{ id: number }>();
  if (!target) return json({ error: "Account not found" }, 404);
  if (target.id === user.id) return json({ error: "You cannot block your own account" }, 400);

  const result = await env.DB.prepare(
    "INSERT OR IGNORE INTO account_blocks (blocker_user_id, blocked_user_id) VALUES (?, ?)"
  ).bind(user.id, target.id).run();
  return json({
    blocked: true,
    alreadyBlocked: (result.meta?.changes ?? 0) === 0
  });
}

async function handleUnblockAccount(request: Request, env: Env, session: Session): Promise<Response> {
  let body: { telegramId?: unknown };
  try {
    body = await request.json() as { telegramId?: unknown };
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  if (typeof body.telegramId !== "string" || !/^\d{1,20}$/.test(body.telegramId)) {
    return json({ error: "Invalid Telegram ID" }, 400);
  }

  const user = await env.DB.prepare(
    "SELECT id FROM users WHERE telegram_id = ?"
  ).bind(session.telegramId).first<{ id: number }>();
  if (!user) return json({ error: "User not found" }, 404);
  const target = await env.DB.prepare(
    "SELECT id FROM users WHERE telegram_id = ?"
  ).bind(body.telegramId).first<{ id: number }>();
  if (!target) return json({ error: "Account not found" }, 404);
  if (target.id === user.id) return json({ error: "You cannot unblock your own account" }, 400);

  const result = await env.DB.prepare(
    "DELETE FROM account_blocks WHERE blocker_user_id = ? AND blocked_user_id = ?"
  ).bind(user.id, target.id).run();
  return json({ unblocked: (result.meta?.changes ?? 0) === 1 });
}

async function handleChooseStarterCharacter(request: Request, env: Env, session: Session): Promise<Response> {
  let body: { characterId?: unknown };
  try {
    body = await request.json() as { characterId?: unknown };
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  if (typeof body.characterId !== "string" || !getCharacter(body.characterId)) {
    return json({ error: "Choose one of the eight available HESUMI characters" }, 400);
  }

  const user = await env.DB.prepare(
    "SELECT id FROM users WHERE telegram_id = ?"
  ).bind(session.telegramId).first<{ id: number }>();
  if (!user) return json({ error: "User not found" }, 404);

  const readStarter = () => env.DB.prepare(
    "SELECT id, character_instance_id, character_id, source, source_reference, acquired_at FROM account_character_acquisitions WHERE user_id = ? AND source = 'starter_selection' LIMIT 1"
  ).bind(user.id).first<{
    id: string;
    character_instance_id: string;
    character_id: string;
    source: string;
    source_reference: string | null;
    acquired_at: string;
  }>();

  const respondWithExisting = async (existing: Awaited<ReturnType<typeof readStarter>>) => {
    if (!existing) return null;
    if (existing.character_id !== body.characterId) {
      return json({ error: "Your free starter character has already been selected and cannot be replaced" }, 409);
    }
    const character = await env.DB.prepare(
      "SELECT id, character_id, stage, is_active FROM account_characters WHERE id = ? AND user_id = ?"
    ).bind(existing.character_instance_id, user.id).first<{
      id: string; character_id: string; stage: CharacterStage; is_active: number;
    }>();
    if (!character) return json({ error: "Starter acquisition history exists but the character record is unavailable" }, 409);
    return json({
      selected: true,
      alreadySelected: true,
      character: { id: character.id, characterId: character.character_id, stage: character.stage, isActive: character.is_active === 1 },
      acquisition: { characterId: existing.character_id, source: existing.source, acquiredAt: existing.acquired_at }
    });
  };

  const priorStarter = await readStarter();
  const priorResponse = await respondWithExisting(priorStarter);
  if (priorResponse) return priorResponse;

  const existingCharacter = await env.DB.prepare(
    "SELECT id FROM account_characters WHERE user_id = ? LIMIT 1"
  ).bind(user.id).first<{ id: string }>();
  if (existingCharacter) {
    return json({ error: "This account already has a character in its collection; existing ownership will not be replaced" }, 409);
  }

  const characterInstanceId = crypto.randomUUID();
  const acquisitionId = crypto.randomUUID();
  const idempotencyKey = "starter-selection:" + user.id;
  let results: D1Result[];
  try {
    results = await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO account_characters (id, user_id, character_id, stage, is_active) SELECT ?, ?, ?, 'egg', 1 WHERE NOT EXISTS (SELECT 1 FROM account_character_acquisitions WHERE user_id = ? AND source = 'starter_selection') AND NOT EXISTS (SELECT 1 FROM account_characters WHERE user_id = ?)"
      ).bind(characterInstanceId, user.id, body.characterId, user.id, user.id),
      env.DB.prepare(
        "INSERT INTO account_character_acquisitions (id, user_id, character_instance_id, character_id, source, source_reference, idempotency_key) SELECT ?, ?, ?, ?, 'starter_selection', NULL, ? WHERE EXISTS (SELECT 1 FROM account_characters WHERE id = ? AND user_id = ? AND character_id = ?) AND NOT EXISTS (SELECT 1 FROM account_character_acquisitions WHERE user_id = ? AND source = 'starter_selection')"
      ).bind(acquisitionId, user.id, characterInstanceId, body.characterId, idempotencyKey, characterInstanceId, user.id, body.characterId, user.id)
    ]);
  } catch {
    const racedStarter = await readStarter();
    const racedResponse = await respondWithExisting(racedStarter);
    if (racedResponse) return racedResponse;
    const racedCharacter = await env.DB.prepare(
      "SELECT id FROM account_characters WHERE user_id = ? LIMIT 1"
    ).bind(user.id).first<{ id: string }>();
    if (racedCharacter) {
      return json({ error: "A character already exists in this account; the starter selection was not changed" }, 409);
    }
    return json({ error: "Could not safely save the starter character. Please retry." }, 500);
  }

  if ((results[0] as D1Change)?.meta?.changes !== 1 || (results[1] as D1Change)?.meta?.changes !== 1) {
    const racedStarter = await readStarter();
    const racedResponse = await respondWithExisting(racedStarter);
    if (racedResponse) return racedResponse;
    return json({ error: "A character already exists in this account or the starter selection could not be completed" }, 409);
  }

  return json({
    selected: true,
    alreadySelected: false,
    character: { id: characterInstanceId, characterId: body.characterId, stage: "egg", isActive: true },
    acquisition: { characterId: body.characterId, source: "starter_selection" }
  }, 201);
}

async function handleSelectActiveCharacter(request: Request, env: Env, session: Session): Promise<Response> {
  let body: { characterInstanceId?: unknown };
  try {
    body = await request.json() as { characterInstanceId?: unknown };
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  if (typeof body.characterInstanceId !== "string" || body.characterInstanceId.length < 1 || body.characterInstanceId.length > 64) {
    return json({ error: "Invalid character instance ID" }, 400);
  }

  const user = await env.DB.prepare(
    "SELECT id FROM users WHERE telegram_id = ?"
  ).bind(session.telegramId).first<{ id: number }>();
  if (!user) return json({ error: "User not found" }, 404);

  const character = await env.DB.prepare(
    "SELECT id, is_active FROM account_characters WHERE id = ? AND user_id = ?"
  ).bind(body.characterInstanceId, user.id).first<{ id: string; is_active: number }>();
  if (!character) return json({ error: "Character not found in this account's collection" }, 404);
  if (character.is_active === 1) return json({ updated: false, activeCharacterId: character.id });

  const results = await env.DB.batch([
    env.DB.prepare(
      "UPDATE account_characters SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND is_active = 1"
    ).bind(user.id),
    env.DB.prepare(
      "UPDATE account_characters SET is_active = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?"
    ).bind(character.id, user.id)
  ]);
  if ((results[1] as D1Change)?.meta?.changes !== 1) {
    return json({ error: "Could not activate this character" }, 500);
  }
  return json({ updated: true, activeCharacterId: character.id });
}

async function handleEvolveCharacter(request: Request, env: Env, session: Session): Promise<Response> {
  let body: { characterInstanceId?: unknown; idempotencyKey?: unknown };
  try {
    body = await request.json() as typeof body;
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  if (typeof body.characterInstanceId !== "string" || body.characterInstanceId.length < 1 || body.characterInstanceId.length > 64) {
    return json({ error: "Invalid character instance ID" }, 400);
  }
  if (typeof body.idempotencyKey !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.idempotencyKey)) {
    return json({ error: "Invalid idempotency key" }, 400);
  }

  const user = await env.DB.prepare(
    "SELECT id FROM users WHERE telegram_id = ?"
  ).bind(session.telegramId).first<{ id: number }>();
  if (!user) return json({ error: "User not found" }, 404);

  const existingTransaction = await env.DB.prepare(
    "SELECT reason, amount FROM account_coin_ledger WHERE user_id = ? AND idempotency_key = ?"
  ).bind(user.id, body.idempotencyKey).first<{ reason: string; amount: number }>();
  if (existingTransaction) {
    if (!existingTransaction.reason.startsWith("evolution:" + body.characterInstanceId + ":")) {
      return json({ error: "Idempotency key has already been used for another transaction" }, 409);
    }
    const current = await env.DB.prepare(
      "SELECT c.id, c.character_id, c.stage, c.is_active, w.balance FROM account_characters c LEFT JOIN account_coin_wallets w ON w.user_id = c.user_id WHERE c.id = ? AND c.user_id = ?"
    ).bind(body.characterInstanceId, user.id).first<{
      id: string; character_id: string; stage: CharacterStage; is_active: number; balance: number | null;
    }>();
    if (!current) return json({ error: "Character not found" }, 404);
    return json({
      evolved: true,
      alreadyProcessed: true,
      character: { id: current.id, characterId: current.character_id, stage: current.stage, isActive: current.is_active === 1 },
      wallet: current.balance === null ? null : { balance: current.balance }
    });
  }

  const current = await env.DB.prepare(
    "SELECT c.id, c.character_id, c.stage, w.balance FROM account_characters c LEFT JOIN account_coin_wallets w ON w.user_id = c.user_id WHERE c.id = ? AND c.user_id = ? AND c.is_active = 1"
  ).bind(body.characterInstanceId, user.id).first<{
    id: string; character_id: string; stage: CharacterStage; balance: number | null;
  }>();
  if (!current) return json({ error: "Active character not found" }, 404);
  if (current.balance === null) return json({ error: "Coins wallet is not initialized" }, 409);

  const decision = evaluateEvolution(current.stage, current.balance);
  if (!decision.ok) {
    if (decision.reason === "insufficient_coins") {
      return json({
        error: "Not enough Coins",
        requiredCoins: decision.requiredCoins,
        availableCoins: decision.availableCoins
      }, 409);
    }
    if (decision.reason === "adult_stage") return json({ error: "Character is already at the adult stage" }, 409);
    return json({ error: "Wallet balance is invalid" }, 500);
  }

  const reason = `evolution:${current.id}:${current.character_id}:${decision.from}:${decision.to}`;
  const results = await env.DB.batch([
    env.DB.prepare(
      "INSERT OR IGNORE INTO account_coin_ledger (id, user_id, amount, reason, idempotency_key) SELECT ?, c.user_id, ?, ?, ? FROM account_characters c JOIN account_coin_wallets w ON w.user_id = c.user_id WHERE c.id = ? AND c.user_id = ? AND c.is_active = 1 AND c.stage = ? AND w.balance >= ? AND NOT EXISTS (SELECT 1 FROM account_coin_ledger WHERE idempotency_key = ?)"
    ).bind(crypto.randomUUID(), -decision.cost, reason, body.idempotencyKey, current.id, user.id, decision.from, decision.cost, body.idempotencyKey),
    env.DB.prepare(
      "UPDATE account_coin_wallets SET balance = balance - ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND balance >= ? AND changes() = 1"
    ).bind(decision.cost, user.id, decision.cost),
    env.DB.prepare(
      "UPDATE account_characters SET stage = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ? AND is_active = 1 AND stage = ? AND changes() = 1"
    ).bind(decision.to, current.id, user.id, decision.from)
  ]);

  if ((results[0] as D1Change)?.meta?.changes !== 1) {
    return json({ error: "Evolution could not be completed. Refresh the account and try again." }, 409);
  }
  if ((results[1] as D1Change)?.meta?.changes !== 1 || (results[2] as D1Change)?.meta?.changes !== 1) {
    return json({ error: "Evolution transaction failed; contact support before retrying." }, 500);
  }

  const updated = await env.DB.prepare(
    "SELECT c.id, c.character_id, c.stage, c.is_active, w.balance FROM account_characters c JOIN account_coin_wallets w ON w.user_id = c.user_id WHERE c.id = ? AND c.user_id = ?"
  ).bind(current.id, user.id).first<{
    id: string; character_id: string; stage: CharacterStage; is_active: number; balance: number;
  }>();
  if (!updated) return json({ error: "Evolution committed but state could not be reloaded" }, 500);

  return json({
    evolved: true,
    alreadyProcessed: false,
    character: { id: updated.id, characterId: updated.character_id, stage: updated.stage, isActive: updated.is_active === 1 },
    wallet: { balance: updated.balance },
    spentCoins: decision.cost
  });
}


async function telegramApi<T>(env: Env, method: string, payload: Record<string, unknown>, timeoutMs = 15000): Promise<T> {
  if (!env.BOT_TOKEN) throw new Error("Telegram Bot API is not configured");
  const apiMethodPath = env.TELEGRAM_API_MODE === "test"
    ? `/bot${env.BOT_TOKEN}/test/${method}`
    : `/bot${env.BOT_TOKEN}/${method}`;
  const response = await fetch(`https://api.telegram.org${apiMethodPath}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs)
  });
  const result = await response.json() as { ok?: boolean; result?: T; description?: string };
  if (!response.ok || !result.ok || result.result === undefined) {
    throw new Error(result.description || `Telegram API ${method} failed`);
  }
  return result.result;
}

async function handleCreatePlusInvoice(env: Env, session: Session): Promise<Response> {
  const user = await env.DB.prepare("SELECT id, telegram_id FROM users WHERE telegram_id = ?")
    .bind(session.telegramId).first<{ id: number; telegram_id: string }>();
  if (!user) return json({ error: "User not found" }, 404);

  const existing = await env.DB.prepare(
    "SELECT id, status, expires_at FROM account_plus_subscriptions WHERE user_id = ? AND status = 'active' AND starts_at <= CURRENT_TIMESTAMP AND expires_at > CURRENT_TIMESTAMP ORDER BY expires_at DESC LIMIT 1"
  ).bind(user.id).first<{ id: string; status: string; expires_at: string }>();

  const orderId = crypto.randomUUID();
  const randomPayload = Array.from(crypto.getRandomValues(new Uint8Array(24)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const payload = `hesumi_plus_v1:${orderId}:${randomPayload}`;
  await env.DB.prepare(
    "INSERT INTO telegram_star_orders (id, user_id, payload, amount, currency, status, expires_at) VALUES (?, ?, ?, 200, 'XTR', 'pending', datetime('now', '+15 minutes'))"
  ).bind(orderId, user.id, payload).run();

  let invoiceUrl: string;
  try {
    invoiceUrl = await telegramApi<string>(env, "createInvoiceLink", {
      title: "HESUMI Plus — 30 дней",
      description: "Доступ к функциям HESUMI Plus на 30 дней. Разовая оплата, автоматическое продление отключено.",
      payload,
      currency: PLUS_CURRENCY,
      prices: [{ label: "HESUMI Plus · 30 дней", amount: PLUS_PRICE_STARS }]
    });
  } catch {
    await env.DB.prepare("UPDATE telegram_star_orders SET status = 'failed' WHERE id = ? AND status = 'pending'").bind(orderId).run();
    return json({ error: "Не удалось создать счёт Telegram Stars. Попробуй позже." }, 502);
  }
  await env.DB.prepare("UPDATE telegram_star_orders SET invoice_url = ? WHERE id = ? AND status = 'pending'")
    .bind(invoiceUrl, orderId).run();
  return json({ orderId, invoiceUrl, amount: PLUS_PRICE_STARS, currency: "XTR", periodDays: 30, autoRenew: false, alreadyActive: Boolean(existing) }, 201);
}

async function answerPreCheckout(env: Env, queryId: string, ok: boolean, errorMessage?: string): Promise<void> {
  await telegramApi<boolean>(env, "answerPreCheckoutQuery", {
    pre_checkout_query_id: queryId,
    ok,
    ...(ok ? {} : { error_message: errorMessage || "Не удалось подтвердить заказ. Создай новый счёт." })
  }, 5000);
}

async function handlePreCheckoutUpdate(update: Record<string, unknown>, env: Env): Promise<Response> {
  const query = update.pre_checkout_query as {
    id?: unknown; from?: { id?: unknown }; currency?: unknown; total_amount?: unknown; invoice_payload?: unknown;
  } | undefined;
  if (!query || typeof query.id !== "string" || !Number.isSafeInteger(query.from?.id)
    || typeof query.invoice_payload !== "string") return json({ ok: true, ignored: true });

  const order = await env.DB.prepare(
    "SELECT o.id, o.user_id, u.telegram_id, o.amount, o.currency, o.status, o.expires_at, o.invoice_url FROM telegram_star_orders o JOIN users u ON u.id = o.user_id WHERE o.payload = ?"
  ).bind(query.invoice_payload).first<{
    id: string; user_id: number; telegram_id: string; amount: number; currency: string; status: string; expires_at: string; invoice_url: string | null;
  }>();
  let valid = Boolean(order && isValidTelegramStarsPreCheckout({
    telegramId: String(query.from!.id),
    expectedTelegramId: order.telegram_id,
    orderAmount: order.amount,
    orderCurrency: order.currency,
    orderStatus: order.status,
    expiresAt: order.expires_at,
    invoiceIssued: Boolean(order.invoice_url),
    paymentAmount: Number(query.total_amount),
    paymentCurrency: String(query.currency)
  }));

  if (order) {
    try {
      const inserted = await env.DB.prepare(
        "INSERT OR IGNORE INTO telegram_star_precheckout_queries (query_id, order_id, user_id, approved) VALUES (?, ?, ?, ?)"
      ).bind(query.id, order.id, order.user_id, valid ? 1 : 0).run();
      if ((inserted.meta?.changes ?? 0) === 0) {
        const saved = await env.DB.prepare(
          "SELECT order_id, user_id, approved FROM telegram_star_precheckout_queries WHERE query_id = ?"
        ).bind(query.id).first<{ order_id: string; user_id: number; approved: number }>();
        if (!saved || saved.order_id !== order.id || saved.user_id !== order.user_id || saved.approved !== 1) valid = false;
      }
    } catch {
      valid = false;
    }
  }

  try {
    await answerPreCheckout(env, query.id, valid, "Заказ недействителен или истёк. Создай новый счёт HESUMI Plus.");
  } catch {
    return json({ error: "Could not answer Telegram pre-checkout query; Telegram may retry" }, 503);
  }
  return json({ ok: true, preCheckoutApproved: valid });
}

async function handleSuccessfulPaymentUpdate(update: Record<string, unknown>, env: Env): Promise<Response> {
  const message = update.message as {
    from?: { id?: unknown; is_bot?: unknown };
    chat?: { type?: unknown };
    successful_payment?: {
      currency?: unknown; total_amount?: unknown; invoice_payload?: unknown; telegram_payment_charge_id?: unknown;
    };
  } | undefined;
  const payment = message?.successful_payment;
  if (!payment) return json({ ok: true, ignored: true });
  if (message?.chat?.type !== "private" || !Number.isSafeInteger(message.from?.id)
    || message.from?.is_bot !== false || typeof payment.invoice_payload !== "string"
    || typeof payment.telegram_payment_charge_id !== "string" || !payment.telegram_payment_charge_id) {
    return json({ error: "Invalid successful payment update" }, 400);
  }

  const order = await env.DB.prepare(
    "SELECT o.id, o.user_id, u.telegram_id, o.amount, o.currency, o.status FROM telegram_star_orders o JOIN users u ON u.id = o.user_id WHERE o.payload = ?"
  ).bind(payment.invoice_payload).first<{
    id: string; user_id: number; telegram_id: string; amount: number; currency: string; status: string;
  }>();
  const approvedCheckout = order ? await env.DB.prepare(
    "SELECT 1 AS approved FROM telegram_star_precheckout_queries WHERE order_id = ? AND user_id = ? AND approved = 1"
  ).bind(order.id, order.user_id).first<{ approved: number }>() : null;
  if (!order || !isValidTelegramStarsPayment({
    telegramId: String(message.from!.id),
    expectedTelegramId: order.telegram_id,
    orderAmount: order.amount,
    orderCurrency: order.currency,
    paymentAmount: Number(payment.total_amount),
    paymentCurrency: String(payment.currency),
    payloadMatches: true,
    chargeId: payment.telegram_payment_charge_id,
    approvedPreCheckout: Boolean(approvedCheckout)
  })) {
    return json({ error: "Payment does not match a valid HESUMI Plus order" }, 400);
  }

  const paymentId = crypto.randomUUID();
  const subscriptionId = crypto.randomUUID();
  const updateId = update.update_id as number;
  try {
    const results = await env.DB.batch([
      env.DB.prepare(
        "INSERT OR IGNORE INTO telegram_star_payments (id, order_id, user_id, telegram_payment_charge_id, update_id, amount, currency, status) SELECT ?, ?, ?, ?, ?, 200, 'XTR', 'paid' WHERE EXISTS (SELECT 1 FROM telegram_star_orders WHERE id = ? AND user_id = ? AND status = 'pending' AND invoice_url IS NOT NULL) AND EXISTS (SELECT 1 FROM telegram_star_precheckout_queries WHERE order_id = ? AND user_id = ? AND approved = 1)"
      ).bind(paymentId, order.id, order.user_id, payment.telegram_payment_charge_id, updateId, order.id, order.user_id, order.id, order.user_id),
      env.DB.prepare(
        "UPDATE telegram_star_orders SET status = 'paid', paid_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'pending' AND changes() = 1"
      ).bind(order.id),
      env.DB.prepare(
        `INSERT INTO account_plus_subscriptions
          (id, user_id, provider, status, starts_at, expires_at, telegram_payment_charge_id, idempotency_key)
         SELECT ?, ?, 'telegram_stars', 'active', CURRENT_TIMESTAMP,
           datetime(MAX(unixepoch('now'), COALESCE((
             SELECT MAX(unixepoch(expires_at)) FROM account_plus_subscriptions
             WHERE user_id = ? AND status = 'active' AND expires_at > CURRENT_TIMESTAMP
           ), unixepoch('now'))) + ?, 'unixepoch'),
           ?, ?
         WHERE changes() = 1`
      ).bind(subscriptionId, order.user_id, order.user_id, PLUS_PERIOD_SECONDS, payment.telegram_payment_charge_id, `telegram-stars-order:${order.id}`),
      env.DB.prepare(
        "INSERT INTO account_coin_ledger (id, user_id, amount, reason, idempotency_key) SELECT ?, ?, 250, 'plus_monthly_purchase', ? WHERE changes() = 1"
      ).bind(crypto.randomUUID(), order.user_id, `plus-coins:${order.id}`),
      env.DB.prepare(
        "INSERT INTO account_coin_wallets (user_id, balance) SELECT ?, 250 WHERE changes() = 1 ON CONFLICT(user_id) DO UPDATE SET balance = account_coin_wallets.balance + 250, updated_at = CURRENT_TIMESTAMP"
      ).bind(order.user_id)
    ]);
    const inserted = (results[0] as D1Change)?.meta?.changes ?? 0;
    const subscriptionInserted = (results[2] as D1Change)?.meta?.changes ?? 0;
    const coinsLedgerInserted = (results[3] as D1Change)?.meta?.changes ?? 0;
    const walletUpdated = (results[4] as D1Change)?.meta?.changes ?? 0;
    if (inserted === 0) {
      const known = await env.DB.prepare("SELECT status FROM telegram_star_payments WHERE telegram_payment_charge_id = ? OR order_id = ?")
        .bind(payment.telegram_payment_charge_id, order.id).first<{ status: string }>();
      if (known) return json({ ok: true, duplicate: true, activated: false });
      return json({ error: "Payment was not applied; retry delivery" }, 503);
    }
    if (subscriptionInserted !== 1 || coinsLedgerInserted !== 1 || walletUpdated !== 1) {
      return json({ error: "Payment recorded but Plus activation or renewal reward failed; manual reconciliation required" }, 500);
    }
  } catch {
    return json({ error: "Payment processing failed; Telegram should retry this update" }, 503);
  }
  return json({ ok: true, duplicate: false, activated: true, periodDays: 30 });
}

async function handleRefundedPaymentUpdate(update: Record<string, unknown>, env: Env): Promise<Response> {
  const message = update.message as { refunded_payment?: { telegram_payment_charge_id?: unknown } } | undefined;
  const chargeId = message?.refunded_payment?.telegram_payment_charge_id;
  if (typeof chargeId !== "string" || !chargeId) return json({ ok: true, ignored: true });
  const payment = await env.DB.prepare(
    "SELECT id, user_id FROM telegram_star_payments WHERE telegram_payment_charge_id = ? AND status = 'paid'"
  ).bind(chargeId).first<{ id: string; user_id: number }>();
  if (!payment) return json({ ok: true, duplicate: true });
  try {
    await env.DB.batch([
      env.DB.prepare("UPDATE telegram_star_payments SET status = 'refunded', refunded_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'paid'").bind(payment.id),
      env.DB.prepare("UPDATE account_plus_subscriptions SET status = 'revoked', updated_at = CURRENT_TIMESTAMP WHERE telegram_payment_charge_id = ? AND status = 'active'").bind(chargeId)
    ]);
  } catch {
    return json({ error: "Telegram refund is confirmed but local entitlement reconciliation must be retried" }, 503);
  }
  return json({ ok: true, refunded: true });
}

async function handleAdminRefundStarPayment(request: Request, env: Env): Promise<Response> {
  let body: { telegramPaymentChargeId?: unknown };
  try { body = await request.json() as { telegramPaymentChargeId?: unknown }; }
  catch { return json({ error: "Invalid JSON" }, 400); }
  if (typeof body.telegramPaymentChargeId !== "string" || !body.telegramPaymentChargeId) return json({ error: "Invalid charge ID" }, 400);
  const payment = await env.DB.prepare(
    "SELECT p.id, p.user_id, u.telegram_id FROM telegram_star_payments p JOIN users u ON u.id = p.user_id WHERE p.telegram_payment_charge_id = ? AND p.status = 'paid'"
  ).bind(body.telegramPaymentChargeId).first<{ id: string; user_id: number; telegram_id: string }>();
  if (!payment) return json({ error: "Paid transaction not found" }, 404);
  try {
    await telegramApi<boolean>(env, "refundStarPayment", {
      user_id: Number(payment.telegram_id),
      telegram_payment_charge_id: body.telegramPaymentChargeId
    });
  } catch {
    return json({ error: "Telegram refund failed; payment status was not changed" }, 502);
  }
  const reconciliation = await handleRefundedPaymentUpdate(
    { message: { refunded_payment: { telegram_payment_charge_id: body.telegramPaymentChargeId } } },
    env
  );
  if (!reconciliation.ok) {
    return json({
      error: "Telegram accepted the refund, but the local payment ledger and Plus entitlement could not be reconciled. Retry after webhook delivery or contact support."
    }, 503);
  }
  return json({ refunded: true });
}

async function handleTelegramWebhook(request: Request, env: Env): Promise<Response> {
  const webhookSecret = env.TELEGRAM_WEBHOOK_SECRET;
  if (!webhookSecret || webhookSecret.length < 32) {
    return json({ error: "Telegram webhook is not configured with a sufficiently strong secret" }, 503);
  }
  const suppliedSecret = request.headers.get("x-telegram-bot-api-secret-token") ?? "";
  if (!constantTimeEqual(webhookSecret, suppliedSecret)) return json({ error: "Invalid webhook secret" }, 401);

  const rawBody = await request.text();
  if (rawBody.length > 262144) return json({ error: "Update payload is too large" }, 413);

  let update: TelegramUpdateLike;
  try {
    update = JSON.parse(rawBody) as TelegramUpdateLike;
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  if (!Number.isSafeInteger(update.update_id) || (update.update_id as number) < 0) {
    return json({ error: "Invalid Telegram update ID" }, 400);
  }

  const updateRecord = update as unknown as Record<string, unknown>;
  if (updateRecord.pre_checkout_query) return handlePreCheckoutUpdate(updateRecord, env);
  const serviceMessage = update.message as Record<string, unknown> | undefined;
  if (serviceMessage?.successful_payment) return handleSuccessfulPaymentUpdate(updateRecord, env);
  if (serviceMessage?.refunded_payment) return handleRefundedPaymentUpdate(updateRecord, env);

  const privateMessage = update.message as {
    from?: { id?: unknown; is_bot?: unknown };
    chat?: { id?: unknown; type?: unknown };
    text?: unknown;
  } | undefined;
  if (privateMessage?.chat?.type === "private" && privateMessage.from?.is_bot === false
    && Number.isSafeInteger(privateMessage.from.id) && Number.isSafeInteger(privateMessage.chat.id)
    && typeof privateMessage.text === "string"
    && privateMessage.text.trim().split(/[\\s@]/, 1)[0] === "/paysupport") {
    const supportContact = env.SUPPORT_CONTACT?.trim();
    const supportText = supportContact
      ? `Поддержка HESUMI по вопросам оплаты: ${supportContact}. Укажите дату и сумму платежа; не отправляйте коды входа или данные аккаунта.`
      : "Поддержка HESUMI пока не настроена. Пожалуйста, обратитесь к владельцу бота по вопросам оплаты.";
    try {
      await telegramApi<boolean>(env, "sendMessage", {
        chat_id: privateMessage.chat.id,
        text: supportText
      }, 5000);
    } catch {
      return json({ error: "Could not deliver payment support instructions" }, 503);
    }
    return json({ ok: true, paymentSupport: true });
  }

  const message = update.message;
  const sender = message?.from as { id?: unknown; is_bot?: unknown; first_name?: unknown; username?: unknown } | undefined;
  const chat = message?.chat as { id?: unknown; type?: unknown; title?: unknown } | undefined;
  if (!sender || sender.is_bot === true || !Number.isSafeInteger(sender.id)
    || !chat || !Number.isSafeInteger(chat.id)
    || (chat.type !== "group" && chat.type !== "supergroup")) {
    return json({ ok: true, ignored: true });
  }

  const telegramId = String(sender.id);
  const chatId = String(chat.id);
  const messageId = message?.message_id;
  if (!Number.isSafeInteger(messageId) || (messageId as number) < 1) {
    return json({ ok: true, ignored: true, reason: "message_id_missing" });
  }
  const firstName = typeof sender.first_name === "string" && sender.first_name.trim()
    ? sender.first_name.trim().slice(0, 64) : "Telegram user";
  const username = typeof sender.username === "string" && sender.username.trim()
    ? sender.username.trim().slice(0, 32) : null;
  const chatTitle = typeof chat.title === "string" && chat.title.trim()
    ? chat.title.trim().slice(0, 255) : null;

  // Register observed human group members and reserve the update ID atomically.
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (telegram_id, first_name, username, last_seen_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP) ON CONFLICT(telegram_id) DO UPDATE SET first_name = excluded.first_name, username = excluded.username, last_seen_at = CURRENT_TIMESTAMP"
    ).bind(telegramId, firstName, username),
    env.DB.prepare(
      "INSERT OR IGNORE INTO account_profiles (user_id) SELECT id FROM users WHERE telegram_id = ?"
    ).bind(telegramId),
    env.DB.prepare(
      "INSERT INTO telegram_group_memberships (user_id, chat_id, chat_title, chat_type) SELECT id, ?, ?, ? FROM users WHERE telegram_id = ? ON CONFLICT(user_id, chat_id) DO UPDATE SET chat_title = excluded.chat_title, chat_type = excluded.chat_type, last_seen_at = CURRENT_TIMESTAMP"
    ).bind(chatId, chatTitle, chat.type, telegramId)
  ]);
  if (!isCountableTelegramMessage(update)) {
    return json({ ok: true, registered: true, counted: false, reason: "message_type_excluded" });
  }

  const account = await env.DB.prepare(
    "SELECT u.id, p.primary_group_id, p.time_zone FROM users u JOIN account_profiles p ON p.user_id = u.id WHERE u.telegram_id = ?"
  ).bind(telegramId).first<{ id: number; primary_group_id: string | null; time_zone: string }>();
  if (!account || account.primary_group_id !== chatId) {
    return json({ ok: true, registered: true, counted: false, reason: "not_primary_group" });
  }

  const nowMs = Date.now();
  const groupSubscriptions = await env.DB.prepare(
    "SELECT s.provider, s.status, s.starts_at AS startsAt, s.expires_at AS expiresAt FROM account_plus_subscriptions s JOIN account_profiles p ON p.user_id = s.user_id WHERE p.primary_group_id = ? AND s.provider = 'telegram_stars' AND s.status = 'active' AND s.starts_at <= CURRENT_TIMESTAMP AND s.expires_at > CURRENT_TIMESTAMP"
  ).bind(chatId).all<{ provider: string; status: string; startsAt: string; expiresAt: string }>();
  const groupHasPlus = hasActiveGroupPlusSubscription(groupSubscriptions.results, nowMs);

  let groupTimeZone: string | null = null;
  if (groupHasPlus) {
    const groupSettings = await env.DB.prepare(
      "SELECT time_zone FROM telegram_group_settings WHERE chat_id = ?"
    ).bind(chatId).first<{ time_zone: string }>();
    if (!groupSettings) {
      return json({ error: "The primary Plus group must have a confirmed timezone before counting can continue" }, 503);
    }
    groupTimeZone = groupSettings.time_zone;
  }

  let scope: "account" | "group";
  let usageDate: string;
  let timeZone: string;
  let resetAt: number;
  let usageLimit: 5000 | 7500;
  try {
    const usageScope = getMessageUsageScope({
      timestampMs: nowMs,
      isPlus: groupHasPlus,
      accountId: String(account.id),
      accountTimeZone: account.time_zone || "UTC",
      primaryGroupId: chatId,
      groupTimeZone
    });
    scope = usageScope.kind;
    usageDate = usageScope.usageDate;
    usageLimit = usageScope.limit;
    timeZone = groupHasPlus ? groupTimeZone! : account.time_zone || "UTC";
    resetAt = getNextLocalMidnight(nowMs, timeZone);
  } catch {
    return json({ error: "A valid IANA timezone is required before message counting" }, 503);
  }

  const eventKey = [update.update_id, chatId, messageId, account.id, scope, usageDate];

  const countStatement = scope === "group"
    ? env.DB.prepare(
      `INSERT INTO telegram_group_message_usage_state (chat_id, time_zone, usage_date, counted_messages, reset_at_ms)
       SELECT ?, ?, ?, 1, ? WHERE changes() = 1
         AND EXISTS (SELECT 1 FROM telegram_group_settings WHERE chat_id = ? AND time_zone = ?)
         AND EXISTS (SELECT 1 FROM account_plus_subscriptions s JOIN account_profiles p ON p.user_id = s.user_id
           WHERE p.primary_group_id = ? AND s.provider = 'telegram_stars' AND s.status = 'active'
             AND s.starts_at <= CURRENT_TIMESTAMP AND s.expires_at > CURRENT_TIMESTAMP)
       ON CONFLICT(chat_id) DO UPDATE SET
         usage_date = CASE WHEN telegram_group_message_usage_state.reset_at_ms <= ? THEN excluded.usage_date ELSE telegram_group_message_usage_state.usage_date END,
         counted_messages = CASE WHEN telegram_group_message_usage_state.reset_at_ms <= ? THEN 1 ELSE telegram_group_message_usage_state.counted_messages + 1 END,
         reset_at_ms = CASE WHEN telegram_group_message_usage_state.reset_at_ms <= ? THEN excluded.reset_at_ms ELSE telegram_group_message_usage_state.reset_at_ms END,
         time_zone = excluded.time_zone,
         updated_at = CURRENT_TIMESTAMP
       WHERE CASE WHEN telegram_group_message_usage_state.reset_at_ms <= ? THEN 0 ELSE telegram_group_message_usage_state.counted_messages END < 7500`
    ).bind(chatId, timeZone, usageDate, resetAt, chatId, timeZone, chatId, nowMs, nowMs, nowMs, nowMs)
    : env.DB.prepare(
      `INSERT INTO account_message_usage_state (user_id, time_zone, usage_date, counted_messages, reset_at_ms)
       SELECT ?, ?, ?, 1, ? WHERE changes() = 1
         AND EXISTS (SELECT 1 FROM account_profiles WHERE user_id = ? AND time_zone = ?)
       ON CONFLICT(user_id) DO UPDATE SET
         usage_date = CASE WHEN account_message_usage_state.reset_at_ms <= ? THEN excluded.usage_date ELSE account_message_usage_state.usage_date END,
         counted_messages = CASE WHEN account_message_usage_state.reset_at_ms <= ? THEN 1 ELSE account_message_usage_state.counted_messages + 1 END,
         reset_at_ms = CASE WHEN account_message_usage_state.reset_at_ms <= ? THEN excluded.reset_at_ms ELSE account_message_usage_state.reset_at_ms END,
         time_zone = excluded.time_zone,
         updated_at = CURRENT_TIMESTAMP
       WHERE CASE WHEN account_message_usage_state.reset_at_ms <= ? THEN 0 ELSE account_message_usage_state.counted_messages END < 5000`
    ).bind(account.id, timeZone, usageDate, resetAt, account.id, timeZone, nowMs, nowMs, nowMs, nowMs);

  // Re-check the selected usage scope in the same D1 batch that reserves the update.
  // This prevents a concurrent primary-group or Plus-entitlement change from consuming
  // an update ID before the message can be counted under the newly applicable scope.
  const reserveUpdateStatement = scope === "group"
    ? env.DB.prepare(
      `INSERT OR IGNORE INTO telegram_processed_updates (update_id)
       SELECT ? WHERE EXISTS (
         SELECT 1 FROM account_profiles
         WHERE user_id = ? AND primary_group_id = ?
           AND EXISTS (SELECT 1 FROM telegram_group_settings WHERE chat_id = ? AND time_zone = ?)
           AND EXISTS (SELECT 1 FROM account_plus_subscriptions s JOIN account_profiles p ON p.user_id = s.user_id
             WHERE p.primary_group_id = ? AND s.provider = 'telegram_stars' AND s.status = 'active'
               AND s.starts_at <= CURRENT_TIMESTAMP AND s.expires_at > CURRENT_TIMESTAMP)
       )`
    ).bind(update.update_id as number, account.id, chatId, chatId, timeZone, chatId)
    : env.DB.prepare(
      `INSERT OR IGNORE INTO telegram_processed_updates (update_id)
       SELECT ? WHERE EXISTS (
         SELECT 1 FROM account_profiles
         WHERE user_id = ? AND primary_group_id = ?
           AND time_zone = ?
           AND NOT EXISTS (SELECT 1 FROM account_plus_subscriptions s JOIN account_profiles p ON p.user_id = s.user_id
             WHERE p.primary_group_id = ? AND s.provider = 'telegram_stars' AND s.status = 'active'
               AND s.starts_at <= CURRENT_TIMESTAMP AND s.expires_at > CURRENT_TIMESTAMP)
       )`
    ).bind(update.update_id as number, account.id, chatId, timeZone, chatId);

  const countResults = await env.DB.batch([
    reserveUpdateStatement,
    env.DB.prepare(
      "INSERT OR IGNORE INTO telegram_counted_messages (update_id, chat_id, message_id, user_id, usage_scope, usage_date, counted) SELECT ?, ?, ?, ?, ?, ?, 0 WHERE changes() = 1 AND EXISTS (SELECT 1 FROM account_profiles WHERE user_id = ? AND primary_group_id = ?)"
    ).bind(...eventKey, account.id, chatId),
    countStatement,
    env.DB.prepare("UPDATE telegram_counted_messages SET counted = 1 WHERE update_id = ? AND changes() = 1")
      .bind(update.update_id as number),
    env.DB.prepare(
      "UPDATE account_profiles SET total_counted_messages = total_counted_messages + 1, pending_messages = pending_messages + 1, updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND changes() = 1"
    ).bind(account.id)
  ]);
  const updateInserted = (countResults[0] as D1Change)?.meta?.changes ?? 0;
  const eventInserted = (countResults[1] as D1Change)?.meta?.changes ?? 0;
  const counterChanged = (countResults[2] as D1Change)?.meta?.changes ?? 0;
  if (updateInserted === 0) {
    const alreadyProcessed = await env.DB.prepare(
      "SELECT 1 AS processed FROM telegram_processed_updates WHERE update_id = ?"
    ).bind(update.update_id as number).first<{ processed: number }>();
    if (alreadyProcessed) return json({ ok: true, duplicate: true, registered: true, counted: false });
    return json({ error: "Message usage scope changed during processing; Telegram should retry this update" }, 503);
  }
  return json({
    ok: true,
    duplicate: false,
    registered: true,
    counted: eventInserted === 1 && counterChanged === 1,
    scope,
    limit: usageLimit
  });
}

async function handleUpdateAccountTimezone(request: Request, env: Env, session: Session): Promise<Response> {
  let body: { timeZone?: unknown };
  try { body = await request.json() as { timeZone?: unknown }; }
  catch { return json({ error: "Invalid JSON" }, 400); }
  if (typeof body.timeZone !== "string" || body.timeZone.length > 64) return json({ error: "Invalid IANA timezone" }, 400);

  const now = Date.now();
  let resetAt: number;
  try { resetAt = getNextLocalMidnight(now, body.timeZone); }
  catch { return json({ error: "Invalid IANA timezone" }, 400); }

  const user = await env.DB.prepare("SELECT id FROM users WHERE telegram_id = ?")
    .bind(session.telegramId).first<{ id: number }>();
  if (!user) return json({ error: "User not found" }, 404);

  await env.DB.batch([
    env.DB.prepare("UPDATE account_profiles SET time_zone = ?, time_zone_set_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?")
      .bind(body.timeZone, user.id),
    env.DB.prepare(
      "UPDATE account_message_usage_state SET time_zone = ?, reset_at_ms = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?"
    ).bind(body.timeZone, resetAt, user.id)
  ]);
  return json({ updated: true, timeZone: body.timeZone, resetAt });
}

async function handleUpdateGroupTimezone(request: Request, env: Env, session: Session): Promise<Response> {
  let body: { chatId?: unknown; timeZone?: unknown };
  try { body = await request.json() as { chatId?: unknown; timeZone?: unknown }; }
  catch { return json({ error: "Invalid JSON" }, 400); }
  if (typeof body.chatId !== "string" || !/^-?\d{1,20}$/.test(body.chatId)
    || typeof body.timeZone !== "string" || body.timeZone.length > 64) {
    return json({ error: "Invalid group ID or IANA timezone" }, 400);
  }

  const now = Date.now();
  let resetAt: number;
  try { resetAt = getNextLocalMidnight(now, body.timeZone); }
  catch { return json({ error: "Invalid IANA timezone" }, 400); }

  if (!env.BOT_TOKEN) return json({ error: "Telegram Bot API is not configured" }, 503);
  const user = await env.DB.prepare("SELECT id FROM users WHERE telegram_id = ?")
    .bind(session.telegramId).first<{ id: number }>();
  if (!user) return json({ error: "User not found" }, 404);
  const membership = await env.DB.prepare(
    "SELECT 1 AS member FROM telegram_group_memberships WHERE user_id = ? AND chat_id = ?"
  ).bind(user.id, body.chatId).first<{ member: number }>();
  if (!membership) return json({ error: "This group has not been observed for your account" }, 404);

  let telegramResult: { ok?: boolean; result?: { status?: string } };
  try {
    const response = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/getChatMember?chat_id=${encodeURIComponent(body.chatId)}&user_id=${encodeURIComponent(session.telegramId)}`);
    telegramResult = await response.json() as typeof telegramResult;
  } catch {
    return json({ error: "Could not verify Telegram group administrator status" }, 503);
  }
  if (!telegramResult.ok) return json({ error: "Telegram could not verify administrator status; ensure the bot is an administrator in this group" }, 503);
  if (telegramResult.result?.status !== "creator" && telegramResult.result?.status !== "administrator") {
    return json({ error: "Only a Telegram group administrator can change this timezone" }, 403);
  }

  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO telegram_group_settings (chat_id, time_zone, time_zone_set_by_user_id, confirmed_at, updated_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(chat_id) DO UPDATE SET time_zone = excluded.time_zone, time_zone_set_by_user_id = excluded.time_zone_set_by_user_id, confirmed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP"
    ).bind(body.chatId, body.timeZone, user.id),
    env.DB.prepare(
      "UPDATE telegram_group_message_usage_state SET time_zone = ?, reset_at_ms = ?, updated_at = CURRENT_TIMESTAMP WHERE chat_id = ?"
    ).bind(body.timeZone, resetAt, body.chatId)
  ]);
  return json({ updated: true, chatId: body.chatId, timeZone: body.timeZone, confirmedByTelegramAdmin: true, resetAt });
}

async function handleSelectPrimaryGroup(request: Request, env: Env, session: Session): Promise<Response> {
  let body: { chatId?: unknown };
  try {
    body = await request.json() as { chatId?: unknown };
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  if (typeof body.chatId !== "string" || !/^-?\d{1,20}$/.test(body.chatId)) {
    return json({ error: "Invalid group ID" }, 400);
  }

  const user = await env.DB.prepare(
    "SELECT id FROM users WHERE telegram_id = ?"
  ).bind(session.telegramId).first<{ id: number }>();
  if (!user) return json({ error: "User not found" }, 404);

  const updated = await env.DB.prepare(
    "UPDATE account_profiles SET primary_group_id = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND EXISTS (SELECT 1 FROM telegram_group_memberships WHERE user_id = ? AND chat_id = ?)"
  ).bind(body.chatId, user.id, user.id, body.chatId).run();
  if ((updated.meta?.changes ?? 0) !== 1) {
    return json({ error: "This group has not been observed for your account yet" }, 404);
  }
  return json({ updated: true, primaryGroupId: body.chatId });
}

async function handleAccountOverview(env: Env, session: Session): Promise<Response> {
  const account = await env.DB.prepare(
    "SELECT u.id, u.telegram_id, u.first_name, u.username, u.created_at, p.primary_group_id, p.total_counted_messages, p.pending_messages, p.time_zone, p.time_zone_set_at FROM users u LEFT JOIN account_profiles p ON p.user_id = u.id WHERE u.telegram_id = ?"
  ).bind(session.telegramId).first<{
    id: number;
    telegram_id: string;
    first_name: string;
    username: string | null;
    created_at: string;
    primary_group_id: string | null;
    total_counted_messages: number | null;
    pending_messages: number | null;
    time_zone: string | null;
    time_zone_set_at: string | null;
  }>();
  if (!account) return json({ error: "User not found" }, 404);

  const [characters, groups, blocks, wallet, acquisitions, plusSubscription, paymentHistory] = await Promise.all([
    env.DB.prepare(
      "SELECT id, character_id, stage, is_active, created_at FROM account_characters WHERE user_id = ? ORDER BY created_at, id"
    ).bind(account.id).all<{
      id: string;
      character_id: string;
      stage: string;
      is_active: number;
      created_at: string;
    }>(),
    env.DB.prepare(
      "SELECT m.chat_id, m.chat_title, m.chat_type, m.last_seen_at, gs.time_zone, CASE WHEN p.primary_group_id = m.chat_id THEN 1 ELSE 0 END AS is_primary FROM telegram_group_memberships m JOIN account_profiles p ON p.user_id = m.user_id LEFT JOIN telegram_group_settings gs ON gs.chat_id = m.chat_id WHERE m.user_id = ? ORDER BY m.last_seen_at DESC, m.chat_id"
    ).bind(account.id).all<{
      chat_id: string;
      chat_title: string | null;
      chat_type: string;
      last_seen_at: string;
      time_zone: string | null;
      is_primary: number;
    }>(),
    env.DB.prepare(
      "SELECT u.telegram_id, u.first_name, u.username, b.created_at FROM account_blocks b JOIN users u ON u.id = b.blocked_user_id WHERE b.blocker_user_id = ? ORDER BY b.created_at DESC, u.telegram_id"
    ).bind(account.id).all<{
      telegram_id: string;
      first_name: string;
      username: string | null;
      created_at: string;
    }>(),
    env.DB.prepare(
      "SELECT balance FROM account_coin_wallets WHERE user_id = ?"
    ).bind(account.id).first<{ balance: number }>(),
    env.DB.prepare(
      "SELECT character_instance_id, character_id, source, source_reference, acquired_at FROM account_character_acquisitions WHERE user_id = ? ORDER BY acquired_at, id"
    ).bind(account.id).all<{
      character_instance_id: string;
      character_id: string;
      source: string;
      source_reference: string | null;
      acquired_at: string;
    }>(),
    env.DB.prepare(
      "SELECT status, starts_at, expires_at FROM account_plus_subscriptions WHERE user_id = ? AND status = 'active' AND starts_at <= CURRENT_TIMESTAMP AND expires_at > CURRENT_TIMESTAMP ORDER BY expires_at DESC LIMIT 1"
    ).bind(account.id).first<{ status: string; starts_at: string; expires_at: string }>(),
    env.DB.prepare(
      "SELECT amount, currency, status, created_at, refunded_at FROM telegram_star_payments WHERE user_id = ? ORDER BY created_at DESC LIMIT 10"
    ).bind(account.id).all<{ amount: number; currency: string; status: string; created_at: string; refunded_at: string | null }>()
  ]);

  return json({
    account: {
      telegramId: account.telegram_id,
      firstName: account.first_name,
      username: account.username,
      createdAt: account.created_at,
      primaryGroupId: account.primary_group_id,
      totalCountedMessages: account.total_counted_messages ?? 0,
      pendingMessages: account.pending_messages ?? 0,
      timeZone: account.time_zone ?? "UTC",
      timeZoneConfigured: account.time_zone_set_at !== null
    },
    characters: characters.results.map((character) => ({
      id: character.id,
      characterId: character.character_id,
      stage: character.stage,
      isActive: character.is_active === 1,
      createdAt: character.created_at
    })),
    characterAcquisitions: acquisitions.results.map((acquisition) => ({
      characterInstanceId: acquisition.character_instance_id,
      characterId: acquisition.character_id,
      source: acquisition.source,
      sourceReference: acquisition.source_reference,
      acquiredAt: acquisition.acquired_at
    })),
    groups: groups.results.map((group) => ({
      chatId: group.chat_id,
      title: group.chat_title,
      type: group.chat_type,
      lastSeenAt: group.last_seen_at,
      timeZone: group.time_zone,
      isPrimary: group.is_primary === 1
    })),
    blocks: blocks.results.map((block) => ({
      telegramId: block.telegram_id,
      firstName: block.first_name,
      username: block.username,
      createdAt: block.created_at
    })),
    wallet: wallet ? { balance: wallet.balance } : null,
    plus: {
      active: Boolean(plusSubscription),
      startsAt: plusSubscription?.starts_at ?? null,
      expiresAt: plusSubscription?.expires_at ?? null,
      priceStars: PLUS_PRICE_STARS,
      periodDays: 30,
      autoRenew: false
    },
    plusPayments: paymentHistory.results.map((payment) => ({
      amount: payment.amount,
      currency: payment.currency,
      status: payment.status,
      createdAt: payment.created_at,
      refundedAt: payment.refunded_at
    }))
  });
}

async function handleCreatePair(env: Env, session: Session): Promise<Response> {
  const user = await env.DB.prepare("SELECT id FROM users WHERE telegram_id = ?").bind(session.telegramId).first<{ id: number }>();
  if (!user) return json({ error: "User not found" }, 404);
  const existing = await env.DB.prepare("SELECT pair_id FROM pair_members WHERE user_id = ?").bind(user.id).first<{ pair_id: string }>();
  if (existing) return json({ error: "You already belong to a pair" }, 409);

  const pairId = crypto.randomUUID();
  const inviteCode = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const inviteHash = hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(inviteCode)));
  let batch: D1Result[];
  try {
    batch = await env.DB.batch([
    env.DB.prepare("INSERT INTO pairs (id, invite_code_hash, invite_expires_at) VALUES (?, ?, datetime('now', '+7 days'))").bind(pairId, inviteHash),
    env.DB.prepare("INSERT INTO pair_members (pair_id, user_id, role) VALUES (?, ?, 'owner')").bind(pairId, user.id),
    env.DB.prepare("INSERT INTO pets (id, pair_id, name, species, stage, last_needs_update_at) VALUES (?, ?, 'Mochi', 'sproutling', 'egg', CURRENT_TIMESTAMP)").bind(crypto.randomUUID(), pairId),
    env.DB.prepare("INSERT INTO wallets (pair_id, balance) VALUES (?, 0)").bind(pairId)
    ]);
  } catch {
    return json({ error: "You already belong to a pair or the pair could not be created" }, 409);
  }
  if (batch.length !== 4) return json({ error: "Could not create pair" }, 500);
  return json({ pair: { id: pairId, status: "pending" }, inviteCode, inviteExpiresInDays: 7 }, 201);
}

async function handleAcceptInvite(request: Request, env: Env, session: Session): Promise<Response> {
  let body: { inviteCode?: unknown };
  try { body = await request.json() as { inviteCode?: unknown }; } catch { return json({ error: "Invalid JSON" }, 400); }
  if (typeof body.inviteCode !== "string" || !/^[a-f0-9]{32}$/i.test(body.inviteCode)) return json({ error: "Invalid invitation code" }, 400);

  const user = await env.DB.prepare("SELECT id FROM users WHERE telegram_id = ?").bind(session.telegramId).first<{ id: number }>();
  if (!user) return json({ error: "User not found" }, 404);
  const inviteHash = hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body.inviteCode.toLowerCase())));
  const results = await env.DB.batch([
    env.DB.prepare(
      "INSERT OR IGNORE INTO pair_members (pair_id, user_id, role) SELECT p.id, ?, 'partner' FROM pairs p WHERE p.invite_code_hash = ? AND p.status = 'pending' AND p.invite_expires_at > CURRENT_TIMESTAMP AND (SELECT COUNT(*) FROM pair_members pm WHERE pm.pair_id = p.id) = 1 AND NOT EXISTS (SELECT 1 FROM pair_members mine WHERE mine.user_id = ?)"
    ).bind(user.id, inviteHash, user.id),
    env.DB.prepare(
      "UPDATE pairs SET status = 'active', activated_at = CURRENT_TIMESTAMP, invite_code_hash = NULL WHERE id = (SELECT pair_id FROM pair_members WHERE user_id = ?) AND status = 'pending' AND (SELECT COUNT(*) FROM pair_members WHERE pair_id = pairs.id) = 2"
    ).bind(user.id)
  ]);
  if ((results[0] as D1Change)?.meta?.changes !== 1) return json({ error: "Invitation is invalid, expired, or already used" }, 409);

  const pair = await env.DB.prepare(
    "SELECT p.id, p.status, p.activated_at FROM pairs p JOIN pair_members pm ON pm.pair_id = p.id WHERE pm.user_id = ?"
  ).bind(user.id).first<{ id: string; status: string; activated_at: string | null }>();
  return json({ pair }, 200);
}




async function applyPetNeedsDecay(env: Env, pairId: string): Promise<void> {
  await env.DB.prepare(
    "UPDATE pets SET hunger = MAX(0, hunger - CAST((julianday('now') - julianday(COALESCE(last_needs_update_at, created_at))) * 24 AS INTEGER) * 4), happiness = MAX(0, happiness - CAST((julianday('now') - julianday(COALESCE(last_needs_update_at, created_at))) * 24 AS INTEGER)), energy = MIN(100, energy + CAST((julianday('now') - julianday(COALESCE(last_needs_update_at, created_at))) * 24 AS INTEGER) * 2), last_needs_update_at = datetime(COALESCE(last_needs_update_at, created_at), '+' || CAST((julianday('now') - julianday(COALESCE(last_needs_update_at, created_at))) * 24 AS INTEGER) || ' hours'), updated_at = CURRENT_TIMESTAMP WHERE pair_id = ? AND CAST((julianday('now') - julianday(COALESCE(last_needs_update_at, created_at))) * 24 AS INTEGER) > 0"
  ).bind(pairId).run();
}

async function handlePetCare(request: Request, env: Env, session: Session): Promise<Response> {
  let body: { action?: unknown; idempotencyKey?: unknown };
  try { body = await request.json() as { action?: unknown; idempotencyKey?: unknown }; } catch { return json({ error: "Invalid JSON" }, 400); }
  if (!["feed", "play", "rest"].includes(String(body.action))) return json({ error: "Unknown care action" }, 400);
  if (typeof body.idempotencyKey !== "string" || !/^[0-9a-f-]{36}$/i.test(body.idempotencyKey)) return json({ error: "Invalid idempotency key" }, 400);

  const user = await env.DB.prepare("SELECT id FROM users WHERE telegram_id = ?").bind(session.telegramId).first<{ id: number }>();
  if (!user) return json({ error: "User not found" }, 404);
  const action = body.action as "feed" | "play" | "rest";
  const activePair = await env.DB.prepare("SELECT p.id FROM pair_members pm JOIN pairs p ON p.id = pm.pair_id WHERE pm.user_id = ? AND p.status = 'active'").bind(user.id).first<{ id: string }>();
  if (!activePair) return json({ error: "An active pair is required" }, 409);
  await applyPetNeedsDecay(env, activePair.id);
  const results = await env.DB.batch([
    env.DB.prepare(
      "INSERT OR IGNORE INTO pet_actions (idempotency_key, pair_id, actor_user_id, action) SELECT ?, p.id, ?, ? FROM pair_members pm JOIN pairs p ON p.id = pm.pair_id WHERE pm.user_id = ? AND p.status = 'active' AND NOT EXISTS (SELECT 1 FROM pet_actions recent WHERE recent.pair_id = p.id AND recent.action = ? AND recent.created_at > datetime('now', '-30 seconds')) AND (SELECT COUNT(*) FROM pet_actions daily WHERE daily.pair_id = p.id AND daily.created_at >= datetime('now', 'start of day')) < 20"
    ).bind(body.idempotencyKey, user.id, action, user.id, action),
    env.DB.prepare(
      "UPDATE pets SET hunger = MIN(100, MAX(0, hunger + CASE ? WHEN 'feed' THEN -20 WHEN 'rest' THEN 5 WHEN 'play' THEN 10 ELSE 0 END)), happiness = MIN(100, MAX(0, happiness + CASE ? WHEN 'play' THEN 20 WHEN 'feed' THEN 2 ELSE 0 END)), energy = MIN(100, MAX(0, energy + CASE ? WHEN 'rest' THEN 25 WHEN 'play' THEN -10 ELSE 0 END)), xp = xp + CASE ? WHEN 'play' THEN 4 WHEN 'feed' THEN 3 ELSE 2 END, level = MAX(level, CAST((xp + CASE ? WHEN 'play' THEN 4 WHEN 'feed' THEN 3 ELSE 2 END) / 100 AS INTEGER) + 1), stage = COALESCE((SELECT es.stage FROM evolution_stages es WHERE es.species = pets.species AND es.min_level <= MAX(level, CAST((xp + CASE ? WHEN 'play' THEN 4 WHEN 'feed' THEN 3 ELSE 2 END) / 100 AS INTEGER) + 1) ORDER BY es.min_level DESC LIMIT 1), stage), updated_at = CURRENT_TIMESTAMP WHERE pair_id = (SELECT pair_id FROM pet_actions WHERE idempotency_key = ?) AND changes() = 1"
    ).bind(action, action, action, action, action, action, body.idempotencyKey),
    env.DB.prepare(
      "INSERT OR IGNORE INTO ledger (id, pair_id, actor_user_id, amount, reason, idempotency_key) SELECT ?, pair_id, actor_user_id, 1, 'pet_action:' || action, 'pet-action:' || idempotency_key FROM pet_actions WHERE idempotency_key = ? AND changes() = 1"
    ).bind(crypto.randomUUID(), body.idempotencyKey),
    env.DB.prepare(
      "UPDATE wallets SET balance = balance + 1, updated_at = CURRENT_TIMESTAMP WHERE pair_id = (SELECT pair_id FROM pet_actions WHERE idempotency_key = ?) AND changes() = 1"
    ).bind(body.idempotencyKey)
  ]);
  if ((results[0] as D1Change)?.meta?.changes !== 1) {
    return json({ error: "Care action is on cooldown, daily limit reached, or the pair is not active" }, 429);
  }

  const actionPair = await env.DB.prepare("SELECT pair_id FROM pet_actions WHERE idempotency_key = ?").bind(body.idempotencyKey).first<{ pair_id: string }>();
  if (actionPair) await evaluateAchievements(env, actionPair.pair_id);
  const state = await env.DB.prepare(
    "SELECT pet.name AS pet_name, pet.stage AS pet_stage, pet.level AS pet_level, pet.xp AS pet_xp, pet.hunger, pet.happiness, pet.energy, w.balance AS coins FROM pets pet JOIN wallets w ON w.pair_id = pet.pair_id WHERE pet.pair_id = (SELECT pair_id FROM pet_actions WHERE idempotency_key = ?)"
  ).bind(body.idempotencyKey).first<Record<string, unknown>>();
  return json({ pet: state, action });
}


async function handleListQuests(env: Env, session: Session): Promise<Response> {
  const pair = await env.DB.prepare(
    "SELECT p.id FROM users u JOIN pair_members pm ON pm.user_id = u.id JOIN pairs p ON p.id = pm.pair_id WHERE u.telegram_id = ? AND p.status = 'active'"
  ).bind(session.telegramId).first<{ id: string }>();
  if (!pair) return json({ error: "An active pair is required" }, 409);

  const quests = await env.DB.prepare(
    "SELECT q.id, q.code, q.title, q.description, q.reward_xp, q.reward_coins, CASE WHEN qc.id IS NULL THEN 0 ELSE 1 END AS completed, CASE WHEN q.required_action IS NULL OR EXISTS (SELECT 1 FROM pet_actions pa WHERE pa.pair_id = ? AND pa.action = q.required_action AND pa.created_at >= datetime('now', 'start of day')) THEN 1 ELSE 0 END AS ready FROM quests q LEFT JOIN quest_completions qc ON qc.quest_id = q.id AND qc.pair_id = ? AND qc.idempotency_key = ('quest:' || ? || ':' || q.code || ':' || date('now')) WHERE q.active = 1 ORDER BY q.code"
  ).bind(pair.id, pair.id, pair.id).all();
  return json({ quests: quests.results });
}

async function handleCompleteQuest(request: Request, env: Env, session: Session): Promise<Response> {
  let body: { code?: unknown };
  try { body = await request.json() as { code?: unknown }; } catch { return json({ error: "Invalid JSON" }, 400); }
  if (typeof body.code !== "string" || !/^[a-z_]{3,40}$/.test(body.code)) return json({ error: "Invalid quest code" }, 400);

  const user = await env.DB.prepare("SELECT id FROM users WHERE telegram_id = ?").bind(session.telegramId).first<{ id: number }>();
  if (!user) return json({ error: "User not found" }, 404);
  const quest = await env.DB.prepare(
    "SELECT q.id, q.required_action, q.reward_xp, q.reward_coins FROM quests q WHERE q.code = ? AND q.active = 1"
  ).bind(body.code).first<{ id: string; required_action: string | null; reward_xp: number; reward_coins: number }>();
  if (!quest) return json({ error: "Quest not found" }, 404);
  const pair = await env.DB.prepare(
    "SELECT p.id FROM pair_members pm JOIN pairs p ON p.id = pm.pair_id WHERE pm.user_id = ? AND p.status = 'active'"
  ).bind(user.id).first<{ id: string }>();
  if (!pair) return json({ error: "An active pair is required" }, 409);

  if (quest.required_action) {
    const performed = await env.DB.prepare(
      "SELECT 1 AS ok FROM pet_actions WHERE pair_id = ? AND action = ? AND created_at >= datetime('now', 'start of day') LIMIT 1"
    ).bind(pair.id, quest.required_action).first<{ ok: number }>();
    if (!performed) return json({ error: "Complete the required care action first" }, 409);
  }

  const day = await env.DB.prepare("SELECT date('now') AS day").first<{ day: string }>();
  if (!day) return json({ error: "Could not determine quest day" }, 503);
  const completionKey = "quest:" + pair.id + ":" + body.code + ":" + day.day;
  const results = await env.DB.batch([
    env.DB.prepare(
      "INSERT OR IGNORE INTO quest_completions (id, quest_id, pair_id, completed_by, idempotency_key) SELECT ?, q.id, pm.pair_id, ?, ? FROM quests q JOIN pair_members pm ON pm.user_id = ? JOIN pairs p ON p.id = pm.pair_id WHERE q.code = ? AND q.active = 1 AND p.status = 'active' AND (? IS NULL OR EXISTS (SELECT 1 FROM pet_actions pa WHERE pa.pair_id = pm.pair_id AND pa.action = q.required_action AND pa.created_at >= datetime('now', 'start of day')))"
    ).bind(crypto.randomUUID(), user.id, completionKey, user.id, body.code, quest.required_action),
    env.DB.prepare(
      "UPDATE pets SET xp = xp + (SELECT q.reward_xp FROM quests q JOIN quest_completions qc ON qc.quest_id = q.id WHERE qc.idempotency_key = ?), level = MAX(level, CAST((xp + (SELECT q.reward_xp FROM quests q JOIN quest_completions qc ON qc.quest_id = q.id WHERE qc.idempotency_key = ?)) / 100 AS INTEGER) + 1), stage = COALESCE((SELECT es.stage FROM evolution_stages es WHERE es.species = pets.species AND es.min_level <= MAX(level, CAST((xp + (SELECT q.reward_xp FROM quests q JOIN quest_completions qc ON qc.quest_id = q.id WHERE qc.idempotency_key = ?)) / 100 AS INTEGER) + 1) ORDER BY es.min_level DESC LIMIT 1), stage), updated_at = CURRENT_TIMESTAMP WHERE pair_id = (SELECT pair_id FROM quest_completions WHERE idempotency_key = ?) AND changes() = 1"
    ).bind(completionKey, completionKey, completionKey, completionKey),
    env.DB.prepare(
      "INSERT OR IGNORE INTO ledger (id, pair_id, actor_user_id, amount, reason, idempotency_key) SELECT ?, qc.pair_id, qc.completed_by, q.reward_coins, 'quest:' || q.code, 'quest-reward:' || qc.idempotency_key FROM quest_completions qc JOIN quests q ON q.id = qc.quest_id WHERE qc.idempotency_key = ? AND changes() = 1"
    ).bind(crypto.randomUUID(), completionKey),
    env.DB.prepare(
      "UPDATE wallets SET balance = balance + (SELECT q.reward_coins FROM quests q JOIN quest_completions qc ON qc.quest_id = q.id WHERE qc.idempotency_key = ?), updated_at = CURRENT_TIMESTAMP WHERE pair_id = (SELECT pair_id FROM quest_completions WHERE idempotency_key = ?) AND changes() = 1"
    ).bind(completionKey, completionKey)
  ]);
  if ((results[0] as D1Change)?.meta?.changes !== 1) return json({ error: "Quest already completed today" }, 409);
  await evaluateAchievements(env, pair.id);

  const state = await env.DB.prepare(
    "SELECT pet.level AS pet_level, pet.xp AS pet_xp, w.balance AS coins FROM pets pet JOIN wallets w ON w.pair_id = pet.pair_id WHERE pet.pair_id = ?"
  ).bind(pair.id).first<Record<string, unknown>>();
  return json({ completed: body.code, rewards: { xp: quest.reward_xp, coins: quest.reward_coins }, state });
}


async function handleShopCatalog(env: Env, session: Session): Promise<Response> {
  const pair = await env.DB.prepare(
    "SELECT p.id, w.balance FROM users u JOIN pair_members pm ON pm.user_id = u.id JOIN pairs p ON p.id = pm.pair_id JOIN wallets w ON w.pair_id = p.id WHERE u.telegram_id = ? AND p.status = 'active'"
  ).bind(session.telegramId).first<{ id: string; balance: number }>();
  if (!pair) return json({ error: "An active pair is required" }, 409);
  const items = await env.DB.prepare(
    "SELECT i.id, i.code, i.name, i.description, i.category, i.slot, i.price_coins, i.rarity, i.asset_key, i.metadata_json, COALESCE(pi.quantity, 0) AS owned_quantity FROM items i LEFT JOIN pair_inventory pi ON pi.item_id = i.id AND pi.pair_id = ? WHERE i.active = 1 ORDER BY i.category, i.price_coins, i.name"
  ).bind(pair.id).all();
  return json({ items: items.results, balance: pair.balance });
}

async function handlePurchase(request: Request, env: Env, session: Session): Promise<Response> {
  let body: { itemCode?: unknown; idempotencyKey?: unknown };
  try { body = await request.json() as { itemCode?: unknown; idempotencyKey?: unknown }; } catch { return json({ error: "Invalid JSON" }, 400); }
  if (typeof body.itemCode !== "string" || !/^[a-z0-9_-]{2,64}$/.test(body.itemCode)) return json({ error: "Invalid item code" }, 400);
  if (typeof body.idempotencyKey !== "string" || !/^[0-9a-f-]{36}$/i.test(body.idempotencyKey)) return json({ error: "Invalid idempotency key" }, 400);

  const user = await env.DB.prepare("SELECT id FROM users WHERE telegram_id = ?").bind(session.telegramId).first<{ id: number }>();
  if (!user) return json({ error: "User not found" }, 404);
  const pair = await env.DB.prepare(
    "SELECT p.id FROM pair_members pm JOIN pairs p ON p.id = pm.pair_id WHERE pm.user_id = ? AND p.status = 'active'"
  ).bind(user.id).first<{ id: string }>();
  if (!pair) return json({ error: "An active pair is required" }, 409);

  const results = await env.DB.batch([
    env.DB.prepare(
      "INSERT OR IGNORE INTO shop_purchases (idempotency_key, pair_id, actor_user_id, item_id, price_coins) SELECT ?, pm.pair_id, ?, i.id, i.price_coins FROM items i JOIN pair_members pm ON pm.user_id = ? JOIN pairs p ON p.id = pm.pair_id JOIN wallets w ON w.pair_id = p.id WHERE i.code = ? AND i.active = 1 AND p.status = 'active' AND w.balance >= i.price_coins AND (i.stackable = 1 OR NOT EXISTS (SELECT 1 FROM pair_inventory owned WHERE owned.pair_id = pm.pair_id AND owned.item_id = i.id))"
    ).bind(body.idempotencyKey, user.id, user.id, body.itemCode),
    env.DB.prepare(
      "UPDATE wallets SET balance = balance - (SELECT price_coins FROM shop_purchases WHERE idempotency_key = ?), updated_at = CURRENT_TIMESTAMP WHERE pair_id = (SELECT pair_id FROM shop_purchases WHERE idempotency_key = ?) AND changes() = 1 AND balance >= (SELECT price_coins FROM shop_purchases WHERE idempotency_key = ?)"
    ).bind(body.idempotencyKey, body.idempotencyKey, body.idempotencyKey),
    env.DB.prepare(
      "INSERT INTO pair_inventory (pair_id, item_id, quantity) SELECT pair_id, item_id, 1 FROM shop_purchases WHERE idempotency_key = ? AND changes() = 1 ON CONFLICT(pair_id, item_id) DO UPDATE SET quantity = pair_inventory.quantity + 1"
    ).bind(body.idempotencyKey),
    env.DB.prepare(
      "INSERT OR IGNORE INTO ledger (id, pair_id, actor_user_id, amount, reason, idempotency_key) SELECT ?, sp.pair_id, sp.actor_user_id, -sp.price_coins, 'shop_purchase:' || i.code, 'shop:' || sp.idempotency_key FROM shop_purchases sp JOIN items i ON i.id = sp.item_id WHERE sp.idempotency_key = ? AND sp.price_coins > 0 AND changes() = 1"
    ).bind(crypto.randomUUID(), body.idempotencyKey)
  ]);
  if ((results[0] as D1Change)?.meta?.changes !== 1) return json({ error: "Item unavailable, already owned, or insufficient coins" }, 409);

  const result = await env.DB.prepare(
    "SELECT i.code, i.name, i.category, i.slot, sp.price_coins, pi.quantity, w.balance FROM shop_purchases sp JOIN items i ON i.id = sp.item_id JOIN pair_inventory pi ON pi.pair_id = sp.pair_id AND pi.item_id = sp.item_id JOIN wallets w ON w.pair_id = sp.pair_id WHERE sp.idempotency_key = ?"
  ).bind(body.idempotencyKey).first<Record<string, unknown>>();
  return json({ purchase: result }, 201);
}

async function handleWardrobe(env: Env, session: Session): Promise<Response> {
  const pair = await env.DB.prepare(
    "SELECT p.id FROM users u JOIN pair_members pm ON pm.user_id = u.id JOIN pairs p ON p.id = pm.pair_id WHERE u.telegram_id = ? AND p.status = 'active'"
  ).bind(session.telegramId).first<{ id: string }>();
  if (!pair) return json({ error: "An active pair is required" }, 409);
  const inventory = await env.DB.prepare(
    "SELECT i.id, i.code, i.name, i.description, i.category, i.slot, i.rarity, i.asset_key, pi.quantity, CASE WHEN e.item_id IS NULL THEN 0 ELSE 1 END AS equipped FROM pair_inventory pi JOIN items i ON i.id = pi.item_id LEFT JOIN pet_equipment e ON e.pair_id = pi.pair_id AND e.item_id = pi.item_id WHERE pi.pair_id = ? AND i.category IN ('clothing', 'accessory') ORDER BY i.category, i.name"
  ).bind(pair.id).all();
  const equipment = await env.DB.prepare(
    "SELECT e.slot, i.code, i.name, i.asset_key FROM pet_equipment e JOIN items i ON i.id = e.item_id WHERE e.pair_id = ? ORDER BY e.slot"
  ).bind(pair.id).all();
  return json({ inventory: inventory.results, equipment: equipment.results });
}

async function handleEquip(request: Request, env: Env, session: Session): Promise<Response> {
  let body: { itemCode?: unknown };
  try { body = await request.json() as { itemCode?: unknown }; } catch { return json({ error: "Invalid JSON" }, 400); }
  if (typeof body.itemCode !== "string" || !/^[a-z0-9_-]{2,64}$/.test(body.itemCode)) return json({ error: "Invalid item code" }, 400);
  const user = await env.DB.prepare("SELECT id FROM users WHERE telegram_id = ?").bind(session.telegramId).first<{ id: number }>();
  if (!user) return json({ error: "User not found" }, 404);
  const result = await env.DB.prepare(
    "INSERT INTO pet_equipment (pair_id, slot, item_id) SELECT pi.pair_id, i.slot, i.id FROM items i JOIN pair_inventory pi ON pi.item_id = i.id JOIN pair_members pm ON pm.pair_id = pi.pair_id JOIN pairs p ON p.id = pi.pair_id WHERE pm.user_id = ? AND p.status = 'active' AND i.code = ? AND i.category IN ('clothing', 'accessory') AND i.slot IS NOT NULL AND pi.quantity > 0 ON CONFLICT(pair_id, slot) DO UPDATE SET item_id = excluded.item_id, equipped_at = CURRENT_TIMESTAMP"
  ).bind(user.id, body.itemCode).run();
  if (result.meta.changes !== 1) return json({ error: "Item is not owned or cannot be equipped" }, 409);
  return handleWardrobe(env, session);
}

async function handleUnequip(request: Request, env: Env, session: Session): Promise<Response> {
  let body: { slot?: unknown };
  try { body = await request.json() as { slot?: unknown }; } catch { return json({ error: "Invalid JSON" }, 400); }
  if (typeof body.slot !== "string" || !["head", "body", "face", "back", "feet"].includes(body.slot)) return json({ error: "Invalid equipment slot" }, 400);
  const user = await env.DB.prepare("SELECT id FROM users WHERE telegram_id = ?").bind(session.telegramId).first<{ id: number }>();
  if (!user) return json({ error: "User not found" }, 404);
  const result = await env.DB.prepare(
    "DELETE FROM pet_equipment WHERE pair_id = (SELECT pm.pair_id FROM pair_members pm JOIN pairs p ON p.id = pm.pair_id WHERE pm.user_id = ? AND p.status = 'active') AND slot = ?"
  ).bind(user.id, body.slot).run();
  return json({ removed: result.meta.changes === 1 });
}


async function handleRoom(env: Env, session: Session): Promise<Response> {
  const pair = await env.DB.prepare(
    "SELECT p.id FROM users u JOIN pair_members pm ON pm.user_id = u.id JOIN pairs p ON p.id = pm.pair_id WHERE u.telegram_id = ? AND p.status = 'active'"
  ).bind(session.telegramId).first<{ id: string }>();
  if (!pair) return json({ error: "An active pair is required" }, 409);
  const settings = await env.DB.prepare(
    "SELECT rs.wallpaper_item_id, wallpaper.code AS wallpaper_code, rs.flooring_item_id, flooring.code AS flooring_code FROM room_settings rs LEFT JOIN items wallpaper ON wallpaper.id = rs.wallpaper_item_id LEFT JOIN items flooring ON flooring.id = rs.flooring_item_id WHERE rs.pair_id = ?"
  ).bind(pair.id).first<Record<string, unknown>>();
  const placements = await env.DB.prepare(
    "SELECT rp.id, i.code, i.name, i.asset_key, rp.x, rp.y, rp.layer, rp.rotation FROM room_placements rp JOIN items i ON i.id = rp.item_id WHERE rp.pair_id = ? ORDER BY rp.layer, rp.y, rp.x"
  ).bind(pair.id).all();
  return json({ settings: settings ?? { wallpaper_code: null, flooring_code: null }, placements: placements.results });
}

async function handlePlaceFurniture(request: Request, env: Env, session: Session): Promise<Response> {
  let body: { itemCode?: unknown; x?: unknown; y?: unknown; layer?: unknown; rotation?: unknown };
  try { body = await request.json() as { itemCode?: unknown; x?: unknown; y?: unknown; layer?: unknown; rotation?: unknown }; } catch { return json({ error: "Invalid JSON" }, 400); }
  if (typeof body.itemCode !== "string" || !/^[a-z0-9_-]{2,64}$/.test(body.itemCode)) return json({ error: "Invalid furniture code" }, 400);
  if (!Number.isInteger(body.x) || (body.x as number) < 0 || (body.x as number) > 9 || !Number.isInteger(body.y) || (body.y as number) < 0 || (body.y as number) > 9) return json({ error: "Room coordinates must be between 0 and 9" }, 400);
  const layer = body.layer === undefined ? 0 : body.layer;
  const rotation = body.rotation === undefined ? 0 : body.rotation;
  if (!Number.isInteger(layer) || (layer as number) < 0 || (layer as number) > 3 || ![0, 90, 180, 270].includes(rotation as number)) return json({ error: "Invalid furniture layer or rotation" }, 400);
  const user = await env.DB.prepare("SELECT id FROM users WHERE telegram_id = ?").bind(session.telegramId).first<{ id: number }>();
  if (!user) return json({ error: "User not found" }, 404);
  const result = await env.DB.prepare(
    "INSERT INTO room_placements (id, pair_id, item_id, x, y, layer, rotation) SELECT ?, pi.pair_id, i.id, ?, ?, ?, ? FROM items i JOIN pair_inventory pi ON pi.item_id = i.id JOIN pair_members pm ON pm.pair_id = pi.pair_id JOIN pairs p ON p.id = pi.pair_id WHERE pm.user_id = ? AND p.status = 'active' AND i.code = ? AND i.category = 'furniture' AND pi.quantity > 0 ON CONFLICT(pair_id, item_id) DO UPDATE SET x = excluded.x, y = excluded.y, layer = excluded.layer, rotation = excluded.rotation, updated_at = CURRENT_TIMESTAMP"
  ).bind(crypto.randomUUID(), body.x, body.y, layer, rotation, user.id, body.itemCode).run();
  if (result.meta.changes !== 1) return json({ error: "Furniture is not owned or unavailable" }, 409);
  return handleRoom(env, session);
}

async function handleRemoveFurniture(request: Request, env: Env, session: Session): Promise<Response> {
  let body: { itemCode?: unknown };
  try { body = await request.json() as { itemCode?: unknown }; } catch { return json({ error: "Invalid JSON" }, 400); }
  if (typeof body.itemCode !== "string" || !/^[a-z0-9_-]{2,64}$/.test(body.itemCode)) return json({ error: "Invalid furniture code" }, 400);
  const user = await env.DB.prepare("SELECT id FROM users WHERE telegram_id = ?").bind(session.telegramId).first<{ id: number }>();
  if (!user) return json({ error: "User not found" }, 404);
  const result = await env.DB.prepare(
    "DELETE FROM room_placements WHERE pair_id = (SELECT pm.pair_id FROM pair_members pm JOIN pairs p ON p.id = pm.pair_id WHERE pm.user_id = ? AND p.status = 'active') AND item_id = (SELECT id FROM items WHERE code = ? AND category = 'furniture')"
  ).bind(user.id, body.itemCode).run();
  return json({ removed: result.meta.changes === 1 });
}

async function handleSetRoomTheme(request: Request, env: Env, session: Session): Promise<Response> {
  let body: { slot?: unknown; itemCode?: unknown };
  try { body = await request.json() as { slot?: unknown; itemCode?: unknown }; } catch { return json({ error: "Invalid JSON" }, 400); }
  if (body.slot !== "wallpaper" && body.slot !== "flooring") return json({ error: "Invalid room theme slot" }, 400);
  if (body.itemCode !== null && (typeof body.itemCode !== "string" || !/^[a-z0-9_-]{2,64}$/.test(body.itemCode))) return json({ error: "Invalid theme item code" }, 400);
  const user = await env.DB.prepare("SELECT id FROM users WHERE telegram_id = ?").bind(session.telegramId).first<{ id: number }>();
  if (!user) return json({ error: "User not found" }, 404);
  const pair = await env.DB.prepare(
    "SELECT p.id FROM pair_members pm JOIN pairs p ON p.id = pm.pair_id WHERE pm.user_id = ? AND p.status = 'active'"
  ).bind(user.id).first<{ id: string }>();
  if (!pair) return json({ error: "An active pair is required" }, 409);

  let itemId: string | null = null;
  if (body.itemCode !== null) {
    const category = body.slot;
    const item = await env.DB.prepare(
      "SELECT i.id FROM items i JOIN pair_inventory pi ON pi.item_id = i.id AND pi.pair_id = ? WHERE i.code = ? AND i.category = ?"
    ).bind(pair.id, body.itemCode, category).first<{ id: string }>();
    if (!item) return json({ error: "Theme item is not owned or does not match the selected slot" }, 409);
    itemId = item.id;
  }

  if (body.slot === "wallpaper") {
    await env.DB.prepare(
      "INSERT INTO room_settings (pair_id, wallpaper_item_id) VALUES (?, ?) ON CONFLICT(pair_id) DO UPDATE SET wallpaper_item_id = excluded.wallpaper_item_id, updated_at = CURRENT_TIMESTAMP"
    ).bind(pair.id, itemId).run();
  } else {
    await env.DB.prepare(
      "INSERT INTO room_settings (pair_id, flooring_item_id) VALUES (?, ?) ON CONFLICT(pair_id) DO UPDATE SET flooring_item_id = excluded.flooring_item_id, updated_at = CURRENT_TIMESTAMP"
    ).bind(pair.id, itemId).run();
  }
  return handleRoom(env, session);
}


async function handleCreateFriendCode(env: Env, session: Session): Promise<Response> {
  const pair = await env.DB.prepare(
    "SELECT p.id FROM users u JOIN pair_members pm ON pm.user_id = u.id JOIN pairs p ON p.id = pm.pair_id WHERE u.telegram_id = ? AND p.status = 'active'"
  ).bind(session.telegramId).first<{ id: string }>();
  if (!pair) return json({ error: "An active pair is required" }, 409);
  const code = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const codeHash = hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code)));
  await env.DB.prepare(
    "INSERT INTO pair_friend_codes (pair_id, code_hash) VALUES (?, ?) ON CONFLICT(pair_id) DO UPDATE SET code_hash = excluded.code_hash, created_at = CURRENT_TIMESTAMP"
  ).bind(pair.id, codeHash).run();
  return json({ friendCode: code });
}

async function handleSocialOverview(env: Env, session: Session): Promise<Response> {
  const pair = await env.DB.prepare(
    "SELECT p.id FROM users u JOIN pair_members pm ON pm.user_id = u.id JOIN pairs p ON p.id = pm.pair_id WHERE u.telegram_id = ? AND p.status = 'active'"
  ).bind(session.telegramId).first<{ id: string }>();
  if (!pair) return json({ error: "An active pair is required" }, 409);

  const friends = await env.DB.prepare(
    "SELECT pf.id AS friendship_id, other.id AS pair_id, pet.name AS pet_name, pet.stage AS pet_stage, pet.level AS pet_level, (SELECT u.first_name FROM pair_members pm2 JOIN users u ON u.id = pm2.user_id WHERE pm2.pair_id = other.id ORDER BY CASE pm2.role WHEN 'owner' THEN 0 ELSE 1 END LIMIT 1) AS friend_name FROM pair_friendships pf JOIN pairs other ON other.id = CASE WHEN pf.requester_pair_id = ? THEN pf.addressee_pair_id ELSE pf.requester_pair_id END LEFT JOIN pets pet ON pet.pair_id = other.id WHERE pf.status = 'accepted' AND (pf.requester_pair_id = ? OR pf.addressee_pair_id = ?) ORDER BY pf.updated_at DESC"
  ).bind(pair.id, pair.id, pair.id).all();
  const incoming = await env.DB.prepare(
    "SELECT pf.id AS friendship_id, pf.created_at, p.id AS pair_id, pet.name AS pet_name, pet.stage AS pet_stage, pet.level AS pet_level, (SELECT u.first_name FROM pair_members pm2 JOIN users u ON u.id = pm2.user_id WHERE pm2.pair_id = p.id ORDER BY CASE pm2.role WHEN 'owner' THEN 0 ELSE 1 END LIMIT 1) AS friend_name FROM pair_friendships pf JOIN pairs p ON p.id = pf.requester_pair_id LEFT JOIN pets pet ON pet.pair_id = p.id WHERE pf.addressee_pair_id = ? AND pf.status = 'pending' ORDER BY pf.created_at DESC"
  ).bind(pair.id).all();
  const outgoing = await env.DB.prepare(
    "SELECT pf.id AS friendship_id, pf.created_at, p.id AS pair_id, pet.name AS pet_name, pet.stage AS pet_stage, pet.level AS pet_level, (SELECT u.first_name FROM pair_members pm2 JOIN users u ON u.id = pm2.user_id WHERE pm2.pair_id = p.id ORDER BY CASE pm2.role WHEN 'owner' THEN 0 ELSE 1 END LIMIT 1) AS friend_name FROM pair_friendships pf JOIN pairs p ON p.id = pf.addressee_pair_id LEFT JOIN pets pet ON pet.pair_id = p.id WHERE pf.requester_pair_id = ? AND pf.status = 'pending' ORDER BY pf.created_at DESC"
  ).bind(pair.id).all();
  return json({ friends: friends.results, incoming: incoming.results, outgoing: outgoing.results });
}

async function handleFriendRequest(request: Request, env: Env, session: Session): Promise<Response> {
  let body: { friendCode?: unknown };
  try { body = await request.json() as { friendCode?: unknown }; } catch { return json({ error: "Invalid JSON" }, 400); }
  if (typeof body.friendCode !== "string" || !/^[0-9a-f]{32}$/i.test(body.friendCode)) return json({ error: "Invalid friend code" }, 400);
  const user = await env.DB.prepare("SELECT id FROM users WHERE telegram_id = ?").bind(session.telegramId).first<{ id: number }>();
  if (!user) return json({ error: "User not found" }, 404);
  const pair = await env.DB.prepare(
    "SELECT p.id FROM pair_members pm JOIN pairs p ON p.id = pm.pair_id WHERE pm.user_id = ? AND p.status = 'active'"
  ).bind(user.id).first<{ id: string }>();
  if (!pair) return json({ error: "An active pair is required" }, 409);
  const codeHash = hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body.friendCode)));
  const target = await env.DB.prepare(
    "SELECT p.id FROM pair_friend_codes fc JOIN pairs p ON p.id = fc.pair_id WHERE fc.code_hash = ? AND p.status = 'active'"
  ).bind(codeHash).first<{ id: string }>();
  if (!target) return json({ error: "Friend code is invalid or expired" }, 404);
  if (target.id === pair.id) return json({ error: "You cannot add your own pair" }, 400);

  const pendingCount = await env.DB.prepare(
    "SELECT COUNT(*) AS count FROM pair_friendships WHERE requester_pair_id = ? AND status = 'pending'"
  ).bind(pair.id).first<{ count: number }>();
  if ((pendingCount?.count ?? 0) >= 20) return json({ error: "Too many pending friend requests" }, 429);

  const incomingCount = await env.DB.prepare(
    "SELECT COUNT(*) AS count FROM pair_friendships WHERE addressee_pair_id = ? AND status = 'pending'"
  ).bind(target.id).first<{ count: number }>();
  if ((incomingCount?.count ?? 0) >= 20) return json({ error: "The invited pair has too many pending requests" }, 429);

  const low = pair.id < target.id ? pair.id : target.id;
  const high = pair.id < target.id ? target.id : pair.id;
  try {
    await env.DB.prepare(
      "INSERT INTO pair_friendships (id, pair_low_id, pair_high_id, requester_pair_id, addressee_pair_id, requested_by_user_id) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(crypto.randomUUID(), low, high, pair.id, target.id, user.id).run();
  } catch {
    return json({ error: "A friendship or request already exists between these pairs" }, 409);
  }
  return json({ requested: true });
}

async function handleRespondFriendRequest(request: Request, env: Env, session: Session): Promise<Response> {
  let body: { friendshipId?: unknown; decision?: unknown };
  try { body = await request.json() as { friendshipId?: unknown; decision?: unknown }; } catch { return json({ error: "Invalid JSON" }, 400); }
  if (typeof body.friendshipId !== "string" || typeof body.decision !== "string" || !["accept", "reject"].includes(body.decision)) return json({ error: "Invalid response" }, 400);
  const user = await env.DB.prepare("SELECT id FROM users WHERE telegram_id = ?").bind(session.telegramId).first<{ id: number }>();
  if (!user) return json({ error: "User not found" }, 404);
  const pair = await env.DB.prepare(
    "SELECT p.id FROM pair_members pm JOIN pairs p ON p.id = pm.pair_id WHERE pm.user_id = ? AND p.status = 'active'"
  ).bind(user.id).first<{ id: string }>();
  if (!pair) return json({ error: "An active pair is required" }, 409);
  const status = body.decision === "accept" ? "accepted" : "rejected";
  const result = await env.DB.prepare(
    "UPDATE pair_friendships SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND addressee_pair_id = ? AND status = 'pending'"
  ).bind(status, body.friendshipId, pair.id).run();
  if (result.meta.changes !== 1) return json({ error: "Friend request not found or already handled" }, 409);
  if (status === "accepted") {
    const relation = await env.DB.prepare("SELECT requester_pair_id, addressee_pair_id FROM pair_friendships WHERE id = ?").bind(body.friendshipId).first<{ requester_pair_id: string; addressee_pair_id: string }>();
    if (relation) {
      await evaluateAchievements(env, relation.requester_pair_id);
      await evaluateAchievements(env, relation.addressee_pair_id);
    }
  }
  return handleSocialOverview(env, session);
}



async function handleAdminOverview(env: Env): Promise<Response> {
  const stats = await env.DB.prepare(
    "SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM users WHERE is_banned = 1) AS banned_users, (SELECT COUNT(*) FROM pairs WHERE status = 'active') AS active_pairs, (SELECT COUNT(*) FROM pairs WHERE status = 'pending') AS pending_pairs, (SELECT COUNT(*) FROM pets) AS pets, (SELECT COALESCE(SUM(balance), 0) FROM wallets) AS coins_in_circulation, (SELECT COUNT(*) FROM pair_friendships WHERE status = 'accepted') AS friendships, (SELECT COUNT(*) FROM account_profiles) AS account_profiles, (SELECT COUNT(*) FROM account_characters) AS account_characters, (SELECT COUNT(*) FROM account_characters WHERE is_active = 1) AS active_account_characters, (SELECT COUNT(*) FROM account_coin_wallets) AS account_wallets, (SELECT COALESCE(SUM(balance), 0) FROM account_coin_wallets) AS account_coins_in_circulation, (SELECT COUNT(*) FROM account_blocks) AS account_blocks, (SELECT COUNT(*) FROM telegram_group_memberships) AS observed_group_memberships, (SELECT COUNT(DISTINCT chat_id) FROM telegram_group_memberships) AS observed_groups, (SELECT COALESCE(SUM(total_counted_messages), 0) FROM account_profiles) AS total_counted_messages"
  ).first<Record<string, number>>();
  return json({ stats });
}

async function handleAdminAccounts(env: Env): Promise<Response> {
  const rows = await env.DB.prepare(
    "SELECT u.telegram_id, u.first_name, u.username, u.is_banned, u.banned_reason, u.created_at, u.last_seen_at, p.primary_group_id, COALESCE(p.total_counted_messages, 0) AS total_counted_messages, COALESCE(p.pending_messages, 0) AS pending_messages, (SELECT c.character_id || ':' || c.stage FROM account_characters c WHERE c.user_id = u.id AND c.is_active = 1 LIMIT 1) AS active_character, (SELECT w.balance FROM account_coin_wallets w WHERE w.user_id = u.id) AS coin_balance, (SELECT COUNT(*) FROM account_blocks b WHERE b.blocker_user_id = u.id) AS blocked_accounts FROM users u LEFT JOIN account_profiles p ON p.user_id = u.id ORDER BY u.created_at DESC LIMIT 100"
  ).all<{ telegram_id: string }>();
  const adminIds = new Set((env.ADMIN_TELEGRAM_IDS ?? "").split(",").map((id) => id.trim()).filter(Boolean));
  return json({
    accounts: rows.results.map((row) => ({
      ...row,
      is_admin: adminIds.has(row.telegram_id)
    }))
  });
}

async function handleAdminItems(env: Env): Promise<Response> {
  const items = await env.DB.prepare(
    "SELECT id, code, name, description, category, slot, price_coins, rarity, asset_key, metadata_json, stackable, active FROM items ORDER BY category, name"
  ).all();
  return json({ items: items.results });
}

async function handleAdminSaveItem(request: Request, env: Env, adminTelegramId: string): Promise<Response> {
  let body: {
    code?: unknown; name?: unknown; description?: unknown; category?: unknown; slot?: unknown;
    priceCoins?: unknown; rarity?: unknown; assetKey?: unknown; metadata?: unknown;
    stackable?: unknown; active?: unknown; reason?: unknown;
  };
  try { body = await request.json() as typeof body; } catch { return json({ error: "Invalid JSON" }, 400); }
  const categories = ["clothing", "accessory", "furniture", "wallpaper", "flooring", "consumable"];
  const slots = ["head", "body", "face", "back", "feet"];
  const rarities = ["common", "uncommon", "rare", "epic", "legendary"];
  if (typeof body.code !== "string" || !/^[a-z0-9_-]{2,64}$/.test(body.code)) return json({ error: "Invalid item code" }, 400);
  if (typeof body.name !== "string" || body.name.trim().length < 2 || body.name.length > 80) return json({ error: "Invalid item name" }, 400);
  if (typeof body.description !== "string" || body.description.length > 500) return json({ error: "Invalid item description" }, 400);
  if (typeof body.category !== "string" || !categories.includes(body.category)) return json({ error: "Invalid item category" }, 400);
  if (body.slot !== null && (typeof body.slot !== "string" || !slots.includes(body.slot))) return json({ error: "Invalid item slot" }, 400);
  if (["clothing", "accessory"].includes(body.category) && !body.slot) return json({ error: "Wearable items require an equipment slot" }, 400);
  if (!["clothing", "accessory"].includes(body.category) && body.slot !== null) return json({ error: "Only wearable items may use an equipment slot" }, 400);
  if (!Number.isInteger(body.priceCoins) || (body.priceCoins as number) < 0 || (body.priceCoins as number) > 1000000) return json({ error: "Invalid coin price" }, 400);
  if (typeof body.rarity !== "string" || !rarities.includes(body.rarity)) return json({ error: "Invalid rarity" }, 400);
  if (body.assetKey !== null && (typeof body.assetKey !== "string" || body.assetKey.length > 160)) return json({ error: "Invalid asset key" }, 400);
  if (typeof body.stackable !== "boolean" || typeof body.active !== "boolean") return json({ error: "Invalid item flags" }, 400);
  if (body.metadata === null || typeof body.metadata !== "object" || Array.isArray(body.metadata)) return json({ error: "Metadata must be an object" }, 400);
  const metadataJson = JSON.stringify(body.metadata);
  if (metadataJson.length > 4096) return json({ error: "Item metadata is too large" }, 400);
  const reason = typeof body.reason === "string" && body.reason.trim() ? body.reason.trim().slice(0, 300) : null;
  const itemId = await env.DB.prepare("SELECT id FROM items WHERE code = ?").bind(body.code).first<{ id: string }>();
  const id = itemId?.id ?? crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO items (id, code, name, description, category, slot, price_coins, rarity, asset_key, metadata_json, stackable, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(code) DO UPDATE SET name = excluded.name, description = excluded.description, category = excluded.category, slot = excluded.slot, price_coins = excluded.price_coins, rarity = excluded.rarity, asset_key = excluded.asset_key, metadata_json = excluded.metadata_json, stackable = excluded.stackable, active = excluded.active"
    ).bind(id, body.code, body.name.trim(), body.description, body.category, body.slot, body.priceCoins, body.rarity, body.assetKey, metadataJson, body.stackable ? 1 : 0, body.active ? 1 : 0),
    env.DB.prepare(
      "INSERT INTO admin_audit_log (id, admin_telegram_id, action, target_type, target_id, reason, metadata_json) VALUES (?, ?, 'save_item', 'item', ?, ?, ?)"
    ).bind(crypto.randomUUID(), adminTelegramId, body.code, reason, JSON.stringify({ category: body.category, priceCoins: body.priceCoins, active: body.active }))
  ]);
  return json({ saved: body.code });
}

async function handleAdminEvolution(request: Request, env: Env, adminTelegramId: string): Promise<Response> {
  let body: { species?: unknown; stage?: unknown; minLevel?: unknown; reason?: unknown };
  try { body = await request.json() as typeof body; } catch { return json({ error: "Invalid JSON" }, 400); }
  if (typeof body.species !== "string" || !/^[a-z0-9_-]{2,40}$/.test(body.species)) return json({ error: "Invalid species" }, 400);
  if (typeof body.stage !== "string" || !["egg", "baby", "child", "teen", "adult"].includes(body.stage)) return json({ error: "Invalid evolution stage" }, 400);
  if (!Number.isInteger(body.minLevel) || (body.minLevel as number) < 1 || (body.minLevel as number) > 1000) return json({ error: "Invalid minimum level" }, 400);
  const reason = typeof body.reason === "string" && body.reason.trim() ? body.reason.trim().slice(0, 300) : null;
  const existingStages = await env.DB.prepare("SELECT stage, min_level FROM evolution_stages WHERE species = ?").bind(body.species).all<{ stage: string; min_level: number }>();
  const order = ["egg", "baby", "child", "teen", "adult"];
  const proposed = order.indexOf(body.stage);
  for (const stage of existingStages.results) {
    const index = order.indexOf(stage.stage);
    if ((index < proposed && stage.min_level >= (body.minLevel as number)) || (index > proposed && stage.min_level <= (body.minLevel as number))) {
      return json({ error: "Evolution thresholds must increase from egg to adult" }, 400);
    }
  }
  const results = await env.DB.batch([
    env.DB.prepare("UPDATE evolution_stages SET min_level = ? WHERE species = ? AND stage = ?").bind(body.minLevel, body.species, body.stage),
    env.DB.prepare("INSERT INTO admin_audit_log (id, admin_telegram_id, action, target_type, target_id, reason, metadata_json) SELECT ?, ?, 'update_evolution_stage', 'evolution_stage', ?, ?, ? WHERE changes() = 1")
      .bind(crypto.randomUUID(), adminTelegramId, body.species + ":" + body.stage, reason, JSON.stringify({ minLevel: body.minLevel }))
  ]);
  if ((results[0] as D1Change)?.meta?.changes !== 1) return json({ error: "Evolution rule not found" }, 404);
  return json({ updated: true });
}

async function handleAdminQuest(request: Request, env: Env, adminTelegramId: string): Promise<Response> {
  let body: { code?: unknown; rewardXp?: unknown; rewardCoins?: unknown; active?: unknown; title?: unknown; description?: unknown; reason?: unknown };
  try { body = await request.json() as typeof body; } catch { return json({ error: "Invalid JSON" }, 400); }
  if (typeof body.code !== "string" || !/^[a-z_]{3,40}$/.test(body.code)) return json({ error: "Invalid quest code" }, 400);
  if (!Number.isInteger(body.rewardXp) || (body.rewardXp as number) < 0 || (body.rewardXp as number) > 10000) return json({ error: "Invalid XP reward" }, 400);
  if (!Number.isInteger(body.rewardCoins) || (body.rewardCoins as number) < 0 || (body.rewardCoins as number) > 10000) return json({ error: "Invalid coin reward" }, 400);
  if (typeof body.active !== "boolean") return json({ error: "Invalid active flag" }, 400);
  if (typeof body.title !== "string" || body.title.length < 2 || body.title.length > 80 || typeof body.description !== "string" || body.description.length > 500) return json({ error: "Invalid quest text" }, 400);
  const reason = typeof body.reason === "string" && body.reason.trim() ? body.reason.trim().slice(0, 300) : null;
  const results = await env.DB.batch([
    env.DB.prepare("UPDATE quests SET title = ?, description = ?, reward_xp = ?, reward_coins = ?, active = ? WHERE code = ?")
      .bind(body.title, body.description, body.rewardXp, body.rewardCoins, body.active ? 1 : 0, body.code),
    env.DB.prepare("INSERT INTO admin_audit_log (id, admin_telegram_id, action, target_type, target_id, reason, metadata_json) SELECT ?, ?, 'update_quest', 'quest', ?, ?, ? WHERE changes() = 1")
      .bind(crypto.randomUUID(), adminTelegramId, body.code, reason, JSON.stringify({ rewardXp: body.rewardXp, rewardCoins: body.rewardCoins, active: body.active }))
  ]);
  if ((results[0] as D1Change)?.meta?.changes !== 1) return json({ error: "Quest not found" }, 404);
  return json({ updated: true });
}

async function handleAdminAchievement(request: Request, env: Env, adminTelegramId: string): Promise<Response> {
  let body: { code?: unknown; threshold?: unknown; rewardXp?: unknown; rewardCoins?: unknown; active?: unknown; reason?: unknown };
  try { body = await request.json() as typeof body; } catch { return json({ error: "Invalid JSON" }, 400); }
  if (typeof body.code !== "string" || !/^[a-z_]{3,40}$/.test(body.code)) return json({ error: "Invalid achievement code" }, 400);
  if (!Number.isInteger(body.threshold) || (body.threshold as number) < 1 || (body.threshold as number) > 100000) return json({ error: "Invalid achievement threshold" }, 400);
  if (!Number.isInteger(body.rewardXp) || (body.rewardXp as number) < 0 || (body.rewardXp as number) > 10000) return json({ error: "Invalid XP reward" }, 400);
  if (!Number.isInteger(body.rewardCoins) || (body.rewardCoins as number) < 0 || (body.rewardCoins as number) > 10000) return json({ error: "Invalid coin reward" }, 400);
  if (typeof body.active !== "boolean") return json({ error: "Invalid active flag" }, 400);
  const reason = typeof body.reason === "string" && body.reason.trim() ? body.reason.trim().slice(0, 300) : null;
  const results = await env.DB.batch([
    env.DB.prepare("UPDATE achievements SET threshold = ?, reward_xp = ?, reward_coins = ?, active = ? WHERE code = ?")
      .bind(body.threshold, body.rewardXp, body.rewardCoins, body.active ? 1 : 0, body.code),
    env.DB.prepare("INSERT INTO admin_audit_log (id, admin_telegram_id, action, target_type, target_id, reason, metadata_json) SELECT ?, ?, 'update_achievement', 'achievement', ?, ?, ? WHERE changes() = 1")
      .bind(crypto.randomUUID(), adminTelegramId, body.code, reason, JSON.stringify({ threshold: body.threshold, rewardXp: body.rewardXp, rewardCoins: body.rewardCoins, active: body.active }))
  ]);
  if ((results[0] as D1Change)?.meta?.changes !== 1) return json({ error: "Achievement not found" }, 404);
  return json({ updated: true });
}

async function handleAdminBan(request: Request, env: Env, adminTelegramId: string): Promise<Response> {
  let body: { telegramId?: unknown; banned?: unknown; reason?: unknown };
  try { body = await request.json() as typeof body; } catch { return json({ error: "Invalid JSON" }, 400); }
  if (typeof body.telegramId !== "string" || !/^\d{1,20}$/.test(body.telegramId) || typeof body.banned !== "boolean") return json({ error: "Invalid moderation target" }, 400);
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 300) : "";
  if (body.banned && reason.length < 3) return json({ error: "A reason is required to ban an account" }, 400);
  const adminIds = (env.ADMIN_TELEGRAM_IDS ?? "").split(",").map((id) => id.trim()).filter(Boolean);
  if (adminIds.includes(body.telegramId)) return json({ error: "Admin accounts cannot be moderated through this endpoint" }, 400);
  const target = await env.DB.prepare("SELECT id FROM users WHERE telegram_id = ?").bind(body.telegramId).first<{ id: number }>();
  if (!target) return json({ error: "User not found" }, 404);
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET is_banned = ?, banned_reason = ?, banned_at = CASE WHEN ? = 1 THEN CURRENT_TIMESTAMP ELSE NULL END WHERE id = ?")
      .bind(body.banned ? 1 : 0, body.banned ? reason : null, body.banned ? 1 : 0, target.id),
    env.DB.prepare("INSERT INTO admin_audit_log (id, admin_telegram_id, action, target_type, target_id, reason, metadata_json) VALUES (?, ?, ?, 'user', ?, ?, '{}')")
      .bind(crypto.randomUUID(), adminTelegramId, body.banned ? "ban_user" : "unban_user", body.telegramId, reason || null)
  ]);
  return json({ updated: true, banned: body.banned });
}

async function handleAdminAudit(env: Env): Promise<Response> {
  const rows = await env.DB.prepare(
    "SELECT id, admin_telegram_id, action, target_type, target_id, reason, metadata_json, created_at FROM admin_audit_log ORDER BY created_at DESC LIMIT 100"
  ).all();
  return json({ entries: rows.results });
}

async function evaluateAchievements(env: Env, pairId: string): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const stats = await env.DB.prepare(
      "SELECT (SELECT COUNT(*) FROM pet_actions WHERE pair_id = ? AND action = 'feed') AS feed_actions, (SELECT COUNT(*) FROM pet_actions WHERE pair_id = ? AND action = 'play') AS play_actions, (SELECT COUNT(*) FROM pet_actions WHERE pair_id = ? AND action = 'rest') AS rest_actions, (SELECT COUNT(*) FROM pet_actions WHERE pair_id = ?) AS total_care, (SELECT COUNT(*) FROM quest_completions WHERE pair_id = ?) AS quests_completed, (SELECT COUNT(*) FROM pair_friendships WHERE status = 'accepted' AND (requester_pair_id = ? OR addressee_pair_id = ?)) AS friends, (SELECT level FROM pets WHERE pair_id = ?) AS pet_level"
    ).bind(pairId, pairId, pairId, pairId, pairId, pairId, pairId, pairId).first<{
      feed_actions: number; play_actions: number; rest_actions: number; total_care: number;
      quests_completed: number; friends: number; pet_level: number;
    }>();
    if (!stats) return;

    const results = await env.DB.batch([
      env.DB.prepare(
        "INSERT OR IGNORE INTO pair_achievements (pair_id, achievement_id) SELECT ?, a.id FROM achievements a WHERE a.active = 1 AND CASE a.metric WHEN 'feed_actions' THEN ? WHEN 'play_actions' THEN ? WHEN 'rest_actions' THEN ? WHEN 'total_care' THEN ? WHEN 'quests_completed' THEN ? WHEN 'friends' THEN ? WHEN 'pet_level' THEN ? ELSE 0 END >= a.threshold"
      ).bind(pairId, stats.feed_actions, stats.play_actions, stats.rest_actions, stats.total_care, stats.quests_completed, stats.friends, stats.pet_level),
      env.DB.prepare(
        "UPDATE pets SET xp = xp + (SELECT COALESCE(SUM(a.reward_xp), 0) FROM achievements a JOIN pair_achievements pa ON pa.achievement_id = a.id WHERE pa.pair_id = ? AND pa.rewarded = 0), level = MAX(level, CAST((xp + (SELECT COALESCE(SUM(a.reward_xp), 0) FROM achievements a JOIN pair_achievements pa ON pa.achievement_id = a.id WHERE pa.pair_id = ? AND pa.rewarded = 0)) / 100 AS INTEGER) + 1), stage = COALESCE((SELECT es.stage FROM evolution_stages es WHERE es.species = pets.species AND es.min_level <= MAX(level, CAST((xp + (SELECT COALESCE(SUM(a.reward_xp), 0) FROM achievements a JOIN pair_achievements pa ON pa.achievement_id = a.id WHERE pa.pair_id = ? AND pa.rewarded = 0)) / 100 AS INTEGER) + 1) ORDER BY es.min_level DESC LIMIT 1), stage), updated_at = CURRENT_TIMESTAMP WHERE pair_id = ? AND changes() > 0"
      ).bind(pairId, pairId, pairId, pairId),
      env.DB.prepare(
        "UPDATE wallets SET balance = balance + (SELECT COALESCE(SUM(a.reward_coins), 0) FROM achievements a JOIN pair_achievements pa ON pa.achievement_id = a.id WHERE pa.pair_id = ? AND pa.rewarded = 0), updated_at = CURRENT_TIMESTAMP WHERE pair_id = ? AND changes() = 1"
      ).bind(pairId, pairId),
      env.DB.prepare(
        "INSERT OR IGNORE INTO ledger (id, pair_id, actor_user_id, amount, reason, idempotency_key) SELECT lower(hex(randomblob(16))), pa.pair_id, NULL, a.reward_coins, 'achievement:' || a.code, 'achievement:' || pa.pair_id || ':' || a.code FROM pair_achievements pa JOIN achievements a ON a.id = pa.achievement_id WHERE pa.pair_id = ? AND pa.rewarded = 0 AND a.reward_coins > 0 AND changes() = 1"
      ).bind(pairId),
      env.DB.prepare(
        "UPDATE pair_achievements SET rewarded = 1 WHERE pair_id = ? AND rewarded = 0"
      ).bind(pairId)
    ]);
    if (((results[0] as D1Change)?.meta?.changes ?? 0) === 0) break;
  }
}

async function handleAchievements(env: Env, session: Session): Promise<Response> {
  const pair = await env.DB.prepare(
    "SELECT p.id FROM users u JOIN pair_members pm ON pm.user_id = u.id JOIN pairs p ON p.id = pm.pair_id WHERE u.telegram_id = ? AND p.status = 'active'"
  ).bind(session.telegramId).first<{ id: string }>();
  if (!pair) return json({ error: "An active pair is required" }, 409);
  await evaluateAchievements(env, pair.id);
  const stats = await env.DB.prepare(
    "SELECT (SELECT COUNT(*) FROM pet_actions WHERE pair_id = ? AND action = 'feed') AS feed_actions, (SELECT COUNT(*) FROM pet_actions WHERE pair_id = ? AND action = 'play') AS play_actions, (SELECT COUNT(*) FROM pet_actions WHERE pair_id = ? AND action = 'rest') AS rest_actions, (SELECT COUNT(*) FROM pet_actions WHERE pair_id = ?) AS total_care, (SELECT COUNT(*) FROM quest_completions WHERE pair_id = ?) AS quests_completed, (SELECT COUNT(*) FROM pair_friendships WHERE status = 'accepted' AND (requester_pair_id = ? OR addressee_pair_id = ?)) AS friends, (SELECT level FROM pets WHERE pair_id = ?) AS pet_level"
  ).bind(pair.id, pair.id, pair.id, pair.id, pair.id, pair.id, pair.id, pair.id).first<Record<string, number>>();
  const achievements = await env.DB.prepare(
    "SELECT a.code, a.title, a.description, a.metric, a.threshold, a.reward_xp, a.reward_coins, a.icon_key, CASE a.metric WHEN 'feed_actions' THEN ? WHEN 'play_actions' THEN ? WHEN 'rest_actions' THEN ? WHEN 'total_care' THEN ? WHEN 'quests_completed' THEN ? WHEN 'friends' THEN ? WHEN 'pet_level' THEN ? ELSE 0 END AS progress, CASE WHEN pa.achievement_id IS NULL THEN 0 ELSE 1 END AS unlocked, pa.unlocked_at FROM achievements a LEFT JOIN pair_achievements pa ON pa.achievement_id = a.id AND pa.pair_id = ? WHERE a.active = 1 ORDER BY a.threshold, a.code"
  ).bind(stats?.feed_actions ?? 0, stats?.play_actions ?? 0, stats?.rest_actions ?? 0, stats?.total_care ?? 0, stats?.quests_completed ?? 0, stats?.friends ?? 0, stats?.pet_level ?? 1, pair.id).all();
  return json({ achievements: achievements.results });
}

async function handleLeaderboard(env: Env, session: Session): Promise<Response> {
  const pair = await env.DB.prepare(
    "SELECT p.id FROM users u JOIN pair_members pm ON pm.user_id = u.id JOIN pairs p ON p.id = pm.pair_id WHERE u.telegram_id = ? AND p.status = 'active'"
  ).bind(session.telegramId).first<{ id: string }>();
  if (!pair) return json({ error: "An active pair is required" }, 409);
  const rows = await env.DB.prepare(
    "SELECT ROW_NUMBER() OVER (ORDER BY pet.level DESC, pet.xp DESC, p.created_at ASC) AS rank, p.id AS pair_id, pet.name AS pet_name, pet.stage AS pet_stage, pet.level AS pet_level, pet.xp AS pet_xp, (SELECT u.first_name FROM pair_members pm2 JOIN users u ON u.id = pm2.user_id WHERE pm2.pair_id = p.id ORDER BY CASE pm2.role WHEN 'owner' THEN 0 ELSE 1 END LIMIT 1) AS pair_name FROM pairs p JOIN pets pet ON pet.pair_id = p.id WHERE p.status = 'active' AND (p.id = ? OR p.id IN (SELECT CASE WHEN requester_pair_id = ? THEN addressee_pair_id ELSE requester_pair_id END FROM pair_friendships WHERE status = 'accepted' AND (requester_pair_id = ? OR addressee_pair_id = ?))) ORDER BY rank LIMIT 50"
  ).bind(pair.id, pair.id, pair.id, pair.id).all();
  return json({ entries: rows.results, scope: "you_and_friends" });
}

async function handleRotateInvite(env: Env, session: Session): Promise<Response> {
  const user = await env.DB.prepare("SELECT id FROM users WHERE telegram_id = ?").bind(session.telegramId).first<{ id: number }>();
  if (!user) return json({ error: "User not found" }, 404);
  const pair = await env.DB.prepare(
    "SELECT p.id FROM pairs p JOIN pair_members pm ON pm.pair_id = p.id WHERE pm.user_id = ? AND pm.role = 'owner' AND p.status = 'pending'"
  ).bind(user.id).first<{ id: string }>();
  if (!pair) return json({ error: "No pending pair invitation to renew" }, 404);

  const inviteCode = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const inviteHash = hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(inviteCode)));
  const updated = await env.DB.prepare(
    "UPDATE pairs SET invite_code_hash = ?, invite_expires_at = datetime('now', '+7 days') WHERE id = ? AND status = 'pending'"
  ).bind(inviteHash, pair.id).run();
  if (updated.meta.changes !== 1) return json({ error: "Pair invitation is no longer pending" }, 409);
  return json({ pairId: pair.id, inviteCode, inviteExpiresInDays: 7 });
}

async function handleMyPair(env: Env, session: Session): Promise<Response> {
  const pair = await env.DB.prepare(
    "SELECT p.id, p.status, p.created_at, p.activated_at, pet.id AS pet_id, pet.name AS pet_name, pet.stage AS pet_stage, pet.level AS pet_level, pet.xp AS pet_xp, pet.hunger, pet.happiness, pet.energy, w.balance AS coins FROM users u JOIN pair_members pm ON pm.user_id = u.id JOIN pairs p ON p.id = pm.pair_id LEFT JOIN pets pet ON pet.pair_id = p.id LEFT JOIN wallets w ON w.pair_id = p.id WHERE u.telegram_id = ?"
  ).bind(session.telegramId).first<Record<string, unknown>>();
  if (!pair) return json({ pair: null });
  if (pair.status === "active") {
    await applyPetNeedsDecay(env, String(pair.id));
    const refreshed = await env.DB.prepare(
      "SELECT p.id, p.status, p.created_at, p.activated_at, pet.id AS pet_id, pet.name AS pet_name, pet.stage AS pet_stage, pet.level AS pet_level, pet.xp AS pet_xp, pet.hunger, pet.happiness, pet.energy, w.balance AS coins FROM users u JOIN pair_members pm ON pm.user_id = u.id JOIN pairs p ON p.id = pm.pair_id LEFT JOIN pets pet ON pet.pair_id = p.id LEFT JOIN wallets w ON w.pair_id = p.id WHERE u.telegram_id = ?"
    ).bind(session.telegramId).first<Record<string, unknown>>();
    if (refreshed) Object.assign(pair, refreshed);
  }
  const members = await env.DB.prepare(
    "SELECT u.first_name, u.username, pm.role, pm.joined_at FROM pair_members pm JOIN users u ON u.id = pm.user_id WHERE pm.pair_id = ? ORDER BY CASE pm.role WHEN 'owner' THEN 0 ELSE 1 END"
  ).bind(pair.id).all();
  return json({ pair, members: members.results });
}

async function routeRequest(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/api/health") return json({ service: "hesumi-api", status: "ok" });
    if (request.method === "POST" && url.pathname === "/api/telegram/webhook") return handleTelegramWebhook(request, env);
    if (request.method === "POST" && url.pathname === "/api/auth/telegram") {
      if (!env.BOT_TOKEN || !env.SESSION_SECRET || env.SESSION_SECRET.length < 32) return json({ error: "Authentication is not configured with a sufficiently strong session secret" }, 503);
      return handleAuth(request, env);
    }
    if (url.pathname === "/api/account" || url.pathname === "/api/security/blocks" || url.pathname === "/api/security/block" || url.pathname === "/api/security/unblock" || url.pathname === "/api/account/primary-group" || url.pathname === "/api/account/timezone" || url.pathname === "/api/groups/timezone" || url.pathname === "/api/plus/invoice" || url.pathname === "/api/characters/active" || url.pathname === "/api/characters/choose-starter" || url.pathname === "/api/characters/evolve" || url.pathname === "/api/pairs" || url.pathname.startsWith("/api/pairs/") || url.pathname === "/api/pet/care" || url.pathname === "/api/quests" || url.pathname === "/api/quests/complete" || url.pathname === "/api/shop" || url.pathname === "/api/shop/purchase" || url.pathname === "/api/wardrobe" || url.pathname === "/api/wardrobe/equip" || url.pathname === "/api/wardrobe/unequip" || url.pathname === "/api/room" || url.pathname === "/api/room/place" || url.pathname === "/api/room/remove" || url.pathname === "/api/room/theme" || url.pathname === "/api/social" || url.pathname === "/api/social/code" || url.pathname === "/api/social/request" || url.pathname === "/api/social/respond" || url.pathname === "/api/achievements" || url.pathname === "/api/leaderboard" || url.pathname.startsWith("/api/admin/")) {
      if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) return json({ error: "Authentication is not configured with a sufficiently strong session secret" }, 503);
      const session = await authenticate(request, env);
      if (!session) return json({ error: "Unauthorized" }, 401);
      const account = await env.DB.prepare("SELECT is_banned FROM users WHERE telegram_id = ?").bind(session.telegramId).first<{ is_banned: number }>();
      if (!account || account.is_banned === 1) return json({ error: "Account is unavailable" }, 403);
      if (url.pathname.startsWith("/api/admin/")) {
        if (!env.ADMIN_TELEGRAM_IDS) return json({ error: "Admin access is not configured" }, 503);
        const adminIds = env.ADMIN_TELEGRAM_IDS.split(",").map((id) => id.trim()).filter(Boolean);
        if (!adminIds.includes(session.telegramId)) return json({ error: "Admin access required" }, 403);
        if (request.method === "GET" && url.pathname === "/api/admin/overview") return handleAdminOverview(env);
        if (request.method === "GET" && url.pathname === "/api/admin/accounts") return handleAdminAccounts(env);
        if (request.method === "GET" && url.pathname === "/api/admin/items") return handleAdminItems(env);
        if (request.method === "POST" && url.pathname === "/api/admin/items") return handleAdminSaveItem(request, env, session.telegramId);
        if (request.method === "POST" && url.pathname === "/api/admin/evolution-stage") return handleAdminEvolution(request, env, session.telegramId);
        if (request.method === "POST" && url.pathname === "/api/admin/quest") return handleAdminQuest(request, env, session.telegramId);
        if (request.method === "POST" && url.pathname === "/api/admin/achievement") return handleAdminAchievement(request, env, session.telegramId);
        if (request.method === "POST" && url.pathname === "/api/admin/users/ban") return handleAdminBan(request, env, session.telegramId);
        if (request.method === "GET" && url.pathname === "/api/admin/audit") return handleAdminAudit(env);
        if (request.method === "POST" && url.pathname === "/api/admin/plus/refund") return handleAdminRefundStarPayment(request, env);
        if (request.method === "GET" && url.pathname === "/api/admin/config") {
          const [evolution, quests, achievements] = await Promise.all([
            env.DB.prepare("SELECT species, stage, min_level FROM evolution_stages ORDER BY species, min_level").all(),
            env.DB.prepare("SELECT code, title, reward_xp, reward_coins, active FROM quests ORDER BY code").all(),
            env.DB.prepare("SELECT code, title, metric, threshold, reward_xp, reward_coins, active FROM achievements ORDER BY code").all()
          ]);
          return json({ evolution: evolution.results, quests: quests.results, achievements: achievements.results });
        }
        return json({ error: "Not found" }, 404);
      }
      if (request.method === "GET" && url.pathname === "/api/account") return handleAccountOverview(env, session);
      if (request.method === "GET" && url.pathname === "/api/security/blocks") return handleListAccountBlocks(env, session);
      if (request.method === "POST" && url.pathname === "/api/security/block") return handleBlockAccount(request, env, session);
      if (request.method === "POST" && url.pathname === "/api/security/unblock") return handleUnblockAccount(request, env, session);
      if (request.method === "PUT" && url.pathname === "/api/account/primary-group") return handleSelectPrimaryGroup(request, env, session);
      if (request.method === "PUT" && url.pathname === "/api/account/timezone") return handleUpdateAccountTimezone(request, env, session);
      if (request.method === "PUT" && url.pathname === "/api/groups/timezone") return handleUpdateGroupTimezone(request, env, session);
      if (request.method === "POST" && url.pathname === "/api/plus/invoice") return handleCreatePlusInvoice(env, session);
      if (request.method === "POST" && url.pathname === "/api/characters/choose-starter") return handleChooseStarterCharacter(request, env, session);
      if (request.method === "PUT" && url.pathname === "/api/characters/active") return handleSelectActiveCharacter(request, env, session);
      if (request.method === "POST" && url.pathname === "/api/characters/evolve") return handleEvolveCharacter(request, env, session);
      if (request.method === "POST" && url.pathname === "/api/pairs") return handleCreatePair(env, session);
      if (request.method === "POST" && url.pathname === "/api/pairs/accept") return handleAcceptInvite(request, env, session);
      if (request.method === "POST" && url.pathname === "/api/pairs/invite") return handleRotateInvite(env, session);
      if (request.method === "GET" && url.pathname === "/api/pairs/me") return handleMyPair(env, session);
      if (request.method === "POST" && url.pathname === "/api/pet/care") return handlePetCare(request, env, session);
      if (request.method === "GET" && url.pathname === "/api/quests") return handleListQuests(env, session);
      if (request.method === "POST" && url.pathname === "/api/quests/complete") return handleCompleteQuest(request, env, session);
      if (request.method === "GET" && url.pathname === "/api/shop") return handleShopCatalog(env, session);
      if (request.method === "POST" && url.pathname === "/api/shop/purchase") return handlePurchase(request, env, session);
      if (request.method === "GET" && url.pathname === "/api/wardrobe") return handleWardrobe(env, session);
      if (request.method === "POST" && url.pathname === "/api/wardrobe/equip") return handleEquip(request, env, session);
      if (request.method === "POST" && url.pathname === "/api/wardrobe/unequip") return handleUnequip(request, env, session);
      if (request.method === "GET" && url.pathname === "/api/room") return handleRoom(env, session);
      if (request.method === "POST" && url.pathname === "/api/room/place") return handlePlaceFurniture(request, env, session);
      if (request.method === "POST" && url.pathname === "/api/room/remove") return handleRemoveFurniture(request, env, session);
      if (request.method === "POST" && url.pathname === "/api/room/theme") return handleSetRoomTheme(request, env, session);
      if (request.method === "GET" && url.pathname === "/api/social") return handleSocialOverview(env, session);
      if (request.method === "POST" && url.pathname === "/api/social/code") return handleCreateFriendCode(env, session);
      if (request.method === "POST" && url.pathname === "/api/social/request") return handleFriendRequest(request, env, session);
      if (request.method === "POST" && url.pathname === "/api/social/respond") return handleRespondFriendRequest(request, env, session);
      if (request.method === "GET" && url.pathname === "/api/achievements") return handleAchievements(env, session);
      if (request.method === "GET" && url.pathname === "/api/leaderboard") return handleLeaderboard(env, session);
    }
    return json({ error: "Not found" }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get("origin");
    const allowedOrigins = (env.WEB_APP_ORIGINS ?? "")
      .split(",").map((value) => value.trim()).filter(Boolean);
    const originAllowed = Boolean(origin && allowedOrigins.includes(origin));

    if (request.method === "OPTIONS") {
      if (!originAllowed) return new Response(null, { status: 403 });
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": origin!,
          "access-control-allow-methods": "GET, POST, PUT, OPTIONS",
          "access-control-allow-headers": "authorization, content-type",
          "access-control-max-age": "86400",
          "vary": "Origin"
        }
      });
    }

    const response = await routeRequest(request, env);
    if (!originAllowed) return response;
    const headers = new Headers(response.headers);
    headers.set("access-control-allow-origin", origin!);
    headers.set("vary", "Origin");
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers
    });
  },
  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM telegram_processed_updates WHERE processed_at < datetime('now', '-2 days')"),
      env.DB.prepare("DELETE FROM telegram_counted_messages WHERE received_at < datetime('now', '-30 days')")
    ]);
  }
};
