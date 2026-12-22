interface Env {
  DB: D1Database;
  BOT_TOKEN: string;
  SESSION_SECRET: string;
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

async function hmac(keyBytes: Uint8Array, value: string): Promise<ArrayBuffer> {
  const keyBuffer = new Uint8Array(keyBytes).buffer;
  const key = await crypto.subtle.importKey("raw", keyBuffer, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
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

export async function verifyTelegramInitData(initData: string, botToken: string, nowSeconds = Math.floor(Date.now() / 1000)) {
  const params = new URLSearchParams(initData);
  const suppliedHash = params.get("hash");
  const authDate = Number(params.get("auth_date"));
  if (!suppliedHash || !Number.isInteger(authDate)) throw new Error("Invalid initData");
  if (authDate > nowSeconds + 30 || nowSeconds - authDate > 300) throw new Error("Expired initData");

  params.delete("hash");
  const entries: [string, string][] = [];
  params.forEach((value, key) => entries.push([key, value]));
  const dataCheckString = entries
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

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
  const payload = btoa(JSON.stringify({ sub: telegramId, exp: Math.floor(Date.now() / 1000) + 86400 }));
  const signature = hex(await hmac(new TextEncoder().encode(secret), payload));
  return `${payload}.${signature}`;
}

async function handleAuth(request: Request, env: Env): Promise<Response> {
  const body = await request.json() as { initData?: unknown };
  if (typeof body.initData !== "string" || body.initData.length > 8192) return json({ error: "Invalid request" }, 400);
  try {
    const identity = await verifyTelegramInitData(body.initData, env.BOT_TOKEN);
    await env.DB.prepare(
      "INSERT INTO users (telegram_id, first_name, username, last_seen_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP) ON CONFLICT(telegram_id) DO UPDATE SET first_name = excluded.first_name, username = excluded.username, last_seen_at = CURRENT_TIMESTAMP"
    ).bind(identity.telegramId, identity.firstName, identity.username).run();
    const token = await issueSession(identity.telegramId, env.SESSION_SECRET);
    return json({ token, user: { telegramId: identity.telegramId, firstName: identity.firstName } });
  } catch {
    return json({ error: "Telegram authentication failed" }, 401);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/api/health") return json({ service: "hesumi-api", status: "ok" });
    if (request.method === "POST" && url.pathname === "/api/auth/telegram") {
      if (!env.BOT_TOKEN || !env.SESSION_SECRET) return json({ error: "Authentication is not configured" }, 503);
      return handleAuth(request, env);
    }
    return json({ error: "Not found" }, 404);
  }
};
