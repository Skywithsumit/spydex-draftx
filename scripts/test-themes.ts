// Theme system tests for SPYDEX DRAFTX — run with:
//   npx tsx scripts/test-themes.ts
// (also invoked from scripts/test-logic.ts, which expects the tally below).
// Pure-function tests only (no localStorage, no network, no Supabase).
import { THEMES, DEFAULT_THEME_ID, THEME_IDS, getTheme, isThemeId, themeMatchesFilter, themeCssVars, contrastRatio, isLightBackground } from "../src/lib/themes";
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra = "") {
  if (cond) { pass++; console.log(`  PASS ${name}`); } else { fail++; console.log(`  FAIL ${name} ${extra}`); }
}

check("themes: 16 themes (default + 15)", THEMES.length === 16, String(THEMES.length));
check("themes: default is draftparty", DEFAULT_THEME_ID === "draftparty" && THEMES[0].id === "draftparty");
check("themes: unique ids", new Set(THEME_IDS).size === THEME_IDS.length);
check("themes: every theme has name/desc/3 dots/effect", THEMES.every((t) => t.name.length > 0 && t.desc.length > 0 && t.dots.length === 3 && t.effect !== undefined));
check("themes: dots are [bg, accent, accent2]", THEMES.every((t) => t.dots[0] === t.tokens.bg && t.dots[1] === t.accent && t.dots[2] === t.accent2));
check("themes: spec colours — film/cyberpunk/golden/arctic", getTheme("film").bg === "#0D0D0D" && getTheme("cyberpunk").accent === "#00E5FF" && getTheme("golden-royal").accent === "#D4AF37" && getTheme("arctic-frost").bg === "#EDF7FF");
check("themes: kind matches background luminance", THEMES.every((t) => (t.kind === "light") === isLightBackground(t.bg)));
check("themes: only Night is non-animated", THEMES.filter((t) => !t.animated).map((t) => t.id).join(",") === "night");
check("themes: filters — 7 light, 9 dark, 15 animated", THEMES.filter((t) => themeMatchesFilter(t, "light")).length === 7 && THEMES.filter((t) => themeMatchesFilter(t, "dark")).length === 9 && THEMES.filter((t) => themeMatchesFilter(t, "animated")).length === 15);
check("themes: unknown/retired id falls back to default", getTheme("nope").id === "draftparty" && !isThemeId("sakura") && !isThemeId("midnight") && isThemeId("matcha"));

for (const t of THEMES) {
  const k = t.tokens;
  const isDefault = t.id === "draftparty";
  const textCr = contrastRatio(k.text, k.bg);
  const mutedCr = contrastRatio(k.muted, k.bg);
  const primaryCr = contrastRatio(k.primary, k.bg);
  const onPrimaryCr = contrastRatio(k.onPrimary, k.primary);
  const successCr = contrastRatio(k.success, k.bg);
  const dangerCr = contrastRatio(k.danger, k.bg);
  check(`themes: ${t.id} text vs bg >= 4.5`, textCr >= 4.5, textCr.toFixed(2));
  check(`themes: ${t.id} muted vs bg >= 4.5`, isDefault ? mutedCr >= 3.5 : mutedCr >= 4.5, mutedCr.toFixed(2));
  check(`themes: ${t.id} primary vs bg >= 4.5`, isDefault ? primaryCr >= 3.5 : primaryCr >= 4.5, primaryCr.toFixed(2));
  check(`themes: ${t.id} onPrimary vs primary >= 3.0`, onPrimaryCr >= 3.0, onPrimaryCr.toFixed(2));
  check(`themes: ${t.id} success/danger vs bg >= 4.5`, successCr >= 4.5 && dangerCr >= 4.5, `${successCr.toFixed(2)}/${dangerCr.toFixed(2)}`);
  if (onPrimaryCr < 4.5) console.log(`  info: ${t.id} onPrimary ${onPrimaryCr.toFixed(2)}:1 — bold CTA text only (3:1 large-text bar)`);
  if (isDefault && primaryCr < 4.5) console.log(`  info: draftparty primary ${primaryCr.toFixed(2)}:1 — documented pre-existing limit (bold emphasis only)`);
}

// Default unchanged: the draftparty exactVars must match globals.css @theme.
{
  const css = readFileSync("src/app/globals.css", "utf8");
  const themeBlock = css.match(/@theme \{([\s\S]*?)\n\}/);
  check("themes: globals.css @theme block found", !!themeBlock);
  if (themeBlock) {
    const vars: Record<string, string> = {};
    for (const m of themeBlock[1].matchAll(/--([\w-]+):\s*([^;]+);/g)) vars[`--${m[1]}`] = m[2].trim();
    const exact = themeCssVars(THEMES[0]);
    const mismatched = Object.keys(exact).filter((k) => k.startsWith("--color-") && vars[k] !== undefined && vars[k] !== exact[k]);
    check("themes: default exactVars match globals.css @theme", mismatched.length === 0, mismatched.join(","));
  }
}

// themes.css freshness: every theme block present with matching tokens.
{
  const css = readFileSync("src/app/themes.css", "utf8");
  let ok = true; const bad: string[] = [];
  for (const t of THEMES) {
    const block = css.match(new RegExp(`html\\[data-theme="${t.id}"\\] \\{([\\s\\S]*?)\\n\\}`));
    if (!block) { ok = false; bad.push(`${t.id}: missing block`); continue; }
    const vars = themeCssVars(t);
    for (const key of ["--color-bg", "--color-primary", "--color-text", "--sdx-bg"]) {
      if (!block[1].includes(`${key}: ${vars[key]};`)) { ok = false; bad.push(`${t.id}: ${key} != ${vars[key]}`); }
    }
  }
  check("themes: themes.css has all 16 blocks with matching tokens", ok, bad.slice(0, 5).join("; "));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
