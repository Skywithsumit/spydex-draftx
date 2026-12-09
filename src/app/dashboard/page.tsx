// Sakura Eclipse — Premium Edition dashboard (2026-12-09 redesign).
// Reference: docs/sakura-eclipse-dashboard-brief.md + the reference image.
// HONESTY: every panel shows real data or an honest empty/locked state —
// no hardcoded usernames, XP, missions or activity; no fictional
// characters (Featured = real roster only); ranks are earned XP only;
// mission claims are locked until migration 0023 runs live (XP is never
// awarded from the browser).
"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity, Award, BarChart3, Brain, ChevronLeft, ChevronRight, Clock, Crown,
  Diamond, Gem, Gift, Globe, Info, Layers, Lock, Medal, Sparkles, Star,
  Swords, Target, Trophy, Users, X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  getSession, getBattles, statsForUser, levelForXp, earnedAchievements,
  earnedAchievementsFor, achievementProgressFor, ACHIEVEMENTS, useBrowserValue,
  allCharacters, initials, type User, type BattleRecord, type PlayerStats,
} from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { fetchBattlesForUser, fetchLeaderboard, fetchDailyAttempt, fetchRecentBattles, getSupabase } from "@/lib/supabase";
import { dailyInfo, dailyDateKey, readLocalDailyAttempt } from "@/lib/daily";
import { universeName } from "@/lib/data";
import { rankForXp, RANKS, type RankDef } from "@/lib/rank";
import { computeMissionProgress, msUntilMidnight, formatCountdown } from "@/lib/missions";
import { featuredCharacters, featuredMeta } from "@/lib/featured";
import { Avatar } from "@/components/CharacterCard";
import UserAvatar from "@/components/UserAvatar";
import XpProgress from "@/components/XpProgress";
import AnimatedNumber from "@/components/AnimatedNumber";

