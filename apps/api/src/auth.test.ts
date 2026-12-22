import { describe, expect, it } from "vitest";
import { verifySession, verifyTelegramInitData } from "./index";

async function sign(value: string, keyBytes: Uint8Array): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey("raw", new Uint8Array(keyBytes).buffer, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
}

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function makeInitData(botToken: string, authDate: number): Promise<string> {
  const params = new URLSearchParams({
    auth_date: String(authDate),
    query_id: "AAExample",
    user: JSON.stringify({ id: 123456789, first_name: "Mochi", username: "mochi_user" })
  });
  const entries: [string, string][] = [];
  params.forEach((value, key) => entries.push([key, value]));
  const checkString = entries.sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${key}=${value}`).join("\n");
  const secret = await sign(botToken, new TextEncoder().encode("WebAppData"));
  params.set("hash", toHex(await sign(checkString, new Uint8Array(secret))));
  return params.toString();
}

describe("Telegram initData verification", () => {
  it("accepts a correctly signed, fresh Telegram payload", async () => {
    const now = 1_800_000_000;
    const initData = await makeInitData("test-token", now - 10);
    await expect(verifyTelegramInitData(initData, "test-token", now)).resolves.toMatchObject({
      telegramId: "123456789",
      firstName: "Mochi",
      username: "mochi_user",
      authDate: now - 10
    });
  });

  it("rejects a missing signature", async () => {
    await expect(verifyTelegramInitData("auth_date=1&user=%7B%7D", "test-token", 10)).rejects.toThrow();
  });

  it("rejects stale auth_date", async () => {
    await expect(verifyTelegramInitData("auth_date=1&hash=00&user=%7B%22id%22%3A1%7D", "test-token", 1000)).rejects.toThrow("Expired initData");
  });

  it("rejects duplicate initData fields", async () => {
    const now = 1_800_000_000;
    const initData = await makeInitData("test-token", now - 10);
    await expect(verifyTelegramInitData(initData + "&auth_date=" + (now - 10), "test-token", now)).rejects.toThrow("Duplicate initData field");
  });

  it("rejects a payload signed with a different bot token", async () => {
    const now = 1_800_000_000;
    const initData = await makeInitData("test-token", now - 10);
    await expect(verifyTelegramInitData(initData, "another-token", now)).rejects.toThrow("Invalid signature");
  });
});

describe("signed API sessions", () => {
  async function makeToken(payload: { sub: string; exp: number }, secret: string): Promise<string> {
    const encoded = btoa(JSON.stringify(payload)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(encoded));
    const hex = [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    return encoded + "." + hex;
  }

  it("accepts a valid session and returns its Telegram subject", async () => {
    const token = await makeToken({ sub: "123456789", exp: 2_000_000_000 }, "session-secret");
    await expect(verifySession(token, "session-secret", 1_900_000_000)).resolves.toEqual({
      telegramId: "123456789",
      expiresAt: 2_000_000_000
    });
  });

  it("rejects expired sessions", async () => {
    const token = await makeToken({ sub: "123456789", exp: 100 }, "session-secret");
    await expect(verifySession(token, "session-secret", 101)).rejects.toThrow("Expired session");
  });

  it("rejects tampered sessions", async () => {
    const token = await makeToken({ sub: "123456789", exp: 2_000_000_000 }, "session-secret");
    await expect(verifySession(token + "0", "session-secret", 1_900_000_000)).rejects.toThrow();
  });
});
