// Applies the stored display preferences site-wide: theme + reduce-effects
// attributes on <html>, framer-motion reduced-motion, and the sakura petals.
// The petals canvas lives here on every route except "/" — the homepage
// renders its own <SakuraBackground/> (sage field + branches + petal
// canvas), so this provider renders neither SakuraRain nor SakuraBranch
// there: one petal system per page, never two.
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
  const isHome = pathname === "/";

  useEffect(() => {
    applyPreferencesToDocument(prefs);
  }, [prefs]);

  return (
    <MotionConfig reducedMotion={prefs.reduce ? "always" : "user"}>
      {!isHome && <SakuraRain className="pointer-events-none fixed inset-0 -z-10" />}
      {/* Corner sakura branches on every route except the homepage, where
          SakuraBackground draws its own pair. Leaves fall from them via
          SakuraRain. */}
      {!isHome && <SakuraBranch className="-z-10" />}
      {children}
    </MotionConfig>
  );
}
