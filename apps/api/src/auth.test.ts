import { describe, expect, it } from "vitest";
import { verifyTelegramInitData } from "./index";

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

  it("rejects a payload signed with a different bot token", async () => {
    const now = 1_800_000_000;
    const initData = await makeInitData("test-token", now - 10);
    await expect(verifyTelegramInitData(initData, "another-token", now)).rejects.toThrow("Invalid signature");
  });
});
