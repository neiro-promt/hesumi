import { describe, expect, it } from "vitest";
import { evaluateEvolution } from "./evolution";

describe("account-owned character evolution decisions", () => {
  it.each([
    ["egg", "baby", 100],
    ["baby", "child", 250],
    ["child", "teen", 500],
    ["teen", "adult", 1000]
  ] as const)("deducts the approved price for %s → %s", (stage, nextStage, cost) => {
    expect(evaluateEvolution(stage, cost + 37)).toEqual({
      ok: true,
      from: stage,
      to: nextStage,
      cost,
      remainingCoins: 37
    });
  });

  it("allows evolution when the balance exactly matches the price", () => {
    expect(evaluateEvolution("egg", 100)).toEqual({
      ok: true,
      from: "egg",
      to: "baby",
      cost: 100,
      remainingCoins: 0
    });
  });

  it("does not allow evolution when the balance is insufficient", () => {
    expect(evaluateEvolution("teen", 999)).toEqual({
      ok: false,
      reason: "insufficient_coins",
      requiredCoins: 1000,
      availableCoins: 999
    });
  });

  it("does not evolve an adult character", () => {
    expect(evaluateEvolution("adult", 10000)).toEqual({
      ok: false,
      reason: "adult_stage"
    });
  });

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("rejects an invalid balance: %s", (balance) => {
    expect(evaluateEvolution("egg", balance)).toEqual({
      ok: false,
      reason: "invalid_balance"
    });
  });
});
