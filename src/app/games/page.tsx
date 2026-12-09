// /games hub — SPYDEX DRAFTX 14 Games (Phase 1 integration).
// Reference Panel 1 (home): near-black navy, glass panels, purple gradient
// buttons, gold/green accents. The 4 Phase 1 modes are real working links;
// Daily Draft is live at /daily (real link). The other 9 modes are
// clearly-marked "Coming soon" NON-buttons — never clickable into fake
// screens. NO online-players number: there is no global presence count
// (presence is room-scoped in src/lib/realtime.ts), so no number is shown.
import Link from "next/link";
import { ArrowLeft, Clock, Gamepad2, Lock, Play, Users } from "lucide-react";
import { G, GC } from "@/lib/game-ui-tokens";

type ModeCard = {
  name: string;
  desc: string;
  players: string;
  thumb: string;
  thumbAlt: string;
  href?: string;
  status: "live" | "coming";
};

const LIVE_MODES: ModeCard[] = [
  {
    name: "Role Draft",
    desc: "Draft blind cards into anime roles. Snake turns, Fair / Chaos styles, Beat the Boss.",
    players: "2–8 players",
    thumb: "/characters/goku-ui.jpg",
    thumbAlt: "Goku (Ultra Instinct) — original SPYDEX portrait",
    href: "/games/role-draft",
    status: "live",
  },
  {
    name: "Mystery Auction",
    desc: "$20, 4-character teams, $5 minimum per slot. Bid on clues — never names — and guess the secret theme for +$3.",
    players: "2–8 players",
    thumb: "/images/mystery-silhouette.jpg",
    thumbAlt: "Mystery silhouette — original SPYDEX art",
    href: "/games/mystery-auction",
    status: "live",
  },
  {
    name: "Build a Character",
    desc: "$15 to build one legend from 4 traits across 8 scenarios. Then vote for the best build.",
    players: "1–6 players",
    thumb: "/images/build-a-character-silhouette.webp",
    thumbAlt: "Build a Character silhouette — original SPYDEX art",
    href: "/games/build-a-character",
    status: "live",
  },
  {
    name: "Anime Imposter",
    desc: "One Imposter hides among you. Clues, discussion, vote — and one final guess to steal the round.",
    players: "3–10 players",
    thumb: "/images/imposter-shadow.jpg",
    thumbAlt: "Imposter shadow — original SPYDEX art",
    href: "/games/imposter",
    status: "live",
  },
];

const DAILY_DRAFT: ModeCard = {
  name: "Daily Draft",
  desc: "Today's seeded 9-card deck. Pick 5, name a Captain and Vice Captain — one attempt a day.",
  players: "Solo · daily",
  thumb: "/characters/sakura-haruno.jpg",
  thumbAlt: "Sakura Haruno — original SPYDEX portrait",
  href: "/daily",
  status: "live",
};

const COMING_SOON: ModeCard[] = [
  { name: "Perfect Anime Draft", desc: "Draft the perfect 5 — one per role, no repeats.", players: "Phase 2", thumb: "/characters/luffy-gear5.jpg", thumbAlt: "Luffy (Gear 5) — original SPYDEX portrait", status: "coming" },
  { name: "Who Am I?", desc: "Clues, one at a time — guess the character before the others.", players: "Phase 2", thumb: "/characters/kakashi.jpg", thumbAlt: "Kakashi — original SPYDEX portrait", status: "coming" },
  { name: "Closest Without Going Over", desc: "Bid a power number — closest without going over wins the round.", players: "Phase 2", thumb: "/characters/gojo.jpg", thumbAlt: "Gojo — original SPYDEX portrait", status: "coming" },
  { name: "Anime Guess Who", desc: "Yes-or-no questions to narrow the hidden character down.", players: "Phase 2", thumb: "/characters/naruto-kcm.jpg", thumbAlt: "Naruto — original SPYDEX portrait", status: "coming" },
  { name: "Forehead", desc: "A character on your forehead. Everyone sees it but you.", players: "Phase 2", thumb: "/characters/saitama.jpg", thumbAlt: "Saitama — original SPYDEX portrait", status: "coming" },
  { name: "Keep 3, The Rest Hunt You", desc: "Keep 3 allies. Every character you dropped is now hunting you.", players: "Phase 2", thumb: "/characters/zoro.jpg", thumbAlt: "Zoro — original SPYDEX portrait", status: "coming" },
  { name: "Anime Scale", desc: "Rank the characters — how close is your order to the real one?", players: "Phase 2", thumb: "/characters/guts.jpg", thumbAlt: "Guts — original SPYDEX portrait", status: "coming" },
  { name: "Guess the Age", desc: "How old is this character, really? Closest guess wins.", players: "Phase 2", thumb: "/characters/tanjiro.jpg", thumbAlt: "Tanjiro — original SPYDEX portrait", status: "coming" },
  { name: "Name Chain", desc: "Chain character names, last letter to first — don't break the chain.", players: "Phase 2", thumb: "/characters/ichigo-bankai.jpg", thumbAlt: "Ichigo (Bankai) — original SPYDEX portrait", status: "coming" },
];

