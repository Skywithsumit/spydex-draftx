import type { Metadata } from "next";
import { Big_Shoulders } from "next/font/google";
import "@fontsource-variable/mona-sans";
import "./globals.css";
// Battle Lobby UI (src/app/room/[code]): the supplied vanilla theme,
// scoped under `.sdx-lobby` — plain CSS may only be imported here.
import "./room/[code]/spydex-lobby.css";
// Dashboard UI (src/app/dashboard): the supplied vanilla theme,
// scoped under `.sdx-dash` — plain CSS may only be imported here.
import "./dashboard/dashboard-supplied.css";
// Battle Room Lobby footer (src/app/room/[code]): the supplied vanilla
// theme, scoped under `.sdx-footer` — plain CSS may only be imported here.
import "./room/[code]/spydex-footer.css";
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

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${bigShoulders.variable} h-full antialiased`}>
      <head>
        {/* Apply the stored reduce-effects preference before first paint
            (no motion flash). The old selectable theme is retired — the
            site has one theme now, so no theme is applied here. */}
        <script dangerouslySetInnerHTML={{ __html: `(function(){try{var r=localStorage.getItem('sdx-reduce-effects');if(r==='true'||(r===null&&window.matchMedia('(prefers-reduced-motion: reduce)').matches))document.documentElement.setAttribute('data-reduce-effects','true');}catch(e){}})();` }} />
      </head>
      <body className="min-h-full flex flex-col text-text">
        <EffectsProvider>
          <AppChrome>{children}</AppChrome>
        </EffectsProvider>
      </body>
    </html>
  );
}
