import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "./index";

const SECRET = "account-test-session-secret-with-32-bytes";

async function makeSession(telegramId: string): Promise<string> {
  const payload = btoa(JSON.stringify({ sub: telegramId, exp: Math.floor(Date.now() / 1000) + 3600 }))
    .replace(/=/g, "").replaceAll("+", "-").replaceAll("/", "_");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  const hex = [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return payload + "." + hex;
}

function makeInvoiceDb() {
  const writes: Array<{ query: string; values: unknown[] }> = [];
  return {
    writes,
    prepare(query: string) {
      const statement = {
        values: [] as unknown[],
        bind(...values: unknown[]) { this.values = values; return this; },
        async first<T>() {
          if (query.includes("SELECT is_banned FROM users")) return { is_banned: 0 } as T;
          if (query.includes("SELECT id, telegram_id FROM users")) return { id: 42, telegram_id: "123456789" } as T;
          if (query.includes("FROM account_plus_subscriptions")) return null;
          return null;
        },
        async run() {
          writes.push({ query, values: this.values });
          return { meta: { changes: 1 } };
        }
      };
      return statement;
    }
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("POST /api/plus/invoice", () => {
  it("creates a one-time invoice for exactly 200 XTR without enabling recurring billing", async () => {
    const db = makeInvoiceDb();
    const token = await makeSession("123456789");
    let telegramRequest: { url: string; body: Record<string, unknown> } | null = null;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      telegramRequest = {
        url: String(input),
        body: JSON.parse(String(init?.body)) as Record<string, unknown>
      };
      return new Response(JSON.stringify({ ok: true, result: "https://t.me/$hesumi-test-invoice" }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }));
    const response = await worker.fetch(new Request("https://hesumi.test/api/plus/invoice", {
      method: "POST",
      headers: { authorization: "Bearer " + token }
    }), {
      DB: db,
      SESSION_SECRET: SECRET,
      BOT_TOKEN: "test-bot-token"
    } as unknown as Parameters<typeof worker.fetch>[1]);

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({
      invoiceUrl: "https://t.me/$hesumi-test-invoice",
      amount: 200,
      currency: "XTR",
      periodDays: 30,
      autoRenew: false
    });
    expect(telegramRequest).not.toBeNull();
    expect(telegramRequest!.url).toContain("/createInvoiceLink");
    expect(telegramRequest!.body).toMatchObject({
      currency: "XTR",
      prices: [{ label: "HESUMI Plus · 30 дней", amount: 200 }]
    });
    expect(telegramRequest!.body).not.toHaveProperty("subscription_period");
    expect(telegramRequest!.body).not.toHaveProperty("provider_token");
    expect(db.writes.some((write) => write.query.includes("INSERT INTO telegram_star_orders"))).toBe(true);
    expect(db.writes.some((write) => write.query.includes("UPDATE telegram_star_orders SET invoice_url"))).toBe(true);
  });

  it("does not create an invoice without an authenticated session", async () => {
    const db = makeInvoiceDb();
    const response = await worker.fetch(new Request("https://hesumi.test/api/plus/invoice", { method: "POST" }), {
      DB: db,
      SESSION_SECRET: SECRET,
      BOT_TOKEN: "test-bot-token"
    } as unknown as Parameters<typeof worker.fetch>[1]);
    expect(response.status).toBe(401);
    expect(db.writes).toHaveLength(0);
  });

  it("does not claim success when Telegram invoice creation fails", async () => {
    const db = makeInvoiceDb();
    const token = await makeSession("123456789");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      ok: false,
      description: "Bad Request: invoice unavailable"
    }), { status: 400, headers: { "content-type": "application/json" } })));
    const response = await worker.fetch(new Request("https://hesumi.test/api/plus/invoice", {
      method: "POST",
      headers: { authorization: "Bearer " + token }
    }), {
      DB: db,
      SESSION_SECRET: SECRET,
      BOT_TOKEN: "test-bot-token"
    } as unknown as Parameters<typeof worker.fetch>[1]);
    expect(response.status).toBe(502);
    expect(db.writes.some((write) => write.query.includes("SET status = 'failed'"))).toBe(true);
  });
});
