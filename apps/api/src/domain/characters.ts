export type CharacterId =
  | "kitten"
  | "dog"
  | "rabbit"
  | "dragon"
  | "slime"
  | "panda"
  | "ghost"
  | "turtle";

export type CharacterStage = "egg" | "baby" | "child" | "teen" | "adult";

export interface CharacterDefinition {
  readonly id: CharacterId;
  readonly name: string;
  readonly trait: string;
}

export const CHARACTERS = [
  { id: "kitten", name: "Котёнок", trait: "Любопытный" },
  { id: "dog", name: "Собачка", trait: "Преданная" },
  { id: "rabbit", name: "Зайчик", trait: "Застенчивый" },
  { id: "dragon", name: "Дракончик", trait: "Смелый" },
  { id: "slime", name: "Слайм", trait: "Игривый" },
  { id: "panda", name: "Панда", trait: "Спокойная" },
  { id: "ghost", name: "Призрак", trait: "Озорной" },
  { id: "turtle", name: "Черепашка", trait: "Мудрая" }
] as const satisfies readonly CharacterDefinition[];

export const EVOLUTION_COSTS: Readonly<Record<CharacterStage, number | null>> = {
  egg: 100,
  baby: 250,
  child: 500,
  teen: 1000,
  adult: null
};

const NEXT_STAGE: Readonly<Record<CharacterStage, CharacterStage | null>> = {
  egg: "baby",
  baby: "child",
  child: "teen",
  teen: "adult",
  adult: null
};

export function getNextStage(stage: CharacterStage): CharacterStage | null {
  return NEXT_STAGE[stage];
}

export function getEvolutionCost(stage: CharacterStage): number | null {
  return EVOLUTION_COSTS[stage];
}

export function getCharacter(id: string): CharacterDefinition | undefined {
  return CHARACTERS.find((character) => character.id === id);
}
