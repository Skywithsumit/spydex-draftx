"use client";

// Fixed field behind the homepage — the base layer the FullHome hero
// shows through. That is all this component is now: the branches +
// falling petals that used to live here come from the single global
// sakura layer in EffectsProvider (SakuraRain + SakuraBranch, on every
// route), so there is never a second canvas, a second branch pair, or
// double petals. The field follows the active theme (var(--sdx-bg) —
// #3f5a44 under the default theme) and always shows, independent of
// the petals setting (petals off hides the global layer, the field stays).
export default function SakuraBackground() {
  return (
    <div
      aria-hidden="true"
      data-testid="sakura-background"
      className="pointer-events-none fixed inset-0 -z-10"
      style={{ background: "var(--sdx-bg, #3f5a44)" }}
    />
  );
}
