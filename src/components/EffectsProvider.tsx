// Applies the stored display preferences site-wide: theme + reduce-effects
// attributes on <html>, framer-motion reduced-motion, and the sakura petals.
//
// ONE global sakura layer lives here, on every route including "/" —
// SakuraRain (15 soft pastel pink petals, 12–16s slow falls with sine
// wobble + 3D tumble, per Sumit's 2026-12-09 spec) + SakuraBranch
// (corner branches swaying 4s, ±1.5deg), both pointer-events-none at
// z-[1]: above page backgrounds and hero art, below the navbar (z-50),
// menus (z-60/70) and modals (z-90/100). The theme is visible the moment
// you enter the site, on every page.
//
// There is exactly one petal system: the homepage no longer has its own
// branches/petals (SakuraBackground is only the sage field now) and
// /collection no longer renders its own SakuraRain.
"use client";
import { useEffect } from "react";
import { MotionConfig } from "framer-motion";
import SakuraRain from "./SakuraRain";
import SakuraBranch from "./SakuraBranch";
import { usePreferences, applyPreferencesToDocument } from "@/lib/preferences";

export default function EffectsProvider({ children }: { children: React.ReactNode }) {
  const prefs = usePreferences();

  useEffect(() => {
    applyPreferencesToDocument(prefs);
  }, [prefs]);

  return (
    <MotionConfig reducedMotion={prefs.reduce ? "always" : "user"}>
      <SakuraRain />
      <SakuraBranch />
      {children}
    </MotionConfig>
  );
}
