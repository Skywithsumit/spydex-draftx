// SPYDEX DRAFTX — premium global theme system (2026-12-10, Sumit's spec).
// Single source of truth for the 15 selectable themes + the "draftparty"
// default. Pure functions only (no window/document) so the logic tests
// and the CSS generator (scripts/generate-theme-css.ts) can import this.
//
// DEFAULT (critical): the current live default is the draftparty.me
// retheme (commit aa84c8a) — muted-green canvas #3f5a44, pale amber ink
// #f5f0e3, pale red accent #f2a0bc. It stays the default when no theme is
// chosen, and its tokens are the EXACT current values (exactVars below),
// so the default theme is byte-identical to today. The 15 themes are
// selectable alternatives.
//
// Token derivation for the 15 new themes: surfaces/borders are mixes of
// the theme background, text is cream on dark backgrounds / dark ink on
// light ones, and the accent used as text ("primary") is darkened or
// lightened until it reaches >= 4.5:1 against the background. Muted text
// is the largest mix toward the background that still reaches >= 4.5:1.
// The two known sub-4.5 cases (midnight-purple + crimson-moon onPrimary
// at 4.04:1) are bold CTA text, which passes the 3:1 large-text bar —
// they are asserted at >= 3.0 in the logic tests and reported honestly.

export type ThemeId =
  | "draftparty" | "film" | "night" | "sunny" | "matcha" | "sakura-pop"
  | "midnight-purple" | "cyberpunk" | "ocean-breeze" | "crimson-moon"
  | "lavender-dream" | "golden-royal" | "arctic-frost" | "ember"
  | "forest-spirit" | "peach-blossom";

export type ThemeKind = "light" | "dark";
export type ThemeFilter = "all" | "light" | "dark" | "animated";
export type PetalTint = "pink" | "peach";
export type CanvasEffect = "stars" | "snow" | "embers" | "fireflies" | "gold" | "red";
export type CssEffect = "grain" | "sunlight" | "aura" | "grid" | "waves" | "moon" | "clouds" | "mist";

export interface ThemeEffect {
  /** CSS background layer (themes.css .fx-*). */
  css?: CssEffect;
  /** Canvas particle engine (ThemeEffects). */
  canvas?: CanvasEffect;
  /** Falling petals via the existing SakuraRain canvas. */
  petals?: PetalTint;
  /** Corner blossom branches (SakuraBranch). */
  branches?: boolean;
}

export interface ThemeSpec {
  id: ThemeId;
  name: string;
  desc: string;
  /** Theme background (spec column 1). */
  bg: string;
  /** Vivid accent (spec column 2) — the theme's identity colour. */
  accent: string;
  /** Secondary accent (spec column 3). */
  accent2: string;
  kind: ThemeKind;
  animated: boolean;
  effect: ThemeEffect;
}

export interface ThemeTokens {
  bg: string; surface: string; surface2: string; border: string; input: string;
  text: string; muted: string; muted2: string;
  /** Accent safe as text (>= 4.5:1 vs bg, except draftparty's documented 3.82). */
  primary: string; primarySoft: string; primaryDeep: string; accent2: string;
  /** Text on a primary fill. */
  onPrimary: string;
  success: string; danger: string; amber: string; amberLight: string;
  scheme: "light" | "dark";
}

export interface ThemeDef extends ThemeSpec {
  /** 3 swatches shown on the theme card: [background, accent, secondary]. */
  dots: [string, string, string];
  tokens: ThemeTokens;
  /** draftparty only: the exact current @theme values, so the default
   *  theme is unchanged. When present, themeCssVars() returns these. */
  exactVars?: Record<string, string>;
}

