import type { Metadata } from "next";
import { Sora, Inter, Rajdhani, Cinzel } from "next/font/google";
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
import AppChrome from "@/components/AppChrome";
import EffectsProvider from "@/components/EffectsProvider";

// Premium AAA gaming type system: Sora for headings, Inter for body text,
// Rajdhani for ratings, countdowns and numerical values.
const sora = Sora({ variable: "--font-sora", subsets: ["latin"], weight: ["600", "700", "800"] });
const inter = Inter({ variable: "--font-inter", subsets: ["latin"], weight: ["400", "500", "600", "700"] });
const rajdhani = Rajdhani({ variable: "--font-rajdhani", subsets: ["latin"], weight: ["500", "600", "700"] });
const cinzel = Cinzel({ variable: "--font-cinzel", subsets: ["latin"], weight: ["600", "700", "800"] });

export const metadata: Metadata = {
  title: "SPYDEX DRAFTX — Draft Your Legends. Dominate the Multiverse.",
  description: "Create rooms, draft legendary anime characters, build your ultimate team and compete in simulated anime battles. Free points-based play — no cash, no betting.",
  openGraph: { title: "SPYDEX DRAFTX", description: "Draft Your Legends. Dominate the Multiverse.", type: "website" },
  icons: { icon: "/favicon.svg" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${sora.variable} ${inter.variable} ${rajdhani.variable} ${cinzel.variable} h-full antialiased`}>
      <head>
        {/* Apply the stored theme before first paint (no flash of the
            default grade). EffectsProvider re-applies on every change. */}
        <script dangerouslySetInnerHTML={{ __html: `(function(){try{var t=localStorage.getItem('sdx-theme');if(t)document.documentElement.setAttribute('data-theme',t);var r=localStorage.getItem('sdx-reduce-effects');if(r==='true'||(r===null&&window.matchMedia('(prefers-reduced-motion: reduce)').matches))document.documentElement.setAttribute('data-reduce-effects','true');}catch(e){}})();` }} />
      </head>
      <body className="min-h-full flex flex-col text-text">
        <EffectsProvider>
          <AppChrome>{children}</AppChrome>
        </EffectsProvider>
      </body>
    </html>
  );
}
