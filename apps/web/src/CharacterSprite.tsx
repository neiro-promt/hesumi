export type CharacterSpriteId = "kitten" | "dog" | "rabbit" | "dragon" | "slime" | "panda" | "ghost" | "turtle";
export type CharacterSpriteStage = "egg" | "baby" | "child" | "teen" | "adult";

type Palette = { body: string; shade: string; accent: string; outline: string; eye: string };

const palettes: Record<CharacterSpriteId, Palette> = {
  kitten: { body: "#F2CBAA", shade: "#D99C79", accent: "#8DBACB", outline: "#765B4D", eye: "#51443F" },
  dog: { body: "#E8C08F", shade: "#C88F62", accent: "#A9C6D8", outline: "#765B4D", eye: "#51443F" },
  rabbit: { body: "#F5DCE7", shade: "#D9A7BD", accent: "#B7D6C0", outline: "#765B4D", eye: "#51443F" },
  dragon: { body: "#B9D9BD", shade: "#7FAF8B", accent: "#E8B18A", outline: "#66594F", eye: "#51443F" },
  slime: { body: "#CDE8BF", shade: "#91C18A", accent: "#F0CB83", outline: "#6C8A62", eye: "#4D6350" },
  panda: { body: "#F2EBDD", shade: "#77716C", accent: "#B7C9D8", outline: "#665E59", eye: "#51443F" },
  ghost: { body: "#E9E4F6", shade: "#A99BC7", accent: "#E8B8C8", outline: "#776D91", eye: "#554D69" },
  turtle: { body: "#C6DDAE", shade: "#7D9D68", accent: "#D8B88D", outline: "#657A55", eye: "#4C5942" }
};

const names: Record<CharacterSpriteId, string> = {
  kitten: "Котёнок",
  dog: "Собачка",
  rabbit: "Зайчик",
  dragon: "Дракончик",
  slime: "Слайм",
  panda: "Панда",
  ghost: "Призрак",
  turtle: "Черепашка"
};

const stages: Record<CharacterSpriteStage, string> = {
  egg: "Яйцо",
  baby: "Малыш",
  child: "Ребёнок",
  teen: "Подросток",
  adult: "Взрослый"
};

