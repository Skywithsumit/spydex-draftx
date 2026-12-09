"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion, type Variants } from "framer-motion";
import {
  Swords, Zap, Users, Coins, Gavel, CalendarDays, Bot, Layers, Trophy,
  Star, Globe, BookOpen, Settings, Wifi, Smartphone, UserRound, ArrowRight,
  type LucideIcon,
} from "lucide-react";
import { playAsGuest } from "@/lib/auth";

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

const TILES: Tile[] = [
  { id: "play-online", label: "Play Online", desc: "Make a room. Friends join with a code.", href: "/create", icon: Wifi, accent: "#EC4899", primary: true },
  { id: "anime-power-draft", label: "Anime Power Draft", desc: "Snake draft — pick it in the mode list.", href: "/create", icon: Swords, accent: "#8B5CF6", roomMode: true },
  { id: "1v1", label: "1v1 Character Battle", desc: "One legend each — pick it in the mode list.", href: "/create", icon: Zap, accent: "#38BDF8", roomMode: true },
  { id: "team-vs-team", label: "Team vs Team", desc: "Full squads clash — pick it in the mode list.", href: "/create", icon: Users, accent: "#00E89D", roomMode: true },
  { id: "20-challenge", label: "$20 Draft Challenge", desc: "$20 budget, 5 picks — pick it in the mode list.", href: "/create", icon: Coins, accent: "#F59E0B", roomMode: true },
  { id: "auction", label: "Character Auction", desc: "Bid for legends — pick it in the mode list.", href: "/create", icon: Gavel, accent: "#F472B6", roomMode: true },
  { id: "daily", label: "Daily Draft", desc: "Same 9 cards for everyone. One try a day.", href: "/daily", icon: CalendarDays, accent: "#EC4899" },
  { id: "solo-role", label: "Solo Role Draft", desc: "Draft a 6-role team solo. Beat the boss.", href: "/solo-role-draft", icon: Bot, accent: "#A78BFA" },
  { id: "collection", label: "Collection", desc: "Every legend you have unlocked, in one place.", href: "/collection", icon: Layers, accent: "#F9A8D4" },
  { id: "leaderboard", label: "Leaderboard", desc: "Top drafters, XP and win records.", href: "/leaderboard", icon: Trophy, accent: "#F59E0B" },
  { id: "characters", label: "Characters", desc: "Browse all 83 legends and their ratings.", href: "/characters", icon: Star, accent: "#FFD166" },
  { id: "universes", label: "Universes", desc: "Draft from 22 anime universes.", href: "/anime", icon: Globe, accent: "#38BDF8" },
  { id: "how-to-play", label: "How to Play", desc: "Rules, ratings and the battle simulator.", href: "/how-to-play", icon: BookOpen, accent: "#00E89D" },
  { id: "settings", label: "Settings", desc: "Themes, petals, sounds and your profile.", href: "/settings", icon: Settings, accent: "#A5A5BC" },
  { id: "join-room", label: "Join a Room", desc: "Got a party code? Jump straight in.", href: "/join", icon: Smartphone, accent: "#38BDF8" },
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
          <span className="truncate text-[15px] font-black leading-tight text-[#FFF3D6]">{tile.label}</span>
          {tile.primary && <span className="shrink-0 rounded-full bg-[#EC4899] px-2 py-0.5 text-[9px] font-black tracking-wider text-white">PLAY</span>}
          {tile.roomMode && <span className="shrink-0 rounded-full border border-white/15 bg-white/5 px-2 py-0.5 text-[9px] font-black tracking-wider text-[#BFD6C6]">ON CREATE PAGE</span>}
        </span>
        <span className="mt-1 block text-[13px] leading-snug text-[#BFD6C6]">{tile.desc}</span>
      </span>
      <span className="mode-arrow relative mt-3 inline-flex items-center gap-1 text-[13px] font-black text-[#F9A8D4] opacity-0 transition-opacity duration-200">Enter <ArrowRight size={14} /></span>
    </>
  );
}

export default function ModeButtons() {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const [guestErr, setGuestErr] = useState("");
  const [guestBusy, setGuestBusy] = useState(false);
  const goGuest = async () => {
    if (guestBusy) return;
    setGuestBusy(true);
    setGuestErr("");
    const res = await playAsGuest();
    setGuestBusy(false);
    if (!res.ok) setGuestErr("Guest play is unavailable right now — please log in or try again.");
    else router.push("/dashboard");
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
          <h2 className="text-2xl font-black text-[#FFF3D6] md:text-3xl">Choose Your Battle</h2>
          <p className="mt-1 text-[#BFD6C6]">Every mode and feature, one tap away — no menus to dig through.</p>
        </div>
        <span className="text-sm font-bold text-[#F9A8D4]">7 game modes · 9 ways to play</span>
      </div>
      <motion.div
        variants={gridContainer}
        initial={reduceMotion ? false : "hidden"}
        whileInView="show"
        viewport={{ once: true, margin: "-40px" }}
        className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4"
      >
        {TILES.map((tile, i) => (
          <motion.div key={tile.id} variants={gridItem}>
            <Link
              href={tile.href}
              data-mode-tile={tile.id}
              aria-label={`${tile.label} — ${tile.desc}`}
              className={`mode-tile group relative flex h-full min-h-[132px] flex-col overflow-hidden rounded-2xl border p-4 text-left focus-visible:outline-2 focus-visible:outline-[#E040FB] ${
                tile.primary
                  ? "border-[#EC4899]/50 bg-gradient-to-br from-[#8B5CF6]/35 via-[#EC4899]/25 to-[#38BDF8]/25 shadow-[0_0_36px_rgba(236,72,153,.28)]"
                  : "green-panel"
              }`}
            >
              <TileInner tile={tile} index={i} />
            </Link>
          </motion.div>
        ))}
        <motion.div variants={gridItem}>
          <button
            type="button"
            onClick={goGuest}
            disabled={guestBusy}
            data-mode-tile="play-as-guest"
            aria-label="Play as Guest — no account needed. Enters the dashboard as a guest."
            className="mode-tile group relative flex h-full min-h-[132px] w-full flex-col overflow-hidden rounded-2xl border border-[#38BDF8]/30 bg-[#0E2233] p-4 text-left focus-visible:outline-2 focus-visible:outline-[#E040FB] disabled:opacity-60"
          >
            <TileInner tile={{ id: "play-as-guest", label: "Play as Guest", desc: guestBusy ? "Starting your guest session…" : "No account needed — jump straight in.", href: "", icon: UserRound, accent: "#38BDF8" }} index={TILES.length} />
          </button>
          {guestErr && <p className="mt-2 text-sm text-red-400" role="alert">{guestErr}</p>}
        </motion.div>
      </motion.div>
    </motion.section>
  );
}
