"use client";
import { useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion, type Variants } from "framer-motion";
import {
  Swords, Zap, Users, Coins, Gavel, CalendarDays, Bot, Layers, Trophy,
  Star, Globe, BookOpen, Settings, Wifi, Smartphone, UserRound, ArrowRight,
  type LucideIcon,
} from "lucide-react";
import { playAsGuest, useAuth } from "@/lib/auth";
import SignInModal from "@/components/SignInModal";

// Clean button grid for the homepage: every game mode and feature gets its
// OWN tile — icon + label + one-line description — instead of hiding them
// in a menu (the previous clean look hid everything and the homepage felt
// empty; this grid keeps everything visible). Clicking a tile enters that
// page. The 5 room modes have no direct route, so they link to /create and
// say so honestly — the mode is picked in the list there.
type Tile = {
  id: string;
  label: string;
  desc: string;
  href: string;
  icon: LucideIcon;
  accent: string; // icon-chip colour
  primary?: boolean;
  roomMode?: boolean; // picked in the mode list on /create
};

// Icon chips share the ink colour; the PLAY tile's icon is Pale Red
// (the single chromatic accent, used scarce — no per-tile rainbow).
const TILES: Tile[] = [
  { id: "play-online", label: "Play Online", desc: "Make a room. Friends join with a code.", href: "/create", icon: Wifi, accent: "#f2a0bc", primary: true },
  { id: "anime-power-draft", label: "Anime Power Draft", desc: "Snake draft — pick it in the mode list.", href: "/create", icon: Swords, accent: "#f5f0e3", roomMode: true },
  { id: "1v1", label: "1v1 Character Battle", desc: "One legend each — pick it in the mode list.", href: "/create", icon: Zap, accent: "#f5f0e3", roomMode: true },
  { id: "team-vs-team", label: "Team vs Team", desc: "Full squads clash — pick it in the mode list.", href: "/create", icon: Users, accent: "#f5f0e3", roomMode: true },
  { id: "20-challenge", label: "$20 Draft Challenge", desc: "$20 budget, 5 picks — pick it in the mode list.", href: "/create", icon: Coins, accent: "#f5f0e3", roomMode: true },
  { id: "auction", label: "Character Auction", desc: "Bid for legends — pick it in the mode list.", href: "/create", icon: Gavel, accent: "#f5f0e3", roomMode: true },
  { id: "daily", label: "Daily Draft", desc: "Same 9 cards for everyone. One try a day.", href: "/daily", icon: CalendarDays, accent: "#f5f0e3" },
  { id: "solo-role", label: "Solo Role Draft", desc: "Draft a 6-role team solo. Beat the boss.", href: "/solo-role-draft", icon: Bot, accent: "#f5f0e3" },
  { id: "collection", label: "Collection", desc: "Every legend you have unlocked, in one place.", href: "/collection", icon: Layers, accent: "#f5f0e3" },
  { id: "leaderboard", label: "Leaderboard", desc: "Top drafters, XP and win records.", href: "/leaderboard", icon: Trophy, accent: "#f5f0e3" },
  { id: "characters", label: "Characters", desc: "Browse all 83 legends and their ratings.", href: "/characters", icon: Star, accent: "#f5f0e3" },
  { id: "universes", label: "Universes", desc: "Draft from 22 anime universes.", href: "/anime", icon: Globe, accent: "#f5f0e3" },
  { id: "how-to-play", label: "How to Play", desc: "Rules, ratings and the battle simulator.", href: "/how-to-play", icon: BookOpen, accent: "#f5f0e3" },
  { id: "settings", label: "Settings", desc: "Petals, sounds and your profile.", href: "/settings", icon: Settings, accent: "#f5f0e3" },
  { id: "join-room", label: "Join a Room", desc: "Got a party code? Jump straight in.", href: "/join", icon: Smartphone, accent: "#f5f0e3" },
];

const gridContainer: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.045, delayChildren: 0.05 } } };
const gridItem: Variants = {
  hidden: { opacity: 0, y: 16, scale: 0.97 },
  show: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.4, ease: "easeOut" } },
};

function TileInner({ tile, index }: { tile: Tile; index: number }) {
  const Icon = tile.icon;
  return (
    <>
      {/* Shine sweep: a diagonal light band crossing the tile every few
          seconds, staggered per tile so the grid sparkles in a wave. */}
      <span aria-hidden="true" className="mode-shine pointer-events-none absolute inset-y-0 left-0 w-1/3" style={{ animationDelay: `${(index % 8) * 0.45}s`, background: "linear-gradient(90deg, transparent, rgba(255,255,255,.14), transparent)" }} />
      <span className="mode-icon relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 transition-transform duration-300" style={{ color: tile.accent }}>
        <Icon size={22} />
      </span>
      <span className="relative mt-3 block min-w-0">
        <span className="flex items-center gap-2">
          <span className="truncate text-base font-black leading-tight text-cream">{tile.label}</span>
          {tile.primary && <span className="shrink-0 rounded-full bg-[#f2a0bc] px-2 py-0.5 text-caption font-black tracking-wider text-[#2b1d22]">PLAY</span>}
          {tile.roomMode && <span className="shrink-0 rounded-full border border-white/15 bg-white/5 px-2 py-0.5 text-caption font-black tracking-wider text-sage">ON CREATE PAGE</span>}
        </span>
        <span className="mt-1 block text-sm leading-snug text-sage">{tile.desc}</span>
      </span>
      <span className="mode-arrow relative mt-3 inline-flex items-center gap-1 text-sm font-black text-pink opacity-0 transition-opacity duration-200">Enter <ArrowRight size={14} /></span>
    </>
  );
}

