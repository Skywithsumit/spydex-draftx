// Battle page — presentation only. The simulator result (winner, scores,
// MVP, rounds) is computed in src/lib/simulator.ts and NEVER changed here:
// this file only animates how it is revealed — a cinematic VS intro, rounds
// one at a time with attack motion + real damage numbers, and a victory
// celebration at the end. Phases: "intro" → "rounds" → "victory".
"use client";
export const dynamic = "force-dynamic";
import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Swords, Crown, FastForward, Sparkles, Gem, Star, Check, RotateCcw, Gamepad2, Home, CircleDollarSign, Share2, ArrowLeft } from "lucide-react";
import { SakuraTrophy, Laurel } from "@/components/SakuraTrophy";
import { getBattle, getRoom, allCharacters, useBrowserValue, type BattleRecord } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { fetchBattleById, fetchAuctionState } from "@/lib/supabase";
import { AUCTION_BALANCE, type AuctionState } from "@/lib/auction";
import { computeAuctionResult, auctionTeamSynergy, AUCTION_WIN_XP, AUCTION_LOSS_XP, AUCTION_DRAW_XP } from "@/lib/auction-result";
import { subscribeToBattle } from "@/lib/realtime";
import { overallRating, rarityOf, teamSynergy } from "@/lib/rating";
import type { Character } from "@/lib/data";
import { Avatar } from "@/components/CharacterCard";
import AnimatedNumber from "@/components/AnimatedNumber";
import BattleIntro from "@/components/BattleIntro";
import BattleRoundCard from "@/components/BattleRoundCard";
import BattleControls from "@/components/BattleControls";
import BattleConfetti from "@/components/BattleConfetti";
import { playCue, unlockAudio, startBattleMusic, stopBattleMusic, applySoundVolumes } from "@/lib/sound";
import { usePreferences, setSound, setMusic, setAnimQuality, setSfxVolume, setMusicVolume, type AnimQuality } from "@/lib/preferences";
import { parseRoundScores, roundWinner, attackCategory, cumulativePoints, roundRevealMs, introMs, viewerTeam, victoryCue, CATEGORY_THEME } from "@/lib/battle-presentation";

type Phase = "intro" | "rounds" | "victory";

function TeamCol({ title, ids, winner, from, quality }: { title: string; ids: string[]; winner: boolean; from: "left" | "right"; quality: AnimQuality }) {
  const reduce = useReducedMotion();
  const staticMotion = reduce || quality === "low";
  return (
    <motion.div
      initial={staticMotion ? { opacity: 1 } : { opacity: 0, x: from === "left" ? -60 : 60 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ type: "spring", stiffness: 160, damping: 20 }}
      className={`glass rounded-2xl p-5 flex-1 ${winner ? "border-[#F59E0B]/60" : ""}`}
    >
      <h3 className="font-black flex items-center gap-2">{title} {winner && <Crown size={18} className="text-amber" />}</h3>
      <div className="space-y-3 mt-4">{ids.map((id, i) => { const c = allCharacters().find((x) => x.id === id); if (!c) return null; const aura = rarityOf(overallRating(c.stats)).color; return (
        <motion.div
          key={id}
          initial={staticMotion ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0 }}
          animate={{ opacity: 1, scale: [0, 1.15, 1] }}
          transition={staticMotion ? { duration: 0.01 } : { duration: 0.5, delay: 0.1 + i * 0.1 }}
          className={`flex items-center gap-3 ${!staticMotion && quality === "high" ? "battle-idle" : ""}`}
        >
          <span className="rounded-full shrink-0" style={{ boxShadow: `0 0 14px ${aura}55, 0 0 0 2px ${aura}44` }}>
            <Avatar name={c.name} color={aura} size={44} image={c.image} />
          </span>
          <div className="min-w-0"><div className="font-bold text-sm truncate">{c.name}</div><div className="text-xs text-muted">{c.form}</div></div>
          <span className="ml-auto font-num font-bold text-lg gradient-text">{overallRating(c.stats)}</span>
        </motion.div>
      ); })}</div>
    </motion.div>
  );
}

