// Battle page — presentation only. The simulator result (winner, scores,
// MVP, rounds) is computed in src/lib/simulator.ts and NEVER changed here:
// this file only animates how it is revealed — VS clash intro, rounds one
// at a time (with a skip), and a winner celebration at the end.
"use client";
export const dynamic = "force-dynamic";
import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Trophy, Swords, Crown, FastForward, Sparkles } from "lucide-react";
import { getBattle, allCharacters, useBrowserValue, type BattleRecord } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { fetchBattleById } from "@/lib/supabase";
import { subscribeToBattle } from "@/lib/realtime";
import { overallRating } from "@/lib/rating";
import { Avatar } from "@/components/CharacterCard";
import { playCue, unlockAudio } from "@/lib/sound";

function TeamCol({ title, ids, winner, from }: { title: string; ids: string[]; winner: boolean; from: "left" | "right" }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      initial={reduce ? { opacity: 1 } : { opacity: 0, x: from === "left" ? -60 : 60 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ type: "spring", stiffness: 160, damping: 20 }}
      className={`glass rounded-2xl p-5 flex-1 ${winner ? "border-[#F59E0B]/60" : ""}`}
    >
      <h3 className="font-black flex items-center gap-2">{title} {winner && <Crown size={18} className="text-[#F59E0B]" />}</h3>
      <div className="space-y-3 mt-4">{ids.map((id) => { const c = allCharacters().find((x) => x.id === id); if (!c) return null; return (
        <div key={id} className="flex items-center gap-3"><Avatar name={c.name} color="#8B5CF6" size={44} image={c.image} /><div className="min-w-0"><div className="font-bold text-sm truncate">{c.name}</div><div className="text-xs text-[#A5A5BC]">{c.form}</div></div><span className="ml-auto font-num font-bold text-lg gradient-text">{overallRating(c.stats)}</span></div>
      ); })}</div>
    </motion.div>
  );
}

