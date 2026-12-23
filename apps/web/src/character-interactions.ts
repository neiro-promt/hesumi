import type { CharacterSpriteId } from "./CharacterSprite";

export const CHARACTER_GREETINGS: Readonly<Record<CharacterSpriteId, string>> = {
  kitten: "Мяу! Что это за интересная штука? Давай исследуем вместе!",
  dog: "Ура, ты здесь! Я так рад тебя видеть!",
  rabbit: "Ой... Привет. Я немного стесняюсь, но рад знакомству.",
  dragon: "Привет, друг! Ну что, отправимся навстречу приключениям?",
  slime: "Плюх-плюх! Давай превратим этот день в игру!",
  panda: "Привет. Присядь рядом — спешить нам некуда.",
  ghost: "Бу! Хи-хи, не испугался? Я просто хотел поздороваться!",
  turtle: "Привет. Самые хорошие истории начинаются с тихого приветствия."
};

export function getCharacterGreeting(characterId: CharacterSpriteId): string {
  return CHARACTER_GREETINGS[characterId];
}