/** Victory team panel (auction redesign): drafted list with the price
 * actually paid per character + TOTAL SPENT / REMAINING CASH when the
 * room's auction prices are known for every drafted character; the
 * character rating instead of a price otherwise (non-auction battles,
 * old battles). A partial price set shows no prices at all — a partial
 * total would be a lie. The winning side gets the golden highlight, the
 * losing side is muted, and on a draw both sides are equal (DRAW badge). */
function VictoryTeamPanel({ name, chars, prices, spent, isWinner, isDraw, hasPrices }: { name: string; chars: Character[]; prices: (number | null)[]; spent: number; isWinner: boolean; isDraw: boolean; hasPrices: boolean }) {
  return (
    <div className={`sdx-vic-team${isWinner ? " sdx-vic-team-winner" : isDraw ? "" : " sdx-vic-team-muted"}`}>
      <div className="sdx-vic-team-head">
        <span className="sdx-vic-team-name"><Crown size={18} aria-hidden /><span>{name}</span></span>
        {isWinner && <span className="sdx-vic-winner-badge">❀ WINNER ❀</span>}
        {isDraw && <span className="sdx-vic-draw-badge">DRAW</span>}
      </div>
      <div className="sdx-auc-drafted">DRAFTED ({chars.length})</div>
      <div className="sdx-auc-fighters">
        {chars.map((c, i) => {
          const aura = rarityOf(overallRating(c.stats)).color;
          return (
            <div key={c.id} className="sdx-auc-fighter">
              <span className="rounded-full shrink-0" style={{ boxShadow: `0 0 14px ${aura}55, 0 0 0 2px ${aura}44` }}>
                <Avatar name={c.name} color={aura} size={44} image={c.image} />
              </span>
              <div className="min-w-0"><strong>{c.name}</strong><small>{c.form}</small></div>
              {hasPrices ? <span className="sdx-auc-cost">${prices[i]}</span> : <span className="font-num font-bold text-lg gradient-text">{overallRating(c.stats)}</span>}
            </div>
          );
        })}
      </div>
      {hasPrices && (
        <div className="sdx-vic-totals">
          <div><small>TOTAL SPENT</small><b>${spent}</b></div>
          <div><small>REMAINING CASH</small><b>${AUCTION_BALANCE - spent}</b></div>
        </div>
      )}
    </div>
  );
}

