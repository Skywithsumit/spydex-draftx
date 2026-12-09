"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Trophy } from "lucide-react";
import { getBattles, getUsers, useBrowserValue, computeStatsForBattles, soloXpForUser, levelForXp, type PlayerStats, type BattleRecord } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { fetchAllBattles, fetchGuestProfileIds, fetchAllProfiles, fetchLeaderboard, type DbLeaderboardRow } from "@/lib/supabase";
import { UNIVERSES } from "@/lib/data";
import { allCharacters } from "@/lib/store";
import { universeName } from "@/lib/data";
import UserAvatar from "@/components/UserAvatar";

export default function LeaderboardPage() {
  const [tab, setTab] = useState<"global" | "weekly" | "monthly">("global");
  const [universe, setUniverse] = useState("all");
  const { mode } = useAuth();
  const localBattles = useBrowserValue("battles", () => getBattles(), []);
  const localUsers = useBrowserValue("users", () => getUsers(), []);
  const [sbBattles, setSbBattles] = useState<BattleRecord[]>([]);
  const [sbLoaded, setSbLoaded] = useState(false);
  // Global board, Supabase mode: player_statistics Top 100 — the same XP
  // the profile and dashboard show (defect 3: the page used to derive
  // standings from the latest 200 battles, so solo XP never appeared and
  // the board disagreed with profile/dashboard XP by construction).
  const [sbBoard, setSbBoard] = useState<DbLeaderboardRow[]>([]);
  const [sbBoardLoaded, setSbBoardLoaded] = useState(false);
  useEffect(() => {
    if (mode !== "supabase") return;
    let cancelled = false;
    (async () => { const rows = await fetchLeaderboard(); if (!cancelled) { setSbBoard(rows); setSbBoardLoaded(true); } })();
    return () => { cancelled = true; };
  }, [mode]);
  const [guestIds, setGuestIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (mode !== "supabase") return;
    let cancelled = false;
    (async () => { const b = await fetchAllBattles(); if (!cancelled) { setSbBattles(b); setSbLoaded(true); } })();
    return () => { cancelled = true; };
  }, [mode]);
  // Anonymous guests play in the DB too — keep them off the leaderboard
  // (levels and the board are for logged-in players). Local guests are
  // excluded by computeStatsForBattles itself via the users list.
  useEffect(() => {
    if (mode !== "supabase") return;
    let cancelled = false;
    (async () => { const ids = await fetchGuestProfileIds(); if (!cancelled) setGuestIds(new Set(ids)); })();
    return () => { cancelled = true; };
  }, [mode]);
  const battles = mode === "supabase" ? sbBattles : localBattles;
  const [now] = useState(() => Date.now());
  // Profile photos for the board (Supabase mode: profiles table; local
  // mode reads the local users list in the memo below).
  const [sbAvatars, setSbAvatars] = useState<Map<string, { url: string | null; color: string }>>(new Map());
  useEffect(() => {
    if (mode !== "supabase") return;
    let cancelled = false;
    (async () => { const ps = await fetchAllProfiles(); if (!cancelled) setSbAvatars(new Map(ps.map((p) => [p.id, { url: p.avatar_url, color: p.avatar_color || "#8B5CF6" }]))); })();
    return () => { cancelled = true; };
  }, [mode]);
  const list: (PlayerStats & { avatarUrl?: string | null; avatarColor?: string })[] = useMemo(() => {
    // Supabase-mode global board (no universe filter): player_statistics
    // Top 100 — includes battle, Daily Draft and Solo Role Draft XP, so the
    // board agrees with profile/dashboard XP for the same user. Guests are
    // excluded (levels and the board are for logged-in players).
    if (mode === "supabase" && tab === "global" && universe === "all") {
      return sbBoard
        .filter((r) => !guestIds.has(r.userId))
        .map((r) => {
          const sb = sbAvatars.get(r.userId);
          return { userId: r.userId, username: r.username, battles: r.battles, wins: r.wins, losses: r.losses, xp: r.xp, avatarUrl: r.avatarUrl ?? sb?.url ?? null, avatarColor: sb?.color ?? "#8B5CF6" };
        });
    }
    const days = tab === "weekly" ? 7 : tab === "monthly" ? 30 : Infinity;
    let filtered = battles.filter((b) => days === Infinity || now - new Date(b.createdAt).getTime() < days * 86400000);
    if (universe !== "all") {
      filtered = filtered.filter((b) => [...b.teamA.characterIds, ...b.teamB.characterIds].some((id) => allCharacters().find((c) => c.id === id)?.universe === universe));
    }
    const rows = computeStatsForBattles(filtered, undefined, { excludeGuests: true, guestIds });
    // Solo Role Draft XP counts on the board — but only on the unfiltered
    // global board: a solo draft has no universe and no battle date, so it
    // cannot honestly be attributed to a weekly/monthly/universe slice.
    // (Local mode only: in Supabase mode the unfiltered global board reads
    // player_statistics, which already includes solo XP. Weekly/monthly and
    // universe slices stay battle-derived — see the note under the tabs.)
    if (tab === "global" && universe === "all" && mode === "local") {
      for (const r of rows) r.xp += soloXpForUser(r.userId);
      rows.sort((a, b) => b.xp - a.xp || b.wins - a.wins || b.battles - a.battles || a.username.localeCompare(b.username));
    }
    return rows.map((r) => {
      const local = localUsers.find((u) => u.id === r.userId);
      const sb = sbAvatars.get(r.userId);
      return { ...r, avatarUrl: mode === "supabase" ? sb?.url ?? null : local?.avatarUrl ?? null, avatarColor: mode === "supabase" ? sb?.color ?? "#8B5CF6" : local?.avatarColor ?? "#8B5CF6" };
    });
  }, [battles, tab, universe, now, guestIds, mode, sbAvatars, localUsers, sbBoard]);
  const globalFromStats = mode === "supabase" && tab === "global" && universe === "all";
  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <h1 className="text-3xl font-black flex items-center gap-2"><Trophy className="text-[#F59E0B]" /> Leaderboard</h1>
      <p className="text-[#9CA3AF] mt-2 text-sm">{globalFromStats
        ? "Top 100 from player statistics — the same XP shown on your profile and dashboard. Win = 100 XP, loss = 25 XP. Solo Role Drafts (+25, +50 extra for beating the Boss) and Daily Drafts count here too. Ties are broken by wins, then battles, then name. Live from Supabase."
        : "Computed from verified stored battle records. Win = 100 XP, loss = 25 XP. Solo Role Drafts add +25 XP (+50 extra for beating the Boss) on the global board. Ties are broken by wins, then battles, then name."}{mode === "supabase" && !globalFromStats ? " Live from Supabase (latest 200 battles)." : ""}</p>
      {tab !== "global" && (
        <p className="text-sm text-[#A78BFA] mt-2 font-bold">Battle XP only — Solo Role Draft and Daily Draft XP are not counted in weekly/monthly boards yet. Those need a server-side windowed query (audit Phase 1.2), so this tab shows battle XP only rather than a made-up number.</p>
      )}
      {universe !== "all" && (
        <p className="text-sm text-[#A78BFA] mt-2 font-bold">Universe slice counts battle XP only — player statistics have no per-universe breakdown.</p>
      )}
      {mode === "supabase" && globalFromStats && !sbBoardLoaded && <p className="text-sm text-[#9CA3AF] mt-4">Loading leaderboard from Supabase…</p>}
      {mode === "supabase" && !globalFromStats && !sbLoaded && <p className="text-sm text-[#9CA3AF] mt-4">Loading battles from Supabase…</p>}
      <div className="flex flex-wrap gap-2 mt-6">
        {(["global", "weekly", "monthly"] as const).map((t) => <button key={t} onClick={() => setTab(t)} className={`rounded-lg px-4 py-2 text-sm font-bold capitalize ${tab === t ? "gradient-bg" : "bg-white/10"}`}>{t}</button>)}
        <select value={universe} onChange={(e) => setUniverse(e.target.value)} className="bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm ml-auto"><option value="all">All universes</option>{UNIVERSES.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
      </div>
      {universe !== "all" && <p className="text-sm text-[#A78BFA] mt-3 font-bold">{universeName(universe)} leaderboard · {tab}</p>}
      <div className="glass rounded-2xl mt-4 divide-y divide-white/5">
        {list.length === 0 ? <p className="p-6 text-[#9CA3AF] text-sm">No battles recorded yet for this board. <Link href="/create" className="text-[#A78BFA] font-bold">Play a battle →</Link></p> :
          list.map((p, i) => (
            <Link key={p.userId} href={`/profile/${encodeURIComponent(p.username)}`} className="flex items-center gap-4 p-4 hover:bg-white/5">
              <span className={`font-black w-8 text-center text-lg ${i === 0 ? "text-[#F59E0B]" : i === 1 ? "text-gray-300" : i === 2 ? "text-amber-600" : ""}`}>{i + 1}</span>
              <UserAvatar name={p.username} color={p.avatarColor || "#8B5CF6"} avatarUrl={p.avatarUrl} size={36} />
              <span className="font-bold flex-1">{p.username}</span>
              <span className="hidden sm:inline rounded-full border border-[#F59E0B]/40 bg-[#F59E0B]/20 px-2 py-0.5 text-xs font-black text-[#FCD34D]">Lv {levelForXp(p.xp).level}</span>
              <span className="text-sm text-[#9CA3AF] hidden sm:inline">{p.battles} battle{p.battles === 1 ? "" : "s"} · {p.wins}W · {p.battles ? Math.round((p.wins / p.battles) * 100) : 0}% win</span>
              <span className="font-black text-[#A78BFA]">{p.xp} XP</span>
            </Link>
          ))}
      </div>
    </div>
  );
}
