"use client";
export const dynamic = "force-dynamic";
import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowLeft, Crown, Trophy, Swords, Lock, RotateCcw } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { getCharacter, ratingOf, universeColor, universeName } from "@/lib/data";
import {
  dailyInfo, dailyScore, dailyTierLetter, DAILY_TIER_COLORS, validateDailySubmit,
  dailySeasonStrip, dailyDateFromKey, dailyDateKey, dailyWeekday, dailyMonth,
  readLocalDailyAttempt, saveLocalDailyAttempt, type DailyAttempt,
} from "@/lib/daily";
import { simulateBattle, type SimFighter } from "@/lib/simulator";
import { fetchDailyAttempt, fetchDailyLeaderboard, fetchDailyLeaderboardResult, fetchPlayerXp, rpcSubmitDailyAttempt, type DailyLeaderboardRow } from "@/lib/supabase";
import { getBattles, saveBattles, statsForUser, detectLevelUp, uid } from "@/lib/store";
import LevelUpModal from "@/components/LevelUpModal";

type View = "calendar" | "draft" | "result";

function toFighters(ids: string[]): SimFighter[] {
  return ids.map((id) => {
    const c = getCharacter(id)!;
    return { id: c.id, name: c.name, universe: c.universe, stats: c.stats, abilities: c.abilities };
  });
}

