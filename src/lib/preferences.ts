// SPYDEX display preferences — real, persisted settings (localStorage).
// Theme / petals / reduce-effects. Nothing here is decorative: every value
// is read by the app (EffectsProvider, SakuraRain, globals.css) and every
// write re-applies immediately and survives reloads.
"use client";
import { useCallback, useSyncExternalStore } from "react";

export type ThemeId = "sakura" | "midnight" | "matcha" | "eclipse";

/** Battle animation density: low = static pops, no particles/shake/
 * streaks/lightning, shorter transitions; medium = reduced particles,
 * no shake, streaks on; high = everything. */
export type AnimQuality = "low" | "medium" | "high";

export const THEMES: { id: ThemeId; name: string; desc: string; dots: string[] }[] = [
  {
    id: "sakura",
    name: "Sakura Night",
    desc: "Dark violet with a pink sakura glow — the classic SPYDEX look.",
    dots: ["#080810", "#8B5CF6", "#EC4899"],
  },
  {
    id: "matcha",
    name: "Matcha Dusk",
    desc: "Duskier green with warm gold glow — the new homepage grade.",
    dots: ["#0E241B", "#2E7D5B", "#FDE68A"],
  },
  {
    id: "midnight",
    name: "Midnight",
    desc: "Clean dark, minimal texture.",
    dots: ["#050507", "#3F3F46", "#F8FAFC"],
  },
  {
    id: "eclipse",
    name: "Sakura Eclipse — Premium Edition",
    desc: "Midnight purple, neon violet and sakura pink with royal gold — the premium dashboard grade.",
    dots: ["#080612", "#9333EA", "#F472B6"],
  },
];

const K = { theme: "sdx-theme", petals: "sdx-petals", reduce: "sdx-reduce-effects", sound: "sdx-sound", quality: "sdx-anim-quality", sfxVol: "sdx-sfx-vol", musicVol: "sdx-music-vol", music: "sdx-music" };
const EVENT = "sdx-preferences";

export interface Preferences {
  theme: ThemeId;
  petals: boolean;
  reduce: boolean;
  /**
   * True only when the user explicitly turned "Reduce effects" ON in
   * Settings (stored value). Distinct from `reduce`, which also follows
   * the OS prefers-reduced-motion default: the global sakura layer hides
   * entirely only on the explicit setting ("no petals"), while an
   * OS-level reduced-motion preference renders a still frame (branches +
   * frozen petals) so the theme stays visible without animating.
   * Lives in the snapshot (not a direct localStorage read at render)
   * so the gate is hydration-safe: SSR renders the layer, hydration
   * matches, and the post-hydration snapshot re-render hides it.
   */
  reduceExplicit: boolean;
  /** Sound effects (Web Audio synth, src/lib/sound.ts). Default ON. */
  sound: boolean;
  /** Battle animation quality. Default "high". */
  quality: AnimQuality;
  /** Effects (cue) volume 0–100. Default 100. */
  sfxVol: number;
  /** Battle music volume 0–100. Default 60. */
  musicVol: number;
  /** Battle music on/off. Default OFF. */
  music: boolean;
}

function readTheme(): ThemeId {
  try {
    const v = localStorage.getItem(K.theme);
    if (v === "sakura" || v === "midnight" || v === "matcha" || v === "eclipse") return v;
  } catch { /* storage unavailable */ }
  return "sakura";
}

function readPetals(): boolean {
  try {
    const v = localStorage.getItem(K.petals);
    if (v !== null) return v === "true";
  } catch { /* storage unavailable */ }
  return true;
}

