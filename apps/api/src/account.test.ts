import { describe, expect, it } from "vitest";
import worker from "./index";

const SECRET = "account-test-session-secret-with-32-bytes";

async function makeSession(telegramId: string): Promise<string> {
  const payloadObject = {
    sub: telegramId,
    exp: Math.floor(Date.now() / 1000) + 3600
  };
  const payload = btoa(JSON.stringify(payloadObject))
    .replace(/=/g, "")
    .replaceAll("+", "-")
    .replaceAll("/", "_");
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  const hex = [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return payload + "." + hex;
}

function makeDb(acquisitions: Array<{ character_instance_id: string; character_id: string; source: string; source_reference: string | null; acquired_at: string }> = []) {
  const account = {
    id: 7,
    telegram_id: "123456789",
    first_name: "Mochi",
    username: "mochi_user",
    created_at: "2026-12-23 10:00:00",
    primary_group_id: "-1001234567890",
    total_counted_messages: 540,
    pending_messages: 40,
    time_zone: "UTC",
    time_zone_set_at: null
  };
  const characters = [
    { id: "char-1", character_id: "kitten", stage: "baby", is_active: 1, created_at: "2026-12-22 10:00:00" },
    { id: "char-2", character_id: "dragon", stage: "egg", is_active: 0, created_at: "2026-12-23 10:00:00" }
  ];
  const groups = [
    { chat_id: "-1001234567890", chat_title: "HESUMI group", chat_type: "supergroup", last_seen_at: "2026-12-23 11:00:00", time_zone: null, is_primary: 1 }
  ];
  const blocks = [
    { telegram_id: "987654321", first_name: "Blocked user", username: "blocked_user", created_at: "2026-12-23 12:00:00" }
  ];

  return {
    prepare(query: string) {
      return {
        bind(..._values: unknown[]) {
          return this;
        },
        async first<T>() {
          if (query.includes("SELECT is_banned FROM users")) return { is_banned: 0 } as T;
          if (query.includes("LEFT JOIN account_profiles")) return account as T;
          if (query.includes("SELECT balance FROM account_coin_wallets")) return { balance: 125 } as T;
          if (query.includes("SELECT status, starts_at, expires_at FROM account_plus_subscriptions")) return null;
          if (query.includes("SELECT id FROM users")) return { id: 7 } as T;
          return null;
        },
        async run() {
          return { meta: { changes: 1 } };
        },
        async all<T>() {
          if (query.includes("FROM account_characters")) return { results: characters as T[] };
          if (query.includes("FROM account_character_acquisitions")) return { results: acquisitions as T[] };
          if (query.includes("FROM telegram_group_memberships")) return { results: groups as T[] };
          if (query.includes("FROM account_blocks")) return { results: blocks as T[] };
          if (query.includes("FROM telegram_star_payments")) return { results: [] as T[] };
          return { results: [] as T[] };
        }
      };
    }
  };
}

describe("GET /api/account", () => {
  it("returns the authenticated account profile, character collection, and initialized wallet", async () => {
    const token = await makeSession("123456789");
    const env = {
      DB: makeDb(),
      SESSION_SECRET: SECRET
    } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/account", {
        headers: { authorization: "Bearer " + token }
      }),
      env
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      account: {
        telegramId: "123456789",
        firstName: "Mochi",
        username: "mochi_user",
        createdAt: "2026-12-23 10:00:00",
        primaryGroupId: "-1001234567890",
        totalCountedMessages: 540,
        pendingMessages: 40,
        timeZone: "UTC",
        timeZoneConfigured: false
      },
      groups: [
        {
          chatId: "-1001234567890",
          title: "HESUMI group",
          type: "supergroup",
          lastSeenAt: "2026-12-23 11:00:00",
          timeZone: null,
          isPrimary: true
        }
      ],
      blocks: [
        {
          telegramId: "987654321",
          firstName: "Blocked user",
          username: "blocked_user",
          createdAt: "2026-12-23 12:00:00"
        }
      ],
      characterAcquisitions: [],
      characters: [
        {
          id: "char-1",
          characterId: "kitten",
          stage: "baby",
          isActive: true,
          createdAt: "2026-12-22 10:00:00"
        },
        {
          id: "char-2",
          characterId: "dragon",
          stage: "egg",
          isActive: false,
          createdAt: "2026-12-23 10:00:00"
        }
      ],
      wallet: { balance: 125 },
      plus: { active: false, startsAt: null, expiresAt: null, priceStars: 200, periodDays: 30, autoRenew: false },
      plusPayments: []
    });
  });

  it("returns the account-owned character acquisition history", async () => {
    const token = await makeSession("123456789");
    const db = makeDb([{
      character_instance_id: "char-1",
      character_id: "kitten",
      source: "starter_selection",
      source_reference: null,
      acquired_at: "2026-12-23 12:00:00"
    }]);
    const env = {
      DB: db,
      SESSION_SECRET: SECRET
    } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/account", {
        headers: { authorization: "Bearer " + token }
      }),
      env
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      characterAcquisitions: [{
        characterInstanceId: "char-1",
        characterId: "kitten",
        source: "starter_selection",
        sourceReference: null,
        acquiredAt: "2026-12-23 12:00:00"
      }]
    });
  });

  it("does not invent a starting wallet balance when no wallet exists", async () => {
    const token = await makeSession("123456789");
    const db = makeDb();
    const env = {
      DB: {
        ...db,
        prepare(query: string) {
          const statement = db.prepare(query);
          if (query.includes("SELECT balance FROM account_coin_wallets")) {
            return {
              bind() { return this; },
              async first<T>() { return null as T | null; }
            };
          }
          return statement;
        }
      },
      SESSION_SECRET: SECRET
    } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/account", {
        headers: { authorization: "Bearer " + token }
      }),
      env
    );

    expect(response.status).toBe(200);
    const data = await response.json() as { wallet: unknown };
    expect(data.wallet).toBeNull();
  });

  it("rejects requests without a valid session", async () => {
    const env = {
      DB: makeDb(),
      SESSION_SECRET: SECRET
    } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/account"),
      env
    );

    expect(response.status).toBe(401);
  });
});


