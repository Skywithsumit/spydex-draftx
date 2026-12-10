"use client";
export const dynamic = "force-dynamic";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { getBattle, getVotes, getSession, castVote, closeVoting, useBrowserValue, type BattleRecord, type Vote } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { fetchBattleById, rpcCastVote, rpcCloseVoting } from "@/lib/supabase";
import { subscribeToBattle } from "@/lib/realtime";

const CATEGORIES: { id: Vote["category"]; label: string; desc: string }[] = [
  { id: "team", label: "Best Overall Team", desc: "Which team was stronger on paper?" },
  { id: "strategy", label: "Best Draft Strategy", desc: "Which side drafted smarter?" },
  { id: "pick", label: "Best Character Selection", desc: "Which side picked the standout character?" },
];

const VOTE_ERRORS: Record<string, string> = {
  "not-logged-in": "Log in to vote.",
  "no-self-vote": "No self-voting — you can't vote for your own team.",
  "already-voted": "You already voted in this category (one vote per category).",
  "votes-closed": "Voting is closed for this battle.",
  "battle-not-found": "Battle not found.",
  "not-a-participant": "Only a participant can close voting.",
  "supabase-not-configured": "Supabase is not configured.",
};

export default function ResultsPage() {
  const params = useParams(); const id = String(params.id || "");
  // All hooks before any early return (rules-of-hooks). State is initialised
  // lazily from localStorage so the page never needs a setState-in-effect.
  const { user: authUser, loading, mode } = useAuth();
  const localBattle: BattleRecord | null = useBrowserValue(`battle-${id}`, () => getBattle(id) || null, null);
  const localVotes: Vote[] = useBrowserValue("votes", () => getVotes(), []);
  const localUserId: string | null = useBrowserValue("session-id", () => getSession()?.id || null, null);
  const [sbData, setSbData] = useState<{ battle: BattleRecord; votes: Vote[] } | null>(null);
  const [sbLoaded, setSbLoaded] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (mode !== "supabase") return;
    let cancelled = false;
    const load = async () => { const r = await fetchBattleById(id); if (!cancelled) { setSbData(r); setSbLoaded(true); } };
    void load();
    const unsub = subscribeToBattle(id, () => void load());
    const t = setInterval(load, 10000); // fallback poll if Realtime is unavailable
    return () => { cancelled = true; unsub(); clearInterval(t); };
  }, [mode, id]);

  const battle: BattleRecord | null = mode === "supabase" ? sbData?.battle || null : localBattle;
  const votes: Vote[] = mode === "supabase" ? sbData?.votes || [] : localVotes;
  const userId: string | null = mode === "supabase" ? authUser?.id || null : localUserId;
  if (mode === "supabase" && !sbLoaded) return <p className="text-center py-20 text-muted">Loading results from Supabase…</p>;
  if (!battle) return <div className="mx-auto max-w-3xl px-4 py-20 text-center"><h1 className="text-2xl font-black">Results not found</h1><Link href="/history" className="text-accent font-bold">View history →</Link></div>;
  const closed = battle.votesClosed || false;
  const isParticipant = userId ? [...battle.teamA.playerIds, ...battle.teamB.playerIds].includes(userId) : false;
  const myTeam: "A" | "B" | null = userId ? (battle.teamA.playerIds.includes(userId) ? "A" : battle.teamB.playerIds.includes(userId) ? "B" : null) : null;
  const vote = async (cat: Vote["category"], choice: "A" | "B") => {
    if (mode === "supabase") {
      setBusy(true);
      const res = await rpcCastVote(battle.id, cat, choice);
      setBusy(false);
      if (!res.ok) { setErr(VOTE_ERRORS[res.error || ""] || `Vote rejected by the server: ${res.error}`); return; }
      setErr("");
      const r = await fetchBattleById(battle.id); if (r) setSbData(r);
      return;
    }
    const error = castVote(battle.id, userId, cat, choice);
    if (error) { setErr(VOTE_ERRORS[error] || error); return; }
    setErr("");
  };
  const counts = (cat: Vote["category"]) => { const vs = votes.filter((v) => v.battleId === battle.id && v.category === cat); return { A: vs.filter((v) => v.choice === "A").length, B: vs.filter((v) => v.choice === "B").length, total: vs.length }; };
  const doClose = async () => {
    if (mode === "supabase") {
      setBusy(true);
      const res = await rpcCloseVoting(battle.id);
      setBusy(false);
      if (!res.ok) { setErr(VOTE_ERRORS[res.error || ""] || `Could not close voting: ${res.error}`); return; }
      setErr("");
      const r = await fetchBattleById(battle.id); if (r) setSbData(r);
      return;
    }
    if (closeVoting(battle.id, userId)) setErr("");
    else setErr("Only a logged-in participant can close voting.");
  };
  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <h1 className="text-3xl font-black">Battle Results</h1>
      {mode === "supabase" && <p className="text-xs text-green-300 mt-2">● Live from Supabase — votes are enforced server-side (cast_vote RPC).</p>}
      <div className="glass rounded-2xl p-6 mt-6 text-center">
        <p className="text-sm text-muted">{battle.winner === "D" ? "Draw (official result)" : battle.mode === "auction" ? "Power Scaling winner (official result)" : "Simulator winner (official result)"}</p>
        <p className="text-2xl font-black mt-1">{battle.winner === "D" ? <>Draw — {battle.teamA.name} vs {battle.teamB.name} <span className="gradient-text">({battle.aPoints}–{battle.bPoints})</span></> : <>Team {battle.winner} — {battle.winner === "A" ? battle.teamA.name : battle.teamB.name} <span className="gradient-text">({battle.aPoints}–{battle.bPoints})</span></>}</p>
        <p className="text-sm text-muted mt-2">MVP: <b className="text-white">{battle.mvp}</b></p>
        <p className="text-sm text-muted mt-3">{battle.explanation}</p>
        <Link href={`/battle/${battle.id}`} className="text-accent font-bold text-sm mt-3 inline-block">Replay the battle arena →</Link>
      </div>
      <h2 className="text-xl font-black mt-10">Community Voting</h2>
      <p className="text-sm text-muted mt-1">Community votes are separate from the simulator winner. No self-voting, one vote per category. Results stay hidden until voting closes.</p>
      {!loading && !userId && <p className="text-sm text-amber-300 mt-3">Log in to vote. <Link href="/login" className="font-bold underline">Log in →</Link></p>}
      {isParticipant && <p className="text-sm text-muted mt-3">You played on Team {myTeam} — you can vote for the other team only.</p>}
      {err && <p className="text-sm text-[#fecaca] mt-3">{err}</p>}
      <div className="space-y-4 mt-4">
        {CATEGORIES.map((cat) => {
          const c = counts(cat.id);
          const myVote = votes.find((v) => v.battleId === battle.id && v.category === cat.id && v.voterId === userId);
          return (
            <div key={cat.id} className="glass rounded-2xl p-5">
              <h3 className="font-black">{cat.label}</h3><p className="text-xs text-muted">{cat.desc}</p>
              {closed ? (
                <div className="mt-3 space-y-2">
                  <div className="flex justify-between text-sm"><span>Team A — {battle.teamA.name}</span><b>{c.A} vote{c.A === 1 ? "" : "s"}</b></div>
                  <div className="h-2 rounded bg-white/10 overflow-hidden"><div className="h-full bg-[#f2a0bc]" style={{ width: `${c.total ? (c.A / c.total) * 100 : 0}%` }} /></div>
                  <div className="flex justify-between text-sm"><span>Team B — {battle.teamB.name}</span><b>{c.B} vote{c.B === 1 ? "" : "s"}</b></div>
                  <div className="h-2 rounded bg-white/10 overflow-hidden"><div className="h-full bg-[#edf0f3]" style={{ width: `${c.total ? (c.B / c.total) * 100 : 0}%` }} /></div>
                  <p className="text-xs text-muted">{c.total} total votes · Winner: {c.A === c.B ? "Tie" : c.A > c.B ? "Team A" : "Team B"}</p>
                </div>
              ) : (
                <div className="flex flex-wrap gap-3 mt-3">
                  {(["A", "B"] as const).map((t) => (
                    <button key={t} disabled={!userId || !!myVote || myTeam === t || busy} onClick={() => vote(cat.id, t)} className="flex-1 min-w-40 gradient-bg rounded-lg py-2.5 text-sm font-bold disabled:opacity-40">
                      {myVote ? (myVote.choice === t ? `✓ Your vote — Team ${t}` : `Team ${t}`) : `Vote Team ${t} — ${t === "A" ? battle.teamA.name : battle.teamB.name}`}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {!closed && isParticipant && <button onClick={doClose} disabled={busy} className="mt-6 glass rounded-lg px-6 py-3 font-bold disabled:opacity-50">Close voting & reveal results</button>}
      {!closed && !isParticipant && <p className="text-sm text-muted mt-6">Results are revealed when a participant closes voting.</p>}
      {closed && <p className="text-sm text-[#86efac] mt-4">Voting is closed — results above are final.</p>}
    </div>
  );
}
