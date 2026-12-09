// Applies the stored display preferences site-wide: theme + reduce-effects
// attributes on <html>, framer-motion reduced-motion, and the decorative
// background layers.
//
// Layering (2026-12-10 theme system): ONE petal/branch system + ONE theme
// effect layer, all pointer-events-none at z-[1] (above page backgrounds
// and hero art, below the navbar/menus/modals):
//  - SakuraRain renders only for petal themes (draftparty pink, Sakura
//    Pop pink, Peach Blossom peach-tinted); other themes get their own
//    effect from ThemeEffects instead of pink petals.
//  - SakuraBranch renders only for branch themes (draftparty, Matcha,
//    Sakura Pop, Peach Blossom).
//  - ThemeEffects renders the per-theme CSS/canvas effect (grain, grid,
//    snow, embers, ...). The "Sakura petals" setting is the master
//    decorative-effects switch for all three layers.
"use client";
import { useEffect } from "react";
import { MotionConfig } from "framer-motion";
import SakuraRain from "./SakuraRain";
import SakuraBranch from "./SakuraBranch";
import ThemeEffects from "./ThemeEffects";
import { usePreferences, applyPreferencesToDocument } from "@/lib/preferences";
import { getTheme } from "@/lib/themes";

export default function EffectsProvider({ children }: { children: React.ReactNode }) {
  const prefs = usePreferences();
  const theme = getTheme(prefs.theme);

  useEffect(() => {
    applyPreferencesToDocument(prefs);
  }, [prefs]);

  return (
    <MotionConfig reducedMotion={prefs.reduce ? "always" : "user"}>
      {theme.effect.petals && <SakuraRain tint={theme.effect.petals} />}
      {theme.effect.branches && <SakuraBranch />}
      <ThemeEffects />
      {children}
    </MotionConfig>
  );
}