describe("POST /api/telegram/webhook", () => {
  const webhookSecret = "telegram-webhook-secret-with-at-least-32-bytes";

  function makeWebhookDb(options?: {
    firstInsertChanges?: number;
    messageInsertChanges?: number;
    primaryGroupId?: string | null;
    accountTimeZone?: string;
    plus?: boolean;
    expiredPlus?: boolean;
    groupTimeZone?: string | null;
    processedUpdateExists?: boolean;
    initialCount?: number;
  }) {
    const calls: Array<{ query: string; values: unknown[] }> = [];
    const processedIds = new Set<number>();
    const messageKeys = new Set<string>();
    let usageCount = options?.initialCount ?? 0;
    return {
      calls,
      db: {
        prepare(query: string) {
          const statement = {
            query,
            values: [] as unknown[],
            bind(...values: unknown[]) { this.values = values; return this; },
            async first<T>() {
              if (query.includes("SELECT u.id, p.primary_group_id")) {
                return {
                  id: 7,
                  primary_group_id: options?.primaryGroupId === undefined ? "-1001234567890" : options.primaryGroupId,
                  time_zone: options?.accountTimeZone ?? "UTC"
                } as T;
              }
              if (query.includes("FROM telegram_group_settings")) {
                return options?.groupTimeZone ? { time_zone: options.groupTimeZone } as T : null;
              }
              if (query.includes("SELECT 1 AS processed FROM telegram_processed_updates")) {
                return (options?.processedUpdateExists || processedIds.has(987654321)) ? { processed: 1 } as T : null;
              }
              return null;
            },
            async all<T>() {
              if (query.includes("FROM account_plus_subscriptions")) {
                return { results: options?.plus ? [{
                  provider: "telegram_stars", status: "active",
                  startsAt: options?.expiredPlus ? "2026-11-01T00:00:00.000Z" : "2026-12-01T00:00:00.000Z",
                  expiresAt: options?.expiredPlus ? "2026-12-01T00:00:00.000Z" : "2027-01-01T00:00:00.000Z"
                }] as T[] : [] as T[] };
              }
              return { results: [] as T[] };
            }
          };
          return statement;
        },
        async batch(statements: unknown[]) {
          const batch = statements as Array<{ query: string; values: unknown[] }>;
          calls.push(...batch);
          if (batch.length === 3) {
            return [{ meta: { changes: 1 } }, { meta: { changes: 1 } }, { meta: { changes: 1 } }];
          }
          const updateId = Number(batch[0].values[0]);
          const chatId = String(batch[1].values[1]);
          const messageId = Number(batch[1].values[2]);
          const updateInserted = options?.firstInsertChanges
            ?? (processedIds.has(updateId) ? 0 : 1);
          if (updateInserted === 1) processedIds.add(updateId);
          const messageKey = chatId + ":" + messageId;
          const eventInserted = updateInserted === 1
            ? (options?.messageInsertChanges ?? (messageKeys.has(messageKey) ? 0 : 1))
            : 0;
          if (eventInserted === 1) messageKeys.add(messageKey);
          const limit = batch[2].query.includes("7500") ? 7500 : 5000;
          const counterChanged = eventInserted === 1 && usageCount < limit ? 1 : 0;
          if (counterChanged === 1) usageCount += 1;
          return [
            { meta: { changes: updateInserted } },
            { meta: { changes: eventInserted } },
            { meta: { changes: counterChanged } },
            { meta: { changes: counterChanged } },
            { meta: { changes: counterChanged } }
          ];
        }
      }
    };
  }

  const update = {
    update_id: 987654321,
    message: {
      message_id: 42,
      date: 1798020000,
      text: "this message body must not be persisted",
      from: { id: 123456789, is_bot: false, first_name: "Mochi", username: "mochi_user" },
      chat: { id: -1001234567890, type: "supergroup", title: "HESUMI group" }
    }
  };

  it("registers the sender and group without storing message content", async () => {
    const fake = makeWebhookDb();
    const env = {
      DB: fake.db,
      TELEGRAM_WEBHOOK_SECRET: webhookSecret
    } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/telegram/webhook", {
        method: "POST",
        headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": webhookSecret },
        body: JSON.stringify(update)
      }),
      env
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true, duplicate: false, registered: true, counted: true, scope: "account", limit: 5000 });
    expect(fake.calls).toHaveLength(8);
    expect(fake.calls[2].query).toContain("telegram_group_memberships");
    expect(fake.calls[3].query).toContain("telegram_processed_updates");
    expect(fake.calls[4].query).toContain("telegram_counted_messages");
    expect(fake.calls[5].query).toContain("account_message_usage_state");
    expect(JSON.stringify(fake.calls)).not.toContain("this message body must not be persisted");
  });

  it("does not exceed the Free cap when two webhook updates race at 4,999", async () => {
    const fake = makeWebhookDb({ initialCount: 4999 });
    const env = { DB: fake.db, TELEGRAM_WEBHOOK_SECRET: webhookSecret } as unknown as Parameters<typeof worker.fetch>[1];
    const makeRequest = (updateId: number, messageId: number) => worker.fetch(new Request("https://hesumi.test/api/telegram/webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": webhookSecret },
      body: JSON.stringify({ ...update, update_id: updateId, message: { ...update.message, message_id: messageId } })
    }), env);
    const responses = await Promise.all([makeRequest(987654340, 43), makeRequest(987654341, 44)]);
    const bodies = await Promise.all(responses.map((response) => response.json() as Promise<{ counted: boolean; limit: number }>));
    expect(bodies.filter((body) => body.counted)).toHaveLength(1);
    expect(bodies.every((body) => body.limit === 5000)).toBe(true);
  });

  it("does not exceed the shared Plus group cap when two members race at 7,499", async () => {
    const fake = makeWebhookDb({ plus: true, groupTimeZone: "Europe/Amsterdam", initialCount: 7499 });
    const env = { DB: fake.db, TELEGRAM_WEBHOOK_SECRET: webhookSecret } as unknown as Parameters<typeof worker.fetch>[1];
    const makeRequest = (updateId: number, messageId: number) => worker.fetch(new Request("https://hesumi.test/api/telegram/webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": webhookSecret },
      body: JSON.stringify({ ...update, update_id: updateId, message: { ...update.message, message_id: messageId } })
    }), env);
    const responses = await Promise.all([makeRequest(987654342, 45), makeRequest(987654343, 46)]);
    const bodies = await Promise.all(responses.map((response) => response.json() as Promise<{ counted: boolean; limit: number; scope: string }>));
    expect(bodies.filter((body) => body.counted)).toHaveLength(1);
    expect(bodies.every((body) => body.scope === "group" && body.limit === 7500)).toBe(true);
  });

  it("reports duplicate update IDs without counting message content", async () => {
    const fake = makeWebhookDb({ firstInsertChanges: 0, processedUpdateExists: true });
    const env = {
      DB: fake.db,
      TELEGRAM_WEBHOOK_SECRET: webhookSecret
    } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/telegram/webhook", {
        method: "POST",
        headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": webhookSecret },
        body: JSON.stringify(update)
      }),
      env
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true, duplicate: true, registered: true, counted: false });
  });

  it("asks Telegram to retry when the Plus scope changes before the atomic reservation", async () => {
    const fake = makeWebhookDb({ plus: true, groupTimeZone: "Europe/Amsterdam", firstInsertChanges: 0 });
    const env = { DB: fake.db, TELEGRAM_WEBHOOK_SECRET: webhookSecret } as unknown as Parameters<typeof worker.fetch>[1];
    const response = await worker.fetch(new Request("https://hesumi.test/api/telegram/webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": webhookSecret },
      body: JSON.stringify({ ...update, update_id: 987654328 })
    }), env);
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ error: expect.stringContaining("scope changed") });
  });

  it("uses one shared group counter when at least one group member has active server-side Plus", async () => {
    const fake = makeWebhookDb({ plus: true, groupTimeZone: "Europe/Amsterdam" });
    const env = { DB: fake.db, TELEGRAM_WEBHOOK_SECRET: webhookSecret } as unknown as Parameters<typeof worker.fetch>[1];
    const response = await worker.fetch(new Request("https://hesumi.test/api/telegram/webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": webhookSecret },
      body: JSON.stringify({ ...update, update_id: 987654329 })
    }), env);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ counted: true, scope: "group", limit: 7500 });
    expect(fake.calls[5].query).toContain("telegram_group_message_usage_state");
    expect(fake.calls[5].query).toContain("7500");
  });

  it("switches an expired group Plus entitlement back to independent Free counters", async () => {
    const fake = makeWebhookDb({ plus: true, expiredPlus: true });
    const env = { DB: fake.db, TELEGRAM_WEBHOOK_SECRET: webhookSecret } as unknown as Parameters<typeof worker.fetch>[1];
    const response = await worker.fetch(new Request("https://hesumi.test/api/telegram/webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": webhookSecret },
      body: JSON.stringify({ ...update, update_id: 987654333 })
    }), env);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ counted: true, scope: "account", limit: 5000 });
    expect(fake.calls[5].query).toContain("account_message_usage_state");
  });

  it("does not fall back to a personal Free counter when a Plus group timezone is missing", async () => {
    const fake = makeWebhookDb({ plus: true, groupTimeZone: null });
    const env = { DB: fake.db, TELEGRAM_WEBHOOK_SECRET: webhookSecret } as unknown as Parameters<typeof worker.fetch>[1];
    const response = await worker.fetch(new Request("https://hesumi.test/api/telegram/webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": webhookSecret },
      body: JSON.stringify({ ...update, update_id: 987654330 })
    }), env);
    expect(response.status).toBe(503);
    expect(fake.calls).toHaveLength(3);
  });

  it("does not count messages outside the account's selected primary group", async () => {
    const fake = makeWebhookDb({ primaryGroupId: "-1009999999999" });
    const env = { DB: fake.db, TELEGRAM_WEBHOOK_SECRET: webhookSecret } as unknown as Parameters<typeof worker.fetch>[1];
    const response = await worker.fetch(new Request("https://hesumi.test/api/telegram/webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": webhookSecret },
      body: JSON.stringify({ ...update, update_id: 987654331 })
    }), env);
    await expect(response.json()).resolves.toMatchObject({ counted: false, reason: "not_primary_group" });
    expect(fake.calls).toHaveLength(3);
  });

  it("deduplicates the Telegram chat/message pair even if a different update ID is received", async () => {
    const fake = makeWebhookDb({ messageInsertChanges: 0 });
    const env = { DB: fake.db, TELEGRAM_WEBHOOK_SECRET: webhookSecret } as unknown as Parameters<typeof worker.fetch>[1];
    const response = await worker.fetch(new Request("https://hesumi.test/api/telegram/webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": webhookSecret },
      body: JSON.stringify({ ...update, update_id: 987654332 })
    }), env);
    await expect(response.json()).resolves.toMatchObject({ counted: false, scope: "account", limit: 5000 });
    expect(fake.calls[3].query).toContain("INSERT OR IGNORE INTO telegram_processed_updates");
    expect(fake.calls[4].query).toContain("INSERT OR IGNORE INTO telegram_counted_messages");
  });

  it("rejects requests with an incorrect webhook secret", async () => {
    const fake = makeWebhookDb();
    const env = {
      DB: fake.db,
      TELEGRAM_WEBHOOK_SECRET: webhookSecret
    } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/telegram/webhook", {
        method: "POST",
        headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": "wrong-secret" },
        body: JSON.stringify(update)
      }),
      env
    );

    expect(response.status).toBe(401);
    expect(fake.calls).toHaveLength(0);
  });

  it("ignores private messages because only group membership is registered here", async () => {
    const fake = makeWebhookDb();
    const env = {
      DB: fake.db,
      TELEGRAM_WEBHOOK_SECRET: webhookSecret
    } as unknown as Parameters<typeof worker.fetch>[1];
    const privateUpdate = {
      update_id: 987654322,
      message: {
        from: { id: 123456789, is_bot: false, first_name: "Mochi" },
        chat: { id: 123456789, type: "private" }
      }
    };

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/telegram/webhook", {
        method: "POST",
        headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": webhookSecret },
        body: JSON.stringify(privateUpdate)
      }),
      env
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true, ignored: true });
    expect(fake.calls).toHaveLength(0);
  });
});