function renderEgg(id: CharacterSpriteId, p: Palette) {
  const shell = <path d="M32 8 C20 8 14 24 15 37 C16 49 23 56 32 56 C41 56 48 49 49 37 C50 24 44 8 32 8Z" fill={p.body} stroke={p.outline} strokeWidth="2.5" />;
  switch (id) {
    case "kitten":
      return <g>{shell}<path d="M19 18 L14 7 L27 14 M45 18 L50 7 L37 14" fill={p.shade} stroke={p.outline} strokeWidth="2.5" strokeLinejoin="round"/><path d="M17 43 Q8 39 12 31 Q15 27 19 31" fill="none" stroke={p.shade} strokeWidth="4"/><path d="M25 29 L28 31 M36 31 L39 29" stroke={p.outline} strokeWidth="2.5"/><path d="M27 39 Q32 43 37 39" fill="none" stroke={p.shade} strokeWidth="2"/></g>;
    case "dog":
      return <g>{shell}<path d="M19 22 Q7 15 12 34 Q14 42 21 38 M45 22 Q57 15 52 34 Q50 42 43 38" fill={p.shade} stroke={p.outline} strokeWidth="2.5"/><path d="M24 29 Q32 25 40 29 L38 43 Q32 48 26 43Z" fill="#FFF4E7" stroke={p.outline} strokeWidth="1.8"/><circle cx="27" cy="33" r="2" fill={p.eye}/><circle cx="37" cy="33" r="2" fill={p.eye}/><path d="M30 39 Q32 42 34 39" fill="none" stroke={p.outline} strokeWidth="2"/></g>;
    case "rabbit":
      return <g>{shell}<path d="M24 17 Q18 -1 19 2 Q27 0 29 18Z M35 18 Q37 -1 44 2 Q47 5 40 20Z" fill={p.body} stroke={p.outline} strokeWidth="2.5"/><path d="M24 12 L25 16 M39 12 L39 16" stroke={p.shade} strokeWidth="2"/><circle cx="27" cy="32" r="2" fill={p.eye}/><circle cx="37" cy="32" r="2" fill={p.eye}/><path d="M30 39 Q32 42 34 39" fill="none" stroke={p.shade} strokeWidth="2"/></g>;
    case "dragon":
      return <g><path d="M18 23 L7 14 L12 31 M46 23 L57 14 L52 31" fill={p.accent} stroke={p.outline} strokeWidth="2.5" strokeLinejoin="round"/>{shell}<path d="M23 15 L20 5 L30 13 M41 15 L44 5 L34 13" fill={p.shade} stroke={p.outline} strokeWidth="2.5" strokeLinejoin="round"/><path d="M26 31 L29 34 M38 34 L41 31" stroke={p.outline} strokeWidth="2.5"/><path d="M28 42 Q32 46 36 42" fill="none" stroke={p.shade} strokeWidth="2"/></g>;
    case "slime":
      return <g><path d="M12 43 Q8 30 18 23 Q19 10 32 12 Q44 8 47 23 Q57 30 52 43 Q49 55 32 55 Q15 55 12 43Z" fill={p.body} stroke={p.outline} strokeWidth="2.5"/><path d="M20 25 Q25 18 30 20" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round"/><circle cx="25" cy="35" r="2.4" fill={p.eye}/><circle cx="39" cy="35" r="2.4" fill={p.eye}/><path d="M28 43 Q32 47 36 43" fill="none" stroke={p.shade} strokeWidth="2.5"/></g>;
    case "panda":
      return <g><circle cx="21" cy="17" r="8" fill={p.shade} stroke={p.outline} strokeWidth="2"/><circle cx="43" cy="17" r="8" fill={p.shade} stroke={p.outline} strokeWidth="2"/>{shell}<ellipse cx="25" cy="33" rx="5" ry="7" transform="rotate(25 25 33)" fill={p.shade}/><ellipse cx="39" cy="33" rx="5" ry="7" transform="rotate(-25 39 33)" fill={p.shade}/><circle cx="27" cy="33" r="1.8" fill="#FFFFFF"/><circle cx="37" cy="33" r="1.8" fill="#FFFFFF"/><path d="M29 42 Q32 45 35 42" fill="none" stroke={p.outline} strokeWidth="2"/></g>;
    case "ghost":
      return <g><path d="M15 54 L15 28 Q15 9 32 8 Q49 9 49 28 L49 54 L41 49 L33 55 L25 49Z" fill={p.body} stroke={p.outline} strokeWidth="2.5" strokeLinejoin="round"/><circle cx="26" cy="31" r="2.5" fill={p.eye}/><circle cx="38" cy="31" r="2.5" fill={p.eye}/><path d="M28 40 Q32 44 36 40" fill="none" stroke={p.shade} strokeWidth="2.5"/><path d="M20 18 Q24 13 28 15" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round"/></g>;
    case "turtle":
      return <g><path d="M15 26 Q8 24 10 34 L16 39 M49 26 Q56 24 54 34 L48 39 M19 46 Q13 51 18 55 L25 52 M45 46 Q51 51 46 55 L39 52" fill={p.shade} stroke={p.outline} strokeWidth="2.5"/><ellipse cx="32" cy="34" rx="18" ry="21" fill={p.accent} stroke={p.outline} strokeWidth="2.5"/><path d="M32 14 L32 54 M15 34 L49 34 M20 21 L44 47 M44 21 L20 47" stroke={p.shade} strokeWidth="1.8"/><circle cx="32" cy="9" r="8" fill={p.body} stroke={p.outline} strokeWidth="2.5"/><circle cx="29" cy="8" r="1.5" fill={p.eye}/><circle cx="35" cy="8" r="1.5" fill={p.eye}/></g>;
  }
}

