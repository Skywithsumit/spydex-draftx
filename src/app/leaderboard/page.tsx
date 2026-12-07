"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Trophy } from "lucide-react";
import { getBattles, useBrowserValue, computeStatsForBattles, type PlayerStats, type BattleRecord } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { fetchAllBattles, fetchGuestProfileIds } from "@/lib/supabase";
import { UNIVERSES } from "@/lib/data";
import { allCharacters } from "@/lib/store";
import { universeName } from "@/lib/data";

export default function LeaderboardPage() {
  const [tab, setTab] = useState<"global" | "weekly" | "monthly">("global");
  const [universe, setUniverse] = useState("all");
  const { mode } = useAuth();
  const localBattles = useBrowserValue("battles", () => getBattles(), []);
  const [sbBattles, setSbBattles] = useState<BattleRecord[]>([]);
  const [sbLoaded, setSbLoaded] = useState(false);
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
  const list: PlayerStats[] = useMemo(() => {
    const days = tab === "weekly" ? 7 : tab === "monthly" ? 30 : Infinity;
    let filtered = battles.filter((b) => days === Infinity || now - new Date(b.createdAt).getTime() < days * 86400000);
    if (universe !== "all") {
      filtered = filtered.filter((b) => [...b.teamA.characterIds, ...b.teamB.characterIds].some((id) => allCharacters().find((c) => c.id === id)?.universe === universe));
    }
    return computeStatsForBattles(filtered, undefined, { excludeGuests: true, guestIds });
  }, [battles, tab, universe, now, guestIds]);
  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <h1 className="text-3xl font-black flex items-center gap-2"><Trophy className="text-[#F59E0B]" /> Leaderboard</h1>
      <p className="text-[#9CA3AF] mt-2 text-sm">Computed from verified stored battle records. Win = 100 XP, loss = 25 XP. Ties are broken by wins, then battles, then name.{mode === "supabase" ? " Live from Supabase (latest 200 battles)." : ""}</p>
      {mode === "supabase" && !sbLoaded && <p className="text-sm text-[#9CA3AF] mt-4">Loading battles from Supabase…</p>}
      <div className="flex flex-wrap gap-2 mt-6">
        {(["global", "weekly", "monthly"] as const).map((t) => <button key={t} onClick={() => setTab(t)} className={`rounded-lg px-4 py-2 text-sm font-bold capitalize ${tab === t ? "gradient-bg" : "bg-white/10"}`}>{t}</button>)}
        <select value={universe} onChange={(e) => setUniverse(e.target.value)} className="bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm ml-auto"><option value="all">All universes</option>{UNIVERSES.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
      </div>
      {universe !== "all" && <p className="text-sm text-[#A78BFA] mt-3 font-bold">{universeName(universe)} leaderboard · {tab}</p>}
      <div className="glass rounded-2xl mt-4 divide-y divide-white/5">
        {list.length === 0 ? <p className="p-6 text-[#9CA3AF] text-sm">No battles recorded yet for this board. <Link href="/create" className="text-[#A78BFA] font-bold">Play a battle →</Link></p> :
          list.map((p, i) => (
            <Link key={p.userId} href={`/profile/${p.userId}`} className="flex items-center gap-4 p-4 hover:bg-white/5">
              <span className={`font-black w-8 text-center text-lg ${i === 0 ? "text-[#F59E0B]" : i === 1 ? "text-gray-300" : i === 2 ? "text-amber-600" : ""}`}>{i + 1}</span>
              <span className="w-9 h-9 rounded-full gradient-bg flex items-center justify-center text-xs font-bold">{p.username.slice(0, 2).toUpperCase()}</span>
              <span className="font-bold flex-1">{p.username}</span>
              <span className="text-sm text-[#9CA3AF] hidden sm:inline">{p.battles} battle{p.battles === 1 ? "" : "s"} · {p.wins}W · {p.battles ? Math.round((p.wins / p.battles) * 100) : 0}% win</span>
              <span className="font-black text-[#A78BFA]">{p.xp} XP</span>
            </Link>
          ))}
      </div>
    </div>
  );
}
