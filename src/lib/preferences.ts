// SPYDEX display preferences — real, persisted settings (localStorage).
// Theme / petals / reduce-effects. Nothing here is decorative: every value
// is read by the app (EffectsProvider, SakuraRain, globals.css) and every
// write re-applies immediately and survives reloads.
//
// THEME (2026-12-10, Sumit's premium theme system): 16 themes — the
// "draftparty" default (2026-12-09 retheme tokens, unchanged) + 15
// selectable themes defined in src/lib/themes.ts. The old single-theme
// retirement is undone: readTheme() now honours the stored value when it
// is a valid theme id. Old stored ids that no longer exist
// (sakura/midnight/eclipse) fall back to the default.
"use client";
import { useCallback, useSyncExternalStore } from "react";
import { THEMES, DEFAULT_THEME_ID, isThemeId, type ThemeId } from "./themes";

export type { ThemeId };
export { THEMES };

/** Battle animation density: low = static pops, no particles/shake/
 * streaks/lightning, shorter transitions; medium = reduced particles,
 * no shake, streaks on; high = everything. */
export type AnimQuality = "low" | "medium" | "high";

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
  // Stored value honoured when it is a valid theme id. Old retired ids
  // (sakura/midnight/eclipse) and anything unknown fall back to the
  // default — the stored "matcha" maps to the new Matcha theme (same
  // name and concept as the old one).
  try {
    const v = localStorage.getItem(K.theme);
    if (v !== null && isThemeId(v)) return v;
  } catch { /* storage unavailable */ }
  return DEFAULT_THEME_ID;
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
  if (typeof window === "undefined") return { theme: "draftparty", petals: true, reduce: false, reduceExplicit: false, sound: true, quality: "high", sfxVol: 100, musicVol: 60, music: false };
  return { theme: readTheme(), petals: readPetals(), reduce: readReduce(), reduceExplicit: readReduceExplicit(), sound: readSound(), quality: readQuality(), sfxVol: readVol(K.sfxVol, 100), musicVol: readVol(K.musicVol, 60), music: readMusic() };
}

/** Apply the current preferences to <html> so CSS (globals.css +
 *  themes.css) can react: data-theme selects the token set,
 *  data-reduce-effects collapses motion. Always sets data-theme (even
 *  for the default) so the pre-paint script in layout.tsx and the
 *  React-applied attribute agree. */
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

export function setTheme(id: ThemeId) {
  if (!isThemeId(id)) return;
  try { localStorage.setItem(K.theme, id); } catch { /* storage unavailable */ }
  emit();
}

export function resetTheme() {
  setTheme(DEFAULT_THEME_ID);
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
/* The server snapshot must be referentially stable (same reason as the
   store.ts serverSnapshotCache): an inline object literal is a fresh
   reference on every call, and React warns + can treat the shifting
   snapshot as a hydration mismatch in the production build. */
const serverSnapshot: Preferences = { theme: "draftparty", petals: true, reduce: false, reduceExplicit: false, sound: true, quality: "high", sfxVol: 100, musicVol: 60, music: false };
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
  const getServerSnapshot = useCallback((): Preferences => serverSnapshot, []);
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