/** Default follows the device: if the OS asks for reduced motion, start reduced. */
function readReduce(): boolean {
  try {
    const v = localStorage.getItem(K.reduce);
    if (v !== null) return v === "true";
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch { /* storage unavailable */ }
  return false;
}

/** Stored "Reduce effects" only — no OS fallback (see Preferences.reduceExplicit). */
function readReduceExplicit(): boolean {
  try {
    if (typeof window === "undefined") return false;
    return localStorage.getItem(K.reduce) === "true";
  } catch { /* storage unavailable */ }
  return false;
}

/** Sound effects default ON; only an explicit "false" silences them. */
function readSound(): boolean {
  try {
    const v = localStorage.getItem(K.sound);
    if (v !== null) return v === "true";
  } catch { /* storage unavailable */ }
  return true;
}

function readQuality(): AnimQuality {
  try {
    const v = localStorage.getItem(K.quality);
    if (v === "low" || v === "medium" || v === "high") return v;
  } catch { /* storage unavailable */ }
  return "high";
}

function readVol(key: string, fallback: number): number {
  try {
    const v = localStorage.getItem(key);
    if (v === null) return fallback;
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : fallback;
  } catch { /* storage unavailable */ }
  return fallback;
}

function readMusic(): boolean {
  try {
    const v = localStorage.getItem(K.music);
    if (v !== null) return v === "true";
  } catch { /* storage unavailable */ }
  return false;
}

export function readPreferences(): Preferences {
  if (typeof window === "undefined") return { theme: "sakura", petals: true, reduce: false, reduceExplicit: false, sound: true, quality: "high", sfxVol: 100, musicVol: 60, music: false };
  return { theme: readTheme(), petals: readPetals(), reduce: readReduce(), reduceExplicit: readReduceExplicit(), sound: readSound(), quality: readQuality(), sfxVol: readVol(K.sfxVol, 100), musicVol: readVol(K.musicVol, 60), music: readMusic() };
}

/** Apply the current preferences to <html> so CSS (globals.css) can react:
 * data-theme drives the colour grade, data-reduce-effects collapses motion. */
export function applyPreferencesToDocument(p: Preferences = readPreferences()) {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-theme", p.theme);
  if (p.reduce) document.documentElement.setAttribute("data-reduce-effects", "true");
  else document.documentElement.removeAttribute("data-reduce-effects");
}

function emit() {
  if (typeof window === "undefined") return;
  applyPreferencesToDocument();
  window.dispatchEvent(new Event(EVENT));
}

export function setTheme(theme: ThemeId) {
  try { localStorage.setItem(K.theme, theme); } catch { /* storage unavailable */ }
  emit();
}

export function setPetals(on: boolean) {
  try { localStorage.setItem(K.petals, String(on)); } catch { /* storage unavailable */ }
  emit();
}

export function setReduceEffects(on: boolean) {
  try { localStorage.setItem(K.reduce, String(on)); } catch { /* storage unavailable */ }
  emit();
}

export function setSound(on: boolean) {
  try { localStorage.setItem(K.sound, String(on)); } catch { /* storage unavailable */ }
  emit();
}

export function setAnimQuality(q: AnimQuality) {
  try { localStorage.setItem(K.quality, q); } catch { /* storage unavailable */ }
  emit();
}

export function setSfxVolume(v: number) {
  try { localStorage.setItem(K.sfxVol, String(Math.max(0, Math.min(100, Math.round(v))))); } catch { /* storage unavailable */ }
  emit();
}

export function setMusicVolume(v: number) {
  try { localStorage.setItem(K.musicVol, String(Math.max(0, Math.min(100, Math.round(v))))); } catch { /* storage unavailable */ }
  emit();
}

export function setMusic(on: boolean) {
  try { localStorage.setItem(K.music, String(on)); } catch { /* storage unavailable */ }
  emit();
}

const snapshotCache = new Map<string, Preferences>();
export function usePreferences(): Preferences {
  const subscribe = useCallback((onChange: () => void) => {
    const handler = () => { snapshotCache.delete("prefs"); onChange(); };
    window.addEventListener(EVENT, handler);
    window.addEventListener("storage", handler);
    return () => { window.removeEventListener(EVENT, handler); window.removeEventListener("storage", handler); };
  }, []);
  const getSnapshot = useCallback((): Preferences => {
    if (!snapshotCache.has("prefs")) snapshotCache.set("prefs", readPreferences());
    return snapshotCache.get("prefs") as Preferences;
  }, []);
  const getServerSnapshot = useCallback((): Preferences => ({ theme: "sakura", petals: true, reduce: false, reduceExplicit: false, sound: true, quality: "high", sfxVol: 100, musicVol: 60, music: false }), []);
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