function ModeTile({ mode }: { mode: ModeCard }) {
  const body = (
    <>
      <div className="relative aspect-[4/3] overflow-hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={mode.thumb} alt={mode.thumbAlt} loading="lazy" className="h-full w-full object-cover object-top transition duration-300 group-hover:scale-105" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0B0B1E] via-transparent to-transparent" />
        {mode.status === "live" ? (
          <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-[#22C55E] px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-black">
            <Play size={11} fill="currentColor" /> Play now
          </span>
        ) : (
          <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-black/70 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-[#9AA3C7] ring-1 ring-white/20">
            <Lock size={11} /> Coming soon
          </span>
        )}
      </div>
      <div className="p-4">
        <h3 className="text-base font-extrabold uppercase tracking-wide text-white">{mode.name}</h3>
        <p className="mt-1 min-h-[2.5rem] text-sm leading-snug text-[#9AA3C7]">{mode.desc}</p>
        <p className="mt-3 flex items-center gap-1.5 text-xs font-bold text-[#9AA3C7]">
          <Users size={13} style={{ color: GC.gold }} /> {mode.players}
        </p>
      </div>
    </>
  );
  if (mode.status === "live" && mode.href) {
    return (
      <Link href={mode.href} className={`${G.panel} group block overflow-hidden transition hover:border-[#A855F7] hover:shadow-[0_0_32px_rgba(168,85,247,0.35)]`} aria-label={`Play ${mode.name}`}>
        {body}
      </Link>
    );
  }
  // Coming soon: a plain div, never a link or button — no fake screen behind it.
  return (
    <div className={`${G.panel} group overflow-hidden opacity-80`} aria-label={`${mode.name} — coming soon in Phase 2`}>
      {body}
    </div>
  );
}

export default function GamesHubPage() {
  return (
    <main className={G.screen}>
      <div className="mx-auto max-w-7xl px-4 pb-16 pt-8 md:px-8">
        <Link href="/dashboard" className="inline-flex items-center gap-1.5 text-sm font-bold text-[#9AA3C7] transition hover:text-white">
          <ArrowLeft size={16} /> Back to Dashboard
        </Link>

        {/* Hero (Panel 1) */}
        <section className="mt-6 text-center">
          <p className="text-xs font-black uppercase tracking-[0.3em] text-[#A855F7]">SPYDEX DRAFTX · Anime Party Games</p>
          <h1 className={`${G.headline} mt-3 text-4xl sm:text-5xl md:text-6xl`}>The Ultimate Anime<br />Party Game</h1>
          <p className="mx-auto mt-4 max-w-xl text-base text-[#9AA3C7]">Play • Draft • Guess • Win — 14 party games, one multiverse.</p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link href="/games/role-draft" className={G.btnPrimary}>
              <Play size={18} fill="currentColor" /> Play Now
            </Link>
            <a href="#all-modes" className={G.btnGhost}>
              <Gamepad2 size={18} /> All 14 game modes
            </a>
          </div>
          <p className="mt-4 text-xs text-[#6B7396]">4 games live now · 10 more in Phase 2 · Free points-based play only — no cash, no betting.</p>
        </section>

        {/* Featured game of the day (Panel 1) */}
        <section className="mt-10" aria-label="Featured game of the day">
          <p className={G.label}>Featured game of the day</p>
          <div className={`${G.panelGold} mt-3 overflow-hidden md:flex`}>
            <div className="relative md:w-72 md:shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/images/role-draft-hidden-card.jpg" alt="Hidden Role Draft card — original SPYDEX art" className="h-48 w-full object-cover object-top md:h-full" />
              <div className="absolute inset-0 bg-gradient-to-r from-transparent to-[#151528]/40" />
            </div>
            <div className="flex flex-1 flex-col justify-center p-6">
              <h2 className={`${G.headline} text-2xl md:text-3xl`}>Role Draft</h2>
              <p className="mt-2 max-w-xl text-sm text-[#9AA3C7]">Build the strongest anime team! Draft blind character cards into Naruto, One Piece or Jujutsu Kaisen roles — snake turns, Fair or Chaos, and a Beat-the-Boss showdown.</p>
              <p className="mt-3 flex flex-wrap items-center gap-4 text-xs font-bold text-[#9AA3C7]">
                <span className="flex items-center gap-1.5"><Users size={13} style={{ color: GC.gold }} /> 2–8 players</span>
                <span className="flex items-center gap-1.5"><Clock size={13} style={{ color: GC.gold }} /> 30s turns</span>
                <span className="flex items-center gap-1.5"><Gamepad2 size={13} style={{ color: GC.gold }} /> Room code · pass-and-play</span>
              </p>
              <div className="mt-5">
                <Link href="/games/role-draft" className={G.btnPrimary}>
                  <Play size={16} fill="currentColor" /> Play Role Draft
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* All 14 modes */}
        <section id="all-modes" className="mt-12 scroll-mt-24" aria-label="All 14 game modes">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className={`${G.headline} text-2xl md:text-3xl`}>All 14 Game Modes</h2>
              <p className="mt-1 text-sm text-[#9AA3C7]">Five are playable today — the rest arrive in Phase 2.</p>
            </div>
            <span className="shrink-0 rounded-full border border-[#22C55E]/50 bg-[#22C55E]/10 px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-[#22C55E]">5 live</span>
          </div>
          <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {[...LIVE_MODES, DAILY_DRAFT].map((m) => <ModeTile key={m.name} mode={m} />)}
            {COMING_SOON.map((m) => <ModeTile key={m.name} mode={m} />)}
          </div>
        </section>

        <p className="mt-10 text-center text-xs leading-relaxed text-[#6B7396]">
          Local mode: party games run pass-and-play in this browser — players take turns on one device.
          Sign in to play live with friends once the Phase 1 game migrations run on Supabase.
        </p>
      </div>
    </main>
  );
}