describe("PUT /api/account/primary-group", () => {
  it("allows an authenticated user to select a group observed by the bot", async () => {
    const token = await makeSession("123456789");
    const env = {
      DB: makeDb(),
      SESSION_SECRET: SECRET
    } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/account/primary-group", {
        method: "PUT",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ chatId: "-1001234567890" })
      }),
      env
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      updated: true,
      primaryGroupId: "-1001234567890"
    });
  });

  it("rejects malformed group IDs", async () => {
    const token = await makeSession("123456789");
    const env = {
      DB: makeDb(),
      SESSION_SECRET: SECRET
    } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/account/primary-group", {
        method: "PUT",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ chatId: "not-a-telegram-chat" })
      }),
      env
    );

    expect(response.status).toBe(400);
  });
});


describe("timezone settings API", () => {
  function makeTimezoneDb() {
    const statements: Array<{ query: string; values: unknown[] }> = [];
    const db = {
      prepare(query: string) {
        const statement = {
          query,
          values: [] as unknown[],
          bind(...values: unknown[]) { this.values = values; return this; },
          async first<T>() {
            if (query.includes("SELECT is_banned FROM users")) return { is_banned: 0 } as T;
            if (query.includes("SELECT id FROM users")) return { id: 7 } as T;
            if (query.includes("SELECT 1 AS member")) return { member: 1 } as T;
            return null;
          }
        };
        return statement;
      },
      async batch(items: unknown[]) {
        statements.push(...(items as typeof statements));
        return items.map(() => ({ meta: { changes: 1 } }));
      }
    };
    return { db, statements };
  }

  it("persists a validated account timezone without resetting the current counter", async () => {
    const token = await makeSession("123456789");
    const fake = makeTimezoneDb();
    const env = { DB: fake.db, SESSION_SECRET: SECRET } as unknown as Parameters<typeof worker.fetch>[1];
    const response = await worker.fetch(new Request("https://hesumi.test/api/account/timezone", {
      method: "PUT",
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify({ timeZone: "Europe/Amsterdam" })
    }), env);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ updated: true, timeZone: "Europe/Amsterdam" });
    expect(fake.statements[0].query).toContain("time_zone_set_at = CURRENT_TIMESTAMP");
    expect(fake.statements[1].query).toContain("reset_at_ms = ?");
    expect(fake.statements[1].query).not.toContain("counted_messages = 0");
  });

  it("rejects an invalid account timezone", async () => {
    const token = await makeSession("123456789");
    const fake = makeTimezoneDb();
    const env = { DB: fake.db, SESSION_SECRET: SECRET } as unknown as Parameters<typeof worker.fetch>[1];
    const response = await worker.fetch(new Request("https://hesumi.test/api/account/timezone", {
      method: "PUT",
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify({ timeZone: "Mars/Olympus" })
    }), env);
    expect(response.status).toBe(400);
    expect(fake.statements).toHaveLength(0);
  });

  it("allows only a Telegram-verified group administrator to set the group timezone", async () => {
    const token = await makeSession("123456789");
    const fake = makeTimezoneDb();
    const env = { DB: fake.db, SESSION_SECRET: SECRET, BOT_TOKEN: "test-bot-token" } as unknown as Parameters<typeof worker.fetch>[1];
    const originalFetch = globalThis.fetch;
    let requested = "";
    globalThis.fetch = async (input) => {
      requested = String(input);
      return new Response(JSON.stringify({ ok: true, result: { status: "administrator" } }), { status: 200 });
    };
    try {
      const response = await worker.fetch(new Request("https://hesumi.test/api/groups/timezone", {
        method: "PUT",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ chatId: "-1001234567890", timeZone: "Europe/Amsterdam" })
      }), env);
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({
        updated: true, chatId: "-1001234567890", timeZone: "Europe/Amsterdam", confirmedByTelegramAdmin: true
      });
      expect(requested).toContain("/getChatMember?");
      expect(requested).toContain("user_id=123456789");
      expect(fake.statements[0].query).toContain("telegram_group_settings");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("rejects an ordinary group member without writing group settings", async () => {
    const token = await makeSession("123456789");
    const fake = makeTimezoneDb();
    const env = { DB: fake.db, SESSION_SECRET: SECRET, BOT_TOKEN: "test-bot-token" } as unknown as Parameters<typeof worker.fetch>[1];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response(JSON.stringify({ ok: true, result: { status: "member" } }), { status: 200 });
    try {
      const response = await worker.fetch(new Request("https://hesumi.test/api/groups/timezone", {
        method: "PUT",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ chatId: "-1001234567890", timeZone: "Europe/Amsterdam" })
      }), env);
      expect(response.status).toBe(403);
      expect(fake.statements).toHaveLength(0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});


describe("scheduled Telegram webhook maintenance", () => {
  it("removes deduplication records older than two days", async () => {
    const queries: string[] = [];
    const env = {
      DB: {
        prepare(query: string) {
          queries.push(query);
          return { query };
        },
        async batch(statements: Array<{ query: string }>) {
          return statements.map(() => ({ meta: { changes: 3 } }));
        }
      }
    } as unknown as Parameters<typeof worker.fetch>[1];

    await worker.scheduled({} as ScheduledController, env);

    expect(queries).toHaveLength(2);
    expect(queries[0]).toContain("DELETE FROM telegram_processed_updates");
    expect(queries[0]).toContain("datetime('now', '-2 days')");
    expect(queries[1]).toContain("DELETE FROM telegram_counted_messages");
    expect(queries[1]).toContain("datetime('now', '-30 days')");
  });
});


describe("POST /api/characters/evolve", () => {
  const character = { id: "char-1", character_id: "kitten", stage: "egg", balance: 200 };
  const updatedCharacter = { id: "char-1", character_id: "kitten", stage: "baby", is_active: 1, balance: 100 };
  const idempotencyKey = "550e8400-e29b-41d4-a716-446655440000";

  function makeEvolutionDb(options?: {
    current?: typeof character | null;
    existing?: { reason: string; amount: number } | null;
    updated?: typeof updatedCharacter | null;
    changes?: number[];
  }) {
    const calls: string[] = [];
    const db = {
      prepare(query: string) {
        return {
          bind(..._values: unknown[]) {
            return this;
          },
          async first<T>() {
            if (query.includes("SELECT is_banned FROM users")) return { is_banned: 0 } as T;
            if (query.includes("SELECT id FROM users")) return { id: 7 } as T;
            if (query.includes("SELECT reason, amount FROM account_coin_ledger")) return (options?.existing ?? null) as T | null;
            if (query.includes("c.is_active = 1")) return (options?.current === undefined ? character : options.current) as T | null;
            if (query.includes("SELECT c.id, c.character_id, c.stage, c.is_active, w.balance")) return (options?.updated === undefined ? updatedCharacter : options.updated) as T | null;
            return null;
          }
        };
      },
      async batch(statements: unknown[]) {
        calls.push(...statements.map((statement) => String(statement)));
        return (options?.changes ?? [1, 1, 1]).map((changes) => ({ meta: { changes } }));
      }
    };
    return { db, calls };
  }

  it("evolves the active owned character and atomically spends the approved Coins price", async () => {
    const fake = makeEvolutionDb();
    const token = await makeSession("123456789");
    const env = { DB: fake.db, SESSION_SECRET: SECRET } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/characters/evolve", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ characterInstanceId: "char-1", idempotencyKey })
      }),
      env
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      evolved: true,
      alreadyProcessed: false,
      character: { id: "char-1", characterId: "kitten", stage: "baby", isActive: true },
      wallet: { balance: 100 },
      spentCoins: 100
    });
    expect(fake.calls).toHaveLength(3);
  });

  it("rejects evolution when the account does not have enough Coins", async () => {
    const fake = makeEvolutionDb({
      current: { ...character, stage: "teen", balance: 999 }
    });
    const token = await makeSession("123456789");
    const env = { DB: fake.db, SESSION_SECRET: SECRET } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/characters/evolve", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ characterInstanceId: "char-1", idempotencyKey })
      }),
      env
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error: "Not enough Coins",
      requiredCoins: 1000,
      availableCoins: 999
    });
    expect(fake.calls).toHaveLength(0);
  });

  it("rejects an adult character without charging Coins", async () => {
    const fake = makeEvolutionDb({
      current: { ...character, stage: "adult", balance: 10000 }
    });
    const token = await makeSession("123456789");
    const env = { DB: fake.db, SESSION_SECRET: SECRET } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/characters/evolve", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ characterInstanceId: "char-1", idempotencyKey })
      }),
      env
    );

    expect(response.status).toBe(409);
    expect(fake.calls).toHaveLength(0);
  });

  it("does not evolve a character that is not active and owned by the account", async () => {
    const fake = makeEvolutionDb({ current: null });
    const token = await makeSession("123456789");
    const env = { DB: fake.db, SESSION_SECRET: SECRET } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/characters/evolve", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ characterInstanceId: "char-1", idempotencyKey })
      }),
      env
    );

    expect(response.status).toBe(404);
    expect(fake.calls).toHaveLength(0);
  });

  it("returns the prior result for a retried idempotency key", async () => {
    const fake = makeEvolutionDb({
      existing: { reason: "evolution:char-1:kitten:egg:baby", amount: -100 }
    });
    const token = await makeSession("123456789");
    const env = { DB: fake.db, SESSION_SECRET: SECRET } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/characters/evolve", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ characterInstanceId: "char-1", idempotencyKey })
      }),
      env
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      evolved: true,
      alreadyProcessed: true,
      character: { id: "char-1", characterId: "kitten", stage: "baby", isActive: true },
      wallet: { balance: 100 }
    });
    expect(fake.calls).toHaveLength(0);
  });

  it("does not reuse an idempotency key from another transaction", async () => {
    const fake = makeEvolutionDb({
      existing: { reason: "market_purchase:hat", amount: -50 }
    });
    const token = await makeSession("123456789");
    const env = { DB: fake.db, SESSION_SECRET: SECRET } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/characters/evolve", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ characterInstanceId: "char-1", idempotencyKey })
      }),
      env
    );

    expect(response.status).toBe(409);
    expect(fake.calls).toHaveLength(0);
  });

  it("does not invent a wallet or starting Coins", async () => {
    const fake = makeEvolutionDb({
      current: { ...character, balance: null } as unknown as typeof character
    });
    const token = await makeSession("123456789");
    const env = { DB: fake.db, SESSION_SECRET: SECRET } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/characters/evolve", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ characterInstanceId: "char-1", idempotencyKey })
      }),
      env
    );

    expect(response.status).toBe(409);
    expect(fake.calls).toHaveLength(0);
  });
});