export default function BattlePage() {
  const params = useParams(); const id = String(params.id || "");
  const { mode } = useAuth();
  const localBattle: BattleRecord | null = useBrowserValue(`battle-${id}`, () => getBattle(id) || null, null);
  const [sbBattle, setSbBattle] = useState<BattleRecord | null>(null);
  const [sbLoaded, setSbLoaded] = useState(false);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (mode !== "supabase") return;
    let cancelled = false;
    const load = async () => { const r = await fetchBattleById(id); if (!cancelled) { setSbBattle(r?.battle || null); setSbLoaded(true); } };
    void load();
    const unsub = subscribeToBattle(id, () => void load());
    return () => { cancelled = true; unsub(); };
  }, [mode, id]);
  const battle: BattleRecord | null = mode === "supabase" ? sbBattle : localBattle;
  const [revealed, setRevealed] = useState(0);
  // VS clash intro: plays once when the battle loads (sound only if a
  // gesture already unlocked audio — otherwise it stays silent, correctly).
  const clashedRef = useRef(false);
  useEffect(() => { unlockAudio(); }, []);
  useEffect(() => {
    if (!battle || clashedRef.current) return;
    clashedRef.current = true;
    playCue("clash");
  }, [battle]);
  // Rounds reveal one at a time, ~1.1s apart — a readable pace, not a dump.
  useEffect(() => {
    if (!battle) return;
    const t = setInterval(() => setRevealed((r) => { if (r >= battle.rounds.length) { clearInterval(t); return r; } return r + 1; }), 1100);
    return () => clearInterval(t);
  }, [battle]);
  const done = !!battle && revealed >= battle.rounds.length;
  // Winner fanfare, once, the moment the result is fully revealed.
  const winPlayedRef = useRef(false);
  useEffect(() => {
    if (done && !winPlayedRef.current) { winPlayedRef.current = true; playCue("battle-win"); }
  }, [done]);
  if (mode === "supabase" && !sbLoaded) return <p className="text-center py-20 text-[#9CA3AF]">Loading battle from Supabase…</p>;
  if (!battle) return <div className="mx-auto max-w-3xl px-4 py-20 text-center"><h1 className="text-2xl font-black">Battle not found</h1><Link href="/history" className="text-[#A78BFA] font-bold">View history →</Link></div>;
  const winnerName = battle.winner === "A" ? battle.teamA.name : battle.teamB.name;
  // In Supabase mode mvp is a character id (battle_results.mvp_character_id);
  // in local mode it is the character name. Resolve both.
  const mvpName = allCharacters().find((c) => c.id === battle.mvp)?.name || battle.mvp;
  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <div className="text-center">
        <span className="text-xs font-black tracking-[0.25em] text-[#A78BFA]">BATTLE ARENA · SEED {battle.seed.slice(0, 18)}</span>
        {/* VS clash intro: the two names slam in from the sides, VS bursts in the middle. */}
        <motion.h1
          initial={reduce ? { opacity: 1 } : { scale: 0.8, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 200, damping: 16 }}
          className="gaming-title text-4xl md:text-6xl mt-3"
        >
          <motion.span initial={reduce ? undefined : { x: -40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ delay: 0.05 }} className="inline-block">{battle.teamA.name}</motion.span>{" "}
          <motion.span
            initial={reduce ? undefined : { scale: 0, rotate: -30 }}
            animate={{ scale: 1, rotate: 0 }}
            transition={{ type: "spring", stiffness: 320, damping: 12, delay: 0.25 }}
            className="gradient-text inline-block"
          >
            VS
          </motion.span>{" "}
          <motion.span initial={reduce ? undefined : { x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ delay: 0.05 }} className="inline-block">{battle.teamB.name}</motion.span>
        </motion.h1>
        <p className="text-[#9CA3AF] mt-2 text-sm flex items-center justify-center gap-2"><Swords size={16} /> {battle.mode} · {new Date(battle.createdAt).toLocaleString()}</p>
      </div>
      <div className="flex flex-col md:flex-row gap-4 mt-8">
        <TeamCol title={`Team A — ${battle.teamA.name}`} ids={battle.teamA.characterIds} winner={done && battle.winner === "A"} from="left" />
        <motion.div
          initial={reduce ? { opacity: 1 } : { scale: 0, rotate: -20 }}
          animate={{ scale: 1, rotate: 0 }}
          transition={{ type: "spring", stiffness: 300, damping: 13, delay: 0.2 }}
          className="flex md:flex-col items-center justify-center gap-2"
        >
          <span className="text-3xl font-black gradient-text">VS</span>
          <span className="font-num font-bold text-xl">{battle.aPoints} – {battle.bPoints}</span>
        </motion.div>
        <TeamCol title={`Team B — ${battle.teamB.name}`} ids={battle.teamB.characterIds} winner={done && battle.winner === "B"} from="right" />
      </div>
      <div className="flex items-baseline justify-between mt-10">
        <h2 className="text-xl font-black">Battle Rounds</h2>
        {!done ? (
          <button type="button" onClick={() => setRevealed(battle.rounds.length)} className="text-sm font-bold text-[#A78BFA] hover:text-white flex items-center gap-1.5">
            <FastForward size={15} /> Skip to result
          </button>
        ) : (
          <span className="text-sm font-bold text-[#9CA3AF]">Round {battle.rounds.length} of {battle.rounds.length} — complete</span>
        )}
      </div>
      <p className="text-xs text-[#9CA3AF] mt-1">{!done ? `Revealing round ${Math.min(revealed + 1, battle.rounds.length)} of ${battle.rounds.length}…` : "All rounds revealed."}</p>
      <div className="space-y-3 mt-4">
        <AnimatePresence initial={false}>
          {battle.rounds.slice(0, revealed).map((r) => (
            <motion.div
              key={r.round}
              initial={reduce ? { opacity: 1 } : { opacity: 0, x: -16, scale: 0.98 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              transition={{ type: "spring", stiffness: 240, damping: 22 }}
              className="glass rounded-xl p-4 text-sm"
            >
              {r.text}
            </motion.div>
          ))}
        </AnimatePresence>
        {!done && <p className="text-[#9CA3AF] text-sm pulse-glow">Simulating rounds…</p>}
      </div>
      {done && (
        <motion.div
          initial={reduce ? { opacity: 1 } : { opacity: 0, y: 24, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ type: "spring", stiffness: 220, damping: 18 }}
          className="glass rounded-2xl p-6 mt-8 text-center glow relative overflow-hidden"
        >
          {/* Celebration sparkles — pure motion, no assets. */}
          {!reduce && [12, 32, 55, 78, 90].map((left, i) => (
            <motion.span
              key={i}
              aria-hidden
              className="absolute top-2 text-[#FCD34D]"
              style={{ left: `${left}%` }}
              initial={{ y: 0, opacity: 0, rotate: 0 }}
              animate={{ y: [0, -14, 0], opacity: [0, 1, 0.4], rotate: 180 }}
              transition={{ duration: 1.8, delay: 0.2 + i * 0.15, repeat: Infinity, repeatDelay: 1.2 }}
            >
              <Sparkles size={16} />
            </motion.span>
          ))}
          <motion.div
            initial={reduce ? undefined : { rotate: -14, scale: 0.5 }}
            animate={{ rotate: 0, scale: 1 }}
            transition={{ type: "spring", stiffness: 220, damping: 11, delay: 0.1 }}
          >
            <Trophy className="mx-auto text-[#F59E0B]" size={40} />
          </motion.div>
          <h2 className="text-3xl font-black mt-3">Team {battle.winner} Wins — {winnerName}</h2>
          <p className="text-[#9CA3AF] mt-2 text-sm">MVP: <b className="text-white">{mvpName}</b> · Final score {battle.aPoints}–{battle.bPoints}</p>
          <p className="text-sm text-[#9CA3AF] mt-3 max-w-2xl mx-auto">{battle.explanation}</p>
          <p className="text-xs text-[#9CA3AF] mt-3">Fictional simulation for fun — cross-universe battles are not objective canonical outcomes.</p>
          <div className="flex flex-wrap justify-center gap-3 mt-6">
            <Link href={`/results/${battle.id}`} className="gradient-bg rounded-lg px-6 py-3 font-black">VIEW RESULTS & VOTE</Link>
            <Link href="/create" className="glass rounded-lg px-6 py-3 font-bold">Rematch — New Room</Link>
          </div>
        </motion.div>
      )}
    </div>
  );
}
