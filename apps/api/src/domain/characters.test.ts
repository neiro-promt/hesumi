import { describe, expect, it } from "vitest";
import {
  CHARACTERS,
  getCharacter,
  getEvolutionCost,
  getNextStage
} from "./characters";

describe("HESUMI character catalog", () => {
  it("exposes the eight approved characters with their approved traits", () => {
    expect(CHARACTERS).toEqual([
      { id: "kitten", name: "Котёнок", trait: "Любопытный" },
      { id: "dog", name: "Собачка", trait: "Преданная" },
      { id: "rabbit", name: "Зайчик", trait: "Застенчивый" },
      { id: "dragon", name: "Дракончик", trait: "Смелый" },
      { id: "slime", name: "Слайм", trait: "Игривый" },
      { id: "panda", name: "Панда", trait: "Спокойная" },
      { id: "ghost", name: "Призрак", trait: "Озорной" },
      { id: "turtle", name: "Черепашка", trait: "Мудрая" }
    ]);
  });

  it("returns a character by its stable id and leaves unknown ids unresolved", () => {
    expect(getCharacter("dragon")).toEqual({
      id: "dragon",
      name: "Дракончик",
      trait: "Смелый"
    });
    expect(getCharacter("unicorn")).toBeUndefined();
  });
});

describe("HESUMI evolution progression", () => {
  it.each([
    ["egg", "baby"],
    ["baby", "child"],
    ["child", "teen"],
    ["teen", "adult"],
    ["adult", null]
  ] as const)("moves from %s to %s", (stage, nextStage) => {
    expect(getNextStage(stage)).toBe(nextStage);
  });

  it.each([
    ["egg", 100],
    ["baby", 250],
    ["child", 500],
    ["teen", 1000],
    ["adult", null]
  ] as const)("returns the approved evolution price for %s", (stage, price) => {
    expect(getEvolutionCost(stage)).toBe(price);
  });
});
