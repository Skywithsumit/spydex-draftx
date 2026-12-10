import type { Metadata, Viewport } from "next";
import { Big_Shoulders } from "next/font/google";
import "@fontsource-variable/mona-sans";
import "./globals.css";
import "./themes.css";
// Premium theme system (2026-12-10): per-theme token overrides
// (src/app/themes.css, generated from src/lib/themes.ts) — plain CSS
// may only be imported here. Loaded after globals.css so the
// [data-theme] overrides win over the :root defaults.
// Battle Room Lobby (src/app/room/[code]): the supplied pink/green
// BattleLobby theme, scoped under `.sdx-lobby-pg` — plain CSS may only
// be imported here.
import "./room/[code]/spydex-lobby-pg.css";
// Anime Auction redesign (src/app/room/[code]): the live-lot 3-column
// layout + the battle victory panel, scoped under `.sdx-auction` /
// `.sdx-victory` (src/app/room/[code]/spydex-auction.css) — plain CSS may
// only be imported here.
import "./room/[code]/spydex-auction.css";
// Dashboard UI (src/app/dashboard): the supplied vanilla theme,
// scoped under `.sdx-dash` — plain CSS may only be imported here.
import "./dashboard/dashboard-supplied.css";
// Homepage hero room cards (Play Online / Join a Room): the supplied
// BattleCards theme, scoped under `.spydex-room-*` — plain CSS may only
// be imported here.
import "../components/battle-cards.css";
import AppChrome from "@/components/AppChrome";
import EffectsProvider from "@/components/EffectsProvider";

// draftparty.me type system (docs/draftparty-me-design-analysis.md,
// applied 2026-12-09): Big Shoulders Display for display type (variable
// font — no weights needed), Mona Sans Variable for body (Fontsource,
// self-hosted — no runtime CDN). The old Sora/Inter/Rajdhani/Cinzel
// system is retired with the purple theme.
const bigShoulders = Big_Shoulders({ variable: "--font-big-shoulders", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "SPYDEX DRAFTX — Draft Your Legends. Dominate the Multiverse.",
  description: "Create rooms, draft legendary anime characters, build your ultimate team and compete in simulated anime battles. Free points-based play — no cash, no betting.",
  openGraph: { title: "SPYDEX DRAFTX", description: "Draft Your Legends. Dominate the Multiverse.", type: "website" },
  icons: { icon: "/favicon.svg" },
};

// Defect 7 (live-test 2026-12-10): the auction page switched to a narrow
// (~500px) layout mid-bidding-war. The viewport meta was NOT the cause —
// Next.js already defaults to width=device-width, initial-scale=1 — but
// pinning it here as an explicit export (the supported `viewport` API)
// locks the intended viewport so no future change can silently drop it.
// Pinch zoom stays enabled (no maximumScale / userScalable=false): the
// actual zoom fix is `touch-action: manipulation` on buttons (globals.css).
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${bigShoulders.variable} h-full antialiased`}>
      <head>
        {/* Apply the stored theme + reduce-effects preference before
            first paint (no theme flash, no motion flash). The theme id
            is validated against the 16 known ids; anything unknown
            (including the retired sakura/midnight/eclipse ids) falls
            back to the draftparty default. */}
        <script dangerouslySetInnerHTML={{ __html: `(function(){try{var t=localStorage.getItem('sdx-theme');var ok=['draftparty','film','night','sunny','matcha','sakura-pop','midnight-purple','cyberpunk','ocean-breeze','crimson-moon','lavender-dream','golden-royal','arctic-frost','ember','forest-spirit','peach-blossom'];document.documentElement.setAttribute('data-theme',ok.indexOf(t)>=0?t:'draftparty');var r=localStorage.getItem('sdx-reduce-effects');if(r==='true'||(r===null&&window.matchMedia('(prefers-reduced-motion: reduce)').matches))document.documentElement.setAttribute('data-reduce-effects','true');}catch(e){}})();` }} />
      </head>
      <body className="min-h-full flex flex-col text-text">
        <EffectsProvider>
          <AppChrome>{children}</AppChrome>
        </EffectsProvider>
      </body>
    </html>
  );
}
