import { getEvolutionCost, getNextStage, type CharacterStage } from "./characters";

export type EvolutionResult =
  | {
      ok: true;
      from: CharacterStage;
      to: CharacterStage;
      cost: number;
      remainingCoins: number;
    }
  | {
      ok: false;
      reason: "adult_stage" | "insufficient_coins" | "invalid_balance";
      requiredCoins?: number;
      availableCoins?: number;
    };

/**
 * Computes an evolution transaction without mutating state.
 * Persistence layers must re-check ownership and balance atomically before committing.
 */
export function evaluateEvolution(stage: CharacterStage, balance: number): EvolutionResult {
  if (!Number.isSafeInteger(balance) || balance < 0) {
    return { ok: false, reason: "invalid_balance" };
  }

  const nextStage = getNextStage(stage);
  const cost = getEvolutionCost(stage);
  if (!nextStage || cost === null) {
    return { ok: false, reason: "adult_stage" };
  }

  if (balance < cost) {
    return {
      ok: false,
      reason: "insufficient_coins",
      requiredCoins: cost,
      availableCoins: balance
    };
  }

  return {
    ok: true,
    from: stage,
    to: nextStage,
    cost,
    remainingCoins: balance - cost
  };
}