describe("PUT /api/characters/active", () => {
  function makeSelectionDb(character: { id: string; is_active: number } | null) {
    const batches: number[] = [];
    return {
      batches,
      db: {
        prepare(query: string) {
          return {
            bind(..._values: unknown[]) { return this; },
            async first<T>() {
              if (query.includes("SELECT is_banned FROM users")) return { is_banned: 0 } as T;
              if (query.includes("SELECT id FROM users")) return { id: 7 } as T;
              if (query.includes("SELECT id, is_active FROM account_characters")) return character as T | null;
              return null;
            }
          };
        },
        async batch(statements: unknown[]) {
          batches.push(statements.length);
          return [{ meta: { changes: 1 } }, { meta: { changes: 1 } }];
        }
      }
    };
  }

  it("switches the active character only within the authenticated account", async () => {
    const fake = makeSelectionDb({ id: "char-2", is_active: 0 });
    const token = await makeSession("123456789");
    const env = { DB: fake.db, SESSION_SECRET: SECRET } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/characters/active", {
        method: "PUT",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ characterInstanceId: "char-2" })
      }),
      env
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ updated: true, activeCharacterId: "char-2" });
    expect(fake.batches).toEqual([2]);
  });

  it("does not activate a character outside the account collection", async () => {
    const fake = makeSelectionDb(null);
    const token = await makeSession("123456789");
    const env = { DB: fake.db, SESSION_SECRET: SECRET } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/characters/active", {
        method: "PUT",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ characterInstanceId: "someone-elses-character" })
      }),
      env
    );

    expect(response.status).toBe(404);
    expect(fake.batches).toHaveLength(0);
  });

  it("does not rewrite state when the selected character is already active", async () => {
    const fake = makeSelectionDb({ id: "char-1", is_active: 1 });
    const token = await makeSession("123456789");
    const env = { DB: fake.db, SESSION_SECRET: SECRET } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/characters/active", {
        method: "PUT",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ characterInstanceId: "char-1" })
      }),
      env
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ updated: false, activeCharacterId: "char-1" });
    expect(fake.batches).toHaveLength(0);
  });
});


