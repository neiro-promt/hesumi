import { describe, expect, it } from "vitest";
import { verifyTelegramInitData } from "./index";

describe("Telegram initData verification", () => {
  it("rejects a missing signature", async () => {
    await expect(verifyTelegramInitData("auth_date=1&user=%7B%7D", "test-token", 10)).rejects.toThrow();
  });
  it("rejects stale auth_date", async () => {
    await expect(verifyTelegramInitData("auth_date=1&hash=00&user=%7B%22id%22%3A1%7D", "test-token", 1000)).rejects.toThrow("Expired initData");
  });
});
