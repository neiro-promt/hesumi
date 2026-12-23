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

function makeDb() {
  const account = {
    id: 7,
    telegram_id: "123456789",
    first_name: "Mochi",
    username: "mochi_user",
    created_at: "2026-12-23 10:00:00",
    primary_group_id: "-1001234567890",
    total_counted_messages: 540,
    pending_messages: 40
  };
  const characters = [
    { id: "char-1", character_id: "kitten", stage: "baby", is_active: 1, created_at: "2026-12-22 10:00:00" },
    { id: "char-2", character_id: "dragon", stage: "egg", is_active: 0, created_at: "2026-12-23 10:00:00" }
  ];
  const groups = [
    { chat_id: "-1001234567890", chat_title: "HESUMI group", chat_type: "supergroup", last_seen_at: "2026-12-23 11:00:00", is_primary: 1 }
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
          if (query.includes("SELECT id FROM users")) return { id: 7 } as T;
          return null;
        },
        async run() {
          return { meta: { changes: 1 } };
        },
        async all<T>() {
          if (query.includes("FROM account_characters")) return { results: characters as T[] };
          if (query.includes("FROM telegram_group_memberships")) return { results: groups as T[] };
          if (query.includes("FROM account_blocks")) return { results: blocks as T[] };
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
        pendingMessages: 40
      },
      groups: [
        {
          chatId: "-1001234567890",
          title: "HESUMI group",
          type: "supergroup",
          lastSeenAt: "2026-12-23 11:00:00",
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
      wallet: { balance: 125 }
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

  function makeWebhookDb(firstInsertChanges = 1) {
    const calls: Array<{ query: string; values: unknown[] }> = [];
    return {
      calls,
      db: {
        prepare(query: string) {
          const statement = {
            query,
            values: [] as unknown[],
            bind(...values: unknown[]) {
              this.values = values;
              return this;
            }
          };
          return statement;
        },
        async batch(statements: unknown[]) {
          calls.push(...(statements as typeof calls));
          return [
            { meta: { changes: firstInsertChanges } },
            { meta: { changes: 1 } },
            { meta: { changes: 1 } },
            { meta: { changes: 1 } }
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
    await expect(response.json()).resolves.toEqual({ ok: true, duplicate: false, registered: true });
    expect(fake.calls).toHaveLength(4);
    expect(fake.calls[0].query).toContain("telegram_processed_updates");
    expect(fake.calls[3].query).toContain("telegram_group_memberships");
    expect(JSON.stringify(fake.calls)).not.toContain("this message body must not be persisted");
  });

  it("reports duplicate update IDs without counting message content", async () => {
    const fake = makeWebhookDb(0);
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
    await expect(response.json()).resolves.toEqual({ ok: true, duplicate: true, registered: true });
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


describe("scheduled Telegram webhook maintenance", () => {
  it("removes deduplication records older than two days", async () => {
    const queries: string[] = [];
    const env = {
      DB: {
        prepare(query: string) {
          queries.push(query);
          return {
            async run() {
              return { meta: { changes: 3 } };
            }
          };
        }
      }
    } as unknown as Parameters<typeof worker.fetch>[1];

    await worker.scheduled({} as ScheduledController, env);

    expect(queries).toHaveLength(1);
    expect(queries[0]).toContain("DELETE FROM telegram_processed_updates");
    expect(queries[0]).toContain("datetime('now', '-2 days')");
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
