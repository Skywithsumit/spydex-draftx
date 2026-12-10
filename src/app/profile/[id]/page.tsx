"use client";
export const dynamic = "force-dynamic";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { getSession, getUsers, computeStats, getBattles, earnedAchievements, earnedAchievementsFor, ACHIEVEMENTS, allCharacters, useBrowserValue, levelForXp, type User, type BattleRecord } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { fetchProfile, fetchProfileByUsername, fetchBattlesForUser, fetchLeaderboard, type DbProfile } from "@/lib/supabase";
import UserAvatar from "@/components/UserAvatar";
import XpProgress from "@/components/XpProgress";
import AvatarUploader from "@/components/AvatarUploader";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function ProfilePage() {
  const params = useParams(); const id = String(params.id || "");
  const { user: authUser, mode, refresh } = useAuth();
  // Defect 6: profiles resolve by username as well as UUID — exact match
  // first, then case-insensitive ("sumit" finds "Sumit"). Local mode
  // matches the same way against the local users list.
  const localUser: User | null = useBrowserValue(`profile-${id}`, () => getUsers().find((u) => u.id === id || u.username.toLowerCase() === id.toLowerCase()) || null, null);
  const sessionUser: User | null = useBrowserValue("session", () => getSession(), null);
  const localBattles: BattleRecord[] = useBrowserValue("battles", () => getBattles(), []);
  const [sbProfile, setSbProfile] = useState<DbProfile | null>(null);
  const [sbBattles, setSbBattles] = useState<BattleRecord[]>([]);
  const [sbStats, setSbStats] = useState<{ battles: number; wins: number; losses: number; xp: number } | null>(null);
  const [sbLoaded, setSbLoaded] = useState(false);
  // Re-fetch the Supabase profile after a photo upload (AvatarUploader).
  const [profileTick, setProfileTick] = useState(0);
  useEffect(() => {
    if (mode !== "supabase") return;
    let cancelled = false;
    (async () => {
      // UUIDs look up by id; anything else is a username (a username can
      // never be a UUID — usernames are 3–20 characters).
      const p = UUID_RE.test(id) ? await fetchProfile(id) : await fetchProfileByUsername(id);
      if (cancelled) return;
      if (!p) { setSbProfile(null); setSbBattles([]); setSbStats(null); setSbLoaded(true); return; }
      const [b, lb] = await Promise.all([fetchBattlesForUser(p.id), fetchLeaderboard()]);
      if (!cancelled) { setSbProfile(p); setSbBattles(b); setSbStats(lb.find((s) => s.userId === p.id) || null); setSbLoaded(true); }
    })();
    return () => { cancelled = true; };
  }, [mode, id, profileTick]);

  if (mode === "supabase" && !sbLoaded) return <p className="text-center py-20 text-muted">Loading profile from Supabase…</p>;
  const user = mode === "supabase"
    ? sbProfile ? { id: sbProfile.id, username: sbProfile.username, email: "Supabase account", avatarColor: sbProfile.avatar_color || "#f2a0bc", avatarUrl: sbProfile.avatar_url, createdAt: sbProfile.created_at, isAdmin: sbProfile.is_admin, isGuest: Boolean(sbProfile.is_guest) } : null
    : localUser;
  const isOwn = user ? (mode === "supabase" ? authUser?.id === user.id : sessionUser?.id === user.id) : false;
  const battles = mode === "supabase" ? sbBattles : localBattles;
  if (!user) return <div className="mx-auto max-w-3xl px-4 py-20 text-center"><h1 className="text-2xl font-black">Player not found</h1><p className="text-muted mt-2">{mode === "supabase" ? "No profile with that username or id exists in the database." : "This profile only exists in this browser in local mode."}</p><Link href="/leaderboard" className="text-accent font-bold">Leaderboard →</Link></div>;
  const stats = mode === "supabase"
    ? sbStats || { battles: 0, wins: 0, losses: 0, draws: 0, xp: 0 }
    : computeStats().find((s) => s.userId === user.id) || { battles: 0, wins: 0, losses: 0, draws: 0, xp: 0 };
  const lvl = user.isGuest ? null : levelForXp(stats.xp);
  const myBattles = battles.filter((b) => [...b.teamA.playerIds, ...b.teamB.playerIds].includes(user.id));
  const earned = mode === "supabase" ? earnedAchievementsFor(battles, user.id, allCharacters()) : earnedAchievements(user.id);
  const favChars = new Map<string, number>();
  for (const b of myBattles) { const t = b.teamA.playerIds.includes(user.id) ? b.teamA : b.teamB; t.characterIds.forEach((cid) => favChars.set(cid, (favChars.get(cid) || 0) + 1)); }
  const fav = [...favChars.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([cid, n]) => ({ c: allCharacters().find((x) => x.id === cid), n })).filter((x) => x.c);
  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <div className="flex items-center gap-4">
        <UserAvatar name={user.username} color={user.avatarColor} avatarUrl={user.avatarUrl} size={80} rounded="rounded-2xl" />
        <div>
          <h1 className="text-3xl font-black">{user.username}</h1>
          <p className="text-muted text-sm">{user.email} · Joined {new Date(user.createdAt).toLocaleDateString()}{mode === "supabase" && user.isAdmin ? " · Admin" : ""}</p>
          {lvl && <div className="mt-2"><XpProgress xp={stats.xp} /></div>}
        </div>
      </div>
      {isOwn && !user.isGuest && (
        <div className="glass rounded-2xl p-5 mt-6">
          <AvatarUploader onChanged={() => { refresh(); setProfileTick((t) => t + 1); }} />
        </div>
      )}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-8">
        {[["Battles", stats.battles], ["Wins", stats.wins], ["Win %", stats.battles ? `${Math.round((stats.wins / stats.battles) * 100)}%` : "—"], ["XP", stats.xp]].map(([l, v]) => <div key={l} className="glass rounded-2xl p-4"><div className="text-2xl font-black">{v}</div><div className="text-xs text-muted">{l}</div></div>)}
      </div>
      <h2 className="font-black text-xl mt-8">Favourite Characters</h2>
      {fav.length === 0 ? <p className="text-sm text-muted mt-2">No drafted characters yet.</p> :
        <div className="flex flex-wrap gap-2 mt-3">{fav.map(({ c, n }) => <Link key={c!.id} href={`/character/${c!.id}`} className="glass rounded-full px-4 py-2 text-sm font-bold">{c!.name} · picked {n}×</Link>)}</div>}
      <h2 className="font-black text-xl mt-8">Achievements</h2>
      <div className="flex flex-wrap gap-2 mt-3">{ACHIEVEMENTS.map((a) => <span key={a.id} className={`rounded-full px-4 py-2 text-sm font-bold ${earned.includes(a.id) ? "bg-[#f2a0bc]/25 text-accent" : "bg-white/5 text-muted opacity-60"}`}>{earned.includes(a.id) ? "✓ " : ""}{a.name}</span>)}</div>
      <h2 className="font-black text-xl mt-8">Recent Battles</h2>
      {myBattles.length === 0 ? <p className="text-sm text-muted mt-2">No battles yet.</p> :
        <div className="space-y-2 mt-3">{myBattles.slice(0, 8).map((b) => { const isDraw = b.winner === "D"; const won = !isDraw && (b.winner === "A" ? b.teamA : b.teamB).playerIds.includes(user.id); return (
          <Link key={b.id} href={`/results/${b.id}`} className="flex justify-between bg-white/5 rounded-xl px-4 py-3 hover:bg-white/10 text-sm"><span className="font-bold">{b.teamA.name} vs {b.teamB.name}</span><span className={`font-black ${isDraw ? "text-[#fcd34d]" : won ? "text-[#86efac]" : "text-[#fecaca]"}`}>{isDraw ? "DRAW" : won ? "WIN" : "LOSS"} {b.aPoints}–{b.bPoints}</span></Link>); })}</div>}
    </div>
  );
}