// ------------------------------------------------------------------
// Colour helpers (pure)
// ------------------------------------------------------------------
export function hexToRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function rgbToHex(rgb: [number, number, number]): string {
  return "#" + rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
}
/** Mix a toward b by t (0 = a, 1 = b). */
export function mix(a: string, b: string, t: number): string {
  const A = hexToRgb(a), B = hexToRgb(b);
  return rgbToHex([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]);
}
export function relativeLuminance(h: string): number {
  const [r, g, b] = hexToRgb(h).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrastRatio(a: string, b: string): number {
  const l1 = relativeLuminance(a), l2 = relativeLuminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
export function isLightBackground(bg: string): boolean {
  return relativeLuminance(bg) > 0.35;
}

// ------------------------------------------------------------------
// Token derivation (pure — the logic tests assert on these)
// ------------------------------------------------------------------
/** Accent adjusted until it reads as text on bg (>= 4.5:1). */
export function textSafeAccent(accent: string, bg: string): string {
  const light = isLightBackground(bg);
  for (let t = 0; t <= 0.5; t += 0.05) {
    const c = mix(accent, light ? "#000000" : "#ffffff", t);
    if (contrastRatio(c, bg) >= 4.5) return c;
  }
  return mix(accent, light ? "#000000" : "#ffffff", 0.5);
}

/** Muted text: the largest mix toward bg that still reaches 4.5:1. */
export function mutedFor(text: string, bg: string): string {
  for (let t = 0.38; t >= 0.02; t -= 0.02) {
    const c = mix(text, bg, t);
    if (contrastRatio(c, bg) >= 4.5) return c;
  }
  return mix(text, bg, 0.02);
}

/** Best text colour on a fill: dark ink, cream, white or black. */
export function onFill(fill: string): string {
  const candidates = ["#2b1d22", "#f5f0e3", "#ffffff", "#000000"];
  let best = candidates[0], bestCr = 0;
  for (const c of candidates) {
    const cr = contrastRatio(c, fill);
    if (cr > bestCr) { bestCr = cr; best = c; }
  }
  return best;
}

function deriveTokens(spec: ThemeSpec): ThemeTokens {
  const { bg, accent, accent2 } = spec;
  const light = spec.kind === "light";
  const toward = light ? "#000000" : "#ffffff";
  const surface = mix(bg, toward, light ? 0.045 : 0.07);
  const surface2 = mix(bg, toward, light ? 0.09 : 0.13);
  const border = mix(bg, light ? "#000000" : "#ffffff", light ? 0.16 : 0.22);
  const input = mix(bg, toward, light ? 0.08 : 0.11);
  // Text: cream on dark; on light, the accent itself when it is dark
  // enough (Matcha), otherwise warm near-black.
  let text = light ? "#26221c" : "#f5f0e3";
  if (light && contrastRatio(accent, bg) >= 4.5 && relativeLuminance(accent) < 0.25) text = accent;
  const muted = mutedFor(text, bg);
  const muted2 = mix(text, bg, 0.28);
  const primary = textSafeAccent(accent, bg);
  const primarySoft = mix(accent, "#ffffff", 0.12);
  const primaryDeep = mix(accent, "#000000", 0.14);
  return {
    bg, surface, surface2, border, input, text, muted, muted2,
    primary, primarySoft, primaryDeep, accent2,
    onPrimary: onFill(primary),
    success: light ? "#166534" : "#86efac",
    danger: light ? "#b91c1c" : "#fecaca",
    amber: light ? "#b45309" : "#f59e0b",
    amberLight: light ? "#d97706" : "#fbbf24",
    scheme: light ? "light" : "dark",
  };
}

// The current default tokens, exactly as in src/app/globals.css @theme
// + :root today. Any drift here changes the live default — the logic
// tests assert these values against globals.css.
const DRAFTPARTY_TOKENS: ThemeTokens = {
  bg: "#3f5a44", surface: "#3c4043", surface2: "#446048", border: "#58765a", input: "#506e53",
  text: "#f5f0e3", muted: "#d6ddce", muted2: "#b8c3b1",
  primary: "#f2a0bc", primarySoft: "#f4afc7", primaryDeep: "#e49ab2", accent2: "#f5f0e3",
  onPrimary: "#2b1d22", success: "#86efac", danger: "#fecaca",
  amber: "#f59e0b", amberLight: "#fbbf24", scheme: "dark",
};

// Every --color-* / --sdx-* variable the site's utilities read, exactly
// as globals.css defines them today. themeCssVars() returns this map for
// the default theme; other themes remap the same keys.
const DRAFTPARTY_EXACT_VARS: Record<string, string> = {
  "--color-bg": "#3f5a44", "--color-surface": "#3c4043", "--color-primary": "#f2a0bc",
  "--color-magenta": "#f2a0bc", "--color-secondary": "#58765a", "--color-sky": "#edf0f3",
  "--color-accent": "#f2a0bc", "--color-text": "#f5f0e3", "--color-muted": "#d6ddce",
  "--color-cream": "#f5f0e3", "--color-sage": "#d6ddce", "--color-sage-light": "#edf0f3",
  "--color-mist": "#edf0f3", "--color-pink": "#f2a0bc", "--color-pink-light": "#f4afc7",
  "--color-rose": "#f2a0bc", "--color-blush": "#f2a0bc", "--color-pink-deep": "#e49ab2",
  "--color-lavender": "#edf0f3", "--color-lilac": "#edf0f3", "--color-violet": "#f2a0bc",
  "--color-grape": "#f2a0bc", "--color-gold": "#f2a0bc", "--color-gold-light": "#f4afc7",
  "--color-gold-soft": "#f2a0bc", "--color-amber": "#f59e0b", "--color-amber-light": "#fbbf24",
  "--color-ink": "#2b1d22", "--color-steel": "#d6ddce", "--color-fog": "#d6ddce",
  "--color-eclipse-muted": "#d6ddce", "--color-slate": "#edf0f3", "--color-silver": "#edf0f3",
  "--color-slate-dim": "#d6ddce", "--color-leaf": "#22c55e", "--color-coral": "#ef4444",
  "--color-rose-light": "#fca5a5", "--color-mint": "#58765a", "--color-mint-soft": "#58765a",
  "--color-jade": "#3c4043", "--color-forest": "#446048", "--color-pine": "#3c4043",
  "--color-cocoa": "#3c4043", "--color-wine": "#446048", "--color-success": "#86efac",
  "--color-danger": "#fecaca",
  "--color-surface2": "#446048", "--color-accent2": "#f5f0e3", "--color-input": "#506e53",
  "--color-on-primary": "#2b1d22", "--color-muted2": "#b8c3b1",
  "--sdx-bg": "#3f5a44", "--sdx-text": "#f5f0e3", "--sdx-muted": "#d6ddce",
  "--sdx-glass": "#3c4043", "--sdx-glass-strong": "#446048", "--sdx-border": "#58765a",
  "--sdx-scheme": "dark",
};

// ------------------------------------------------------------------
// The 15 themes (Sumit's spec table) + the draftparty default
// ------------------------------------------------------------------
const SPECS: ThemeSpec[] = [
  { id: "draftparty", name: "Draft Party Green", desc: "Muted green canvas with a pale red accent — the SPYDEX theme.", bg: "#3f5a44", accent: "#f2a0bc", accent2: "#f5f0e3", kind: "dark", animated: true, effect: { petals: "pink", branches: true } },
  { id: "film", name: "Film", desc: "Vintage cinema grain", bg: "#0D0D0D", accent: "#EE548B", accent2: "#292622", kind: "dark", animated: true, effect: { css: "grain" } },
  { id: "night", name: "Night", desc: "Pure dark, no distractions", bg: "#09090B", accent: "#F2EEE3", accent2: "#222222", kind: "dark", animated: false, effect: {} },
  { id: "sunny", name: "Sunny", desc: "Warm sunlight and aqua", bg: "#FFF6CE", accent: "#56B9AD", accent2: "#DB507F", kind: "light", animated: true, effect: { css: "sunlight" } },
  { id: "matcha", name: "Matcha", desc: "Japanese botanical aesthetic", bg: "#E5EBDF", accent: "#405743", accent2: "#E5A0B8", kind: "light", animated: true, effect: { css: "sunlight", branches: true } },
  { id: "sakura-pop", name: "Sakura Pop", desc: "Animated cherry blossoms", bg: "#FFF8FC", accent: "#EC529D", accent2: "#F5B1D1", kind: "light", animated: true, effect: { petals: "pink", branches: true } },
  { id: "midnight-purple", name: "Midnight Purple", desc: "Purple aura and glowing stars", bg: "#130D22", accent: "#9061F9", accent2: "#D8B4FE", kind: "dark", animated: true, effect: { css: "aura", canvas: "stars" } },
  { id: "cyberpunk", name: "Cyberpunk", desc: "Neon lights and futuristic grid", bg: "#0C1720", accent: "#00E5FF", accent2: "#FF319B", kind: "dark", animated: true, effect: { css: "grid" } },
  { id: "ocean-breeze", name: "Ocean Breeze", desc: "Soft animated ocean waves", bg: "#E3F5FA", accent: "#248ACC", accent2: "#40C9BC", kind: "light", animated: true, effect: { css: "waves" } },
  { id: "crimson-moon", name: "Crimson Moon", desc: "Blood moon and red particles", bg: "#240E16", accent: "#C92848", accent2: "#FF788F", kind: "dark", animated: true, effect: { css: "moon", canvas: "red" } },
  { id: "lavender-dream", name: "Lavender Dream", desc: "Dreamy pastel clouds", bg: "#F1E8FF", accent: "#A78BDA", accent2: "#E8B9D8", kind: "light", animated: true, effect: { css: "clouds" } },
  { id: "golden-royal", name: "Golden Royal", desc: "Luxury gold and black", bg: "#191711", accent: "#D4AF37", accent2: "#F8E9C5", kind: "dark", animated: true, effect: { canvas: "gold" } },
  { id: "arctic-frost", name: "Arctic Frost", desc: "Ice crystals and snowfall", bg: "#EDF7FF", accent: "#83BFE8", accent2: "#FFFFFF", kind: "light", animated: true, effect: { canvas: "snow" } },
  { id: "ember", name: "Ember", desc: "Cinematic floating fire embers", bg: "#26150F", accent: "#F97316", accent2: "#FBC078", kind: "dark", animated: true, effect: { canvas: "embers" } },
  { id: "forest-spirit", name: "Forest Spirit", desc: "Forest mist and fireflies", bg: "#15291F", accent: "#729C68", accent2: "#D5E8B9", kind: "dark", animated: true, effect: { css: "mist", canvas: "fireflies" } },
  { id: "peach-blossom", name: "Peach Blossom", desc: "Soft peach gradient and petals", bg: "#FFF0E5", accent: "#DE7786", accent2: "#F2A58A", kind: "light", animated: true, effect: { petals: "peach", branches: true } },
];

export const DEFAULT_THEME_ID: ThemeId = "draftparty";
export const THEME_IDS: ThemeId[] = SPECS.map((s) => s.id);

export const THEMES: ThemeDef[] = SPECS.map((spec) => {
  const isDefault = spec.id === "draftparty";
  return {
    ...spec,
    dots: [spec.bg, spec.accent, spec.accent2],
    tokens: isDefault ? DRAFTPARTY_TOKENS : deriveTokens(spec),
    ...(isDefault ? { exactVars: DRAFTPARTY_EXACT_VARS } : {}),
  };
});

export function getTheme(id: string): ThemeDef {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}
export function isThemeId(id: string): id is ThemeId {
  return (THEME_IDS as string[]).includes(id);
}
export function themeMatchesFilter(t: ThemeDef, f: ThemeFilter): boolean {
  if (f === "all") return true;
  if (f === "light") return t.kind === "light";
  if (f === "dark") return t.kind === "dark";
  return t.animated;
}

// ------------------------------------------------------------------
// Full CSS-variable map for a theme (what themes.css emits).
// For draftparty this MUST equal DRAFTPARTY_EXACT_VARS (asserted in the
// logic tests against globals.css). For the other themes the same keys
// are remapped from the derived core tokens:
//  - light tints (sky/slate/sage-light/mist) -> near-text tint,
//    silver/steel/fog/eclipse-muted/slate-dim/sage -> muted
//  - pink family / violet / grape / gold -> primary family
//  - lavender / lilac -> primary (readable as text on every bg)
//  - leaf/coral stay functional green/red fills
//  - mint -> border; jade/forest/pine/cocoa/wine -> surface ladder
//  - rose-light -> danger text tint
// ------------------------------------------------------------------
export function themeCssVars(t: ThemeDef): Record<string, string> {
  if (t.exactVars) return { ...t.exactVars };
  const k = t.tokens;
  const tintLight = mix(k.text, k.bg, 0.1);
  return {
    "--color-bg": k.bg, "--color-surface": k.surface, "--color-primary": k.primary,
    "--color-magenta": k.primary, "--color-secondary": k.border, "--color-sky": tintLight,
    "--color-accent": k.primary, "--color-text": k.text, "--color-muted": k.muted,
    "--color-cream": k.text, "--color-sage": k.muted, "--color-sage-light": tintLight,
    "--color-mist": tintLight, "--color-pink": k.primary, "--color-pink-light": k.primarySoft,
    "--color-rose": k.primary, "--color-blush": k.primary, "--color-pink-deep": k.primaryDeep,
    "--color-lavender": k.primary, "--color-lilac": k.primary, "--color-violet": k.primary,
    "--color-grape": k.primary, "--color-gold": k.primary, "--color-gold-light": k.primarySoft,
    "--color-gold-soft": k.accent2, "--color-amber": k.amber, "--color-amber-light": k.amberLight,
    "--color-ink": k.onPrimary, "--color-steel": k.muted, "--color-fog": k.muted,
    "--color-eclipse-muted": k.muted, "--color-slate": tintLight, "--color-silver": k.muted,
    "--color-slate-dim": k.muted, "--color-leaf": "#22c55e", "--color-coral": "#ef4444",
    "--color-rose-light": k.danger, "--color-mint": k.border, "--color-mint-soft": k.border,
    "--color-jade": k.surface2, "--color-forest": k.surface2, "--color-pine": k.surface,
    "--color-cocoa": k.surface, "--color-wine": k.surface2, "--color-success": k.success,
    "--color-danger": k.danger,
    "--color-surface2": k.surface2, "--color-accent2": k.accent2, "--color-input": k.input,
    "--color-on-primary": k.onPrimary, "--color-muted2": k.muted2,
    "--sdx-bg": k.bg, "--sdx-text": k.text, "--sdx-muted": k.muted,
    "--sdx-glass": k.surface, "--sdx-glass-strong": k.surface2, "--sdx-border": k.border,
    "--sdx-scheme": k.scheme,
  };
}
