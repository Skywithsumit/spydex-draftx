"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getBattles, getSession, useBrowserValue, allCharacters, type BattleRecord } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { fetchBattlesForUser } from "@/lib/supabase";

export default function HistoryPage() {
  const { user: authUser, loading, mode } = useAuth();
  const localBattles: BattleRecord[] = useBrowserValue("battles", () => getBattles(), []);
  const localUserId: string | null = useBrowserValue("session-id", () => getSession()?.id || null, null);
  const [sbBattles, setSbBattles] = useState<BattleRecord[]>([]);
  const [sbLoaded, setSbLoaded] = useState(false);
  useEffect(() => {
    if (mode !== "supabase" || !authUser) return;
    let cancelled = false;
    (async () => { const b = await fetchBattlesForUser(authUser.id); if (!cancelled) { setSbBattles(b); setSbLoaded(true); } })();
    return () => { cancelled = true; };
  }, [mode, authUser]);
  const battles = mode === "supabase" ? sbBattles : localBattles;
  const userId: string | null = mode === "supabase" ? authUser?.id || null : localUserId;
  const mvpName = (b: BattleRecord) => allCharacters().find((c) => c.id === b.mvp)?.name || b.mvp;
  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <h1 className="text-3xl font-black">Battle <span className="gradient-text">History</span></h1>
      <p className="text-muted mt-2 text-sm">{mode === "supabase" ? "Your battles from Supabase, newest first." : "Every battle stored in this browser, newest first."}</p>
      {mode === "supabase" && !sbLoaded && <p className="text-sm text-muted mt-6">Loading your battles from Supabase…</p>}
      {mode === "supabase" && !loading && !authUser && <p className="text-sm text-amber-300 mt-6">Log in to see your battle history. <Link href="/login" className="font-bold underline">Log in →</Link></p>}
      {battles.length === 0 ? (
        <div className="glass rounded-2xl p-8 mt-6 text-center"><p className="text-muted">No battles yet.</p><Link href="/create" className="gradient-bg rounded-lg px-6 py-3 font-black inline-block mt-4">Create your first battle</Link></div>
      ) : (
        <div className="space-y-3 mt-6">{battles.map((b) => {
          const mine = userId ? [...b.teamA.playerIds, ...b.teamB.playerIds].includes(userId) : false;
          // A draw (winner "D") is neither a win nor a loss — it used to
          // render as a loss for team A members (the ternary fell through
          // to team B). DRAW in amber, +50 XP each (§26).
          const isDraw = b.winner === "D";
          const won = mine && !isDraw && (b.winner === "A" ? b.teamA : b.teamB).playerIds.includes(userId!);
          return (
            <div key={b.id} className="glass rounded-2xl p-5 flex flex-wrap items-center gap-4">
              <div className="flex-1 min-w-52">
                <div className="font-bold">{b.teamA.name} <span className="gradient-text">vs</span> {b.teamB.name}</div>
                <div className="text-xs text-muted mt-1">{new Date(b.createdAt).toLocaleString()} · Room {b.roomCode} · MVP {mvpName(b)}</div>
              </div>
              <span className="font-black text-lg">{b.aPoints}–{b.bPoints}</span>
              {mine && <span className={`text-sm font-black ${isDraw ? "text-[#fcd34d]" : won ? "text-[#86efac]" : "text-[#fecaca]"}`}>{isDraw ? "DRAW" : won ? "WIN" : "LOSS"}</span>}
              <div className="flex gap-2"><Link href={`/battle/${b.id}`} className="bg-white/10 rounded-lg px-4 py-2 text-sm font-bold">Arena</Link><Link href={`/results/${b.id}`} className="gradient-bg rounded-lg px-4 py-2 text-sm font-bold">Results</Link></div>
            </div>
          );
        })}</div>
      )}
    </div>
  );
}
