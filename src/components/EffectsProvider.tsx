// Applies the stored display preferences site-wide: theme + reduce-effects
// attributes on <html>, framer-motion reduced-motion, and the sakura petals.
// The petals canvas lives here on every route except "/" (the homepage
// renders its own <SakuraRain/> — one canvas per page, never two).
"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { MotionConfig } from "framer-motion";
import SakuraRain from "./SakuraRain";
import SakuraBranch from "./SakuraBranch";
import { usePreferences, applyPreferencesToDocument } from "@/lib/preferences";

export default function EffectsProvider({ children }: { children: React.ReactNode }) {
  const prefs = usePreferences();
  const pathname = usePathname();

  useEffect(() => {
    applyPreferencesToDocument(prefs);
  }, [prefs]);

  return (
    <MotionConfig reducedMotion={prefs.reduce ? "always" : "user"}>
      {pathname !== "/" && <SakuraRain className="pointer-events-none fixed inset-0 -z-10" />}
      {/* Corner sakura branches on every route — z-[1] on the homepage
          (same layer as the rain canvas, below the hero content at z-[2]),
          -z-10 elsewhere like the rain. Leaves fall from them via SakuraRain. */}
      <SakuraBranch className={pathname === "/" ? "z-[1]" : "-z-10"} />
      {children}
    </MotionConfig>
  );
}
