"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Swords, Users, Trophy, Award, Star, Activity } from "lucide-react";
import { getSession, getBattles, computeStats, earnedAchievements, earnedAchievementsFor, ACHIEVEMENTS, useBrowserValue, favouriteAnime, favouriteCharacters, favouriteAnimeFor, favouriteCharactersFor, allCharacters, initials, type User, type BattleRecord, type PlayerStats } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { fetchBattlesForUser, fetchLeaderboard } from "@/lib/supabase";
import { universeName } from "@/lib/data";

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
  if (!user) return <p className="text-center py-20 text-[#9CA3AF]">Redirecting to login…</p>;
  const battles = mode === "supabase" ? sbBattles : localBattles;
  const stats = mode === "supabase"
    ? sbStats || { userId: user.id, username: user.username, battles: 0, wins: 0, losses: 0, xp: 0 }
    : computeStats().find((s) => s.userId === user.id) || { battles: 0, wins: 0, losses: 0, xp: 0 };
  const winPct = stats.battles ? Math.round((stats.wins / stats.battles) * 100) : 0;
  const myBattles = battles.filter((b) => [...b.teamA.playerIds, ...b.teamB.playerIds].includes(user.id)).slice(0, 5);
  const earned = mode === "supabase" ? earnedAchievementsFor(battles, user.id, allCharacters()) : earnedAchievements(user.id);
  const favAnime = mode === "supabase"
    ? favouriteAnimeFor(battles, user.id, allCharacters())
    : favouriteAnime(user.id) || (localUser as User | null)?.favouriteAnime;
  const favChars = mode === "supabase" ? favouriteCharactersFor(battles, user.id, 4) : favouriteCharacters(user.id, 4);
  const mvpName = (b: BattleRecord) => allCharacters().find((c) => c.id === b.mvp)?.name || b.mvp;
  const statCards = [
    { label: "Total Battles", value: stats.battles }, { label: "Wins", value: stats.wins }, { label: "Losses", value: stats.losses },
    { label: "Win %", value: `${winPct}%` }, { label: "Experience (XP)", value: stats.xp },
  ];
  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <div className="flex flex-wrap items-center gap-4">
        <span className="w-16 h-16 rounded-2xl flex items-center justify-center text-xl font-black" style={{ background: user.avatarColor }}>{initials(user.username)}</span>
        <div><h1 className="text-3xl font-black">Welcome back, {user.username}</h1><p className="text-[#9CA3AF] text-sm">{user.email} · Member since {new Date(user.createdAt).toLocaleDateString()}{mode === "supabase" ? " · Supabase account" : ""}</p></div>
        <div className="ml-auto flex gap-2">
          <Link href="/create" className="gradient-bg rounded-lg px-5 py-2.5 font-bold flex items-center gap-1.5"><Swords size={16} /> Create Battle</Link>
          <Link href="/join" className="glass rounded-lg px-5 py-2.5 font-bold flex items-center gap-1.5"><Users size={16} /> Join Room</Link>
        </div>
      </div>
      {mode === "supabase" && !sbLoaded && <p className="text-sm text-[#9CA3AF] mt-6">Loading your battles from Supabase…</p>}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mt-8">
        {statCards.map((s) => <div key={s.label} className="glass rounded-2xl p-4"><div className="text-2xl font-black">{s.value}</div><div className="text-xs text-[#9CA3AF] mt-1">{s.label}</div></div>)}
      </div>
      <div className="grid md:grid-cols-2 gap-4 mt-6">
        <div className="glass rounded-2xl p-5">
          <h2 className="font-black flex items-center gap-2"><Trophy size={18} className="text-[#F59E0B]" /> Recent Battles</h2>
          {myBattles.length === 0 ? <p className="text-sm text-[#9CA3AF] mt-3">No battles yet. <Link href="/create" className="text-[#A78BFA] font-bold">Start your first battle →</Link></p> :
            <div className="space-y-2 mt-3">{myBattles.map((b) => { const won = (b.winner === "A" ? b.teamA : b.teamB).playerIds.includes(user.id); return (
              <Link key={b.id} href={`/results/${b.id}`} className="flex items-center justify-between bg-white/5 rounded-xl px-4 py-3 hover:bg-white/10">
                <span className="text-sm font-bold">{b.teamA.name} vs {b.teamB.name}</span>
                <span className={`text-sm font-black ${won ? "text-green-400" : "text-red-400"}`}>{won ? "WIN" : "LOSS"} {b.aPoints}–{b.bPoints}</span>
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
          <p className="text-xs text-[#9CA3AF] mt-3">Achievements award XP only — no purchases, no money prizes.</p>
        </div>
      </div>
      <div className="grid md:grid-cols-2 gap-4 mt-6">
        <div className="glass rounded-2xl p-5">
          <h2 className="font-black flex items-center gap-2"><Star size={18} className="text-[#F59E0B]" /> Favourites</h2>
          <p className="text-sm text-[#9CA3AF] mt-3">Favourite anime: <b className="text-white">{favAnime ? universeName(favAnime) : "— (draft a battle to find out)"}</b></p>
          {favChars.length === 0 ? <p className="text-sm text-[#9CA3AF] mt-2">No favourite characters yet.</p> :
            <div className="flex flex-wrap gap-2 mt-3">{favChars.map(({ id, count }) => { const c = allCharacters().find((x) => x.id === id); if (!c) return null; return <Link key={id} href={`/character/${id}`} className="glass rounded-full px-4 py-2 text-sm font-bold">{c.name} · picked {count}×</Link>; })}</div>}
        </div>
        <div className="glass rounded-2xl p-5">
          <h2 className="font-black flex items-center gap-2"><Activity size={18} className="text-[#38BDF8]" /> Activity History</h2>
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
