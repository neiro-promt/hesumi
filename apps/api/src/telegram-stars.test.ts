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

describe("Mini App CORS", () => {
  it("answers preflight only for explicitly configured frontend origins", async () => {
    const allowed = await worker.fetch(new Request("https://hesumi-api.test/api/account", {
      method: "OPTIONS",
      headers: {
        origin: "https://hesumi-test.pages.dev",
        "access-control-request-method": "POST",
        "access-control-request-headers": "authorization,content-type"
      }
    }), {
      WEB_APP_ORIGINS: "https://hesumi-test.pages.dev,https://hesumi.example"
    } as unknown as Parameters<typeof worker.fetch>[1]);
    expect(allowed.status).toBe(204);
    expect(allowed.headers.get("access-control-allow-origin")).toBe("https://hesumi-test.pages.dev");
    expect(allowed.headers.get("access-control-allow-headers")).toContain("authorization");

    const denied = await worker.fetch(new Request("https://hesumi-api.test/api/account", {
      method: "OPTIONS",
      headers: { origin: "https://attacker.example" }
    }), {
      WEB_APP_ORIGINS: "https://hesumi-test.pages.dev"
    } as unknown as Parameters<typeof worker.fetch>[1]);
    expect(denied.status).toBe(403);
  });
});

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

  it("routes Telegram API calls through the dedicated test environment when configured", async () => {
    const db = makeInvoiceDb();
    const token = await makeSession("123456789");
    let requestedUrl = "";
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      requestedUrl = String(input);
      return new Response(JSON.stringify({ ok: true, result: "https://t.me/$test-invoice" }), {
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
      BOT_TOKEN: "test-bot-token",
      TELEGRAM_API_MODE: "test"
    } as unknown as Parameters<typeof worker.fetch>[1]);
    expect(response.status).toBe(201);
    expect(requestedUrl).toContain("/bottest-bot-token/test/createInvoiceLink");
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


describe("Telegram Stars payment webhook", () => {
  const webhookSecret = "telegram-webhook-secret-with-at-least-32-bytes";
  const order = {
    id: "order-123",
    user_id: 42,
    telegram_id: "123456789",
    amount: 200,
    currency: "XTR",
    status: "pending",
    expires_at: "2026-12-23 23:59:59",
    invoice_url: "https://t.me/$test"
  };

  function makePaymentDb(options?: { duplicate?: boolean; approved?: boolean }) {
    const batches: Array<Array<{ query: string; values: unknown[] }>> = [];
    const writes: Array<{ query: string; values: unknown[] }> = [];
    return {
      batches,
      writes,
      db: {
        prepare(query: string) {
          const statement = {
            query,
            values: [] as unknown[],
            bind(...values: unknown[]) { this.values = values; return this; },
            async first<T>() {
              if (query.includes("SELECT o.id, o.user_id, u.telegram_id") && query.includes("telegram_star_orders")) return order as T;
              if (query.includes("SELECT 1 AS approved FROM telegram_star_precheckout_queries")) {
                return options?.approved === false ? null : { approved: 1 } as T;
              }
              if (query.includes("SELECT status FROM telegram_star_payments")) {
                return options?.duplicate ? { status: "paid" } as T : null;
              }
              return null;
            },
            async run() {
              writes.push({ query, values: this.values });
              return { meta: { changes: 1 } };
            }
          };
          return statement;
        },
        async batch(statements: Array<{ query: string; values: unknown[] }>) {
          batches.push(statements);
          const changes = options?.duplicate ? 0 : 1;
          return statements.map(() => ({ meta: { changes } }));
        }
      }
    };
  }

  it("approves a valid pre-checkout only after saving its approval record", async () => {
    const fake = makePaymentDb();
    const calls: Array<{ method: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ method: String(input).split("/").pop() ?? "", body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
    }));
    const response = await worker.fetch(new Request("https://hesumi.test/api/telegram/webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": webhookSecret },
      body: JSON.stringify({
        update_id: 90001,
        pre_checkout_query: {
          id: "pre-checkout-1",
          from: { id: 123456789 },
          currency: "XTR",
          total_amount: 200,
          invoice_payload: "hesumi_plus_v1:order-123:secret"
        }
      })
    }), {
      DB: fake.db,
      BOT_TOKEN: "test-bot-token",
      TELEGRAM_WEBHOOK_SECRET: webhookSecret
    } as unknown as Parameters<typeof worker.fetch>[1]);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ preCheckoutApproved: true });
    expect(fake.writes.some((write) => write.query.includes("INSERT OR IGNORE INTO telegram_star_precheckout_queries"))).toBe(true);
    expect(calls[0].method).toBe("answerPreCheckoutQuery");
    expect(calls[0].body).toMatchObject({ pre_checkout_query_id: "pre-checkout-1", ok: true });
  });

  it("rejects a pre-checkout with the wrong price", async () => {
    const fake = makePaymentDb();
    const calls: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
    }));
    const response = await worker.fetch(new Request("https://hesumi.test/api/telegram/webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": webhookSecret },
      body: JSON.stringify({
        update_id: 90002,
        pre_checkout_query: {
          id: "pre-checkout-2",
          from: { id: 123456789 },
          currency: "XTR",
          total_amount: 199,
          invoice_payload: "hesumi_plus_v1:order-123:secret"
        }
      })
    }), {
      DB: fake.db,
      BOT_TOKEN: "test-bot-token",
      TELEGRAM_WEBHOOK_SECRET: webhookSecret
    } as unknown as Parameters<typeof worker.fetch>[1]);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ preCheckoutApproved: false });
    expect(calls[0]).toMatchObject({ ok: false });
  });

  it("activates Plus only for a matching confirmed successful_payment event", async () => {
    const fake = makePaymentDb();
    const response = await worker.fetch(new Request("https://hesumi.test/api/telegram/webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": webhookSecret },
      body: JSON.stringify({
        update_id: 90003,
        message: {
          from: { id: 123456789, is_bot: false },
          chat: { type: "private" },
          successful_payment: {
            currency: "XTR",
            total_amount: 200,
            invoice_payload: "hesumi_plus_v1:order-123:secret",
            telegram_payment_charge_id: "telegram-charge-123"
          }
        }
      })
    }), {
      DB: fake.db,
      BOT_TOKEN: "test-bot-token",
      TELEGRAM_WEBHOOK_SECRET: webhookSecret
    } as unknown as Parameters<typeof worker.fetch>[1]);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ activated: true, periodDays: 30, duplicate: false });
    expect(fake.batches).toHaveLength(1);
    expect(fake.batches[0]).toHaveLength(5);
    expect(fake.batches[0][0].query).toContain("INSERT OR IGNORE INTO telegram_star_payments");
    expect(fake.batches[0][2].query).toContain("INSERT INTO account_plus_subscriptions");
    expect(fake.batches[0][3].query).toContain("account_coin_ledger");
    expect(fake.batches[0][4].query).toContain("account_coin_wallets");
  });

  it("does not extend Plus or award Coins when the same payment is delivered again", async () => {
    const fake = makePaymentDb({ duplicate: true });
    const response = await worker.fetch(new Request("https://hesumi.test/api/telegram/webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": webhookSecret },
      body: JSON.stringify({
        update_id: 90004,
        message: {
          from: { id: 123456789, is_bot: false },
          chat: { type: "private" },
          successful_payment: {
            currency: "XTR",
            total_amount: 200,
            invoice_payload: "hesumi_plus_v1:order-123:secret",
            telegram_payment_charge_id: "telegram-charge-123"
          }
        }
      })
    }), {
      DB: fake.db,
      BOT_TOKEN: "test-bot-token",
      TELEGRAM_WEBHOOK_SECRET: webhookSecret
    } as unknown as Parameters<typeof worker.fetch>[1]);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ duplicate: true, activated: false });
    expect(fake.batches).toHaveLength(1);
  });

  it("does not report a Telegram refund as complete when local D1 reconciliation fails", async () => {
    const token = await makeSession("123456789");
    const statements: string[] = [];
    const db = {
      prepare(query: string) {
        statements.push(query);
        return {
          bind(..._values: unknown[]) { return this; },
          async first<T>() {
            if (query.includes("SELECT is_banned FROM users")) return { is_banned: 0 } as T;
            if (query.includes("SELECT p.id, p.user_id, u.telegram_id FROM telegram_star_payments")) {
              return { id: "payment-1", user_id: 42, telegram_id: "123456789" } as T;
            }
            if (query.includes("SELECT id, user_id FROM telegram_star_payments")) {
              return { id: "payment-1", user_id: 42 } as T;
            }
            return null;
          },
          async run() { return { meta: { changes: 1 } }; }
        };
      },
      async batch() { throw new Error("simulated D1 outage"); }
    };
    const telegramCalls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      telegramCalls.push(String(input));
      return new Response(JSON.stringify({ ok: true, result: true }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }));

    const response = await worker.fetch(new Request("https://hesumi.test/api/admin/plus/refund", {
      method: "POST",
      headers: {
        authorization: "Bearer " + token,
        "content-type": "application/json"
      },
      body: JSON.stringify({ telegramPaymentChargeId: "telegram-charge-123" })
    }), {
      DB: db,
      SESSION_SECRET: SECRET,
      BOT_TOKEN: "test-bot-token",
      ADMIN_TELEGRAM_IDS: "123456789"
    } as unknown as Parameters<typeof worker.fetch>[1]);

    expect(telegramCalls[0]).toContain("/refundStarPayment");
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ error: expect.stringContaining("local payment ledger") });
  });

  it("answers the Telegram /paysupport command with the configured support contact", async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        url: String(input),
        body: JSON.parse(String(init?.body)) as Record<string, unknown>
      });
      return new Response(JSON.stringify({ ok: true, result: true }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }));
    const response = await worker.fetch(new Request("https://hesumi.test/api/telegram/webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": webhookSecret },
      body: JSON.stringify({
        update_id: 90006,
        message: {
          from: { id: 123456789, is_bot: false },
          chat: { id: 123456789, type: "private" },
          text: "/paysupport@hesumi_test_bot"
        }
      })
    }), {
      DB: {},
      BOT_TOKEN: "test-bot-token",
      TELEGRAM_WEBHOOK_SECRET: webhookSecret,
      SUPPORT_CONTACT: "@hesumi_support"
    } as unknown as Parameters<typeof worker.fetch>[1]);
    expect(response.status).toBe(200);
    expect(calls[0].url).toContain("/sendMessage");
    expect(calls[0].body).toMatchObject({ chat_id: 123456789 });
    expect(calls[0].body.text).toContain("@hesumi_support");
  });

  it("rejects a payment event when the Telegram payer does not own the order", async () => {
    const fake = makePaymentDb();
    const response = await worker.fetch(new Request("https://hesumi.test/api/telegram/webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": webhookSecret },
      body: JSON.stringify({
        update_id: 90005,
        message: {
          from: { id: 987654321, is_bot: false },
          chat: { type: "private" },
          successful_payment: {
            currency: "XTR",
            total_amount: 200,
            invoice_payload: "hesumi_plus_v1:order-123:secret",
            telegram_payment_charge_id: "telegram-charge-foreign"
          }
        }
      })
    }), {
      DB: fake.db,
      BOT_TOKEN: "test-bot-token",
      TELEGRAM_WEBHOOK_SECRET: webhookSecret
    } as unknown as Parameters<typeof worker.fetch>[1]);
    expect(response.status).toBe(400);
    expect(fake.batches).toHaveLength(0);
  });
});