describe("account-owned blocking APIs", () => {
  function makeBlockDb(changes = 1) {
    const queries: string[] = [];
    const blocks = [
      { telegram_id: "987654321", first_name: "Blocked user", username: "blocked_user", created_at: "2026-12-23 12:00:00" }
    ];
    return {
      queries,
      db: {
        prepare(query: string) {
          const values: unknown[] = [];
          return {
            bind(...args: unknown[]) {
              values.push(...args);
              return this;
            },
            async first<T>() {
              if (query.includes("SELECT is_banned FROM users")) return { is_banned: 0 } as T;
              if (query.includes("SELECT id FROM users")) {
                return (values[0] === "123456789" ? { id: 7 } : { id: 8 }) as T;
              }
              return null;
            },
            async all<T>() {
              if (query.includes("FROM account_blocks")) return { results: blocks as T[] };
              return { results: [] as T[] };
            },
            async run() {
              queries.push(query);
              return { meta: { changes } };
            }
          };
        }
      }
    };
  }

  it("creates an account block for another existing user", async () => {
    const fake = makeBlockDb();
    const token = await makeSession("123456789");
    const env = { DB: fake.db, SESSION_SECRET: SECRET } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/security/block", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ telegramId: "987654321" })
      }),
      env
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ blocked: true, alreadyBlocked: false });
    expect(fake.queries[0]).toContain("INSERT OR IGNORE INTO account_blocks");
  });

  it("reports an already existing block without duplicating it", async () => {
    const fake = makeBlockDb(0);
    const token = await makeSession("123456789");
    const env = { DB: fake.db, SESSION_SECRET: SECRET } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/security/block", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ telegramId: "987654321" })
      }),
      env
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ blocked: true, alreadyBlocked: true });
  });

  it("prevents self-blocking", async () => {
    const fake = makeBlockDb();
    const token = await makeSession("123456789");
    const env = { DB: fake.db, SESSION_SECRET: SECRET } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/security/block", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ telegramId: "123456789" })
      }),
      env
    );

    expect(response.status).toBe(400);
    expect(fake.queries).toHaveLength(0);
  });

  it("lists only blocks created by the authenticated account", async () => {
    const fake = makeBlockDb();
    const token = await makeSession("123456789");
    const env = { DB: fake.db, SESSION_SECRET: SECRET } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/security/blocks", {
        headers: { authorization: "Bearer " + token }
      }),
      env
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      blocks: [{
        telegramId: "987654321",
        firstName: "Blocked user",
        username: "blocked_user",
        createdAt: "2026-12-23 12:00:00"
      }]
    });
  });

  it("removes a block created by the authenticated account", async () => {
    const fake = makeBlockDb();
    const token = await makeSession("123456789");
    const env = { DB: fake.db, SESSION_SECRET: SECRET } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/security/unblock", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ telegramId: "987654321" })
      }),
      env
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ unblocked: true });
    expect(fake.queries[0]).toContain("DELETE FROM account_blocks");
  });
});