function renderPet(id: CharacterSpriteId, p: Palette) {
  switch (id) {
    case "kitten":
      return <g><path d="M42 43 Q57 43 53 31 Q50 26 46 32" fill="none" stroke={p.shade} strokeWidth="5" strokeLinecap="square"/><ellipse cx="32" cy="45" rx="16" ry="13" fill={p.body} stroke={p.outline} strokeWidth="2.5"/><path d="M17 26 L14 9 L28 17 M47 26 L50 9 L36 17" fill={p.body} stroke={p.outline} strokeWidth="2.5" strokeLinejoin="round"/><circle cx="32" cy="29" r="17" fill={p.body} stroke={p.outline} strokeWidth="2.5"/><path d="M21 19 L26 22 M43 19 L38 22" stroke={p.shade} strokeWidth="2"/><circle cx="26" cy="29" r="2" fill={p.eye}/><circle cx="38" cy="29" r="2" fill={p.eye}/><path d="M30 35 L34 35 M32 35 Q28 40 25 37 M32 35 Q36 40 39 37" fill="none" stroke={p.outline} strokeWidth="1.8"/></g>;
    case "dog":
      return <g><ellipse cx="32" cy="45" rx="17" ry="13" fill={p.body} stroke={p.outline} strokeWidth="2.5"/><path d="M18 18 Q5 8 9 32 Q12 43 23 36 M46 18 Q59 8 55 32 Q52 43 41 36" fill={p.shade} stroke={p.outline} strokeWidth="2.5"/><circle cx="32" cy="29" r="17" fill={p.body} stroke={p.outline} strokeWidth="2.5"/><ellipse cx="32" cy="36" rx="9" ry="7" fill="#FFF4E7" stroke={p.outline} strokeWidth="1.5"/><circle cx="26" cy="28" r="2" fill={p.eye}/><circle cx="38" cy="28" r="2" fill={p.eye}/><ellipse cx="32" cy="34" rx="2.5" ry="2" fill={p.outline}/><path d="M30 40 Q32 43 34 40" fill="none" stroke={p.outline} strokeWidth="1.8"/></g>;
    case "rabbit":
      return <g><ellipse cx="32" cy="46" rx="16" ry="13" fill={p.body} stroke={p.outline} strokeWidth="2.5"/><path d="M22 20 Q12 -7 18 5 Q28 4 29 22Z M36 22 Q36 -4 45 4 Q49 11 40 23Z" fill={p.body} stroke={p.outline} strokeWidth="2.5"/><path d="M21 13 L24 19 M40 15 L40 20" stroke={p.shade} strokeWidth="2.5"/><circle cx="32" cy="31" r="16" fill={p.body} stroke={p.outline} strokeWidth="2.5"/><circle cx="26" cy="31" r="2" fill={p.eye}/><circle cx="38" cy="31" r="2" fill={p.eye}/><ellipse cx="32" cy="37" rx="2" ry="1.5" fill={p.shade}/><path d="M29 40 Q32 43 35 40" fill="none" stroke={p.outline} strokeWidth="1.8"/></g>;
    case "dragon":
      return <g><path d="M20 31 L5 16 L9 39 L21 43 M44 31 L59 16 L55 39 L43 43" fill={p.accent} stroke={p.outline} strokeWidth="2.5" strokeLinejoin="round"/><path d="M44 47 Q60 54 54 42 L49 38" fill="none" stroke={p.shade} strokeWidth="4"/><ellipse cx="32" cy="45" rx="14" ry="12" fill={p.body} stroke={p.outline} strokeWidth="2.5"/><path d="M21 20 L17 7 L29 15 M43 20 L47 7 L35 15" fill={p.shade} stroke={p.outline} strokeWidth="2.5" strokeLinejoin="round"/><circle cx="32" cy="29" r="16" fill={p.body} stroke={p.outline} strokeWidth="2.5"/><circle cx="26" cy="29" r="2" fill={p.eye}/><circle cx="38" cy="29" r="2" fill={p.eye}/><path d="M27 37 Q32 41 37 37" fill="none" stroke={p.outline} strokeWidth="2"/><path d="M29 44 L32 50 L35 44" fill={p.accent} stroke={p.outline} strokeWidth="1.5"/></g>;
    case "slime":
      return <g><path d="M10 45 Q7 29 18 22 Q20 9 32 13 Q45 8 47 23 Q58 30 54 45 Q51 57 32 57 Q13 57 10 45Z" fill={p.body} stroke={p.outline} strokeWidth="2.5"/><path d="M18 26 Q23 19 29 21" fill="none" stroke="#FFFFFF" strokeWidth="3.5" strokeLinecap="round"/><circle cx="25" cy="36" r="2.5" fill={p.eye}/><circle cx="39" cy="36" r="2.5" fill={p.eye}/><path d="M27 44 Q32 50 37 44" fill="none" stroke={p.shade} strokeWidth="2.5"/></g>;
    case "panda":
      return <g><ellipse cx="32" cy="47" rx="16" ry="13" fill={p.body} stroke={p.outline} strokeWidth="2.5"/><circle cx="20" cy="17" r="9" fill={p.shade} stroke={p.outline} strokeWidth="2.5"/><circle cx="44" cy="17" r="9" fill={p.shade} stroke={p.outline} strokeWidth="2.5"/><circle cx="32" cy="30" r="18" fill={p.body} stroke={p.outline} strokeWidth="2.5"/><ellipse cx="25" cy="29" rx="5" ry="7" transform="rotate(25 25 29)" fill={p.shade}/><ellipse cx="39" cy="29" rx="5" ry="7" transform="rotate(-25 39 29)" fill={p.shade}/><circle cx="26" cy="29" r="1.7" fill="#FFFFFF"/><circle cx="38" cy="29" r="1.7" fill="#FFFFFF"/><ellipse cx="32" cy="38" rx="6" ry="4" fill="#FFFFFF"/><path d="M30 38 Q32 41 34 38" fill="none" stroke={p.outline} strokeWidth="1.5"/></g>;
    case "ghost":
      return <g><path d="M14 54 L14 29 Q14 8 32 8 Q50 8 50 29 L50 54 L42 48 L34 55 L25 48Z" fill={p.body} stroke={p.outline} strokeWidth="2.5" strokeLinejoin="round"/><path d="M20 17 Q24 12 28 15" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round"/><circle cx="26" cy="31" r="2.5" fill={p.eye}/><circle cx="38" cy="31" r="2.5" fill={p.eye}/><path d="M28 40 Q32 45 36 40" fill="none" stroke={p.shade} strokeWidth="2.5"/></g>;
    case "turtle":
      return <g><path d="M16 40 Q7 38 9 48 Q13 54 21 49 M48 40 Q57 38 55 48 Q51 54 43 49 M22 48 Q15 56 22 58 L29 53 M42 48 Q49 56 42 58 L35 53" fill={p.shade} stroke={p.outline} strokeWidth="2.5"/><ellipse cx="32" cy="42" rx="18" ry="16" fill={p.accent} stroke={p.outline} strokeWidth="2.5"/><path d="M32 26 L32 58 M15 42 L49 42 M20 31 L44 53 M44 31 L20 53" stroke={p.shade} strokeWidth="1.8"/><path d="M32 29 Q42 13 50 23 Q55 33 44 39 L38 42" fill={p.body} stroke={p.outline} strokeWidth="2.5"/><circle cx="45" cy="29" r="2" fill={p.eye}/><path d="M49 35 Q52 37 54 34" fill="none" stroke={p.outline} strokeWidth="1.5"/></g>;
  }
}

