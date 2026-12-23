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
          return null;
        },
        async all<T>() {
          if (query.includes("FROM account_characters")) return { results: characters as T[] };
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
      groups: [],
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