/** "2m ago" style relative time (pure, local clock). */
function relTime(iso: string, nowMs: number): string {
  const diff = Math.max(0, nowMs - new Date(iso).getTime());
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

/** Metallic rank emblem: SVG shield with a per-rank metal gradient + a
 * lucide glyph. SVG/CSS only — no generated images, no emoji. */
const RANK_ICONS: Record<string, LucideIcon> = { bronze: Medal, silver: Award, gold: Crown, platinum: Gem, diamond: Diamond };
function RankEmblem({ rank, active, earned, size = 56 }: { rank: RankDef; active: boolean; earned: boolean; size?: number }) {
  const Icon = RANK_ICONS[rank.id] ?? Medal;
  const [a, b, c] = rank.metal;
  return (
    <div
      className={`relative shrink-0 ${earned ? "" : "opacity-40 saturate-0"}`}
      style={active ? { filter: `drop-shadow(0 0 14px ${rank.glow})` } : undefined}
      title={`${rank.name} — ${rank.minXp.toLocaleString()}+ XP`}
    >
      <svg width={size} height={size * 1.12} viewBox="0 0 64 72" aria-hidden="true">
        <defs>
          <linearGradient id={`eclipse-rank-${rank.id}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={c} /><stop offset="45%" stopColor={b} /><stop offset="100%" stopColor={a} />
          </linearGradient>
        </defs>
        <path d="M32 2 L58 10 V36 C58 54 46 66 32 70 C18 66 6 54 6 36 V10 Z" fill={`url(#eclipse-rank-${rank.id})`} stroke="rgba(255,255,255,.35)" strokeWidth="1.5" />
        <path d="M32 8 L52 14 V36 C52 50 44 60 32 64 C20 60 12 50 12 36 V14 Z" fill="none" stroke="rgba(0,0,0,.35)" strokeWidth="1" />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center pb-1 text-[#080612]"><Icon size={Math.round(size * 0.42)} strokeWidth={2.4} /></span>
      {active && <span className="eclipse-rank-glow absolute inset-0 rounded-full" aria-hidden="true" />}
    </div>
  );
}

const ACH_ICONS: Record<string, LucideIcon> = {
  draft: Swords, explore: Globe, strategy: Brain, champion: Trophy,
  perfect: Star, master: Crown, collector: Layers,
};
/** Small metallic achievement badge (SVG shield + glyph, gold/violet/pink
 * variations by index). */
function AchievementBadge({ icon, earned, tone }: { icon: string; earned: boolean; tone: number }) {
  const Icon = ACH_ICONS[icon] ?? Award;
  const tones: [string, string][] = [["#8a6a1f", "#e8c477"], ["#6d28d9", "#b04cff"], ["#9d174d", "#f472b6"]];
  const [a, b] = tones[tone % tones.length];
  return (
    <div className={`relative shrink-0 ${earned ? "" : "opacity-45 saturate-0"}`} style={earned ? { filter: "drop-shadow(0 0 10px rgba(232,196,119,.35))" } : undefined}>
      <svg width="44" height="50" viewBox="0 0 64 72" aria-hidden="true">
        <defs>
          <linearGradient id={`eclipse-ach-${tone}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={b} /><stop offset="100%" stopColor={a} />
          </linearGradient>
        </defs>
        <path d="M32 2 L58 10 V36 C58 54 46 66 32 70 C18 66 6 54 6 36 V10 Z" fill={`url(#eclipse-ach-${tone})`} stroke="rgba(255,255,255,.3)" strokeWidth="1.5" />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center pb-0.5 text-[#080612]"><Icon size={18} strokeWidth={2.4} /></span>
    </div>
  );
}

const MISSION_ICONS: Record<string, LucideIcon> = {
  "play-1-battle": Swords, "win-1-battle": Trophy, "draft-5-characters": Users, "explore-universe": Globe,
};

export default function DashboardPage() {
  const router = useRouter();
  const { user: authUser, loading, mode } = useAuth();
  const localUser: User | null = useBrowserValue("session", () => getSession(), null);
  const localBattles: BattleRecord[] = useBrowserValue("battles", () => getBattles(), []);
  const [sbBattles, setSbBattles] = useState<BattleRecord[]>([]);
  const [sbStats, setSbStats] = useState<PlayerStats | null>(null);
  const [sbLoaded, setSbLoaded] = useState(false);
  const [sbLiveBattles, setSbLiveBattles] = useState<BattleRecord[]>([]);
  // Realtime subscription state only — the "Live / Updating / Local demo"
  // badge below is derived from mode + this flag, never set in an effect.
  const [liveSubscribed, setLiveSubscribed] = useState(false);
  const [dailyPlayed, setDailyPlayed] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [featuredIdx, setFeaturedIdx] = useState(0);
  const [showRanks, setShowRanks] = useState(false);
  const [showRewards, setShowRewards] = useState(false);
  const [showAllAchievements, setShowAllAchievements] = useState(false);

  // Ticking clock for the midnight countdowns (event + missions reset).
  useEffect(() => {
    const iv = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(iv);
  }, []);

  useEffect(() => {
    if (mode !== "supabase" || !authUser) return;
    let cancelled = false;
    (async () => {
      const [b, lb] = await Promise.all([fetchBattlesForUser(authUser.id), fetchLeaderboard()]);
      if (!cancelled) { setSbBattles(b); setSbStats(lb.find((s) => s.userId === authUser.id) || null); setSbLoaded(true); }
    })();
    return () => { cancelled = true; };
  }, [mode, authUser]);

  // Live Activity: recent public battles. Supabase mode fetches them and
  // subscribes to realtime INSERTs on battles (with a 60s poll fallback);
  // local mode derives them from this browser's battles and says so
  // honestly (no state, no effect — the store subscription covers updates).
  const refreshLive = useCallback(async () => {
    if (mode !== "supabase") return;
    setSbLiveBattles(await fetchRecentBattles(20));
  }, [mode]);
  const liveBattles = mode === "supabase"
    ? sbLiveBattles
    : [...localBattles].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 20);
  const liveStatus: "live" | "polling" | "local" = mode !== "supabase" ? "local" : liveSubscribed ? "live" : "polling";
  // Initial load — inline async IIFE (the setState-after-await pattern the
  // React Compiler lint accepts). refreshLive below is only called from
  // the realtime handler / poll interval, never from an effect body.
  useEffect(() => {
    if (mode !== "supabase") return;
    let cancelled = false;
    (async () => {
      const rows = await fetchRecentBattles(20);
      if (!cancelled) setSbLiveBattles(rows);
    })();
    return () => { cancelled = true; };
  }, [mode]);
  useEffect(() => {
    if (mode !== "supabase") return;
    const sb = getSupabase();
    if (!sb) return;
    const ch = sb.channel("eclipse-live-activity")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "battles" }, () => { void refreshLive(); })
      .subscribe((status) => { setLiveSubscribed(status === "SUBSCRIBED"); });
    const iv = setInterval(() => { void refreshLive(); }, 60000);
    return () => { void sb.removeChannel(ch); clearInterval(iv); };
  }, [mode, refreshLive]);

  // Today's Daily Draft attempt (for the Explore-a-Universe mission).
  // The local read runs after an await so the setState is async, not a
  // synchronous setState-in-effect (React Compiler lint).
  useEffect(() => {
    const key = dailyDateKey(new Date());
    let cancelled = false;
    (async () => {
      let played: boolean;
      if (mode === "supabase" && authUser) played = Boolean(await fetchDailyAttempt(key));
      else { await Promise.resolve(); played = Boolean(readLocalDailyAttempt(key)); }
      if (!cancelled) setDailyPlayed(played);
    })();
    return () => { cancelled = true; };
  }, [mode, authUser]);

  useEffect(() => { if (mode === "local" && typeof window !== "undefined" && !getSession()) router.push("/login"); }, [router, mode]);
  useEffect(() => { if (mode === "supabase" && !loading && !authUser) router.push("/login"); }, [router, mode, loading, authUser]);

  const user = mode === "supabase" ? authUser : localUser;
  const battles = mode === "supabase" ? sbBattles : localBattles;
  // Defect 11: in Supabase mode the stats below arrive async — while they
  // load, show loading placeholders instead of numbers (never a wrong
  // 0 XP / Level 1 flash).
  const sbStatsLoading = mode === "supabase" && !sbLoaded;
  const stats = mode === "supabase"
    ? sbStats || { userId: user?.id ?? "", username: user?.username ?? "", battles: 0, wins: 0, losses: 0, xp: 0 }
    : user ? statsForUser(user.id) : { userId: "", username: "", battles: 0, wins: 0, losses: 0, xp: 0 };
  const lvl = user?.isGuest ? null : levelForXp(stats.xp);
  const winPct = stats.battles ? Math.round((stats.wins / stats.battles) * 100) : 0;
  const myBattles = user ? battles.filter((b) => [...b.teamA.playerIds, ...b.teamB.playerIds].includes(user.id)).slice(0, 5) : [];
  const earned = !user || user.isGuest ? [] : mode === "supabase" ? earnedAchievementsFor(battles, user.id, allCharacters()) : earnedAchievements(user.id);
  const achProg = user ? achievementProgressFor(battles, user.id, allCharacters()) : {};
  const todayKey = dailyDateKey(new Date());
  const missions = user ? computeMissionProgress(battles, user.id, todayKey, dailyPlayed) : [];
  const missionsDone = missions.filter((m) => m.done).length;
  const daily = useMemo(() => dailyInfo(new Date()), []);
  const featured = useMemo(() => featuredCharacters(), []);
  const featuredChar = featured[featuredIdx % featured.length];
  const fMeta = featuredChar ? featuredMeta(featuredChar) : null;
  const rank = !user || user.isGuest ? null : rankForXp(stats.xp);
  const midnightIn = formatCountdown(msUntilMidnight(now));
  const opponentChar = (b: BattleRecord) => {
    if (!user) return undefined;
    const oppIds = b.teamA.playerIds.includes(user.id) ? b.teamB.characterIds : b.teamA.characterIds;
    return allCharacters().find((c) => c.id === oppIds[0]);
  };

  if (loading) return <p className="text-center py-20 text-[#B8B0CC]">Loading…</p>;
  if (!user) return <p className="text-center py-20 text-[#B8B0CC]">Redirecting to login…</p>;

  const statCards = [
    { label: "Total Battles", value: stats.battles, icon: Swords, tint: "#B04CFF", bg: "linear-gradient(135deg, rgba(147,51,234,.38), rgba(8,6,18,.94) 62%)", motif: "torii" },
    { label: "Wins", value: stats.wins, icon: Trophy, tint: "#E8C477", bg: "linear-gradient(135deg, rgba(232,196,119,.32), rgba(8,6,18,.94) 62%)", motif: "trophy" },
    { label: "Losses", value: stats.losses, icon: X, tint: "#FB7185", bg: "linear-gradient(135deg, rgba(251,113,133,.30), rgba(8,6,18,.94) 62%)", motif: "cross" },
    { label: "Win %", value: winPct, suffix: "%", icon: BarChart3, tint: "#60A5FA", bg: "linear-gradient(135deg, rgba(96,165,250,.32), rgba(8,6,18,.94) 62%)", motif: "mountain" },
    { label: "Experience (XP)", value: stats.xp, icon: Star, tint: "#F472B6", bg: "linear-gradient(135deg, rgba(176,76,255,.34), rgba(8,6,18,.94) 62%)", motif: "crystal" },
  ] as const;

  return (
    <div className="relative bg-[#080612] text-[#F8F7FF] overflow-x-clip">
      {/* Eclipse field glows (translucent — the falling petals from
          SakuraRain stay visible through them). */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[520px] overflow-hidden">
        <div className="eclipse-drift absolute -top-44 left-1/2 h-[420px] w-[860px] -translate-x-1/2 rounded-full bg-[#9333EA]/25 blur-[120px]" />
        <div className="absolute right-[6%] top-28 h-56 w-56 rounded-full bg-[#F472B6]/15 blur-[100px]" />
      </div>

      <div className="relative mx-auto w-full max-w-[1648px] px-4 md:px-8 py-6">
        {/* ---------- Cinematic welcome hero ---------- */}
        <section className="relative rounded-3xl overflow-hidden border border-[#B04CFF]/30 shadow-[0_20px_60px_rgba(0,0,0,0.5)]" aria-label="Welcome">
          <Image src="/images/eclipse-hero.jpg" alt="" fill priority className="object-cover object-[78%_center]" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#080612]/95 via-[#080612]/72 to-[#080612]/10" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#080612]/85 via-transparent to-transparent" />
          {/* Gold corner detailing */}
          <span aria-hidden="true" className="absolute left-3 top-3 h-6 w-6 border-t-2 border-l-2 border-[#E8C477]/80 rounded-tl-lg" />
          <span aria-hidden="true" className="absolute right-3 top-3 h-6 w-6 border-t-2 border-r-2 border-[#E8C477]/80 rounded-tr-lg" />
          <span aria-hidden="true" className="absolute left-3 bottom-3 h-6 w-6 border-b-2 border-l-2 border-[#E8C477]/80 rounded-bl-lg" />
          <span aria-hidden="true" className="absolute right-3 bottom-3 h-6 w-6 border-b-2 border-r-2 border-[#E8C477]/80 rounded-br-lg" />
          <div className="relative flex flex-wrap items-center gap-4 p-6 md:p-8">
            <UserAvatar name={user.username} color={user.avatarColor} avatarUrl={user.avatarUrl} size={72} rounded="rounded-2xl" className="ring-2 ring-white/25 shadow-[0_0_24px_rgba(176,76,255,0.5)]" />
            <div className="min-w-0">
              <h1 className="text-3xl md:text-4xl font-black leading-tight">Welcome back, <span className="bg-gradient-to-r from-[#B04CFF] to-[#60A5FA] bg-clip-text text-transparent">{user.username}</span></h1>
              <p className="text-[#B8B0CC] text-sm mt-1">Member since {new Date(user.createdAt).toLocaleDateString()}{mode === "supabase" ? " · Supabase account" : ""}</p>
              {user.isGuest ? (
                <p className="text-xs font-bold text-amber-300 mt-2">{mode === "supabase" ? "Guest player — progress lives under a temporary anonymous account." : "Guest player — progress stays in this browser only."}</p>
              ) : sbStatsLoading ? (
                <p className="text-xs text-[#B8B0CC] mt-2">Loading your XP…</p>
              ) : lvl ? (
                <div className="mt-2 max-w-sm"><XpProgress xp={stats.xp} /></div>
              ) : null}
            </div>
            <div className="ml-auto flex flex-wrap gap-2">
              <Link href="/create" className="rounded-xl bg-gradient-to-r from-[#9333EA] via-[#B04CFF] to-[#60A5FA] px-5 py-2.5 font-bold flex items-center gap-1.5 shadow-[0_0_24px_rgba(147,51,234,0.55)] transition hover:-translate-y-0.5"><Swords size={16} /> Create Battle</Link>
              <Link href="/join" className="rounded-xl bg-white/5 border border-[#E8C477]/50 px-5 py-2.5 font-bold flex items-center gap-1.5 backdrop-blur transition hover:bg-white/10"><Users size={16} /> Join Room</Link>
            </div>
          </div>
        </section>

        {/* ---------- Guest notification ---------- */}
        {user.isGuest && (
          <div className="mt-4 rounded-2xl border border-[#E8C477]/40 bg-[#E8C477]/10 p-4 flex flex-wrap items-center gap-3">
            <Info size={18} className="text-[#E8C477] shrink-0" />
            <p className="text-sm flex-1 min-w-52"><b className="text-amber-300">Playing as Guest.</b> <span className="text-[#D1D5DB]">{mode === "supabase" ? "Your battles are saved under a temporary guest account — no saved XP, no levels, no leaderboard." : "Your battles stay in this browser only — no saved XP, no levels, no leaderboard."}</span></p>
            <Link href="/login" className="rounded-lg bg-gradient-to-r from-[#9333EA] to-[#B04CFF] px-4 py-2 text-sm font-bold shadow-[0_0_18px_rgba(147,51,234,0.5)]">Log in to save progress</Link>
            <Link href="/signup" className="rounded-lg bg-white/5 border border-[#E8C477]/40 px-4 py-2 text-sm font-bold">Sign up free</Link>
          </div>
        )}

        {/* ---------- Five stat cards ---------- */}
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3 mt-4" role="group" aria-label="Your statistics">
          {statCards.map((s) => (
            <div key={s.label} className="relative overflow-hidden rounded-2xl border border-[#B04CFF]/25 p-4 transition hover:-translate-y-0.5 hover:border-[#B04CFF]/60 hover:shadow-[0_10px_30px_rgba(147,51,234,0.3)]" style={{ background: s.bg }}>
              <span aria-hidden="true" className="absolute -right-2 -bottom-3 opacity-25"><s.icon size={72} style={{ color: s.tint }} /></span>
              {s.motif === "torii" && (
                <svg aria-hidden="true" className="absolute right-2 top-2 opacity-30" width="52" height="34" viewBox="0 0 52 34" fill="none" stroke="#B04CFF" strokeWidth="2.4"><path d="M2 6 Q26 -2 50 6" /><path d="M6 13 H46" /><path d="M12 13 V32 M40 13 V32" /><path d="M22 13 V32 M30 13 V32" /></svg>
              )}
              {s.motif === "mountain" && (
                <svg aria-hidden="true" className="absolute right-2 top-2 opacity-30" width="56" height="30" viewBox="0 0 56 30" fill="none" stroke="#60A5FA" strokeWidth="2"><path d="M2 28 L18 8 L28 20 L38 4 L54 28" /><path d="M38 4 L44 12 L40 12 L36 8" fill="#60A5FA" stroke="none" opacity=".5" /></svg>
              )}
              {s.motif === "crystal" && (
                <svg aria-hidden="true" className="absolute right-2 top-1 opacity-40" width="34" height="44" viewBox="0 0 34 44" fill="#B04CFF" opacity=".8"><path d="M17 1 L30 14 L26 32 L17 43 L8 32 L4 14 Z" /><path d="M17 1 L17 43 M4 14 L30 14" stroke="#E9D5FF" strokeWidth="1" fill="none" /></svg>
              )}
              <s.icon size={20} style={{ color: s.tint }} />
              {sbStatsLoading
                ? <div className="mt-2 h-8 w-16 animate-pulse rounded bg-white/10" aria-label={`Loading ${s.label}`} />
                : <div className="text-3xl font-black mt-2 font-num"><AnimatedNumber value={s.value} />{"suffix" in s ? s.suffix : ""}</div>}
              <div className="text-xs text-[#B8B0CC] mt-1">{s.label}</div>
            </div>
          ))}
        </div>

        {/* ---------- Middle row: Event / Rank / Featured ---------- */}
        <div className="grid gap-4 mt-4 lg:grid-cols-2 xl:grid-cols-[37fr_31fr_32fr]">
          {/* Seasonal Event — wired to the REAL Daily Draft Season 1. */}
          <section className="eclipse-panel-gold relative overflow-hidden" aria-label="Seasonal event">
            <Image src="/images/eclipse-event.jpg" alt="" fill className="object-cover object-center opacity-60" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#080612]/95 via-[#080612]/55 to-[#080612]/25" />
            <div className="relative p-5 flex flex-col h-full">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F472B6]/20 border border-[#F472B6]/50 px-3 py-1 text-[11px] font-black tracking-widest text-[#F9A8D4]"><Sparkles size={12} /> SEASONAL EVENT</span>
                <span className="inline-flex items-center gap-1 rounded-full bg-black/50 border border-white/15 px-2.5 py-1 text-[11px] font-bold text-white"><Clock size={12} /> New deck in {midnightIn}</span>
              </div>
              <h2 className="font-cinematic text-3xl md:text-4xl font-bold leading-tight mt-4">Sakura Eclipse<br /><span className="italic text-[#F472B6]">Draft Festival</span></h2>
              <p className="text-sm text-[#E5E0F2] mt-2 max-w-md">Daily Draft Season 1 — a new seeded deck every day. Today is <b className="text-white">Day #{daily.dayNumber}</b>, featuring the <b className="text-white">{universeName(daily.universe.id)}</b> universe. Win <b className="text-white">+100 XP</b>, loss <b className="text-white">+25 XP</b>.</p>
              <div className="flex flex-wrap gap-2 mt-4">
                <Link href="/daily" className="rounded-xl bg-gradient-to-r from-[#9333EA] to-[#B04CFF] px-4 py-2.5 text-sm font-bold flex items-center gap-1.5 shadow-[0_0_20px_rgba(147,51,234,0.5)] transition hover:-translate-y-0.5"><Gift size={15} /> Join Event</Link>
                <button onClick={() => setShowRewards((v) => !v)} aria-expanded={showRewards} className="rounded-xl bg-white/5 border border-[#E8C477]/50 px-4 py-2.5 text-sm font-bold flex items-center gap-1.5 backdrop-blur transition hover:bg-white/10"><Crown size={15} className="text-[#E8C477]" /> Event Rewards</button>
              </div>
              {showRewards && (
                <div className="mt-3 rounded-xl bg-black/55 border border-[#E8C477]/30 p-3 text-sm space-y-1 backdrop-blur">
                  <p className="font-bold text-[#E8C477]">Season 1 — real rewards, nothing invented</p>
                  <p className="text-[#D1D5DB]">Daily Draft win <b className="text-white">+100 XP</b> · loss <b className="text-white">+25 XP</b> · one try per day · season started 2026-10-09.</p>
                  <p className="text-[#D1D5DB]">There are no exclusive cards or frames to unlock — the reward is XP and the daily leaderboard.</p>
                  <Link href="/daily" className="inline-block text-[#A78BFA] font-bold">Today&apos;s leaderboard →</Link>
                </div>
              )}
              <div className="mt-auto pt-4">
                <p className="text-[11px] font-black tracking-widest text-[#B8B0CC]">TODAY&apos;S DECK — {universeName(daily.universe.id).toUpperCase()}</p>
                <div className="flex gap-2 mt-2">
                  {daily.deck.slice(0, 3).map(({ character: c }) => (
                    <Link key={c.id} href={`/character/${c.id}`} className="flex items-center gap-2 rounded-xl bg-black/45 border border-white/10 pl-1 pr-3 py-1 hover:border-[#B04CFF]/60 transition" title={c.name}>
                      <Avatar name={c.name} color="#8B5CF6" size={32} image={c.image} />
                      <span className="text-xs font-bold leading-tight">{c.name}</span>
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Rank Progression — honest XP ladder, never a rank not earned. */}
          <section className="eclipse-panel p-5" aria-label="Rank progression">
            <div className="flex items-center justify-between">
              <h2 className="font-black flex items-center gap-2"><Medal size={18} className="text-[#E8C477]" /> Rank Progression</h2>
              <button onClick={() => setShowRanks((v) => !v)} aria-expanded={showRanks} className="text-xs text-[#A78BFA] font-bold hover:text-white">View Ranks →</button>
            </div>
            <div className="relative mt-5">
              <div aria-hidden="true" className="absolute left-[8%] right-[8%] top-[26px] h-[2px] bg-gradient-to-r from-[#9333EA]/40 via-[#B04CFF]/60 to-[#60A5FA]/40" />
              <div className="relative flex items-start justify-between">
                {RANKS.map((r, i) => {
                  const earned = rank ? i <= rank.index : false;
                  const active = rank ? i === rank.index : false;
                  return (
                    <div key={r.id} className="flex flex-col items-center gap-1.5 w-1/5">
                      <RankEmblem rank={r} active={active} earned={earned} size={rank && active ? 60 : 52} />
                      <span className={`text-[11px] font-bold ${active ? "text-[#E8C477]" : "text-[#B8B0CC]"}`}>{r.name}</span>
                    </div>
                  );
                })}
              </div>
            </div>
            {rank ? (
              <div className="mt-4">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-bold flex items-center gap-2"><span className="text-[#E8C477]">●</span> {rank.rank.name} Rank</span>
                  <span className="text-[#B8B0CC] font-num">{rank.next ? `${rank.xpIntoRank.toLocaleString()} / ${rank.xpForNext.toLocaleString()} XP` : `${stats.xp.toLocaleString()} XP`}</span>
                </div>
                <div className="h-2.5 rounded-full bg-white/10 mt-2 overflow-hidden">
                  <div className="h-full rounded-full bg-gradient-to-r from-[#9333EA] via-[#B04CFF] to-[#F472B6] transition-all duration-700" style={{ width: `${Math.round(rank.progress * 100)}%` }} />
                </div>
                <p className="text-xs text-[#B8B0CC] mt-2">{rank.next ? `Play battles, earn XP, and climb the ranks. Next: ${rank.next.name} at ${rank.next.minXp.toLocaleString()} XP.` : "Max rank — Diamond. You dominate the multiverse."}</p>
              </div>
            ) : (
              <div className="mt-4">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-bold">Guest Rank (Unranked)</span>
                  <span className="text-[#B8B0CC] font-num">0 XP</span>
                </div>
                <div className="h-2.5 rounded-full bg-white/10 mt-2 overflow-hidden"><div className="h-full w-0 bg-gradient-to-r from-[#9333EA] to-[#B04CFF]" /></div>
                <p className="text-xs text-[#B8B0CC] mt-2">Play battles, earn XP, and climb the ranks. Log in to save rank progression — guests stay Unranked.</p>
              </div>
            )}
            {showRanks && (
              <div className="mt-4 space-y-1.5 border-t border-white/10 pt-3">
                {RANKS.map((r, i) => {
                  const held = rank ? i <= rank.index : false;
                  const current = rank ? i === rank.index : false;
                  return (
                    <div key={r.id} className={`flex items-center gap-2 text-sm rounded-lg px-2 py-1.5 ${current ? "bg-[#9333EA]/20" : ""}`}>
                      <RankEmblem rank={r} active={current} earned={held} size={28} />
                      <span className="font-bold">{r.name}</span>
                      <span className="text-[#B8B0CC] text-xs">{r.minXp.toLocaleString()}+ XP</span>
                      <span className={`ml-auto text-xs font-black ${current ? "text-[#E8C477]" : held ? "text-green-400" : "text-[#B8B0CC]"}`}>{current ? "CURRENT" : held ? "EARNED" : "LOCKED"}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Featured Character — REAL roster only, carousel. */}
          <section className="eclipse-panel relative overflow-hidden" aria-label="Featured character">
            <AnimatePresence mode="wait">
              <motion.div
                key={featuredChar?.id ?? "none"}
                initial={{ opacity: 0, x: 14 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -14 }}
                transition={{ duration: 0.25 }}
                className="relative"
              >
                {featuredChar && fMeta && (
                  <div className="flex flex-col md:flex-row">
                    <div className="p-5 md:w-[58%] order-2 md:order-1">
                      <div className="flex items-center justify-between">
                        <h2 className="font-black flex items-center gap-2"><Star size={18} className="text-[#E8C477]" /> Featured Character</h2>
                        <span className="text-xs text-[#B8B0CC] font-num">{(featuredIdx % featured.length) + 1} / {featured.length}</span>
                      </div>
                      <p className="font-cinematic text-3xl font-bold leading-tight mt-4">{featuredChar.name}</p>
                      <p className="text-xs text-[#B8B0CC] mt-1">{featuredChar.form} · {featuredChar.description}</p>
                      <div className="flex flex-wrap gap-2 mt-3">
                        <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-black" style={{ background: `${fMeta.rarity.color}22`, color: fMeta.rarity.color, border: `1px solid ${fMeta.rarity.color}55` }}><Star size={11} /> {fMeta.rarity.label} · {fMeta.rarity.letter}</span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-white/5 border border-white/15 px-2.5 py-1 text-[11px] font-bold text-white"><Globe size={11} /> {universeName(featuredChar.universe)}</span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-white/5 border border-white/15 px-2.5 py-1 text-[11px] font-bold text-white"><Swords size={11} /> {fMeta.role}</span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-white/5 border border-white/15 px-2.5 py-1 text-[11px] font-bold text-white font-num">Rating {fMeta.rating.toFixed(1)}</span>
                      </div>
                      <Link href={`/character/${featuredChar.id}`} className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#9333EA] to-[#B04CFF] px-4 py-2.5 text-sm font-bold shadow-[0_0_18px_rgba(147,51,234,0.5)] transition hover:-translate-y-0.5">View Details →</Link>
                      <div className="flex items-center gap-2 mt-5">
                        <button onClick={() => setFeaturedIdx((i) => (i - 1 + featured.length) % featured.length)} aria-label="Previous featured character" className="rounded-full border border-white/20 bg-white/5 p-2 hover:bg-white/10"><ChevronLeft size={16} /></button>
                        <div className="flex gap-1.5" role="tablist" aria-label="Featured characters">
                          {featured.map((c, i) => (
                            <button key={c.id} onClick={() => setFeaturedIdx(i)} role="tab" aria-selected={i === featuredIdx % featured.length} aria-label={c.name} className={`h-2 rounded-full transition-all ${i === featuredIdx % featured.length ? "w-6 bg-[#F472B6]" : "w-2 bg-white/25 hover:bg-white/50"}`} />
                          ))}
                        </div>
                        <button onClick={() => setFeaturedIdx((i) => (i + 1) % featured.length)} aria-label="Next featured character" className="rounded-full border border-white/20 bg-white/5 p-2 hover:bg-white/10"><ChevronRight size={16} /></button>
                      </div>
                    </div>
                    <div className="relative md:w-[42%] order-1 md:order-2 h-52 md:h-auto md:min-h-[320px]">
                      {featuredChar.image ? (
                        <Image src={featuredChar.image} alt={featuredChar.name} fill className="object-cover object-top" />
                      ) : (
                        <div className="absolute inset-0 flex items-center justify-center text-5xl font-black" style={{ background: "linear-gradient(135deg, #9333EA, #F472B6)" }}>{initials(featuredChar.name)}</div>
                      )}
                      <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-r from-[#1B1530] via-transparent to-transparent md:bg-gradient-to-r md:from-[#1B1530] md:via-[#1B1530]/20 md:to-transparent" />
                      <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-[#1B1530]/70 via-transparent to-transparent" />
                    </div>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </section>
        </div>

        {/* ---------- Bottom row ---------- */}
        <div className="grid gap-4 mt-4 md:grid-cols-2 xl:grid-cols-4">
          {/* Recent Battles */}
          <section className="eclipse-panel p-5" aria-label="Recent battles">
            <div className="flex items-center justify-between">
              <h2 className="font-black flex items-center gap-2"><Swords size={18} className="text-[#E8C477]" /> Recent Battles</h2>
              <Link href="/history" className="text-xs text-[#A78BFA] font-bold hover:text-white">View All →</Link>
            </div>
            {sbStatsLoading ? <p className="text-sm text-[#B8B0CC] mt-3">Loading your battles…</p>
              : myBattles.length === 0 ? (
                <div className="mt-3 text-center">
                  <svg aria-hidden="true" className="mx-auto" width="120" height="72" viewBox="0 0 120 72" fill="none">
                    <path d="M8 62 L22 30 L36 62 Z" stroke="#B04CFF" strokeWidth="1.5" opacity=".5" />
                    <path d="M84 62 L98 26 L112 62 Z" stroke="#B04CFF" strokeWidth="1.5" opacity=".5" />
                    <rect x="42" y="18" width="16" height="24" rx="3" transform="rotate(-10 50 30)" fill="#1B1530" stroke="#F472B6" strokeWidth="1.5" />
                    <rect x="62" y="18" width="16" height="24" rx="3" transform="rotate(10 70 30)" fill="#1B1530" stroke="#B04CFF" strokeWidth="1.5" />
                    <circle cx="50" cy="30" r="3" fill="#F472B6" /><circle cx="70" cy="30" r="3" fill="#B04CFF" />
                  </svg>
                  <p className="font-bold mt-2">No battles yet.</p>
                  <p className="text-sm text-[#B8B0CC]">Start your first battle and build your record!</p>
                  <Link href="/create" className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#9333EA] to-[#B04CFF] px-4 py-2.5 text-sm font-bold shadow-[0_0_18px_rgba(147,51,234,0.5)]"><Swords size={15} /> Start Your First Battle</Link>
                  <Link href="/history" className="block text-sm text-[#A78BFA] font-bold mt-3">Full History →</Link>
                </div>
              ) : (
                <div className="space-y-2 mt-3">{myBattles.map((b) => {
                  const won = (b.winner === "A" ? b.teamA : b.teamB).playerIds.includes(user.id);
                  const opp = opponentChar(b);
                  return (
                    <Link key={b.id} href={`/results/${b.id}`} className="flex items-center gap-3 bg-white/5 rounded-xl px-3 py-2.5 hover:bg-white/10 transition">
                      {opp && <Avatar name={opp.name} color="#8B5CF6" size={36} image={opp.image} />}
                      <span className="min-w-0">
                        <span className="block text-sm font-bold truncate">vs {b.teamA.playerIds.includes(user.id) ? b.teamB.name : b.teamA.name}</span>
                        <span className="block text-[11px] text-[#B8B0CC]">{b.mode} · {new Date(b.createdAt).toLocaleDateString()}</span>
                      </span>
                      <span className={`ml-auto text-sm font-black whitespace-nowrap ${won ? "text-green-400" : "text-red-400"}`}>{won ? "WIN" : "LOSS"} {b.aPoints}–{b.bPoints}</span>
                    </Link>);
                })}</div>
              )}
          </section>

          {/* Daily Missions — real progress only; claims locked until 0023. */}
          <section className="eclipse-panel p-5" aria-label="Daily missions">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-black flex items-center gap-2"><Target size={18} className="text-[#E8C477]" /> Missions ({missionsDone}/{missions.length})</h2>
              <span className="text-[11px] text-[#B8B0CC] font-bold">Daily · Refreshes in {midnightIn}</span>
            </div>
            <div className="space-y-3 mt-3">
              {missions.map((m) => {
                const Icon = MISSION_ICONS[m.id] ?? Target;
                return (
                  <div key={m.id} className="rounded-xl bg-white/5 border border-white/5 p-3">
                    <div className="flex items-center gap-2">
                      <span className="w-8 h-8 rounded-lg bg-[#9333EA]/25 text-[#B04CFF] flex items-center justify-center shrink-0"><Icon size={16} /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-bold leading-tight">{m.title}</span>
                        <span className="block text-[11px] text-[#B8B0CC] leading-tight">{m.desc}</span>
                      </span>
                      <span className="text-xs font-black text-[#B8B0CC] font-num whitespace-nowrap">{m.progress}/{m.target}</span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#E8C477]/15 border border-[#E8C477]/40 px-2 py-0.5 text-[11px] font-black text-[#E8C477] whitespace-nowrap">+{m.rewardXp} XP</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-white/10 mt-2 overflow-hidden">
                      <div className="h-full rounded-full bg-gradient-to-r from-[#9333EA] to-[#F472B6] transition-all duration-500" style={{ width: `${Math.round((m.progress / m.target) * 100)}%` }} />
                    </div>
                    {m.done && (
                      <button disabled className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-bold text-[#B8B0CC] cursor-not-allowed" title="Reward claims need the server update (migration 0023, drafted — not live yet). XP is never awarded from the browser.">
                        <Lock size={12} /> Claim · Locked
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="text-[11px] text-[#B8B0CC] mt-3 flex items-start gap-1.5"><Info size={13} className="shrink-0 mt-0.5" /> Reward claims need a server update (migration 0023, drafted — not live yet). Completed missions stay locked until then; XP is never awarded from the browser.</p>
          </section>

          {/* Achievements — existing 7 definitions, real derived progress. */}
          <section className="eclipse-panel p-5" aria-label="Achievements">
            <div className="flex items-center justify-between">
              <h2 className="font-black flex items-center gap-2"><Award size={18} className="text-[#E8C477]" /> Achievements ({earned.length}/{ACHIEVEMENTS.length})</h2>
              <button onClick={() => setShowAllAchievements((v) => !v)} aria-expanded={showAllAchievements} className="text-xs text-[#A78BFA] font-bold hover:text-white">View All →</button>
            </div>
            <div className="space-y-3 mt-3">
              {ACHIEVEMENTS.slice(0, showAllAchievements ? ACHIEVEMENTS.length : 4).map((a, i) => {
                const has = earned.includes(a.id);
                const p = achProg[a.id] ?? { current: 0, target: 1 };
                return (
                  <div key={a.id} className={`flex items-center gap-3 rounded-xl p-2 ${has ? "bg-[#9333EA]/15 border border-[#9333EA]/30" : "bg-white/5 opacity-70"}`}>
                    <AchievementBadge icon={a.icon} earned={has} tone={i} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold leading-tight">{has ? "✓ " : ""}{a.name}</span>
                      <span className="block text-[11px] text-[#B8B0CC] leading-tight">{a.desc}</span>
                      <span className="block h-1 rounded-full bg-white/10 mt-1.5 overflow-hidden"><span className="block h-full bg-gradient-to-r from-[#E8C477] to-[#F472B6]" style={{ width: `${Math.round((p.current / p.target) * 100)}%` }} /></span>
                    </span>
                    <span className="text-xs font-black text-[#B8B0CC] font-num whitespace-nowrap">{p.current}/{p.target}</span>
                  </div>
                );
              })}
            </div>
            <p className="text-[11px] text-[#B8B0CC] mt-3">{user.isGuest ? "Log in to earn achievements — guests play for fun only." : "Achievements are badges of honour — XP comes from battles only. No purchases, no money prizes."}</p>
          </section>

          {/* Live Activity — real recent public battles only. */}
          <section className="eclipse-panel p-5" aria-label="Live activity">
            <div className="flex items-center justify-between">
              <h2 className="font-black flex items-center gap-2"><Activity size={18} className="text-[#34D399]" /> Live Activity</h2>
              {liveStatus === "live" ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-green-400/15 border border-green-400/40 px-2.5 py-1 text-[11px] font-black text-green-300"><span className="h-1.5 w-1.5 rounded-full bg-green-400 animate-pulse" /> Live</span>
              ) : liveStatus === "polling" ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/15 border border-amber-400/40 px-2.5 py-1 text-[11px] font-black text-amber-300">● Updating</span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/5 border border-white/15 px-2.5 py-1 text-[11px] font-black text-[#B8B0CC]">Local demo</span>
              )}
            </div>
            {liveBattles.length === 0 ? (
              <div className="mt-4 text-center">
                <p className="font-bold">No live activity yet.</p>
                <p className="text-sm text-[#B8B0CC] mt-1">Be the first to battle — your win shows up here.</p>
                <Link href="/create" className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#9333EA] to-[#B04CFF] px-4 py-2.5 text-sm font-bold shadow-[0_0_18px_rgba(147,51,234,0.5)]"><Swords size={15} /> Start a Battle</Link>
              </div>
            ) : (
              <div className="space-y-2 mt-3">
                {liveBattles.slice(0, 5).map((b) => {
                  const winnerTeam = b.winner === "A" ? b.teamA : b.teamB;
                  return (
                    <Link key={b.id} href={`/results/${b.id}`} className="flex items-center gap-3 bg-white/5 rounded-xl px-3 py-2.5 hover:bg-white/10 transition">
                      <span className="w-8 h-8 rounded-lg bg-[#E8C477]/15 text-[#E8C477] flex items-center justify-center shrink-0"><Trophy size={15} /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm leading-snug"><b>{winnerTeam.name}</b> won a battle</span>
                        <span className="block text-[11px] text-[#B8B0CC]">{b.mode} · {b.aPoints}–{b.bPoints}</span>
                      </span>
                      <span className="text-[11px] text-[#B8B0CC] whitespace-nowrap">{relTime(b.createdAt, now.getTime())}</span>
                    </Link>
                  );
                })}
              </div>
            )}
            <p className="text-[11px] text-[#B8B0CC] mt-3">{mode === "supabase" ? "Live feed from recent public battles — real players only." : "Local demo — activity from battles in this browser only."}</p>
          </section>
        </div>
      </div>
    </div>
  );
}
