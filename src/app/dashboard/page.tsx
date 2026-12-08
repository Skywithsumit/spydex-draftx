"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { Swords, Users, Trophy, Award, Star, Activity, X, BarChart3 } from "lucide-react";
import { getSession, getBattles, statsForUser, levelForXp, earnedAchievements, earnedAchievementsFor, ACHIEVEMENTS, useBrowserValue, favouriteAnime, favouriteCharacters, favouriteAnimeFor, favouriteCharactersFor, allCharacters, initials, type User, type BattleRecord, type PlayerStats } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { fetchBattlesForUser, fetchLeaderboard } from "@/lib/supabase";
import { universeName } from "@/lib/data";
import { Avatar } from "@/components/CharacterCard";

export default function DashboardPage() {
  const router = useRouter();
  const { user: authUser, loading, mode } = useAuth();
  const localUser: User | null = useBrowserValue("session", () => getSession(), null);
  const localBattles: BattleRecord[] = useBrowserValue("battles", () => getBattles(), []);
  const [sbBattles, setSbBattles] = useState<BattleRecord[]>([]);
  const [sbStats, setSbStats] = useState<PlayerStats | null>(null);
  const [sbLoaded, setSbLoaded] = useState(false);

  useEffect(() => {
    if (mode !== "supabase" || !authUser) return;
    let cancelled = false;
    (async () => {
      const [b, lb] = await Promise.all([fetchBattlesForUser(authUser.id), fetchLeaderboard()]);
      if (!cancelled) { setSbBattles(b); setSbStats(lb.find((s) => s.userId === authUser.id) || null); setSbLoaded(true); }
    })();
    return () => { cancelled = true; };
  }, [mode, authUser]);

  useEffect(() => { if (mode === "local" && typeof window !== "undefined" && !getSession()) router.push("/login"); }, [router, mode]);
  useEffect(() => { if (mode === "supabase" && !loading && !authUser) router.push("/login"); }, [router, mode, loading, authUser]);

  const user = mode === "supabase" ? authUser : localUser;
  if (loading) return <p className="text-center py-20 text-[#9CA3AF]">Loading…</p>;
  if (!user) return <p className="text-center py-20 text-[#9CA3AF]">Redirecting to login…</p>;
  const battles = mode === "supabase" ? sbBattles : localBattles;
  const stats = mode === "supabase"
    ? sbStats || { userId: user.id, username: user.username, battles: 0, wins: 0, losses: 0, xp: 0 }
    : statsForUser(user.id);
  const lvl = user.isGuest ? null : levelForXp(stats.xp);
  const winPct = stats.battles ? Math.round((stats.wins / stats.battles) * 100) : 0;
  const myBattles = battles.filter((b) => [...b.teamA.playerIds, ...b.teamB.playerIds].includes(user.id)).slice(0, 5);
  const earned = user.isGuest ? [] : mode === "supabase" ? earnedAchievementsFor(battles, user.id, allCharacters()) : earnedAchievements(user.id);
  const favAnime = mode === "supabase"
    ? favouriteAnimeFor(battles, user.id, allCharacters())
    : favouriteAnime(user.id) || (localUser as User | null)?.favouriteAnime;
  const favChars = mode === "supabase" ? favouriteCharactersFor(battles, user.id, 4) : favouriteCharacters(user.id, 4);
  const mvpName = (b: BattleRecord) => allCharacters().find((c) => c.id === b.mvp)?.name || b.mvp;
  const opponentChar = (b: BattleRecord) => {
    const oppIds = b.teamA.playerIds.includes(user.id) ? b.teamB.characterIds : b.teamA.characterIds;
    return allCharacters().find((c) => c.id === oppIds[0]);
  };
  const statCards = [
    { label: "Total Battles", value: stats.battles, icon: Swords, tint: "#A78BFA" },
    { label: "Wins", value: stats.wins, icon: Trophy, tint: "#F59E0B" },
    { label: "Losses", value: stats.losses, icon: X, tint: "#F87171" },
    { label: "Win %", value: `${winPct}%`, icon: BarChart3, tint: "#38BDF8" },
    { label: "Experience (XP)", value: stats.xp, icon: Star, tint: "#EC4899" },
  ];
  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      {/* Hero banner with original anime art */}
      <div className="relative rounded-3xl overflow-hidden border border-[#8B5CF6]/30">
        <Image src="/images/dashboard-heroes.jpg" alt="" fill priority className="object-cover object-top" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#09090F]/95 via-[#09090F]/70 to-[#09090F]/20" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#09090F]/90 via-transparent to-transparent" />
        <div className="relative flex flex-wrap items-center gap-4 p-6 md:p-8">
          <span className="w-16 h-16 rounded-2xl flex items-center justify-center text-xl font-black ring-2 ring-white/20" style={{ background: user.avatarColor }}>{initials(user.username)}</span>
          <div>
            <h1 className="text-3xl md:text-4xl font-black">Welcome back, <span className="gradient-text">{user.username}</span></h1>
            <p className="text-[#D1D5DB] text-sm mt-1">{user.email} · Member since {new Date(user.createdAt).toLocaleDateString()}{mode === "supabase" ? " · Supabase account" : ""}</p>
            {user.isGuest ? (
              <p className="text-xs font-bold text-amber-300 mt-2">{mode === "supabase" ? "Guest player — progress lives under a temporary anonymous account." : "Guest player — progress stays in this browser only."}</p>
            ) : lvl ? (
              <div className="flex items-center gap-2 mt-2">
                <span className="text-xs font-black bg-[#F59E0B]/20 text-[#FCD34D] border border-[#F59E0B]/40 rounded-full px-2 py-0.5">Level {lvl.level}</span>
                <span className="w-28 h-1.5 rounded-full bg-white/10 overflow-hidden inline-block"><span className="block h-full rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899]" style={{ width: `${lvl.xpIntoLevel}%` }} /></span>
                <span className="text-xs text-[#9CA3AF]">{lvl.xpIntoLevel}/100 XP to Level {lvl.level + 1}</span>
              </div>
            ) : null}
          </div>
          <div className="ml-auto flex gap-2">
            <Link href="/create" className="gradient-bg rounded-lg px-5 py-2.5 font-bold flex items-center gap-1.5"><Swords size={16} /> Create Battle</Link>
            <Link href="/join" className="glass rounded-lg px-5 py-2.5 font-bold flex items-center gap-1.5"><Users size={16} /> Join Room</Link>
          </div>
        </div>
      </div>
      {user.isGuest && (
        <div className="mt-6 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-4 flex flex-wrap items-center gap-3">
          <p className="text-sm flex-1 min-w-52"><b className="text-amber-300">Playing as Guest.</b> <span className="text-[#D1D5DB]">{mode === "supabase" ? "Your battles are saved under a temporary guest account — no saved XP, no levels, no leaderboard." : "Your battles stay in this browser only — no saved XP, no levels, no leaderboard."}</span></p>
          <Link href="/login" className="gradient-bg rounded-lg px-4 py-2 text-sm font-bold">Log in to save progress</Link>
          <Link href="/signup" className="glass rounded-lg px-4 py-2 text-sm font-bold">Sign up free</Link>
        </div>
      )}
      {mode === "supabase" && !sbLoaded && <p className="text-sm text-[#9CA3AF] mt-6">Loading your battles from Supabase…</p>}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mt-6">
        {statCards.map((s) => <div key={s.label} className="glass rounded-2xl p-4">
          <s.icon size={20} style={{ color: s.tint }} />
          <div className="text-2xl font-black mt-2">{s.value}</div>
          <div className="text-xs text-[#9CA3AF] mt-1">{s.label}</div>
        </div>)}
      </div>
      <div className="grid md:grid-cols-2 gap-4 mt-6">
        <div className="glass rounded-2xl p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-black flex items-center gap-2"><Trophy size={18} className="text-[#F59E0B]" /> Recent Battles</h2>
            <Link href="/history" className="text-xs text-[#A78BFA] font-bold">View All →</Link>
          </div>
          {myBattles.length === 0 ? <p className="text-sm text-[#9CA3AF] mt-3">No battles yet. <Link href="/create" className="text-[#A78BFA] font-bold">Start your first battle →</Link></p> :
            <div className="space-y-2 mt-3">{myBattles.map((b) => {
              const won = (b.winner === "A" ? b.teamA : b.teamB).playerIds.includes(user.id);
              const opp = opponentChar(b);
              return (
                <Link key={b.id} href={`/results/${b.id}`} className="flex items-center gap-3 bg-white/5 rounded-xl px-4 py-3 hover:bg-white/10">
                  {opp && <Avatar name={opp.name} color="#8B5CF6" size={40} image={opp.image} />}
                  <span className="text-sm font-bold">vs {b.teamA.playerIds.includes(user.id) ? b.teamB.name : b.teamA.name}</span>
                  <span className={`ml-auto text-sm font-black ${won ? "text-green-400" : "text-red-400"}`}>{won ? "WIN" : "LOSS"} {b.aPoints}–{b.bPoints}</span>
                </Link>); })}</div>}
          <Link href="/history" className="text-sm text-[#A78BFA] font-bold mt-4 inline-block">Full history →</Link>
        </div>
        <div className="glass rounded-2xl p-5">
          <h2 className="font-black flex items-center gap-2"><Award size={18} className="text-[#A78BFA]" /> Achievements ({earned.length}/{ACHIEVEMENTS.length})</h2>
          <div className="grid grid-cols-2 gap-2 mt-3">
            {ACHIEVEMENTS.map((a) => { const has = earned.includes(a.id); return (
              <div key={a.id} className={`rounded-xl p-3 text-sm ${has ? "bg-[#8B5CF6]/20 border border-[#8B5CF6]/40" : "bg-white/5 opacity-50"}`}>
                <div className="font-bold">{has ? "✓ " : ""}{a.name}</div><div className="text-xs text-[#9CA3AF] mt-0.5">{a.desc}</div>
              </div>); })}
          </div>
          <p className="text-xs text-[#9CA3AF] mt-3">{user.isGuest ? "Log in to earn achievements — guests play for fun only." : "Achievements award XP only — no purchases, no money prizes."}</p>
        </div>
      </div>
      <div className="grid md:grid-cols-2 gap-4 mt-6">
        <div className="glass rounded-2xl p-5">
          <h2 className="font-black flex items-center gap-2"><Star size={18} className="text-[#F59E0B]" /> Favourites</h2>
          <p className="text-sm text-[#9CA3AF] mt-3">Favourite anime: <b className="text-white">{favAnime ? universeName(favAnime) : "— (draft a battle to find out)"}</b></p>
          {favChars.length === 0 ? <p className="text-sm text-[#9CA3AF] mt-2">No favourite characters yet.</p> :
            <div className="grid grid-cols-3 gap-3 mt-3">{favChars.slice(0, 3).map(({ id, count }) => { const c = allCharacters().find((x) => x.id === id); if (!c) return null; return (
              <Link key={id} href={`/character/${id}`} className="rounded-xl overflow-hidden border border-white/10 card-hover bg-white/5">
                {c.image
                  ? <Image src={c.image} alt={c.name} width={300} height={160} className="w-full h-24 object-cover object-top" />
                  : <div className="w-full h-24 flex items-center justify-center text-2xl font-black" style={{ background: "linear-gradient(135deg, #8B5CF6, #EC4899)" }}>{initials(c.name)}</div>}
                <div className="p-2"><div className="text-sm font-bold truncate">{c.name}</div><div className="text-[11px] text-[#9CA3AF]">Picked {count}×</div></div>
              </Link>); })}</div>}
        </div>
        <div className="glass rounded-2xl p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-black flex items-center gap-2"><Activity size={18} className="text-[#38BDF8]" /> Activity History</h2>
            <Link href="/history" className="text-xs text-[#A78BFA] font-bold">View All →</Link>
          </div>
          {myBattles.length === 0 ? <p className="text-sm text-[#9CA3AF] mt-3">No activity yet — your battles and votes will show up here.</p> :
            <div className="space-y-2 mt-3">{myBattles.map((b) => { const won = (b.winner === "A" ? b.teamA : b.teamB).playerIds.includes(user.id); return (
              <div key={b.id} className="flex items-center justify-between bg-white/5 rounded-xl px-4 py-2.5 text-sm">
                <span>{won ? "Won" : "Lost"} vs {b.teamA.playerIds.includes(user.id) ? b.teamB.name : b.teamA.name} — MVP {mvpName(b)}</span>
                <span className="text-[#9CA3AF] text-xs">{new Date(b.createdAt).toLocaleDateString()}</span>
              </div>); })}</div>}
        </div>
      </div>
    </div>
  );
}