export default function BattlePage() {
  const params = useParams(); const id = String(params.id || "");
  const { mode, user } = useAuth();
  const prefs = usePreferences();
  const quality = prefs.quality;
  const localBattle: BattleRecord | null = useBrowserValue(`battle-${id}`, () => getBattle(id) || null, null);
  const [sbBattle, setSbBattle] = useState<BattleRecord | null>(null);
  const [sbLoaded, setSbLoaded] = useState(false);
  const [copiedBattle, setCopiedBattle] = useState(false);
  const reduceMotion = useReducedMotion();
  const reduce = reduceMotion || prefs.reduce;
  useEffect(() => {
    if (mode !== "supabase") return;
    let cancelled = false;
    const load = async () => { const r = await fetchBattleById(id); if (!cancelled) { setSbBattle(r?.battle || null); setSbLoaded(true); } };
    void load();
    const unsub = subscribeToBattle(id, () => void load());
    return () => { cancelled = true; unsub(); };
  }, [mode, id]);
  const battle: BattleRecord | null = mode === "supabase" ? sbBattle : localBattle;

  // Auction prices for the victory panel: the battle record alone has no
  // prices paid, so load the room's auction state by battle.roomCode.
  // Supabase mode fetches the auction_states row; local mode reads the
  // room straight from the store (the auction is static once the battle
  // exists, so no subscription is needed). Missing data (non-auction
  // battle, old battle) => the panel renders without price/total rows —
  // it must work for ALL battle modes.
  const [sbAuction, setSbAuction] = useState<AuctionState | null>(null);
  useEffect(() => {
    if (mode !== "supabase" || !battle) return;
    let cancelled = false;
    void fetchAuctionState(battle.roomCode, [...battle.teamA.playerIds, ...battle.teamB.playerIds]).then((a) => { if (!cancelled) setSbAuction(a); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the room, not the whole battle object
  }, [mode, battle?.roomCode]);
  const localAuction: AuctionState | null = mode === "local" && battle ? getRoom(battle.roomCode)?.auction ?? null : null;
  const auction = mode === "supabase" ? sbAuction : localAuction;

  // Phases: intro → rounds → victory. Reduced motion skips the intro
  // from the start (initial state, not a setState-in-effect).
  const [phase, setPhase] = useState<Phase>(() => (reduce ? "rounds" : "intro"));
  const [revealed, setRevealed] = useState(0);
  const [introKey, setIntroKey] = useState(0);
  const winPlayedRef = useRef(false);

  useEffect(() => { unlockAudio(); }, []);

  // Real battle music: only on this page, only while music is on, only
  // after a gesture (startBattleMusic enforces all three). Stop on leave.
  useEffect(() => {
    if (prefs.music && prefs.sound) {
      startBattleMusic();
      const onGesture = () => startBattleMusic();
      window.addEventListener("pointerdown", onGesture, { once: true });
      window.addEventListener("keydown", onGesture, { once: true });
      return () => { window.removeEventListener("pointerdown", onGesture); window.removeEventListener("keydown", onGesture); };
    }
    stopBattleMusic();
    return () => stopBattleMusic();
  }, [prefs.music, prefs.sound]);

  // Intro auto-advances after ~2.8s (shorter at lower quality); reduced
  // motion starts in "rounds" already, so this only runs for the intro.
  useEffect(() => {
    if (!battle || phase !== "intro") return;
    const t = setTimeout(() => setPhase("rounds"), introMs(quality));
    return () => clearTimeout(t);
  }, [battle, phase, quality]);

  // Rounds reveal one at a time on a timeout chain (not a fixed
  // setInterval): normal ~1.1s, special ~2.4s. Each reveal plays its
  // synced sounds — round sting, category cue, damage thud, and a
  // critical layer on special rounds.
  useEffect(() => {
    if (!battle || phase !== "rounds") return;
    if (revealed >= battle.rounds.length) {
      // Freeze ~600ms after the last round, then the victory reveal.
      const t = setTimeout(() => {
        if (!winPlayedRef.current) {
          winPlayedRef.current = true;
          // A draw has no victory cue (victoryCue only knows A/B winners).
          if (battle.winner !== "D") playCue(victoryCue(viewerTeam(battle.teamA.playerIds, battle.teamB.playerIds, user?.id), battle.winner));
        }
        setPhase("victory");
      }, 600);
      return () => clearTimeout(t);
    }
    const next = battle.rounds[revealed];
    const scores = parseRoundScores(next.text);
    const special = scores ? Math.abs(scores.aScore - scores.bScore) >= 8 : false;
    const t = setTimeout(() => {
      playCue("round");
      const chars = allCharacters();
      const fa = chars.find((c) => c.id === battle.teamA.characterIds[revealed % battle.teamA.characterIds.length]);
      const fb = chars.find((c) => c.id === battle.teamB.characterIds[revealed % battle.teamB.characterIds.length]);
      const winnerChar = roundWinner(scores) === "A" ? fa : fb;
      if (winnerChar) {
        const cat = attackCategory(winnerChar.stats);
        const cue = CATEGORY_THEME[cat].cue;
        setTimeout(() => playCue(cue), 200);
        if (cat === "energy") setTimeout(() => playCue("explosion"), 550);
        setTimeout(() => playCue("damage"), 250);
        if (special) setTimeout(() => playCue("critical"), 350);
      }
      setRevealed((r) => r + 1);
    }, roundRevealMs(special, quality));
    return () => clearTimeout(t);
  }, [battle, phase, revealed, quality, user?.id]);

  const skipIntro = () => setPhase("rounds");
  const skipAnimation = () => { if (battle) setRevealed(battle.rounds.length); };
  const victoryRef = useRef<HTMLDivElement | null>(null);
  // Navbar-overlap fix (Sumit-reported live bug): the site navbar is
  // fixed (56px) and page content scrolls underneath it, so a victory
  // heading scrolled to the viewport top ends up UNDER the navbar. When
  // the auction result is revealed, scroll the panel into view at once —
  // .sdx-victory's scroll-margin-top (76px) lands the heading below the
  // navbar at desktop and mobile widths. Auction only: other modes keep
  // their existing reveal behaviour.
  useEffect(() => {
    if (phase !== "victory" || !battle || battle.mode !== "auction") return;
    victoryRef.current?.scrollIntoView({ block: "start" });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the reveal itself is the trigger
  }, [phase, battle?.mode]);
  const replay = () => {
    winPlayedRef.current = false;
    setRevealed(0);
    setIntroKey((k) => k + 1);
    setPhase(reduce ? "rounds" : "intro");
  };

  if (mode === "supabase" && !sbLoaded) return <p className="text-center py-20 text-muted">Loading battle from Supabase…</p>;
  if (!battle) return <div className="mx-auto max-w-3xl px-4 py-20 text-center"><h1 className="text-2xl font-black">Battle not found</h1><Link href="/history" className="text-accent font-bold">View history →</Link></div>;

  // A draw (winner "D") is a real outcome, not a loss for either side:
  // no winner name, no loser message, +50 XP each (§26). A non-player
  // viewer sees VICTORY for the winner, DRAW for a drawn match.
  const isDraw = battle.winner === "D";
  const winnerName = isDraw ? null : battle.winner === "A" ? battle.teamA.name : battle.teamB.name;
  // In Supabase mode mvp is a character id (battle_results.mvp_character_id);
  // in local mode it is the character name. Resolve both.
  const mvpName = allCharacters().find((c) => c.id === battle.mvp)?.name || battle.mvp;
  const chars = allCharacters();
  const teamAChars = battle.teamA.characterIds.map((cid) => chars.find((c) => c.id === cid)).filter((c): c is Character => !!c);
  const teamBChars = battle.teamB.characterIds.map((cid) => chars.find((c) => c.id === cid)).filter((c): c is Character => !!c);
  // Team stats for the victory panel — display-only sums of real
  // character ratings/synergy, never a re-simulation of the result.
  const aPower = Math.round(teamAChars.reduce((a, c) => a + overallRating(c.stats), 0) * 10) / 10;
  const bPower = Math.round(teamBChars.reduce((a, c) => a + overallRating(c.stats), 0) * 10) / 10;
  const aSyn = teamSynergy(teamAChars.map((c) => c.universe), teamAChars.map((c) => c.abilities));
  const bSyn = teamSynergy(teamBChars.map((c) => c.universe), teamBChars.map((c) => c.abilities));
  const done = phase === "victory";
  const cum = cumulativePoints(battle.rounds, revealed);
  const viewedTeam = viewerTeam(battle.teamA.playerIds, battle.teamB.playerIds, user?.id);
  const viewerLost = viewedTeam !== null && !isDraw && viewedTeam !== battle.winner;

  // Victory-panel auction figures (all from real state — never mock data).
  const priceFor = (id: string): number | null => auction?.history.find((h) => h.characterId === id)?.amount ?? null;
  const aPrices = teamAChars.map((c) => priceFor(c.id));
  const bPrices = teamBChars.map((c) => priceFor(c.id));
  // Prices show only when EVERY drafted character has a recorded price:
  // a partial price set would make the totals a lie.
  const hasAuctionPrices = battle.mode === "auction" && !!auction && teamAChars.length > 0 && teamBChars.length > 0 && [...aPrices, ...bPrices].every((p) => p !== null);
  const sumPrices = (ps: (number | null)[]) => ps.reduce<number>((s, p) => s + (p ?? 0), 0);
  const aSpent = sumPrices(aPrices);
  const bSpent = sumPrices(bPrices);
  // §20 Power Scaling result for AUCTION battles (auction-only path —
  // never the simulator): recomputed from the real drafted teams + the
  // prices actually paid, so MVP, Best Value, Team Power and Synergy are
  // the §20 figures (§20 weights), not simulator points or rating sums.
  // On a draw the MVP/Best Value pool is BOTH teams (the lib does that);
  // prices are passed only when every price is known, so a partial set
  // can never fake a Best Value. Non-auction battles keep the simulator
  // record below (auctionResult stays null).
  const auctionPrices: Record<string, number> = {};
  if (hasAuctionPrices) {
    for (const c of [...teamAChars, ...teamBChars]) { const p = priceFor(c.id); if (p !== null) auctionPrices[c.id] = p; }
  }
  const toResultFighter = (c: Character) => ({ id: c.id, stats: c.stats, universe: c.universe });
  const auctionResult = battle.mode === "auction" && teamAChars.length + teamBChars.length > 0
    ? computeAuctionResult(teamAChars.map(toResultFighter), teamBChars.map(toResultFighter), hasAuctionPrices ? auctionPrices : undefined)
    : null;
  const auctionMvp = auctionResult?.mvpId ? [...teamAChars, ...teamBChars].find((c) => c.id === auctionResult.mvpId) ?? null : null;
  const auctionBestValue = auctionResult?.bestValueId
    ? [...teamAChars, ...teamBChars].map((c, i) => ({ c, price: (i < teamAChars.length ? aPrices[i] : bPrices[i - teamAChars.length]) as number })).find((x) => x.c.id === auctionResult.bestValueId) ?? null
    : null;
  // MVP: the §20 MVP for auction battles (same source the room used to
  // record the battle), the simulator MVP otherwise.
  const displayMvpName = auctionMvp ? auctionMvp.name : mvpName;
  // Best Value: highest rating-per-dollar — §20 Best Value for auction
  // battles (draw pool = both teams), the winning-team rating-per-dollar
  // otherwise. A $0 price is the best possible value (infinite
  // rating-per-dollar), never a divide-by-zero error.
  const winnerChars = battle.winner === "A" ? teamAChars : teamBChars;
  const winnerPrices = battle.winner === "A" ? aPrices : bPrices;
  const bestValue = auctionBestValue ?? (hasAuctionPrices && !isDraw
    ? winnerChars.map((c, i) => ({ c, price: winnerPrices[i] as number, value: (winnerPrices[i] as number) > 0 ? overallRating(c.stats) / (winnerPrices[i] as number) : Infinity })).sort((x, y) => y.value - x.value)[0] ?? null
    : null);
  // Highest Purchase (§23): the single most expensive character bought
  // in the match, across both teams. Omitted with no price data.
  const highestPurchase = hasAuctionPrices
    ? [...teamAChars.map((c, i) => ({ c, price: aPrices[i] as number })), ...teamBChars.map((c, i) => ({ c, price: bPrices[i] as number }))].sort((x, y) => y.price - x.price)[0] ?? null
    : null;
  // XP: the real rule — winner's team +100, loser's +25, draw +50 each
  // (§26) — shown for the VIEWER's outcome, signed-in players only.
  // Guests earn no XP, so no XP value is shown for them (nor for a
  // non-player viewer). No "Coins" — SPYDEX has no coins system.
  const viewerXp = user && !user.isGuest && viewedTeam !== null
    ? (battle.mode === "auction" && isDraw ? AUCTION_DRAW_XP : viewedTeam === battle.winner ? (battle.mode === "auction" ? AUCTION_WIN_XP : 100) : (battle.mode === "auction" ? AUCTION_LOSS_XP : 25))
    : null;
  // Match Completed: real lots closed / pool size — auction battles only.
  // poolSize is the match total (9 at 2 players, 12 at 4, 18 at 6);
  // pool itself is only the revealed prefix in Supabase mode, so it
  // must not be used as the denominator.
  const matchCompleted = battle.mode === "auction" && auction ? `${auction.history.length}/${auction.poolSize}` : null;
  const viewerWon = viewedTeam !== null && viewedTeam === battle.winner;
  const resultTitle = isDraw ? "DRAW" : viewedTeam === null ? "VICTORY" : viewerWon ? "VICTORY" : "DEFEAT";
  // §20 figures for the facts line (auction only): the final team scores
  // and the universe-based synergy from auction-result.ts. Non-auction
  // battles keep the simulator points / rating sums above.
  const auctionScoreA = auctionResult?.scoreA ?? battle.auctionScores?.a ?? null;
  const auctionScoreB = auctionResult?.scoreB ?? battle.auctionScores?.b ?? null;
  const auctionSynA = auctionTeamSynergy(teamAChars.map((c) => c.universe));
  const auctionSynB = auctionTeamSynergy(teamBChars.map((c) => c.universe));

  /** Share Result (§23): copies this battle's link — a real clipboard
      action, like the room page's Copy invite link. */
  const copyBattleLink = async () => {
    try { await navigator.clipboard.writeText(`${window.location.origin}/battle/${battle.id}`); setCopiedBattle(true); setTimeout(() => setCopiedBattle(false), 2000); } catch { setCopiedBattle(false); }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-10" data-anim-quality={quality}>
      {/* VS intro overlay (auto-skipped under reduced motion). */}
      <AnimatePresence>
        {phase === "intro" && (
          <BattleIntro
            key={introKey}
            teamAName={battle.teamA.name}
            teamBName={battle.teamB.name}
            teamA={teamAChars}
            teamB={teamBChars}
            quality={quality}
            onSkip={skipIntro}
          />
        )}
      </AnimatePresence>

      <div className="text-center">
        <span className="text-xs font-black tracking-[0.25em] text-accent">BATTLE ARENA · SEED {battle.seed.slice(0, 18)}</span>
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
        <p className="text-muted mt-2 text-sm flex items-center justify-center gap-2"><Swords size={16} /> {battle.mode} · {new Date(battle.createdAt).toLocaleString()}</p>
      </div>

      <BattleControls
        phase={phase}
        sound={prefs.sound}
        music={prefs.music}
        quality={quality}
        sfxVol={prefs.sfxVol}
        musicVol={prefs.musicVol}
        onToggleSound={() => { const next = !prefs.sound; setSound(next); if (!next) stopBattleMusic(); }}
        onToggleMusic={() => setMusic(!prefs.music)}
        onQuality={(q) => setAnimQuality(q)}
        onSfxVol={(v) => { setSfxVolume(v); applySoundVolumes(); }}
        onMusicVol={(v) => { setMusicVolume(v); applySoundVolumes(); }}
        onSkipIntro={skipIntro}
        onSkipAnimation={skipAnimation}
        onReplay={replay}
      />

      <div className="flex flex-col md:flex-row gap-4 mt-6">
        <TeamCol title={`Team A — ${battle.teamA.name}`} ids={battle.teamA.characterIds} winner={done && battle.winner === "A"} from="left" quality={quality} />
        <motion.div
          initial={reduce ? { opacity: 1 } : { scale: 0, rotate: -20 }}
          animate={{ scale: 1, rotate: 0 }}
          transition={{ type: "spring", stiffness: 300, damping: 13, delay: 0.2 }}
          className="flex md:flex-col items-center justify-center gap-2"
        >
          <span className="text-3xl font-black gradient-text">VS</span>
          {/* Defect 10 (live-test 2026-12-10): for auction battles this
              centre tally is NOT a simulated-round score — the single
              "round" is a summary record, and the winner is decided by
              the Power Scaling score. Showing the round tally (0–1)
              beside a DEFEAT verdict reads as a contradiction, so
              auction battles show the deciding Power Scaling score here
              instead. Other modes keep the round tally. Display only —
              the scores are the same figures the victory panel shows. */}
          {battle.mode === "auction" && auctionScoreA !== null && auctionScoreB !== null ? (
            <>
              <span className="font-num font-bold text-xl">{auctionScoreA} – {auctionScoreB}</span>
              <span className="text-xs font-bold text-muted">POWER SCALING — DECIDES THE WINNER</span>
            </>
          ) : (
            <>
              <span className="font-num font-bold text-xl"><AnimatedNumber value={cum.a} /> – <AnimatedNumber value={cum.b} /></span>
              <span className="text-xs font-bold text-muted">FINAL {battle.aPoints} – {battle.bPoints}</span>
            </>
          )}
        </motion.div>
        <TeamCol title={`Team B — ${battle.teamB.name}`} ids={battle.teamB.characterIds} winner={done && battle.winner === "B"} from="right" quality={quality} />
      </div>
      <div className="flex items-baseline justify-between mt-10">
        {/* Defect 10: an auction battle has no simulated rounds — its one
            "round" is a summary record of the Power Scaling result. The
            heading and status say so for auction battles, so the 1–0-style
            record can never read as a fight the losing side won. */}
        <h2 className="text-xl font-black">{battle.mode === "auction" ? "Match Record" : "Battle Rounds"}</h2>
        {!done ? (
          <button type="button" onClick={skipAnimation} className="text-sm font-bold text-accent hover:text-white flex items-center gap-1.5">
            <FastForward size={15} /> Skip to result
          </button>
        ) : (
          <span className="text-sm font-bold text-muted">{battle.mode === "auction" ? "1 summary record — complete" : `Round ${battle.rounds.length} of ${battle.rounds.length} — complete`}</span>
        )}
      </div>
      <p className="text-xs text-muted mt-1">{battle.mode === "auction"
        ? (!done ? "Revealing the match record…" : "Summary record — the Power Scaling result, not a simulated round. The winner is decided by the Power Scaling score, not by rounds.")
        : (!done ? `Revealing round ${Math.min(revealed + 1, battle.rounds.length)} of ${battle.rounds.length}…` : "All rounds revealed.")}</p>
      <div className="space-y-3 mt-4">
        <AnimatePresence initial={false}>
          {battle.rounds.slice(0, revealed).map((r) => {
            const scores = parseRoundScores(r.text);
            const winSide = roundWinner(scores);
            const fa = teamAChars[(r.round - 1) % teamAChars.length];
            const fb = teamBChars[(r.round - 1) % teamBChars.length];
            const winnerChar = winSide === "A" ? fa : fb;
            const loserChar = winSide === "A" ? fb : fa;
            const cat = winnerChar ? attackCategory(winnerChar.stats) : "power";
            return (
              <BattleRoundCard
                key={r.round}
                round={r}
                scores={scores}
                category={cat}
                winnerChar={winnerChar || null}
                loserChar={loserChar || null}
                quality={quality}
                cumulative={cumulativePoints(battle.rounds, r.round)}
                totalRounds={battle.rounds.length}
              />
            );
          })}
        </AnimatePresence>
        {!done && <p className="text-muted text-sm pulse-glow">{battle.mode === "auction" ? "Recording the match result…" : "Simulating rounds…"}</p>}
      </div>
      {done && (
        <motion.div
          ref={victoryRef}
          initial={reduce ? { opacity: 1 } : { opacity: 0, y: 24, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ type: "spring", stiffness: 220, damping: 18 }}
          className={`sdx-victory glass rounded-2xl p-6 mt-8 glow relative overflow-hidden${isDraw ? " sdx-vic-draw" : resultTitle === "DEFEAT" ? " sdx-vic-defeat" : ""}`}
          data-testid="battle-victory"
        >
          {!reduce && quality !== "low" && <BattleConfetti />}
          {/* Celebration sparkles — pure motion, no assets. */}
          {!reduce && [12, 32, 55, 78, 90].map((left, i) => (
            <motion.span
              key={i}
              aria-hidden
              className="absolute top-2 text-gold"
              style={{ left: `${left}%` }}
              initial={{ y: 0, opacity: 0, rotate: 0 }}
              animate={{ y: [0, -14, 0], opacity: [0, 1, 0.4], rotate: 180 }}
              transition={{ duration: 1.8, delay: 0.2 + i * 0.15, repeat: Infinity, repeatDelay: 1.2 }}
            >
              <Sparkles size={16} />
            </motion.span>
          ))}
          <span className="sdx-vic-season">❀ SAKURA SEASON IN THE MULTIVERSE</span>
          <div className="sdx-vic-title-row">
            <Laurel />
            <h2 className="sdx-vic-title" data-testid="victory-heading">{resultTitle}</h2>
            <Laurel flip />
          </div>
          <p className="sdx-vic-pill">{isDraw ? "❀ DRAW ❀" : `❀ ${winnerName} WINS ❀`}</p>
          {/* Kept verbatim for the suites that assert it ("Team A Wins — X",
              /Wins —/): the winner line under the pill. A draw gets the
              equal-scores line instead — never "Team D Wins". */}
          {isDraw ? (
            <p className="sdx-vic-winsline">Draw — both teams finish level{auctionScoreA !== null && auctionScoreB !== null ? ` on ${auctionScoreA} vs ${auctionScoreB}` : ""}</p>
          ) : (
            <p className="sdx-vic-winsline">Team {battle.winner} Wins — {winnerName}</p>
          )}
          <p className="sdx-vic-sub">— {battle.mode === "auction" ? "ANIME AUCTION • POWER SCALING" : `${battle.mode.toUpperCase()} BATTLE`} —</p>
          {/* Defects 9 + 10 (live-test 2026-12-10): a team can total more
              power (487.7 vs 270.4) yet lose on Power Scaling (77.4 vs
              84.6), and the single summary round can read as a fight
              result contradicting the verdict. Restated at the verdict:
              the winner is decided by the Power Scaling score — the
              AVERAGE per-character score + synergy, not total power —
              and the match record above is a summary of that score, not
              a simulated round. Copy only; no numbers or logic change. */}
          {battle.mode === "auction" && auctionScoreA !== null && auctionScoreB !== null && (
            <p className="sdx-vic-explain">Decided by the Power Scaling score — the average per-character score + synergy, not total power. A team can total more power across more characters and still lose on average. The match record above is a summary of that score, not a simulated fight.</p>
          )}
          {viewerLost && <p className="sdx-vic-lost">Your team fell this time — rematch and take it back.</p>}
          {isDraw && <p className="sdx-vic-lost" style={{ color: "var(--color-text)" }}>Equal Power Scaling scores — the match is a draw, +50 XP each.</p>}
          {/* Both teams' drafted lists (real portraits + price paid per
              character when the room's auction prices are known), golden
              Sakura trophy centre. Prices/totals are omitted entirely when
              the auction data is missing — the panel works for every mode.
              Winner panel: golden highlight. Loser: muted. Draw: equal. */}
          <div className="sdx-vic-grid">
            <VictoryTeamPanel name={battle.teamA.name} chars={teamAChars} prices={aPrices} spent={aSpent} isWinner={battle.winner === "A"} isDraw={isDraw} hasPrices={hasAuctionPrices} />
            <div className="sdx-vic-trophy"><SakuraTrophy /></div>
            <VictoryTeamPanel name={battle.teamB.name} chars={teamBChars} prices={bPrices} spent={bSpent} isWinner={battle.winner === "B"} isDraw={isDraw} hasPrices={hasAuctionPrices} />
          </div>
          {/* MVP strip — all real: MVP from the §20 result (auction) or the
              simulator (other modes), Best Value = highest rating-per-dollar
              (draw pool = both teams), XP = the real +100/+25/+50 rule for
              the viewer's outcome (signed-in players only; guests earn no
              XP), Match Completed = real lots closed / pool size (auction
              battles only). No coins — SPYDEX has none. */}
          <div className="sdx-vic-strip">
            <span><Crown size={16} /> MVP: <b>{displayMvpName}</b></span>
            {bestValue && <span><Gem size={16} /> Best Value: <b>{bestValue.c.name} (${bestValue.price})</b></span>}
            {highestPurchase && <span><CircleDollarSign size={16} /> Highest Purchase: <b>{highestPurchase.c.name} (${highestPurchase.price})</b></span>}
            {viewerXp !== null && <span><Star size={16} /> XP <b>+{viewerXp}</b></span>}
            {matchCompleted && <span><Check size={16} /> Match Completed <b>{matchCompleted}</b></span>}
          </div>
          <p className="sdx-vic-facts">{battle.mode === "auction" && auctionScoreA !== null && auctionScoreB !== null
            ? <>Power Scaling score {auctionScoreA} – {auctionScoreB} · Synergy {auctionSynA}/10 – {auctionSynB}/10{matchCompleted ? <> · Match Completed {matchCompleted}</> : null}</>
            : <>Final score {battle.aPoints}–{battle.bPoints} · Team power {aPower} – {bPower} · Synergy {aSyn}/10 – {bSyn}/10 · Rounds {battle.aPoints}–{battle.bPoints}</>}</p>
          <p className="sdx-vic-explain">{battle.explanation}</p>
          <p className="sdx-vic-disclaimer">Fictional simulation for fun — cross-universe battles are not objective canonical outcomes.</p>
          <div className="sdx-vic-actions">
            <Link href="/create" className="sdx-vic-btn sdx-vic-btn-darkgreen"><RotateCcw size={18} /> Rematch — New Room</Link>
            <Link href="/games" className="sdx-vic-btn sdx-vic-btn-green"><Gamepad2 size={18} /> PLAY AGAIN</Link>
            <Link href={`/room/${battle.roomCode}`} className="sdx-vic-btn sdx-vic-btn-pink"><Home size={18} /> RETURN TO LOBBY</Link>
            <Link href={`/results/${battle.id}`} className="sdx-vic-btn sdx-vic-btn-grad">VIEW RESULTS &amp; VOTE</Link>
            <button type="button" onClick={() => void copyBattleLink()} className="sdx-vic-btn sdx-vic-btn-ghost"><Share2 size={18} /> {copiedBattle ? "Copied!" : "Share Result"}</button>
            <Link href="/" className="sdx-vic-btn sdx-vic-btn-ghost"><ArrowLeft size={18} /> Back to Home</Link>
          </div>
        </motion.div>
      )}
    </div>
  );
}