describe("account admin endpoints", () => {
  function makeAdminDb() {
    const stats = {
      users: 12,
      banned_users: 1,
      active_pairs: 0,
      pending_pairs: 0,
      pets: 0,
      coins_in_circulation: 0,
      friendships: 0,
      account_profiles: 10,
      account_characters: 8,
      active_account_characters: 7,
      account_wallets: 4,
      account_coins_in_circulation: 850,
      account_blocks: 2,
      observed_group_memberships: 14,
      observed_groups: 3,
      total_counted_messages: 5400
    };
    const accounts = [{
      telegram_id: "987654321",
      first_name: "Mochi",
      username: "mochi_user",
      is_banned: 0,
      banned_reason: null,
      created_at: "2026-12-20 10:00:00",
      last_seen_at: "2026-12-23 10:00:00",
      primary_group_id: "-1001234567890",
      total_counted_messages: 540,
      pending_messages: 40,
      active_character: "kitten:baby",
      coin_balance: 125,
      blocked_accounts: 1
    }];
    return {
      db: {
        prepare(query: string) {
          return {
            bind(..._values: unknown[]) { return this; },
            async first<T>() {
              if (query.includes("SELECT is_banned FROM users")) return { is_banned: 0 } as T;
              if (query.includes("AS account_profiles")) return stats as T;
              return null;
            },
            async all<T>() {
              if (query.includes("FROM users u LEFT JOIN account_profiles")) return { results: accounts as T[] };
              return { results: [] as T[] };
            }
          };
        }
      }
    };
  }

  it("returns account-owned operational metrics to an allowlisted admin", async () => {
    const fake = makeAdminDb();
    const token = await makeSession("123456789");
    const env = {
      DB: fake.db,
      SESSION_SECRET: SECRET,
      ADMIN_TELEGRAM_IDS: "123456789"
    } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/admin/overview", {
        headers: { authorization: "Bearer " + token }
      }),
      env
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      stats: {
        account_profiles: 10,
        account_characters: 8,
        active_account_characters: 7,
        account_coins_in_circulation: 850,
        account_blocks: 2,
        observed_groups: 3,
        total_counted_messages: 5400
      }
    });
  });

  it("lists account-owned user state for an allowlisted admin", async () => {
    const fake = makeAdminDb();
    const token = await makeSession("123456789");
    const env = {
      DB: fake.db,
      SESSION_SECRET: SECRET,
      ADMIN_TELEGRAM_IDS: "123456789"
    } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/admin/accounts", {
        headers: { authorization: "Bearer " + token }
      }),
      env
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      accounts: [{
        telegram_id: "987654321",
        primary_group_id: "-1001234567890",
        active_character: "kitten:baby",
        coin_balance: 125
      }]
    });
  });

  it("denies admin endpoints to accounts outside the allowlist", async () => {
    const fake = makeAdminDb();
    const token = await makeSession("123456789");
    const env = {
      DB: fake.db,
      SESSION_SECRET: SECRET,
      ADMIN_TELEGRAM_IDS: "555555555"
    } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/admin/accounts", {
        headers: { authorization: "Bearer " + token }
      }),
      env
    );

    expect(response.status).toBe(403);
  });
});


