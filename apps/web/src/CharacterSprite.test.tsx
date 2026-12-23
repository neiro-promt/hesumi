import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CharacterSprite } from "./CharacterSprite";

const characterIds = ["kitten", "dog", "rabbit", "dragon", "slime", "panda", "ghost", "turtle"] as const;

describe("HESUMI character sprites", () => {
  it.each(characterIds)("renders a distinct accessible %s sprite", (characterId) => {
    const markup = renderToStaticMarkup(
      <CharacterSprite characterId={characterId} stage="egg" />
    );

    expect(markup).toContain(`data-character="${characterId}"`);
    expect(markup).toContain('role="img"');
    expect(markup).toContain("<svg");
  });

  it("renders a different visual stage for an adult character", () => {
    const egg = renderToStaticMarkup(<CharacterSprite characterId="dragon" stage="egg" />);
    const adult = renderToStaticMarkup(<CharacterSprite characterId="dragon" stage="adult" />);

    expect(egg).toContain('data-stage="egg"');
    expect(adult).toContain('data-stage="adult"');
    expect(egg).not.toEqual(adult);
  });
});