export default function DailyPage() {
  const { user, mode, loading: authLoading } = useAuth();
  const [today] = useState(() => new Date());
  const [selectedKey, setSelectedKey] = useState(() => dailyDateKey(new Date()));
  const [view, setView] = useState<View>("calendar");
  const [skippedId, setSkippedId] = useState<string | null>(null);
  const [teamIds, setTeamIds] = useState<string[]>([]);
  const [captainId, setCaptainId] = useState<string | null>(null);
  const [viceId, setViceId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState<DailyAttempt | null>(null);
  const [stripAttempts, setStripAttempts] = useState<Record<string, { score: number; result: "win" | "loss" }>>({});
  const [board, setBoard] = useState<DailyLeaderboardRow[]>([]);
  const [boardLoading, setBoardLoading] = useState(true);
  const [boardError, setBoardError] = useState("");
  // Retry counter for the board — bumping it re-runs the load effect below.
  const [boardTick, setBoardTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [resultBattleId, setResultBattleId] = useState<string | null>(null);
  // Level-up celebration (current user only, logged-in non-guests).
  const [levelUp, setLevelUp] = useState<number | null>(null);
  const [levelUpXp, setLevelUpXp] = useState(0);

  const isGuest = !user || user.isGuest;
  // Logged-in, non-guest users in Supabase mode are locked server-side
  // (migration 0013). Everyone else plays locally in this browser.
  const useDb = mode === "supabase" && !!user && !user.isGuest;
  // Primitive auth facts for the load effect below. The effect must NOT
  // depend on the `user` object itself: useAuth() returns a fresh object
  // on every render in local mode (and a new one on each auth-state event
  // in Supabase mode), so a `user` dep re-ran the effect constantly.
  const userId = user?.id ?? null;
  const userIsGuest = user?.isGuest ?? false;
  const username = user?.username ?? null;

  const info = dailyInfo(dailyDateFromKey(selectedKey));
  const selDate = dailyDateFromKey(selectedKey);
  const strip = dailySeasonStrip(today);
  const deckIds = info.deck.map((d) => d.character.id);
  const teamChars = teamIds.map((id) => getCharacter(id)!).filter(Boolean);
  const submitErr = validateDailySubmit(deckIds, skippedId, teamIds, captainId, viceId);
  const liveScore = teamChars.length === 5 && captainId && viceId ? dailyScore(teamChars, captainId, viceId) : null;

  // Load the selected day's attempt (own row only), the season strip's
  // played states, and the day's leaderboard.
  // Defect 5 (stuck "Loading board…" spinner) root causes, both fixed here:
  // (1) the old effect depended on the `user` object, whose identity
  // changes on every render / auth-state event — the cleanup cancelled the
  // in-flight load, and a load-key ref guard then skipped the re-run, so
  // setBoardLoading(false) never executed; (2) any throw inside the load
  // (e.g. the leaderboard RPC failing) rejected the promise before the
  // loading flag was cleared, and the failure was swallowed. Now the
  // effect depends only on primitives, and a try/finally always clears
  // the flag; a failed board surfaces an honest error + retry instead of
  // spinning forever.
  useEffect(() => {
    let cancelled = false;
    const loadOne = async (dateKey: string): Promise<DailyAttempt | null> => {
      if (mode === "supabase" && userId && !userIsGuest) {
        const row = await fetchDailyAttempt(dateKey);
        if (!row) return null;
        return {
          dateKey: row.play_date, dayNumber: row.day_number, universe: row.universe,
          deckIds: row.deck, skippedId: row.skipped_card || "", teamIds: row.team,
          captainId: row.captain_id || "", viceCaptainId: row.vice_captain_id || "",
          score: Number(row.score), result: row.result || "loss",
          battleId: row.battle_id, rivalIds: [], createdAt: row.created_at,
        };
      }
      return readLocalDailyAttempt(dateKey);
    };
    (async () => {
      setBoardLoading(true);
      setBoardError("");
      try {
        const map: Record<string, { score: number; result: "win" | "loss" }> = {};
        for (const s of dailySeasonStrip(today)) {
          const a = await loadOne(s.dateKey);
          if (a) map[s.dateKey] = { score: a.score, result: a.result };
        }
        if (cancelled) return;
        setStripAttempts(map);
        const sel = await loadOne(selectedKey);
        if (cancelled) return;
        setAttempt(sel);
        setResultBattleId(sel?.battleId ?? null);
        setView(sel ? "result" : "calendar");
        let lb: DailyLeaderboardRow[] = [];
        if (mode === "supabase" && userId && !userIsGuest) {
          const res = await fetchDailyLeaderboardResult(selectedKey);
          if (cancelled) return;
          if (res.error) {
            setBoardError("Could not load today's board — check your connection and try again.");
            lb = [];
          } else {
            lb = res.rows;
          }
        } else if (sel) {
          lb = [{ username: username || "You", score: sel.score, result: sel.result, created_at: sel.createdAt }];
        }
        if (cancelled) return;
        setBoard(lb);
      } catch {
        if (!cancelled) setBoardError("Could not load today's board — check your connection and try again.");
      } finally {
        if (!cancelled) setBoardLoading(false);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, selectedKey, userId, userIsGuest, username, boardTick]);

  const startDraft = () => {
    setSkippedId(null); setTeamIds([]); setCaptainId(null); setViceId(null); setError("");
    setView("draft");
  };

  const pickCard = (id: string) => {
    setError("");
    if (skippedId === id) { setSkippedId(null); return; }
    if (teamIds.includes(id)) {
      setTeamIds(teamIds.filter((t) => t !== id));
      if (captainId === id) setCaptainId(null);
      if (viceId === id) setViceId(null);
      return;
    }
    if (teamIds.length >= 5) { setError("Team is full (5) — remove a card to pick another."); return; }
    setTeamIds([...teamIds, id]);
  };

  const skipCard = (id: string) => {
    setError("");
    if (teamIds.includes(id)) return;
    setSkippedId(skippedId === id ? null : id);
  };

  const setRole = (id: string, role: "C" | "VC") => {
    if (!teamIds.includes(id)) return;
    if (role === "C") {
      setCaptainId(captainId === id ? null : id);
      if (viceId === id) setViceId(null);
    } else {
      setViceId(viceId === id ? null : id);
      if (captainId === id) setCaptainId(null);
    }
  };

  const submitDraft = async () => {
    const err = validateDailySubmit(deckIds, skippedId, teamIds, captainId, viceId);
    if (err) { setError("Finish your team first — skip 1 card, pick 5, and choose a Captain and a Vice Captain."); return; }
    setBusy(true); setError("");
    const team = toFighters(teamIds);
    const rival = toFighters(info.rival.map((c) => c.id));
    const result = simulateBattle(team, rival, `daily-${info.dateKey}`);
    const score = dailyScore(teamChars, captainId!, viceId!);
    const mvpId = [...team, ...rival].find((f) => f.name === result.mvp.name)?.id || null;
    const base: DailyAttempt = {
      dateKey: info.dateKey, dayNumber: info.dayNumber, universe: info.universe.id,
      deckIds, skippedId: skippedId!, teamIds, captainId: captainId!, viceCaptainId: viceId!,
      score, result: result.winner === "A" ? "win" : "loss",
      battleId: null, rivalIds: info.rival.map((c) => c.id), createdAt: new Date().toISOString(),
    };
    if (useDb && user) {
      // Level-up detection: XP before the submit, so the modal can fire
      // when this Daily Draft pushes the user over a level boundary.
      const beforeXp = (await fetchPlayerXp(user.id)) ?? 0;
      const res = await rpcSubmitDailyAttempt({
        playDate: info.dateKey, dayNumber: info.dayNumber, universe: info.universe.id,
        deck: deckIds, skipped: skippedId!, team: teamIds, captain: captainId!, vice: viceId!,
        score, winner: result.winner, aPoints: result.aPoints, bPoints: result.bPoints,
        mvp: mvpId, explanation: result.explanation,
        rounds: result.rounds.map((r) => ({ round: r.round, text: r.text, aScore: r.aScore, bScore: r.bScore })),
        seed: result.seed, rival: info.rival.map((c) => c.id),
      });
      setBusy(false);
      if (!res.ok || !res.data?.battle_id) {
        setError(res.error === "already-played" ? "You already played this day — one try per day." : `Could not save your Daily Draft: ${res.error || "unknown error"}`);
        return;
      }
      const done = { ...base, battleId: res.data.battle_id };
      setAttempt(done);
      setResultBattleId(res.data.battle_id);
      setStripAttempts((m) => ({ ...m, [info.dateKey]: { score, result: done.result } }));
      setBoard(await fetchDailyLeaderboard(info.dateKey));
      const afterXp = (await fetchPlayerXp(user.id)) ?? beforeXp;
      const lvl = detectLevelUp(beforeXp, afterXp);
      if (lvl) { setLevelUpXp(afterXp); setLevelUp(lvl); }
      setView("result");
      return;
    }
    // Guest / local mode: the battle and the attempt live in this browser
    // only — no saved XP, no global leaderboard (same guest rule as rooms).
    // Logged-in local users DO earn XP here (the battle is saved below),
    // so check for a level crossing for them too.
    const beforeXpLocal = user && !user.isGuest ? statsForUser(user.id).xp : null;
    const battle = {
      id: `battle-daily-${info.dateKey}-${uid()}`, roomCode: "DAILY", mode: "daily",
      createdAt: new Date().toISOString(),
      teamA: { name: user?.username || "You", playerIds: user ? [user.id] : [], characterIds: teamIds },
      teamB: { name: "Daily Rival", playerIds: [] as string[], characterIds: info.rival.map((c) => c.id) },
      winner: result.winner, aPoints: result.aPoints, bPoints: result.bPoints, mvp: result.mvp.name, seed: result.seed,
      rounds: result.rounds.map((r) => ({ round: r.round, text: r.text })), explanation: result.explanation,
    };
    saveBattles([battle, ...getBattles()]);
    const done = { ...base, battleId: battle.id };
    saveLocalDailyAttempt(done);
    setBusy(false);
    setAttempt(done);
    setResultBattleId(battle.id);
    setStripAttempts((m) => ({ ...m, [info.dateKey]: { score, result: done.result } }));
    setBoard([{ username: user?.username || "You", score, result: done.result, created_at: done.createdAt }]);
    if (beforeXpLocal !== null && user) {
      const afterXp = statsForUser(user.id).xp;
      const lvl = detectLevelUp(beforeXpLocal, afterXp);
      if (lvl) { setLevelUpXp(afterXp); setLevelUp(lvl); }
    }
    setView("result");
  };

  const myRank = user && board.length ? board.findIndex((r) => r.username === user.username) + 1 : 0;

  if (authLoading) return <p className="text-center py-20 text-[#BFD6C6]">Loading Daily Draft…</p>;

  return (
    <div style={{ background: "linear-gradient(180deg,#16382A 0%, #1C4A38 35%, #1B2A44 65%, #1A1430 100%)" }} className="min-h-screen">
      <div className="mx-auto max-w-3xl px-4 py-8">
        <Link href="/" className="inline-flex items-center gap-1 text-sm font-bold text-[#F9A8D4] hover:text-white"><ArrowLeft size={16} /> Back home</Link>
        <div className="mt-4 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl md:text-4xl font-black text-[#FFF3D6]">Daily Draft #{info.dayNumber}</h1>
            <p className="mt-1 text-sm text-[#BFD6C6]">{info.universe.name} · same cards for everyone</p>
          </div>
          <span className="shrink-0 rounded-full border border-[#EC4899]/40 bg-[#EC4899]/15 px-3 py-1 text-xs font-black tracking-wider text-[#F9A8D4]">ONE TRY A DAY</span>
        </div>

        {view === "calendar" && (
          <>
            <div className="relative mt-6 overflow-hidden rounded-3xl bg-[#FFF8E7] px-6 pb-6 pt-10 text-center shadow-2xl">
              <div aria-hidden="true" className="absolute inset-x-0 top-0 flex justify-center gap-6">
                {[0, 1, 2, 3].map((i) => <span key={i} className="h-6 w-4 rounded-b-full bg-[#2E5D43] ring-2 ring-[#1C4A38]" />)}
              </div>
              <div className="text-sm font-black tracking-[0.2em] text-[#EC4899]">{dailyWeekday(selDate)} · {dailyMonth(selDate)}</div>
              <div className="font-num text-[7rem] font-black leading-none text-[#1C4A38] md:text-[9rem]">{selDate.getDate()}</div>
              <div className="mt-1 text-lg font-bold text-[#1C4A38]">Deck: <span className="rounded-full bg-[#F9A8D4] px-3 py-1 text-[#231A1E]">{info.universe.name}</span></div>
              <p className="mt-2 text-sm text-[#4A6B57]">9 cards · Captain ×3, Vice Captain ×2 · one skip</p>
              <div className="mt-4 flex flex-wrap justify-center gap-1.5">
                {info.deck.map((d) => {
                  const r = ratingOf(d.character);
                  return (
                    <span key={d.character.id} title={`${d.character.name} — ${r}`} className="rounded-lg px-2 py-1 text-xs font-black text-[#231A1E]" style={{ background: DAILY_TIER_COLORS[dailyTierLetter(r)] }}>
                      {dailyTierLetter(r)}
                    </span>
                  );
                })}
              </div>
              <p className="mt-2 text-xs text-[#4A6B57]">Tier letters of today&rsquo;s 9 cards — the full deck is revealed when you tear off the page.</p>
            </div>
            {attempt ? (
              <button type="button" onClick={() => setView("result")} className="mt-4 w-full rounded-2xl bg-[#F9A8D4] px-6 py-4 text-lg font-black text-[#231A1E] shadow-xl transition hover:-translate-y-0.5">
                Already played — your score: {attempt.score} · View result
              </button>
            ) : (
              <button type="button" onClick={startDraft} className="mt-4 w-full rounded-2xl bg-[#F9A8D4] px-6 py-4 text-lg font-black text-[#231A1E] shadow-xl transition hover:-translate-y-0.5">
                Tear off today&rsquo;s page
              </button>
            )}
            <p className="mt-2 text-center text-xs text-[#BFD6C6]">
              {useDb ? "Your attempt is saved to your account — one try per day, enforced server-side." : isGuest ? "Playing as a guest — your attempt is saved in this browser only. Log in to compete on the global board." : "Your attempt is saved in this browser only (local mode) — connect Supabase for the global board."}
            </p>

            <h2 className="mt-10 text-sm font-black tracking-[0.25em] text-[#F9A8D4]">THIS SEASON <span className="float-right text-xs font-bold normal-case tracking-normal text-[#BFD6C6]">tap any day</span></h2>
            <div className="mt-3 grid grid-cols-5 gap-2">
              {strip.map((s) => {
                const played = stripAttempts[s.dateKey];
                const selected = s.dateKey === selectedKey;
                return (
                  <button key={s.dateKey} type="button" onClick={() => { setSelectedKey(s.dateKey); setError(""); }} aria-label={`Daily Draft day ${s.dayNumber}${played ? `, played, score ${played.score}` : s.isToday ? ", today" : ", not played yet"}`} className={`rounded-2xl border p-3 text-left transition ${selected ? "border-[#F9A8D4] bg-[#F9A8D4] text-[#231A1E]" : "border-white/15 bg-white/5 text-[#FFF3D6] hover:bg-white/10"}`}>
                    <div className={`text-[10px] font-black tracking-wider ${selected ? "text-[#4A2E38]" : "text-[#BFD6C6]"}`}>{s.label}</div>
                    <div className="font-num mt-1 text-2xl font-black leading-none md:text-3xl">{s.dayNumber}</div>
                    <div className={`mt-2 text-xs font-black ${selected ? "text-[#231A1E]" : played ? "text-[#00E89D]" : "text-[#F9A8D4]"}`}>
                      {played ? `${played.score} · ${played.result === "win" ? "WIN" : "LOSS"}` : s.isToday ? "GO" : "PLAY"}
                    </div>
                  </button>
                );
              })}
            </div>

            <Leaderboard board={board} loading={boardLoading} error={boardError} onRetry={() => setBoardTick((t) => t + 1)} myUsername={user?.username} localOnly={!useDb} />
            <p className="mt-6 text-center text-sm text-[#BFD6C6]">How does the Daily Draft work? <Link href="/how-to-play" className="font-bold text-[#F9A8D4]">Read the rules →</Link></p>
          </>
        )}

        {view === "draft" && (
          <>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-xl font-black text-[#FFF3D6]">Build your team — {info.universe.name}</h2>
                <p className="text-sm text-[#BFD6C6]">Skip 1 card, pick 5, then choose your Captain (×3) and Vice Captain (×2).</p>
              </div>
              <button type="button" onClick={() => setView("calendar")} className="inline-flex items-center gap-1 text-sm font-bold text-[#F9A8D4] hover:text-white"><RotateCcw size={14} /> Back to calendar</button>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {info.deck.map(({ character: c, isGuest: guest }) => {
                const r = ratingOf(c);
                const pickedIdx = teamIds.indexOf(c.id);
                const isPicked = pickedIdx >= 0;
                const isSkipped = skippedId === c.id;
                return (
                  <div key={c.id} className={`relative overflow-hidden rounded-2xl border-2 transition ${isPicked ? "border-[#00E89D] shadow-[0_0_20px_rgba(0,232,157,0.35)]" : isSkipped ? "border-white/10 opacity-50 grayscale" : "border-white/15 hover:border-[#F9A8D4]/60"} bg-[#10101E]`}>
                    <button type="button" onClick={() => pickCard(c.id)} aria-label={`Pick ${c.name}`} className="block w-full text-left">
                      <span className="relative block aspect-square">
                        {c.image ? <Image src={c.image} alt={`${c.name} — ${c.form}`} fill className="object-cover object-top" sizes="300px" /> : <span className="absolute inset-0 flex items-center justify-center font-black text-2xl" style={{ background: `linear-gradient(160deg, ${universeColor(c.universe)}, #1A1A2E)` }}>{c.name.split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase()}</span>}
                        <span className="absolute left-2 top-2 rounded-md px-2 py-0.5 text-sm font-black text-[#231A1E]" style={{ background: DAILY_TIER_COLORS[dailyTierLetter(r)] }}>{dailyTierLetter(r)}</span>
                        {isPicked && <span className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-[#00E89D] text-sm font-black text-[#06281C]">#{pickedIdx + 1}</span>}
                        {isSkipped && <span className="absolute inset-x-0 top-1/2 -translate-y-1/2 bg-black/70 py-1 text-center text-sm font-black tracking-widest text-white">SKIPPED</span>}
                      </span>
                      <span className="block px-3 pb-1 pt-2 text-sm font-bold leading-tight text-[#FFF3D6]">{c.name}</span>
                      <span className="block px-3 text-xs text-[#BFD6C6]">{c.form} · {r.toFixed(1)}</span>
                      <span className="block px-3 pb-3 pt-1 text-xs">
                        {guest ? <span className="rounded-full bg-[#F59E0B]/20 px-2 py-0.5 font-bold text-[#FBBF24]">Guest card</span> : <span className="rounded-full px-2 py-0.5 font-bold" style={{ background: `${universeColor(c.universe)}33`, color: universeColor(c.universe) }}>{info.universe.name}</span>}
                      </span>
                    </button>
                    {!isPicked && (
                      <button type="button" onClick={() => skipCard(c.id)} aria-label={`Skip ${c.name}`} className={`absolute bottom-2 right-2 rounded-full px-2.5 py-1 text-[11px] font-black ${isSkipped ? "bg-white text-[#231A1E]" : "bg-black/60 text-white hover:bg-black/80"}`}>
                        {isSkipped ? "Unskip" : "Skip"}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="mt-6 rounded-2xl border border-white/15 bg-[#10101E]/80 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-black text-[#FFF3D6]">Your team ({teamIds.length}/5) {skippedId ? "· 1 skipped" : "· skip 1 card"}</h3>
                <span className="text-sm font-bold text-[#F9A8D4]">{liveScore !== null ? `Team score: ${liveScore}` : "Score appears once Captain + Vice Captain are set"}</span>
              </div>
              <div className="mt-3 grid grid-cols-5 gap-2">
                {Array.from({ length: 5 }, (_, i) => {
                  const id = teamIds[i];
                  const c = id ? getCharacter(id) : undefined;
                  if (!c) return <div key={`slot-${i}`} className="flex aspect-[3/4] flex-col items-center justify-center rounded-xl border border-dashed border-white/20 text-[10px] font-bold text-[#BFD6C6]">SLOT {i + 1}</div>;
                  return (
                    <div key={c.id} className="overflow-hidden rounded-xl border border-white/15 bg-[#151522]">
                      <span className="relative block aspect-square">
                        {c.image ? <Image src={c.image} alt={c.name} fill className="object-cover object-top" sizes="150px" /> : <span className="absolute inset-0 flex items-center justify-center font-black" style={{ background: universeColor(c.universe) }}>{c.name.slice(0, 2).toUpperCase()}</span>}
                      </span>
                      <span className="block truncate px-1.5 pt-1 text-center text-[11px] font-bold text-[#FFF3D6]">{c.name}</span>
                      <span className="mt-1 flex justify-center gap-1 px-1 pb-1.5">
                        <button type="button" onClick={() => setRole(c.id, "C")} aria-label={`Make ${c.name} Captain`} className={`flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-black ${captainId === c.id ? "bg-[#F59E0B] text-[#231A1E]" : "bg-white/10 text-[#BFD6C6] hover:bg-white/20"}`}>C</button>
                        <button type="button" onClick={() => setRole(c.id, "VC")} aria-label={`Make ${c.name} Vice Captain`} className={`flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-black ${viceId === c.id ? "bg-[#38BDF8] text-[#06281C]" : "bg-white/10 text-[#BFD6C6] hover:bg-white/20"}`}>VC</button>
                      </span>
                    </div>
                  );
                })}
              </div>
              {error && <p role="alert" className="mt-3 text-sm font-bold text-[#FF7EB6]">{error}</p>}
              <button type="button" onClick={submitDraft} disabled={busy || submitErr !== null} className="mt-4 w-full rounded-xl bg-[#F9A8D4] px-6 py-3.5 font-black text-[#231A1E] transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-40">
                {busy ? "Recording your battle…" : "SUBMIT TEAM & BATTLE"}
              </button>
              <p className="mt-2 text-center text-xs text-[#BFD6C6]">Skip 1 card · Pick 5 · Captain ×3 · Vice Captain ×2 — then your team battles the Daily Rival.</p>
            </div>
          </>
        )}

        {view === "result" && attempt && (
          <>
            <div className="mt-6 rounded-3xl border border-white/15 bg-[#10101E]/80 p-6 text-center">
              <span className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-black ${attempt.result === "win" ? "bg-[#00E89D]/15 text-[#00E89D]" : "bg-[#FF4567]/15 text-[#FF7EB6]"}`}>
                <Trophy size={16} /> {attempt.result === "win" ? "YOU BEAT THE DAILY RIVAL" : "THE DAILY RIVAL WON"}
              </span>
              <div className="mt-4 text-sm font-bold tracking-widest text-[#BFD6C6]">YOUR SCORE</div>
              <div className="font-num text-6xl font-black text-[#FFF3D6]">{attempt.score}</div>
              <p className="mt-1 text-sm text-[#BFD6C6]">
                Daily Draft #{attempt.dayNumber} · {universeName(attempt.universe)} · Rank {myRank > 0 ? `#${myRank}` : "—"} on the day&rsquo;s board
                {useDb ? " · +100 XP for a win, +25 for a loss" : " · Guest/local play — no saved XP"}
              </p>
              <div className="mx-auto mt-5 grid max-w-md grid-cols-5 gap-2">
                {attempt.teamIds.map((id) => {
                  const c = getCharacter(id);
                  if (!c) return null;
                  const role = id === attempt.captainId ? "C ×3" : id === attempt.viceCaptainId ? "VC ×2" : "";
                  return (
                    <div key={id} className="overflow-hidden rounded-xl border border-white/15 bg-[#151522]">
                      <span className="relative block aspect-square">
                        {c.image ? <Image src={c.image} alt={c.name} fill className="object-cover object-top" sizes="120px" /> : <span className="absolute inset-0 flex items-center justify-center font-black" style={{ background: universeColor(c.universe) }}>{c.name.slice(0, 2).toUpperCase()}</span>}
                        {role && <span className="absolute left-1 top-1 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-black text-[#FDE68A]">{role}</span>}
                      </span>
                      <span className="block truncate px-1 py-1 text-center text-[10px] font-bold text-[#FFF3D6]">{c.name}</span>
                    </div>
                  );
                })}
              </div>
              <div className="mt-5 flex flex-wrap justify-center gap-3">
                {resultBattleId && <Link href={`/battle/${resultBattleId}`} className="inline-flex items-center gap-2 rounded-xl bg-[#F9A8D4] px-5 py-2.5 font-black text-[#231A1E]"><Swords size={16} /> View full battle</Link>}
                <button type="button" onClick={() => setView("calendar")} className="rounded-xl border border-white/20 px-5 py-2.5 font-bold text-[#FFF3D6] hover:bg-white/10">Back to calendar</button>
              </div>
            </div>
            <Leaderboard board={board} loading={boardLoading} error={boardError} onRetry={() => setBoardTick((t) => t + 1)} myUsername={user?.username} localOnly={!useDb} />
          </>
        )}
        {levelUp !== null && <LevelUpModal level={levelUp} xp={levelUpXp} onClose={() => setLevelUp(null)} />}
      </div>
    </div>
  );
}

function Leaderboard({ board, loading, error, onRetry, myUsername, localOnly }: { board: DailyLeaderboardRow[]; loading: boolean; error?: string; onRetry?: () => void; myUsername?: string; localOnly: boolean }) {
  return (
    <div className="mt-10">
      <h2 className="flex items-center gap-2 text-sm font-black tracking-[0.25em] text-[#F9A8D4]"><Crown size={16} /> TODAY&rsquo;S LEADERBOARD</h2>
      {loading ? <p className="mt-3 text-sm text-[#BFD6C6]">Loading board…</p> : error ? (
        <div className="mt-3 rounded-2xl border border-white/10 bg-white/5 p-4">
          <p role="alert" className="text-sm font-bold text-[#FF7EB6]">{error}</p>
          {onRetry && <button type="button" onClick={onRetry} className="mt-3 rounded-xl bg-[#F9A8D4] px-4 py-2 text-sm font-black text-[#231A1E]">Try again</button>}
        </div>
      ) : board.length === 0 ? (
        <p className="mt-3 rounded-2xl border border-white/10 bg-white/5 p-4 text-sm text-[#BFD6C6]">No attempts yet today — be the first legend on the board.</p>
      ) : (
        <div className="mt-3 divide-y divide-white/5 rounded-2xl border border-white/10 bg-[#10101E]/60">
          {board.map((r, i) => (
            <div key={`${r.username}-${i}`} className={`flex items-center gap-3 px-4 py-3 ${myUsername && r.username === myUsername ? "bg-[#F9A8D4]/10" : ""}`}>
              <span className="w-6 text-center font-black text-[#FFF3D6]">{i + 1}</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-[#8B5CF6] to-[#EC4899] text-xs font-black text-white">{r.username.slice(0, 2).toUpperCase()}</span>
              <span className="flex-1 truncate font-bold text-[#FFF3D6]">{r.username}{myUsername && r.username === myUsername ? " (you)" : ""}</span>
              <span className={`text-xs font-black ${r.result === "win" ? "text-[#00E89D]" : "text-[#FF7EB6]"}`}>{r.result === "win" ? "WIN" : "LOSS"}</span>
              <span className="font-num font-black text-[#F9A8D4]">{r.score}</span>
            </div>
          ))}
        </div>
      )}
      {localOnly && <p className="mt-2 flex items-center gap-1 text-xs text-[#BFD6C6]"><Lock size={12} /> This board shows this browser only. Log in to see the global daily board.</p>}
    </div>
  );
}