describe("admin account moderation", () => {
  function makeModerationDb() {
    const batches: number[] = [];
    return {
      batches,
      db: {
        prepare(query: string) {
          return {
            bind(..._values: unknown[]) { return this; },
            async first<T>() {
              if (query.includes("SELECT is_banned FROM users")) return { is_banned: 0 } as T;
              if (query.includes("SELECT id FROM users")) return { id: 8 } as T;
              return null;
            }
          };
        },
        async batch(statements: unknown[]) {
          batches.push(statements.length);
          return [{ meta: { changes: 1 } }, { meta: { changes: 1 } }];
        }
      }
    };
  }

  it("bans an account with a reason and writes the audit batch", async () => {
    const fake = makeModerationDb();
    const token = await makeSession("123456789");
    const env = {
      DB: fake.db,
      SESSION_SECRET: SECRET,
      ADMIN_TELEGRAM_IDS: "123456789"
    } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/admin/users/ban", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ telegramId: "987654321", banned: true, reason: "Repeated spam" })
      }),
      env
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ updated: true, banned: true });
    expect(fake.batches).toEqual([2]);
  });

  it("requires a reason before banning", async () => {
    const fake = makeModerationDb();
    const token = await makeSession("123456789");
    const env = {
      DB: fake.db,
      SESSION_SECRET: SECRET,
      ADMIN_TELEGRAM_IDS: "123456789"
    } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/admin/users/ban", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ telegramId: "987654321", banned: true, reason: "  " })
      }),
      env
    );

    expect(response.status).toBe(400);
    expect(fake.batches).toHaveLength(0);
  });

  it("prevents moderation of allowlisted admin accounts", async () => {
    const fake = makeModerationDb();
    const token = await makeSession("123456789");
    const env = {
      DB: fake.db,
      SESSION_SECRET: SECRET,
      ADMIN_TELEGRAM_IDS: "123456789,987654321"
    } as unknown as Parameters<typeof worker.fetch>[1];

    const response = await worker.fetch(
      new Request("https://hesumi.test/api/admin/users/ban", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ telegramId: "987654321", banned: true, reason: "Repeated spam" })
      }),
      env
    );

    expect(response.status).toBe(400);
    expect(fake.batches).toHaveLength(0);
  });
});


