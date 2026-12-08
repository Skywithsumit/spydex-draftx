// SPYDEX display preferences — real, persisted settings (localStorage).
// Theme / petals / reduce-effects. Nothing here is decorative: every value
// is read by the app (EffectsProvider, SakuraRain, globals.css) and every
// write re-applies immediately and survives reloads.
"use client";
import { useCallback, useSyncExternalStore } from "react";

export type ThemeId = "sakura" | "midnight" | "matcha";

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
];

const K = { theme: "sdx-theme", petals: "sdx-petals", reduce: "sdx-reduce-effects", sound: "sdx-sound" };
const EVENT = "sdx-preferences";

export interface Preferences {
  theme: ThemeId;
  petals: boolean;
  reduce: boolean;
  /** Sound effects (Web Audio synth, src/lib/sound.ts). Default ON. */
  sound: boolean;
}

function readTheme(): ThemeId {
  try {
    const v = localStorage.getItem(K.theme);
    if (v === "sakura" || v === "midnight" || v === "matcha") return v;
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

/** Sound effects default ON; only an explicit "false" silences them. */
function readSound(): boolean {
  try {
    const v = localStorage.getItem(K.sound);
    if (v !== null) return v === "true";
  } catch { /* storage unavailable */ }
  return true;
}

export function readPreferences(): Preferences {
  if (typeof window === "undefined") return { theme: "sakura", petals: true, reduce: false, sound: true };
  return { theme: readTheme(), petals: readPetals(), reduce: readReduce(), sound: readSound() };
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
  const getServerSnapshot = useCallback((): Preferences => ({ theme: "sakura", petals: true, reduce: false, sound: true }), []);
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
