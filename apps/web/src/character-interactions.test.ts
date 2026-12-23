import { describe, expect, it } from "vitest";
import { CHARACTER_GREETINGS, getCharacterGreeting } from "./character-interactions";

const ids = ["kitten", "dog", "rabbit", "dragon", "slime", "panda", "ghost", "turtle"] as const;

describe("HESUMI character greetings", () => {
  it.each(ids)("provides an individual greeting for %s", (id) => {
    expect(getCharacterGreeting(id).trim().length).toBeGreaterThan(0);
  });

  it("keeps all eight character greetings distinct", () => {
    expect(Object.keys(CHARACTER_GREETINGS)).toHaveLength(8);
    expect(new Set(Object.values(CHARACTER_GREETINGS)).size).toBe(8);
  });
});