describe("POST /api/characters/choose-starter", () => {
  type StarterCharacter = { id: string; user_id: number; character_id: string; stage: string; is_active: number; created_at: string };
  type Acquisition = { id: string; user_id: number; character_instance_id: string; character_id: string; source: string; source_reference: string | null; acquired_at: string };

  function makeStarterDb(options: {
    users?: Record<string, number>;
    characters?: StarterCharacter[];
    acquisitions?: Acquisition[];
    failBatch?: boolean;
  } = {}) {
    const users = options.users ?? { "123456789": 7, "987654321": 8 };
    const characters = [...(options.characters ?? [])];
    const acquisitions = [...(options.acquisitions ?? [])];
    const queries: string[] = [];
    let batchCalls = 0;
    const db = {
      prepare(query: string) {
        const statement = {
          values: [] as unknown[],
          bind(...values: unknown[]) { this.values = values; return this; },
          async first<T>() {
            queries.push(query);
            if (query.includes("SELECT is_banned FROM users")) return { is_banned: 0 } as T;
            if (query.includes("SELECT id FROM users WHERE telegram_id")) {
              const id = users[String(this.values[0])];
              return id ? { id } as T : null;
            }
            if (query.includes("FROM account_character_acquisitions")) {
              const userId = Number(this.values[0]);
              const source = query.includes("source = 'starter_selection'") ? "starter_selection" : String(this.values[1]);
              const row = acquisitions.find((item) => item.source === source && item.user_id === userId);
              return row ? {
                id: row.id,
                character_instance_id: row.character_instance_id,
                character_id: row.character_id,
                source: row.source,
                source_reference: row.source_reference,
                acquired_at: row.acquired_at
              } as T : null;
            }
            if (query.includes("FROM account_characters WHERE id = ? AND user_id = ?")) {
              const row = characters.find((item) => item.id === this.values[0] && item.user_id === this.values[1]);
              return row ? { id: row.id, character_id: row.character_id, stage: row.stage, is_active: row.is_active } as T : null;
            }
            if (query.includes("FROM account_characters WHERE user_id")) {
              const userId = Number(this.values[0]);
              const row = characters.find((item) => item.user_id === userId);
              return row ? { id: row.id, character_id: row.character_id } as T : null;
            }
            return null;
          },
          async all<T>() {
            queries.push(query);
            if (query.includes("FROM account_characters")) return { results: characters.filter((row) => row.user_id === 7) as T[] };
            if (query.includes("FROM account_character_acquisitions")) return { results: acquisitions.filter((row) => row.user_id === 7) as T[] };
            return { results: [] as T[] };
          }
        };
        return statement;
      },
      async batch(statements: Array<{ query: string; values: unknown[] }>) {
        batchCalls += 1;
        if (options.failBatch) throw new Error("D1 write unavailable");
        const characterInsert = statements[0];
        const historyInsert = statements[1];
        const [characterId, userId, characterType] = characterInsert.values as [string, number, string];
        const existingCharacter = characters.find((item) => item.user_id === userId);
        const existingStarter = acquisitions.find((item) => item.user_id === userId && item.source === "starter_selection");
        let characterChanges = 0;
        let historyChanges = 0;
        if (!existingCharacter && !existingStarter) {
          characters.push({
            id: characterId,
            user_id: userId,
            character_id: characterType,
            stage: "egg",
            is_active: 1,
            created_at: "2026-12-23 12:00:00"
          });
          characterChanges = 1;
          const [acquisitionId, historyUserId, instanceId, characterIdForHistory] = historyInsert.values as [string, number, string, string];
          acquisitions.push({
            id: acquisitionId,
            user_id: historyUserId,
            character_instance_id: instanceId,
            character_id: characterIdForHistory,
            source: "starter_selection",
            source_reference: null,
            acquired_at: "2026-12-23 12:00:00"
          });
          historyChanges = 1;
        }
        return [{ meta: { changes: characterChanges } }, { meta: { changes: historyChanges } }];
      }
    };
    return { db, characters, acquisitions, queries, get batchCalls() { return batchCalls; } };
  }

  async function requestStarter(telegramId: string, characterId: string, db: ReturnType<typeof makeStarterDb>) {
    const token = await makeSession(telegramId);
    return worker.fetch(
      new Request("https://hesumi.test/api/characters/choose-starter", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ characterId })
      }),
      { DB: db.db, SESSION_SECRET: SECRET } as unknown as Parameters<typeof worker.fetch>[1]
    );
  }

  it("grants one free active egg and writes acquisition history for the authenticated account", async () => {
    const fake = makeStarterDb();
    const response = await requestStarter("123456789", "kitten", fake);

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({
      selected: true,
      alreadySelected: false,
      character: { characterId: "kitten", stage: "egg", isActive: true },
      acquisition: { characterId: "kitten", source: "starter_selection" }
    });
    expect(fake.characters).toHaveLength(1);
    expect(fake.characters[0]).toMatchObject({ character_id: "kitten", stage: "egg", is_active: 1 });
    expect(fake.acquisitions).toHaveLength(1);
    expect(fake.batchCalls).toBe(1);
    expect(fake.queries.some((query) => query.includes("account_coin_wallets"))).toBe(false);
    expect(fake.queries.some((query) => query.includes("account_coin_ledger"))).toBe(false);
  });

  it("returns the same starter on a retry without creating another character or history row", async () => {
    const fake = makeStarterDb();
    const first = await requestStarter("123456789", "panda", fake);
    const second = await requestStarter("123456789", "panda", fake);

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    await expect(second.json()).resolves.toMatchObject({
      selected: true,
      alreadySelected: true,
      character: { characterId: "panda", stage: "egg", isActive: true }
    });
    expect(fake.characters).toHaveLength(1);
    expect(fake.acquisitions).toHaveLength(1);
    expect(fake.batchCalls).toBe(1);
  });

  it("rejects a different second choice without replacing the saved starter", async () => {
    const fake = makeStarterDb();
    await requestStarter("123456789", "kitten", fake);
    const second = await requestStarter("123456789", "dragon", fake);

    expect(second.status).toBe(409);
    expect(fake.characters).toHaveLength(1);
    expect(fake.characters[0].character_id).toBe("kitten");
    expect(fake.acquisitions).toHaveLength(1);
    expect(fake.batchCalls).toBe(1);
  });

  it("serializes concurrent requests for the same starter without duplicating ownership", async () => {
    const fake = makeStarterDb();
    const [first, second] = await Promise.all([
      requestStarter("123456789", "kitten", fake),
      requestStarter("123456789", "kitten", fake)
    ]);

    expect([first.status, second.status].sort()).toEqual([200, 201]);
    expect(fake.characters).toHaveLength(1);
    expect(fake.acquisitions).toHaveLength(1);
    expect(fake.batchCalls).toBeGreaterThanOrEqual(1);
  });

  it("allows only one winner when two different starter choices race", async () => {
    const fake = makeStarterDb();
    const [first, second] = await Promise.all([
      requestStarter("123456789", "kitten", fake),
      requestStarter("123456789", "dragon", fake)
    ]);

    expect([first.status, second.status].sort()).toEqual([201, 409]);
    expect(fake.characters).toHaveLength(1);
    expect(fake.acquisitions).toHaveLength(1);
    expect(fake.characters[0].is_active).toBe(1);
    expect(fake.characters[0].stage).toBe("egg");
  });

  it("rejects an account that already owns a character without starter history", async () => {
    const fake = makeStarterDb({
      characters: [{ id: "existing-character", user_id: 7, character_id: "rabbit", stage: "baby", is_active: 1, created_at: "2026-12-20 10:00:00" }]
    });
    const response = await requestStarter("123456789", "dog", fake);

    expect(response.status).toBe(409);
    expect(fake.characters).toHaveLength(1);
    expect(fake.acquisitions).toHaveLength(0);
    expect(fake.batchCalls).toBe(0);
  });

  it("does not allow a client to select a character outside the approved catalogue", async () => {
    const fake = makeStarterDb();
    const response = await requestStarter("123456789", "sproutling", fake);

    expect(response.status).toBe(400);
    expect(fake.characters).toHaveLength(0);
    expect(fake.batchCalls).toBe(0);
  });

  it("requires an authenticated Telegram account", async () => {
    const fake = makeStarterDb();
    const response = await worker.fetch(
      new Request("https://hesumi.test/api/characters/choose-starter", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ characterId: "kitten" })
      }),
      { DB: fake.db, SESSION_SECRET: SECRET } as unknown as Parameters<typeof worker.fetch>[1]
    );

    expect(response.status).toBe(401);
    expect(fake.batchCalls).toBe(0);
  });

  it("reports a server failure when the atomic starter grant cannot be written", async () => {
    const fake = makeStarterDb({ failBatch: true });
    const response = await requestStarter("123456789", "kitten", fake);

    expect(response.status).toBe(500);
    expect(fake.characters).toHaveLength(0);
    expect(fake.acquisitions).toHaveLength(0);
  });

  it("allows every approved character as a starter choice", async () => {
    const ids = ["kitten", "dog", "rabbit", "dragon", "slime", "panda", "ghost", "turtle"];
    const users = Object.fromEntries(ids.map((_, index) => [String(100000001 + index), index + 1]));
    const fake = makeStarterDb({ users });

    for (let index = 0; index < ids.length; index += 1) {
      const response = await requestStarter(String(100000001 + index), ids[index], fake);
      expect(response.status, ids[index]).toBe(201);
    }

    expect(fake.characters).toHaveLength(8);
    expect(fake.characters.map((item) => item.character_id)).toEqual(ids);
    expect(fake.acquisitions).toHaveLength(8);
  });
});