export function CharacterSprite({
  characterId,
  stage,
  className
}: {
  characterId: CharacterSpriteId;
  stage: CharacterSpriteStage;
  className?: string;
}) {
  const p = palettes[characterId];
  const transform = stage === "baby" ? "translate(6 7) scale(.82)"
    : stage === "child" ? "translate(3 3) scale(.92)"
    : stage === "teen" ? "translate(1 1) scale(.98)"
    : "translate(0 0) scale(1)";
  return (
    <svg
      viewBox="0 0 64 64"
      width="100%"
      height="100%"
      className={className}
      role="img"
      aria-label={`${names[characterId]} — ${stages[stage]}`}
      data-character={characterId}
      data-stage={stage}
      shapeRendering="crispEdges"
      xmlns="http://www.w3.org/2000/svg"
    >
      <ellipse cx="32" cy="58" rx="17" ry="3" fill="#6F594B" opacity=".12" />
      {stage === "egg"
        ? renderEgg(characterId, p)
        : <g transform={transform}>
            {renderPet(characterId, p)}
            {stage === "teen" || stage === "adult" ? <path d="M21 12 L27 5 L32 12 L37 5 L43 12" fill="none" stroke={p.accent} strokeWidth="3" strokeLinejoin="round" /> : null}
            {stage === "adult" ? <path d="M26 8 L29 2 L32 8 L35 2 L38 8" fill="#E8C77F" stroke={p.outline} strokeWidth="1.5" strokeLinejoin="round" /> : null}
          </g>}
    </svg>
  );
}