export default function ModeButtons() {
  const reduceMotion = useReducedMotion();
  const { user } = useAuth();
  const [guestErr, setGuestErr] = useState("");
  const [guestBusy, setGuestBusy] = useState(false);
  // Auth modal for the PLAY tile while signed out (login-on-play: the
  // landing's PLAY NOW opened the modal; with the landing removed the
  // homepage's PLAY tile is that trigger).
  const [authOpen, setAuthOpen] = useState(false);
  const goGuest = async () => {
    if (guestBusy) return;
    // Already signed in — never mint a second (guest) session over a
    // real account; the tile below is hidden for signed-in users, so
    // this is only a guard.
    if (user) return;
    setGuestBusy(true);
    setGuestErr("");
    const res = await playAsGuest();
    setGuestBusy(false);
    if (!res.ok) setGuestErr("Guest play is unavailable right now — please log in or try again.");
    // Already on the homepage — stay here with all options + PLAY;
    // do not navigate away to the dashboard.
  };
  return (
    <motion.section
      initial={reduceMotion ? false : { opacity: 0, y: 28 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-60px" }}
      transition={{ duration: 0.55, ease: "easeOut" }}
      className="mx-auto max-w-7xl px-4 py-12"
      aria-label="Choose your battle"
    >
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-2xl font-black text-cream md:text-3xl">Choose Your Battle</h2>
          <p className="mt-1 text-sage">Every mode and feature, one tap away — no menus to dig through.</p>
        </div>
        <span className="text-sm font-bold text-pink">7 game modes · {user ? "8" : "9"} ways to play</span>
      </div>
      <motion.div
        variants={gridContainer}
        initial={reduceMotion ? false : "hidden"}
        whileInView="show"
        viewport={{ once: true, margin: "-40px" }}
        className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4"
      >
        {TILES.map((tile, i) => {
          const tileClass = `mode-tile group relative flex h-full min-h-[132px] flex-col overflow-hidden rounded-xl border p-4 text-left focus-visible:outline-2 focus-visible:outline-[#e49ab2] ${
            tile.primary
              ? "green-panel border-[#f2a0bc]/60"
              : "green-panel"
          }`;
          const inner = <TileInner tile={tile} index={i} />;
          return (
            <motion.div key={tile.id} variants={gridItem}>
              {tile.primary && !user ? (
                // Signed out: PLAY opens the auth modal (login-on-play),
                // exactly like the landing's PLAY NOW did. Signed in it
                // is a plain link to /create.
                <button
                  type="button"
                  onClick={() => setAuthOpen(true)}
                  data-mode-tile={tile.id}
                  aria-label={`${tile.label} — ${tile.desc}`}
                  className={tileClass}
                >
                  {inner}
                </button>
              ) : (
                <Link
                  href={tile.href}
                  data-mode-tile={tile.id}
                  aria-label={`${tile.label} — ${tile.desc}`}
                  className={tileClass}
                >
                  {inner}
                </Link>
              )}
            </motion.div>
          );
        })}
        {/* Play as Guest tile: an auth entry, so it renders only while
            signed out. After login (guest or full account) it must not
            appear (Sumit 2026-12-09) — a guest is already in, and minting
            a guest session over a real account would drop that account's
            session. */}
        {!user && (
          <motion.div variants={gridItem}>
            <button
              type="button"
              onClick={goGuest}
              disabled={guestBusy}
              data-mode-tile="play-as-guest"
              aria-label="Play as Guest — no account needed. Starts a guest session on the homepage."
              className="mode-tile group relative flex h-full min-h-[132px] w-full flex-col overflow-hidden rounded-xl border border-[#58765a] bg-[#3c4043] p-4 text-left focus-visible:outline-2 focus-visible:outline-[#e49ab2] disabled:opacity-60"
            >
              <TileInner tile={{ id: "play-as-guest", label: "Play as Guest", desc: guestBusy ? "Starting your guest session…" : "No account needed — jump straight in.", href: "", icon: UserRound, accent: "#f5f0e3" }} index={TILES.length} />
            </button>
            {guestErr && <p className="mt-2 text-sm text-[#fecaca]" role="alert">{guestErr}</p>}
          </motion.div>
        )}
      </motion.div>
      {/* PLAY opens the modal (login-on-play): the prominent guest entry,
          exactly like the landing's PLAY NOW modal had — the Navbar's
          "Log in" modal keeps the small guest link instead. */}
      <SignInModal open={authOpen} onClose={() => setAuthOpen(false)} prominentGuest />
    </motion.section>
  );
}
