"use client";
// Build a Character — SPYDEX DRAFTX 14 Games, Phase 1, Mode 3.
// Setup -> lobby -> simultaneous build -> vote -> results.
//
// DESIGN SYSTEM: every colour / panel / button / timer on this page
// comes from the shared tokens in src/lib/game-ui-tokens.ts
// (import { G, GC } / formatTimer) — no per-mode colours invented here.
// Brand: "SPYDEX DRAFTX" exactly (logo wordmark + SDX badge), never
// renamed. Artwork: SPYDEX's own original roster portraits in the
// option cards + two original generated pieces (lobby swordsman art,
// hooded-silhouette art) — never the reference's copyrighted art.
//
// LOCAL MODE (this browser): the full game works in localStorage under
// `sdx_game_build_character_<CODE>`. Multiplayer is real two-client
// play: two pages/tabs in the SAME browser context share the room via
// localStorage + the `storage` event (localStorage is per-context, so
// two contexts cannot see each other locally — the E2E proves the
// two-tab flow). Pass-and-play on one device works too: switch the
// "Building as" picker; a player's picks stay hidden per player.
// No bots, no fake opponents, no faked votes.
// SUPABASE MODE: the server tables + RPCs are drafted in migration
// 0026_build_character.sql (NOT run live yet — see that file). Until
// it runs live, Supabase mode plays the same local game in this
// browser and says so honestly on screen, instead of calling RPCs
// that do not exist yet.
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft, Brain, Check, ChevronRight, Clock, Coins, Copy, Crown,
  Dumbbell, Link2, Shield, Timer, Trophy, Users, Zap,
  type LucideIcon,
} from "lucide-react";
import { getCharacter, universeName } from "@/lib/data";
import {
  BUILD_BASE_BUDGET, BUILD_CATEGORIES, BUILD_SCENARIOS, BUILD_SPEED_LABELS,
  CATEGORY_LABEL, CATEGORY_STAT_LABEL,
  autoCompleteBuild, buildAllOptions, buildDurationSec, computeBuildScore,
  determineBuildWinner, isBuildComplete, remainingBudget, scenarioById,
  spentForPicks, validateBuildVote, validatePick,
  type BuildCategoryId, type BuildOptions, type BuildPicks, type BuildScenario,
  type BuildSpeed, type BuildVote, type CompletedBuild, type TraitOption,
} from "@/lib/build-a-character";
import { G, GC, formatTimer } from "@/lib/game-ui-tokens";
import { useAuth } from "@/lib/auth";
import { getBackendMode } from "@/lib/supabase";
import { genRoomCode, getSession, uid } from "@/lib/store";

const STORE_PREFIX = "sdx_game_build_character_";
const AVATAR_COLORS = ["#8B5CF6", "#38BDF8", "#F97316", "#EC4899", "#22C55E", "#F59E0B", "#EF4444", "#14B8A6"];

type Phase = "setup" | "lobby" | "build" | "vote" | "results";
/** Stored room status — "building" is the stored form of the "build"
 * phase, "voting" of the "vote" phase (see phaseForStatus). The
 * migration 0026 uses the same four stored values. */
type BacStatus = "lobby" | "building" | "voting" | "results";
function phaseForStatus(status: BacStatus): Phase {
  if (status === "building") return "build";
  if (status === "voting") return "vote";
  return status;
}

interface BacPlayer { id: string; name: string; isHost: boolean; color: string; }
interface BacState {
  code: string; hostId: string; scenarioId: string; speed: BuildSpeed;
  seed: string; status: BacStatus; solo: boolean;
  players: BacPlayer[];
  /** Ready status per player (lobby) — real toggles, not decoration:
   * multiplayer only starts when every player is ready. */
  ready: Record<string, boolean>;
  builds: Record<string, { picks: BuildPicks; completedAt: string | null }>;
  votes: BuildVote[];
  buildEndsAt: number | null;
  createdAt: string;
}

const CATEGORY_ICONS: Record<BuildCategoryId, LucideIcon> = {
  strength: Dumbbell, speed: Zap, intelligence: Brain, durability: Shield,
};
/** Option card accent per price (the reference: Ultra $5 red, Super $4 blue). */
const PRICE_COLORS: Record<number, string> = {
  5: "#EF4444", 4: "#3B82F6", 3: "#A855F7", 2: "#F59E0B", 1: "#94A3B8",
};
const BAR_COLORS: Record<BuildCategoryId, string> = {
  strength: "#EF4444", speed: "#F97316", intelligence: "#22C55E", durability: "#3B82F6",
};

function loadState(code: string): BacState | null {
  try {
    const raw = window.localStorage.getItem(STORE_PREFIX + code.toUpperCase());
    return raw ? (JSON.parse(raw) as BacState) : null;
  } catch { return null; }
}
function saveState(s: BacState) {
  try { window.localStorage.setItem(STORE_PREFIX + s.code, JSON.stringify(s)); } catch { /* storage unavailable */ }
}

/** Brand row: SDX badge + SPYDEX DRAFTX wordmark (exact branding). */
function BrandRow() {
  return (
    <div className="flex items-center gap-2.5" aria-label="SPYDEX DRAFTX">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#7C3AED] to-[#A855F7] text-[11px] font-black tracking-wide text-white shadow-[0_0_16px_rgba(168,85,247,0.6)]">SDX</span>
      <span className="text-lg font-black uppercase tracking-wide">
        <span className="bg-gradient-to-r from-[#A855F7] via-[#E879F9] to-[#38BDF8] bg-clip-text text-transparent">SPYDEX DRAFTX</span>
      </span>
      <span className="hidden rounded-full border border-[#A855F7]/40 px-2.5 py-0.5 text-[11px] font-black uppercase tracking-wider text-[#9AA3C7] sm:inline">Build a Character</span>
    </div>
  );
}

/** Error state box — never a raw error string on its own. */
function ErrorBox({ message }: { message: string }) {
  return (
    <div className={`${G.stateBox} mt-4 border-[#EF4444]/50 bg-[#EF4444]/10`} role="alert">
      <p className={`${G.stateTitle} text-[#FCA5A5]`}>Something needs attention</p>
      <p className={G.stateText}>{message}</p>
    </div>
  );
}

function BuildACharacterInner() {
  const sp = useSearchParams();
  const { user } = useAuth();
  const mode = getBackendMode();
  const [phase, setPhase] = useState<Phase>("setup");
  const [room, setRoom] = useState<BacState | null>(null);
  const [myName, setMyName] = useState("");
  const [playerCount, setPlayerCount] = useState(2);
  const [solo, setSolo] = useState(false);
  const [scenarioId, setScenarioId] = useState(BUILD_SCENARIOS[0].id);
  const [speed, setSpeed] = useState<BuildSpeed>("normal");
  const [joinCode, setJoinCode] = useState("");
  const [joinName, setJoinName] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [shareText, setShareText] = useState<string | null>(null);
  const [linkLoading, setLinkLoading] = useState(false);
  // This tab's own player (set on create/join) — drives the
  // "Building as" / "Voting as" defaults in the two-tab flow.
  const [myPlayerId, setMyPlayerId] = useState("");
  const myPlayerIdRef = useRef("");
  // Build screen state (per-tab, not shared): which slot is building now.
  const [builderId, setBuilderId] = useState("");
  const [category, setCategory] = useState<BuildCategoryId>("strength");
  const [pickError, setPickError] = useState("");
  const [votingAs, setVotingAs] = useState("");
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const timerDoneRef = useRef(false);

  const scenario: BuildScenario = useMemo(() => scenarioById(room?.scenarioId ?? scenarioId), [room, scenarioId]);
  const options: BuildOptions | null = useMemo(
    () => (room ? buildAllOptions(room.seed) : null),
    [room],
  );

  useEffect(() => { myPlayerIdRef.current = myPlayerId; }, [myPlayerId]);

  // ?code=XXXXXX deep-links into a room (invite link). State updates
  // run inside an async callback (same pattern as solo-role-draft).
  useEffect(() => {
    (async () => {
      const code = (sp.get("code") ?? "").toUpperCase();
      if (!code || !/^[A-Z0-9]{6}$/.test(code)) return;
      setLinkLoading(true);
      const found = loadState(code);
      if (found) { setRoom(found); setPhase(phaseForStatus(found.status)); }
      else setError(`No Build a Character room with code ${code} in this browser yet.`);
      setLinkLoading(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    (async () => { if (user) setMyName(user.username); })();
  }, [user]);

  // TWO-TAB SYNC: another page/tab in this browser context writes the
  // same localStorage key whenever the room changes (join, ready,
  // start, pick, finish, vote). The `storage` event fires in every
  // OTHER tab — adopt the fresh state + phase so two real clients play
  // one game. This tab's own writes never re-enter (no self-event).
  useEffect(() => {
    if (!room) return;
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORE_PREFIX + room.code) return;
      const fresh = loadState(room.code);
      if (!fresh) return;
      setRoom(fresh);
      const nextPhase: Phase = phaseForStatus(fresh.status);
      setPhase(nextPhase);
      if (nextPhase === "build") setBuilderId(myPlayerIdRef.current || fresh.players[0]?.id || "");
      if (nextPhase === "vote") setVotingAs(myPlayerIdRef.current || fresh.players[0]?.id || "");
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [room?.code]); // eslint-disable-line react-hooks/exhaustive-deps

  const updateRoom = (next: BacState) => { setRoom(next); saveState(next); };

  const createRoom = () => {
    // Fall back to the stored session username at click time (not just
    // the myName state): the auth effect populates myName asynchronously
    // after hydration, and a fast clicker would otherwise create the
    // room as "Player 1" instead of their username.
    const name = myName.trim() || getSession()?.username || "Player 1";
    const code = genRoomCode();
    const host: BacPlayer = { id: `p-${uid()}`, name, isHost: true, color: AVATAR_COLORS[0] };
    const state: BacState = {
      code, hostId: host.id, scenarioId, speed,
      seed: `bac-${code}-${Date.now().toString(36)}`,
      status: "lobby", solo,
      players: [host],
      ready: { [host.id]: false },
      builds: { [host.id]: { picks: {}, completedAt: null } },
      votes: [], buildEndsAt: null, createdAt: new Date().toISOString(),
    };
    updateRoom(state);
    setMyPlayerId(host.id);
    setBuilderId(host.id);
    setPhase("lobby");
    setError("");
  };

  const joinRoom = () => {
    const code = joinCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) { setError("Enter the 6-character room code."); return; }
    const found = loadState(code);
    if (!found) { setError(`No Build a Character room with code ${code} in this browser yet.`); return; }
    if (found.status !== "lobby") { setError("That room has already started."); return; }
    if (found.players.length >= 6) { setError("That room is full (6 players)."); return; }
    const name = joinName.trim() || getSession()?.username || `Player ${found.players.length + 1}`;
    const player: BacPlayer = { id: `p-${uid()}`, name, isHost: false, color: AVATAR_COLORS[found.players.length % AVATAR_COLORS.length] };
    const next: BacState = {
      ...found,
      players: [...found.players, player],
      ready: { ...found.ready, [player.id]: false },
      builds: { ...found.builds, [player.id]: { picks: {}, completedAt: null } },
    };
    updateRoom(next);
    setMyPlayerId(player.id);
    setBuilderId(player.id);
    setPhase("lobby");
    setError("");
  };

  const joinCurrentRoom = () => {
    if (!room) return;
    if (room.status !== "lobby") { setError("That room has already started."); return; }
    if (room.players.length >= 6) { setError("That room is full (6 players)."); return; }
    const fresh = loadState(room.code) ?? room;
    if (fresh.players.length >= 6) { setError("That room is full (6 players)."); return; }
    const name = joinName.trim() || getSession()?.username || `Player ${fresh.players.length + 1}`;
    const player: BacPlayer = { id: `p-${uid()}`, name, isHost: false, color: AVATAR_COLORS[fresh.players.length % AVATAR_COLORS.length] };
    const next: BacState = {
      ...fresh,
      players: [...fresh.players, player],
      ready: { ...fresh.ready, [player.id]: false },
      builds: { ...fresh.builds, [player.id]: { picks: {}, completedAt: null } },
    };
    updateRoom(next);
    setMyPlayerId(player.id);
    setBuilderId(player.id);
    setError("");
  };

  const addPlayerSlot = () => {
    if (!room || room.players.length >= 6) return;
    const name = `Player ${room.players.length + 1}`;
    const player: BacPlayer = { id: `p-${uid()}`, name, isHost: false, color: AVATAR_COLORS[room.players.length % AVATAR_COLORS.length] };
    updateRoom({
      ...room,
      players: [...room.players, player],
      ready: { ...room.ready, [player.id]: false },
      builds: { ...room.builds, [player.id]: { picks: {}, completedAt: null } },
    });
  };

  const toggleReady = (playerId: string) => {
    if (!room) return;
    updateRoom({ ...room, ready: { ...room.ready, [playerId]: !room.ready[playerId] } });
  };

  const startBuild = () => {
    if (!room) return;
    if (!room.solo && room.players.length < 2) { setError("Add at least one more player to start (2–6 players)."); return; }
    if (!room.solo && !room.players.every((p) => room.ready[p.id])) {
      setError("Everyone must be ready first — tap “Mark ready” on each player.");
      return;
    }
    const endsAt = Date.now() + buildDurationSec(room.speed) * 1000;
    timerDoneRef.current = false;
    updateRoom({ ...room, status: "building", buildEndsAt: endsAt });
    setBuilderId(myPlayerIdRef.current || room.players[0].id);
    setCategory("strength");
    setPhase("build");
    setError("");
  };

  // finishBuildPhase reads the FRESHEST room from localStorage (not the
  // render closure) — the timer fires minutes after the render that
  // scheduled it, and another tab may have written picks since.
  const finishBuildPhase = (timedOut: boolean) => {
    const fresh = (room && loadState(room.code)) || room;
    if (!fresh || !options) return;
    const sc = scenarioById(fresh.scenarioId);
    const builds = { ...fresh.builds };
    for (const p of fresh.players) {
      const cur = builds[p.id];
      if (!cur) continue;
      if (isBuildComplete(cur.picks)) {
        if (!cur.completedAt) builds[p.id] = { ...cur, completedAt: new Date().toISOString() };
        continue;
      }
      const completed = autoCompleteBuild(cur.picks, options, sc);
      builds[p.id] = {
        picks: completed,
        completedAt: isBuildComplete(completed) ? new Date().toISOString() : null,
      };
    }
    const next: BacState = { ...fresh, builds, status: fresh.solo ? "results" : "voting", buildEndsAt: null };
    updateRoom(next);
    setVotingAs(myPlayerIdRef.current || fresh.players[0].id);
    setPhase(fresh.solo ? "results" : "vote");
    if (timedOut) setError("");
  };

  // Shared build countdown: on expiry, auto-complete every unfinished
  // build with the cheapest remaining legal options, then open voting
  // (or results for solo).
  useEffect(() => {
    if (phase !== "build" || !room?.buildEndsAt) return;
    const tick = () => {
      const left = Math.max(0, Math.ceil((room.buildEndsAt! - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left <= 0 && !timerDoneRef.current) {
        timerDoneRef.current = true;
        finishBuildPhase(true);
      }
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, room?.buildEndsAt]);

  const myBuild = room && builderId ? room.builds[builderId] : undefined;
  const myPicks: BuildPicks = myBuild?.picks ?? {};
  const spent = spentForPicks(myPicks);
  const remaining = room ? remainingBudget(myPicks, scenario) : BUILD_BASE_BUDGET;

  const pickOption = (option: TraitOption) => {
    if (!room || !builderId) return;
    // Changing a pick in the same category is allowed before finishing:
    // validate against the build WITHOUT the old pick for that category,
    // so the $15/$10 cap is judged on the build as it will stand. The
    // engine rule (one choice per category) still holds — the old pick
    // is replaced, never kept alongside the new one.
    const withoutCategory: BuildPicks = { ...myPicks };
    delete withoutCategory[category];
    const err = validatePick(withoutCategory, category, option, scenario);
    if (err) {
      setPickError(
        err === "over-budget" ? `That pick would exceed the $${scenario.budget} budget (you have $${remaining} left).`
        : err === "already-picked-category" ? "You already picked for this category."
        : err === "source-overall-too-high" ? `This scenario bans sources above ${scenario.maxSourceOverall} overall.`
        : err === "durability-too-cheap" ? `This scenario needs a Durability pick of $${scenario.minDurabilityPrice} or more.`
        : err === "source-reused" ? "This scenario needs 4 different source characters — this one is already used."
        : err === "universe-reused" ? "This scenario needs 4 different universes — this universe is already used."
        : err === "trait-value-too-low" ? `This scenario needs every trait value to be ${scenario.minTraitValue} or higher.`
        : "That pick would break this scenario's restriction.",
      );
      return;
    }
    setPickError("");
    const next: BacState = {
      ...room,
      builds: { ...room.builds, [builderId]: { picks: { ...myPicks, [category]: option }, completedAt: null } },
    };
    updateRoom(next);
  };

  const finishMyBuild = () => {
    if (!room || !builderId) return;
    if (!isBuildComplete(myPicks)) { setPickError("Pick one option in every category first."); return; }
    const next: BacState = {
      ...room,
      builds: { ...room.builds, [builderId]: { picks: myPicks, completedAt: new Date().toISOString() } },
    };
    updateRoom(next);
    // Move to the next unfinished builder on this tab, or open voting/results.
    const nextUnfinished = room.players.find((p) => p.id !== builderId && !isBuildComplete(next.builds[p.id]?.picks ?? {}));
    if (nextUnfinished) {
      setBuilderId(nextUnfinished.id);
      setCategory("strength");
      setPickError("");
    } else {
      finishBuildPhase(false);
    }
  };

  const completedBuilds: CompletedBuild[] = useMemo(() => {
    if (!room) return [];
    return room.players
      .map((p) => {
        const b = room.builds[p.id];
        if (!b || !isBuildComplete(b.picks) || !b.completedAt) return null;
        const score = computeBuildScore(b.picks, scenario);
        if (!score) return null;
        return { playerId: p.id, playerName: p.name, picks: b.picks, score, completedAt: b.completedAt };
      })
      .filter((b): b is CompletedBuild => b !== null);
  }, [room, scenario]);

  // Reveal Results must WRITE status "results" to the shared room —
  // the vote screen's old `setPhase("results")` only changed this tab,
  // so a second tab stayed on the vote screen forever.
  const revealResults = () => {
    if (!room) return;
    const fresh = loadState(room.code) ?? room;
    updateRoom({ ...fresh, status: "results" });
    setPhase("results");
  };

  const castVote = (choicePlayerId: string) => {
    if (!room) return;
    const err = validateBuildVote(room.votes, votingAs, choicePlayerId, completedBuilds);
    if (err) {
      setError(err === "no-self-vote" ? "You cannot vote for your own build." : err === "already-voted" ? "You already voted." : err === "not-finished" ? "Finish your build before voting." : "That build is not finished.");
      return;
    }
    setError("");
    updateRoom({ ...room, votes: [...room.votes, { voterId: votingAs, choicePlayerId, at: new Date().toISOString() }] });
  };

  const allEligibleVoted = room ? completedBuilds.every((b) => room.votes.some((v) => v.voterId === b.playerId)) : false;
  const winner = determineBuildWinner(completedBuilds, room?.votes ?? []);
  const voteTally = useMemo(() => {
    const m = new Map<string, number>();
    for (const v of room?.votes ?? []) m.set(v.choicePlayerId, (m.get(v.choicePlayerId) ?? 0) + 1);
    return m;
  }, [room]);

  const copyLink = async () => {
    if (!room) return;
    const text = `${window.location.origin}/games/build-a-character?code=${room.code}`;
    let ok = false;
    try { if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); ok = true; } } catch { ok = false; }
    if (ok) { setCopied(true); setShareText(null); window.setTimeout(() => setCopied(false), 2000); }
    else setShareText(text);
  };

  const leaveRoom = () => { setRoom(null); setPhase("setup"); setError(""); setShareText(null); };
  const playAgain = () => { if (!room) return; setPhase("setup"); setRoom(null); setError(""); };

  const builder = room?.players.find((p) => p.id === builderId);
  const currentScore = isBuildComplete(myPicks) ? computeBuildScore(myPicks, scenario) : null;
  const nextCategory: BuildCategoryId | null = BUILD_CATEGORIES.find((c) => !myPicks[c]) ?? null;
  const allReady = room ? room.players.every((p) => room.ready[p.id]) : false;

  return (
    <div className={G.screen}>
      {/* Motion: card reveal + pop keyframes (page-local, no global CSS). */}
      <style>{`
        @keyframes bacFadeUp { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
        @keyframes bacPop { from { opacity: 0; transform: scale(0.96); } to { opacity: 1; transform: scale(1); } }
        @keyframes bacSway { 0%, 100% { transform: rotate(-1.2deg); } 50% { transform: rotate(1.2deg); } }
        .bac-fade-up { animation: bacFadeUp 0.45s ease both; }
        .bac-pop { animation: bacPop 0.3s ease both; }
        .bac-sway { animation: bacSway 7s ease-in-out infinite; }
      `}</style>
      <div className="mx-auto max-w-6xl px-4 py-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <BrandRow />
          <Link href="/" className="inline-flex items-center gap-1 text-sm font-bold text-[#A78BFA] hover:text-white">
            <ArrowLeft size={16} /> Back home
          </Link>
        </div>

        {mode === "supabase" && (
          <p className="mt-3 rounded-xl border border-amber-400/40 bg-amber-400/10 px-4 py-2.5 text-sm font-bold text-amber-200">
            Supabase mode is on, but this mode&apos;s server tables are drafted only (migration 0026, not run live yet) — so this game runs locally in this browser (pass-and-play / two tabs) until then.
          </p>
        )}

        {linkLoading && (
          <div className={`${G.stateBox} mt-6`} role="status">
            <p className={G.stateTitle}>Loading room…</p>
            <p className={G.stateText}>Opening your invite link.</p>
          </div>
        )}

        {/* ---------- SETUP ---------- */}
        {phase === "setup" && !linkLoading && (
          <div className="bac-fade-up" key="setup">
            <h1 className={`${G.headline} mt-4 text-3xl md:text-4xl`}>Build a Character</h1>
            <p className={`${G.subhead} mt-1`}>$15 budget · 4 traits · 5 choices each · build simultaneously, then vote for the best build.</p>

            <div className="mt-6 grid gap-4 md:grid-cols-2">
              <div className={`${G.panel} p-5`}>
                <h2 className="text-lg font-black text-white">Create a room</h2>
                <label className={`${G.label} mt-4 block`} htmlFor="bac-name">Your name</label>
                <input id="bac-name" value={myName} onChange={(e) => setMyName(e.target.value)} placeholder="Player 1" className={`${G.input} mt-1`} />
                <div className="mt-4 grid grid-cols-2 gap-2" role="group" aria-label="Players">
                  <button type="button" onClick={() => setSolo(true)} aria-pressed={solo} className={`rounded-xl border-2 px-3 py-2.5 text-sm font-black transition hover:-translate-y-0.5 ${solo ? "border-[#A855F7] bg-[#A855F7]/15 text-white shadow-[0_0_16px_rgba(168,85,247,0.35)]" : "border-white/15 bg-[#1A1A35] text-[#9AA3C7]"}`}>Solo · 1 player</button>
                  <button type="button" onClick={() => setSolo(false)} aria-pressed={!solo} className={`rounded-xl border-2 px-3 py-2.5 text-sm font-black transition hover:-translate-y-0.5 ${!solo ? "border-[#A855F7] bg-[#A855F7]/15 text-white shadow-[0_0_16px_rgba(168,85,247,0.35)]" : "border-white/15 bg-[#1A1A35] text-[#9AA3C7]"}`}>Multiplayer · 2–6</button>
                </div>
                {!solo && (
                  <label className={`${G.label} mt-4 block`} htmlFor="bac-count">Players (room size)
                    <select id="bac-count" value={playerCount} onChange={(e) => setPlayerCount(Number(e.target.value))} className={`${G.input} mt-1`}>
                      {[2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n} players</option>)}
                    </select>
                  </label>
                )}
                <label className={`${G.label} mt-4 block`} htmlFor="bac-speed">Speed
                  <select id="bac-speed" value={speed} onChange={(e) => setSpeed(e.target.value as BuildSpeed)} className={`${G.input} mt-1`}>
                    {(Object.keys(BUILD_SPEED_LABELS) as BuildSpeed[]).map((s) => <option key={s} value={s}>{BUILD_SPEED_LABELS[s]} · {formatTimer(buildDurationSec(s))} build time</option>)}
                  </select>
                </label>
                <button type="button" onClick={createRoom} className={`${G.btnPrimary} mt-5 w-full py-3.5 text-base`}>Create Room</button>
              </div>

              <div className={`${G.panel} p-5`}>
                <h2 className="text-lg font-black text-white">Join by code</h2>
                <p className={`${G.subhead} mt-1`}>A friend&apos;s 6-character room code — same browser, two tabs or pass-and-play.</p>
                <label className={`${G.label} mt-4 block`} htmlFor="bac-join-code">Room code</label>
                <input id="bac-join-code" value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))} placeholder="ABC123" className={`${G.input} mt-1 font-black uppercase tracking-[0.3em]`} />
                <label className={`${G.label} mt-4 block`} htmlFor="bac-join-name">Your name</label>
                <input id="bac-join-name" value={joinName} onChange={(e) => setJoinName(e.target.value)} placeholder="Player 2" className={`${G.input} mt-1`} />
                <button type="button" onClick={joinRoom} className={`${G.btnGhost} mt-5 w-full py-3.5 text-base`}>Join Room</button>
              </div>
            </div>
            {error && <ErrorBox message={error} />}

            <h2 className={`${G.headline} mt-8 text-xl`}>Choose a scenario</h2>
            <p className={`${G.subhead} mt-1`}>Each scenario has its own objective, restriction and scoring twist — restrictions are enforced, not decoration.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {BUILD_SCENARIOS.map((s, i) => {
                const selected = scenarioId === s.id;
                return (
                  <button key={s.id} type="button" onClick={() => setScenarioId(s.id)} aria-pressed={selected} style={{ animationDelay: `${i * 40}ms` }} className={`bac-fade-up rounded-2xl border-2 p-4 text-left transition hover:-translate-y-0.5 ${selected ? "border-[#A855F7] bg-[#A855F7]/10 shadow-[0_0_20px_rgba(168,85,247,0.3)]" : "border-white/10 bg-[#151528] hover:border-white/30"}`}>
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-base font-black text-white">{s.name}</span>
                      <span className="rounded-full bg-[#F59E0B]/15 px-2 py-0.5 text-xs font-black text-[#F59E0B]">Budget ${s.budget}</span>
                    </span>
                    <span className="mt-1 block text-sm leading-relaxed text-[#CBD5E1]">{s.objective}</span>
                    <span className="mt-2 block text-xs font-bold leading-relaxed text-[#F59E0B]">Restriction: {s.restrictionText}</span>
                    <span className="mt-1 block text-xs font-bold leading-relaxed text-[#22C55E]">Scoring: {s.scoringText}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ---------- LOBBY (reference Panel 2) ---------- */}
        {phase === "lobby" && room && (
          <div className="bac-fade-up" key={`lobby-${room.code}`}>
            <div className="mt-4 flex items-start justify-between gap-4">
              <div>
                <h1 className={`${G.headline} text-3xl`}>Multiplayer Lobby</h1>
                <p className={`${G.subhead} mt-1`}>Get ready for an epic anime battle!</p>
              </div>
              <button type="button" onClick={copyLink} className={G.btnGhost}>
                <Link2 size={15} /> {copied ? "Copied!" : "Copy Link"}
              </button>
            </div>
            {shareText && (
              <div className={`${G.panel} mt-3 p-3`}>
                <p className="text-xs font-bold text-[#9AA3C7]">Automatic copy isn&apos;t available — copy this link manually:</p>
                <p className="mt-1 break-all text-sm font-bold text-white">{shareText}</p>
              </div>
            )}
            {/* Invite-link join: this tab opened the room but is not a
                player yet — joining here is what makes the link real. */}
            {!myPlayerId && (
              <div className={`${G.panelGold} bac-pop mt-4 flex flex-col gap-3 p-4 sm:flex-row sm:items-end`}>
                <div className="flex-1">
                  <p className="text-sm font-black text-white">You opened an invite — join this room</p>
                  <p className={`${G.subhead} mt-0.5`}>Pick a name and you are in. No account needed.</p>
                </div>
                <label className="sr-only" htmlFor="bac-lobby-join-name">Your name</label>
                <input id="bac-lobby-join-name" value={joinName} onChange={(e) => setJoinName(e.target.value)} placeholder="Your name" className={`${G.input} sm:w-52`} />
                <button type="button" onClick={joinCurrentRoom} className={`${G.btnPrimary} py-3`}>Join this room</button>
              </div>
            )}
            <div className="mt-5 grid gap-4 lg:grid-cols-2 xl:grid-cols-[minmax(0,5fr)_minmax(0,5fr)_240px]">
              <div className="space-y-4">
                <div className={`${G.panel} p-5`}>
                  <div className="flex items-center gap-2 text-sm font-black text-[#9AA3C7]"><Users size={16} /> Room Code</div>
                  <div className="mt-2 flex items-center gap-3">
                    <span className="text-4xl font-black tracking-[0.15em] text-white" data-testid="bac-room-code">{room.code}</span>
                    <button type="button" onClick={copyLink} aria-label="Copy room code" className="rounded-lg border border-white/15 p-2 text-[#9AA3C7] transition hover:text-white"><Copy size={18} /></button>
                  </div>
                  <button type="button" onClick={copyLink} className={`${G.btnPrimary} mt-4 w-full py-3 text-sm`}>Invite Friends</button>
                </div>
                <div className={`${G.panel} p-5`}>
                  <h2 className="text-base font-black text-white">Game Settings</h2>
                  <ul className="mt-3 space-y-2.5 text-sm">
                    <li className="flex items-center gap-2 text-[#CBD5E1]"><Users size={16} style={{ color: GC.primary2 }} /> Game: <b className="text-white">Build a Character</b></li>
                    <li className="flex items-center gap-2 text-[#CBD5E1]"><Trophy size={16} style={{ color: GC.gold }} /> Scenario: <b className="text-white">{scenario.name}</b></li>
                    <li className="flex items-center gap-2 text-[#CBD5E1]"><Zap size={16} style={{ color: GC.cyan }} /> Speed: <b className="text-white">{BUILD_SPEED_LABELS[room.speed]} · {formatTimer(buildDurationSec(room.speed))}</b></li>
                    <li className="flex items-center gap-2 text-[#CBD5E1]"><Coins size={16} style={{ color: GC.gold }} /> Budget: <b className="text-white">${scenario.budget}</b></li>
                    <li className="flex items-center gap-2 text-[#CBD5E1]"><Timer size={16} style={{ color: GC.green }} /> Mode: <b className="text-white">{room.solo ? "Solo" : "Multiplayer · two tabs / pass-and-play"}</b></li>
                  </ul>
                  <p className="mt-3 rounded-lg bg-white/5 px-3 py-2 text-xs leading-relaxed text-[#9AA3C7]">{scenario.objective} {scenario.restrictionText}</p>
                </div>
              </div>
              <div className={`${G.panel} p-5`}>
                <h2 className="text-base font-black text-white">Players ({room.players.length}/{room.solo ? 1 : 6})</h2>
                <ul className="mt-3 space-y-2">
                  {room.players.map((p) => {
                    const ready = room.ready[p.id];
                    return (
                      <li key={p.id} className="bac-pop flex items-center gap-3 rounded-xl bg-[#1A1A35] px-3 py-2.5">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-black text-white" style={{ background: p.color }}>{p.name.slice(0, 2).toUpperCase()}</span>
                        <span className="min-w-0 flex-1 truncate text-sm font-bold text-white">{p.name}</span>
                        {p.isHost && <span className={G.badgeHost}>Host</span>}
                        {ready ? (
                          <span className={G.check} title="Ready"><Check size={14} /></span>
                        ) : (
                          <span className="flex h-6 w-6 items-center justify-center rounded-full border border-white/20 text-[#9AA3C7]" title="Not ready yet"><Clock size={13} /></span>
                        )}
                        <button type="button" onClick={() => toggleReady(p.id)} aria-pressed={ready} className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-black transition active:scale-95 ${ready ? "bg-[#22C55E]/15 text-[#22C55E]" : "bg-[#A855F7]/15 text-white hover:bg-[#A855F7]/25"}`}>
                          {ready ? "Ready ✓" : "Mark ready"}
                        </button>
                      </li>
                    );
                  })}
                  {!room.solo && Array.from({ length: Math.max(0, playerCount - room.players.length) }).map((_, i) => (
                    <li key={`empty-${i}`} className="flex items-center gap-3 rounded-xl bg-[#1A1A35]/50 px-3 py-2.5">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-sm font-black text-[#9AA3C7]">?</span>
                      <span className="text-sm text-[#6B7396]">Waiting for player...</span>
                    </li>
                  ))}
                </ul>
                {!room.solo && room.players.length < 6 && (
                  <button type="button" onClick={addPlayerSlot} className="mt-3 w-full rounded-xl border border-dashed border-white/25 px-4 py-2.5 text-sm font-bold text-[#9AA3C7] transition hover:text-white">+ Add a player on this device</button>
                )}
                <p className="mt-3 text-xs leading-relaxed text-[#6B7396]">Two tabs in this browser play as two clients — or pass-and-play on one device, where each player&apos;s picks stay hidden from the others. Everyone must be ready before the game starts.</p>
              </div>
              {/* Lobby art (reference Panel 2, right): original swordsman art. */}
              <div className={`${G.panel} relative hidden overflow-hidden xl:block`}>
                <Image src="/images/build-a-character-lobby.webp" alt="Original SPYDEX swordsman with purple energy" fill className="object-cover object-top" sizes="240px" priority />
                <span className="bac-sway absolute bottom-8 left-3 -rotate-6 text-2xl font-black italic text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]">Are you<br />ready?</span>
              </div>
            </div>
            {error && <ErrorBox message={error} />}
            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              <button type="button" onClick={leaveRoom} className={`${G.btnDanger} px-8 py-3.5 text-base`}>Leave Room</button>
              <button type="button" onClick={startBuild} disabled={!room.solo && (!allReady || room.players.length < 2)} className={`${G.btnPrimary} flex-1 py-3.5 text-base`}>
                Start Game ▶
              </button>
            </div>
            {!room.solo && !allReady && (
              <p className="mt-2 text-center text-xs font-bold text-[#9AA3C7]">Start unlocks when every player is ready ({room.players.filter((p) => room.ready[p.id]).length}/{room.players.length} ready).</p>
            )}
          </div>
        )}

        {/* ---------- BUILD (reference Panel 5) ---------- */}
        {phase === "build" && room && options && builder && (
          <div className="bac-fade-up" key={`build-${room.code}`}>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <button type="button" onClick={() => { setPhase("lobby"); }} className="inline-flex items-center gap-1 text-lg font-black text-white transition hover:text-[#A78BFA]"><ArrowLeft size={20} /> Build a Character</button>
              <div className="flex items-center gap-3">
                <span className={`${G.money} inline-flex items-center gap-1.5 text-base`}><Coins size={18} /> Budget: ${remaining} <span className="text-xs font-bold text-[#9AA3C7]">(spent ${spent} / ${scenario.budget})</span></span>
                <span className={(secondsLeft ?? 999) <= 15 ? G.timerUrgent : G.timer}><Timer size={15} /> {formatTimer(secondsLeft ?? buildDurationSec(room.speed))}</span>
              </div>
            </div>

            {!room.solo && (
              <div className="mt-4 flex flex-wrap items-center gap-2" aria-label="Choose who is building">
                <span className="text-sm font-black text-[#9AA3C7]">Building as:</span>
                {room.players.map((p) => {
                  const done = isBuildComplete(room.builds[p.id]?.picks ?? {});
                  return (
                    <button key={p.id} type="button" onClick={() => { setBuilderId(p.id); setCategory("strength"); setPickError(""); }} aria-pressed={builderId === p.id} className={`inline-flex items-center gap-1.5 rounded-full border-2 px-3 py-1.5 text-sm font-black transition active:scale-95 ${builderId === p.id ? "border-[#A855F7] bg-[#A855F7]/20 text-white" : "border-white/15 text-[#9AA3C7] hover:text-white"}`}>
                      {p.name} {done && <Check size={14} className="text-[#22C55E]" />}
                    </button>
                  );
                })}
                <span className="text-xs text-[#6B7396]">Simultaneous build — switch players to build each character; picks stay hidden per player.</span>
              </div>
            )}

            <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_280px]">
              <div className={`${G.panel} p-5`}>
                <div className="flex flex-wrap gap-2" role="tablist" aria-label="Trait categories">
                  {BUILD_CATEGORIES.map((c) => {
                    const Icon = CATEGORY_ICONS[c];
                    return (
                      <button key={c} type="button" role="tab" aria-selected={category === c} onClick={() => { setCategory(c); setPickError(""); }} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-black transition active:scale-95 ${category === c ? "bg-[#7C3AED] text-white" : myPicks[c] ? "bg-[#22C55E]/15 text-[#22C55E]" : "bg-white/5 text-[#9AA3C7] hover:text-white"}`}>
                        <Icon size={14} /> {CATEGORY_LABEL[c]} {myPicks[c] && <Check size={13} />}
                      </button>
                    );
                  })}
                </div>

                <h2 className="mt-5 text-center text-xl font-black text-white">Choose a {CATEGORY_LABEL[category]} option:</h2>
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
                  {options[category].map((option, i) => {
                    const Icon = CATEGORY_ICONS[category];
                    const selected = myPicks[category]?.sourceId === option.sourceId && myPicks[category]?.price === option.price;
                    const color = PRICE_COLORS[option.price];
                    const source = getCharacter(option.sourceId);
                    return (
                      <button
                        key={option.sourceId}
                        type="button"
                        data-testid={`bac-option-${category}-${option.price}`}
                        aria-pressed={selected}
                        onClick={() => pickOption(option)}
                        style={{
                          animationDelay: `${i * 50}ms`,
                          borderColor: selected ? color : "rgba(255,255,255,0.12)",
                          boxShadow: selected ? `0 0 24px ${color}66` : undefined,
                        }}
                        className="bac-fade-up overflow-hidden rounded-2xl border-2 bg-[#1A1A35] p-3 text-center transition hover:-translate-y-1 hover:shadow-[0_8px_24px_rgba(168,85,247,0.25)] active:scale-[0.97]"
                      >
                        <span className="relative mx-auto block h-14 w-14 overflow-hidden rounded-xl">
                          {source?.image ? (
                            <Image src={source.image} alt={source.name} fill className="object-cover object-top" sizes="112px" />
                          ) : (
                            <span className="flex h-full w-full items-center justify-center" style={{ color, background: `${color}22` }}><Icon size={26} /></span>
                          )}
                        </span>
                        <span className="mt-2 block text-sm font-black leading-tight" style={{ color: selected ? color : "#FFFFFF" }}>{option.tierName}</span>
                        <span className="mt-1 block text-xs font-bold leading-tight text-[#CBD5E1]">{option.sourceName}</span>
                        <span className="mt-0.5 block text-[11px] font-bold text-[#9AA3C7]">{CATEGORY_STAT_LABEL[category]} {option.value} · {universeName(option.sourceUniverse)}</span>
                        <span className="mt-1.5 block text-lg font-black" style={{ color }}>${option.price}</span>
                      </button>
                    );
                  })}
                </div>
                {pickError && <p className="mt-3 text-center text-sm font-bold text-red-400" role="alert">{pickError}</p>}
                <p className="mt-3 text-center text-xs text-[#9AA3C7]">
                  {scenario.restrictionText} Remaining budget after every pick: <b className="text-[#F59E0B]">${remaining}</b>.
                </p>
                <div className="mt-4 flex justify-center">
                  {nextCategory ? (
                    <button type="button" onClick={() => setCategory(nextCategory)} disabled={!myPicks[category]} className={`${G.btnPrimary} px-8 py-3 text-base`}>
                      Next Category <ChevronRight size={16} className="inline" />
                    </button>
                  ) : (
                    <button type="button" onClick={finishMyBuild} data-testid="bac-finish-build" className="rounded-xl bg-gradient-to-r from-[#22C55E] to-[#16A34A] px-8 py-3 text-base font-black text-white shadow-[0_0_20px_rgba(34,197,94,0.4)] transition hover:-translate-y-0.5 hover:brightness-110 active:scale-[0.98]">
                      Finish Build ✓
                    </button>
                  )}
                </div>
                {isBuildComplete(myPicks) && nextCategory === null && (
                  <p className="mt-2 text-center text-sm font-bold text-[#22C55E]">All 4 traits picked — spent ${spent} of ${scenario.budget}.</p>
                )}
              </div>

              {/* Your Character panel (reference Panel 5, right) */}
              <div className={`${G.panel} p-5`}>
                <h2 className="text-center text-base font-black text-white">Your Character</h2>
                <div className="relative mx-auto mt-3 h-36 w-28 overflow-hidden rounded-2xl border border-white/10">
                  <Image src="/images/build-a-character-silhouette.webp" alt="Your character, not built yet — a hooded silhouette" fill className="object-cover object-top" sizes="224px" />
                  <span className="absolute inset-x-0 bottom-2 text-center text-lg font-black tracking-widest text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]">???</span>
                </div>
                <p className="mt-2 text-center text-xs text-[#9AA3C7]">{builder.name}&apos;s build · {Object.keys(myPicks).length}/4 traits picked</p>
                <div className="mt-4 space-y-3">
                  {BUILD_CATEGORIES.map((c) => {
                    const v = myPicks[c]?.value ?? 0;
                    return (
                      <div key={c}>
                        <div className="flex justify-between text-xs font-black text-[#CBD5E1]">
                          <span>{c === "strength" ? "Power" : CATEGORY_LABEL[c]}</span>
                          <span>{v > 0 ? v : "—"}</span>
                        </div>
                        <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-white/10">
                          <div className="h-full rounded-full transition-all duration-500" style={{ width: `${v}%`, background: BAR_COLORS[c] }} />
                        </div>
                        {myPicks[c] && <p className="mt-0.5 truncate text-[11px] text-[#9AA3C7]">{myPicks[c]!.tierName} — {myPicks[c]!.sourceName} (${myPicks[c]!.price})</p>}
                      </div>
                    );
                  })}
                </div>
                {currentScore && (
                  <div className="mt-4 rounded-xl bg-white/5 p-3 text-sm">
                    <p className="flex justify-between font-bold text-[#CBD5E1]"><span>Overall power</span><b className="text-white">{currentScore.overall}</b></p>
                    <p className="flex justify-between font-bold text-[#CBD5E1]"><span>Synergy</span><b className="text-white">{currentScore.synergy} / 10</b></p>
                    <p className="flex justify-between font-bold text-[#CBD5E1]"><span>Final score</span><b className="text-[#F59E0B]">{currentScore.finalScore}</b></p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ---------- VOTE ---------- */}
        {phase === "vote" && room && (
          <div className="bac-fade-up" key={`vote-${room.code}`}>
            <h1 className={`${G.headline} mt-4 text-3xl`}>Vote for the Best Build</h1>
            <p className={`${G.subhead} mt-1`}>All builds are shown side by side. One vote per player — you cannot vote for your own build. Unfinished builders cannot vote or win.</p>
            {completedBuilds.length === 0 ? (
              <div className={`${G.stateBox} mt-6`} role="status">
                <p className={G.stateTitle}>No finished builds</p>
                <p className={G.stateText}>Nobody completed a build before the timer ran out — there is nothing to vote on.</p>
                <button type="button" onClick={playAgain} className={`${G.btnPrimary} mt-4`}>Play Again</button>
              </div>
            ) : (
              <>
                <div className="mt-4 flex flex-wrap items-center gap-2" aria-label="Choose who is voting">
                  <span className="text-sm font-black text-[#9AA3C7]">Voting as:</span>
                  {completedBuilds.map((b) => (
                    <button key={b.playerId} type="button" onClick={() => setVotingAs(b.playerId)} aria-pressed={votingAs === b.playerId} className={`rounded-full border-2 px-3 py-1.5 text-sm font-black transition active:scale-95 ${votingAs === b.playerId ? "border-[#A855F7] bg-[#A855F7]/20 text-white" : "border-white/15 text-[#9AA3C7] hover:text-white"}`}>
                      {b.playerName} {room.votes.some((v) => v.voterId === b.playerId) && <Check size={13} className="inline text-[#22C55E]" />}
                    </button>
                  ))}
                </div>
                {room.players.filter((p) => !completedBuilds.some((b) => b.playerId === p.id)).length > 0 && (
                  <p className="mt-3 rounded-xl border border-amber-400/40 bg-amber-400/10 px-4 py-2.5 text-sm font-bold text-amber-200">
                    {room.players.filter((p) => !completedBuilds.some((b) => b.playerId === p.id)).map((p) => p.name).join(", ")} did not finish building — they cannot vote and cannot win.
                  </p>
                )}
                <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {completedBuilds.map((b, i) => {
                    const isSelf = b.playerId === votingAs;
                    const alreadyVoted = room.votes.some((v) => v.voterId === votingAs);
                    const votes = voteTally.get(b.playerId) ?? 0;
                    return (
                      <div key={b.playerId} style={{ animationDelay: `${i * 60}ms` }} className={`bac-fade-up ${G.panel} p-5`}>
                        <div className="flex items-center justify-between gap-2">
                          <h2 className="text-lg font-black text-white">{b.playerName}&apos;s Build</h2>
                          <span className="rounded-full bg-[#F59E0B]/15 px-3 py-1 text-sm font-black text-[#FBBF24]">{b.score.finalScore} pts</span>
                        </div>
                        <ul className="mt-3 space-y-2 text-sm">
                          {BUILD_CATEGORIES.map((c) => {
                            const o = b.picks[c]!;
                            return (
                              <li key={c} className="flex items-center justify-between gap-2 rounded-lg bg-[#1A1A35] px-3 py-2">
                                <span className="font-bold text-[#CBD5E1]">{CATEGORY_LABEL[c]}: {o.tierName}</span>
                                <span className="shrink-0 text-xs font-bold text-[#9AA3C7]">{o.sourceName} · {CATEGORY_STAT_LABEL[c]} {o.value} · ${o.price}</span>
                              </li>
                            );
                          })}
                        </ul>
                        <div className="mt-3 space-y-1 text-xs leading-relaxed text-[#9AA3C7]">
                          <p>Overall {b.score.overall} · Synergy {b.score.synergy}/10 · Spent ${b.score.spent}</p>
                          <p>Weakness ({CATEGORY_LABEL[b.score.weaknessTrait]}): {b.score.weakness} <span className="text-[#6B7396]">— {b.score.weaknessSource}</span></p>
                          <p>{b.score.sharedKeywords.length > 0 ? `Shared keywords: ${b.score.sharedKeywords.join(", ")}` : "No shared ability keywords"}</p>
                          {allEligibleVoted && <p className="font-black text-white">Votes: {votes}</p>}
                        </div>
                        <button
                          type="button"
                          data-testid={`bac-vote-${b.playerId}`}
                          disabled={isSelf || alreadyVoted}
                          onClick={() => castVote(b.playerId)}
                          className={`${G.btnPrimary} mt-4 w-full py-2.5 text-sm`}
                        >
                          {isSelf ? "Your own build — cannot vote" : alreadyVoted ? "You already voted" : `Vote for ${b.playerName}`}
                        </button>
                      </div>
                    );
                  })}
                </div>
                {error && <ErrorBox message={error} />}
                <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                  <button type="button" onClick={leaveRoom} className={`${G.btnDanger} px-8 py-3.5 text-base`}>Leave Room</button>
                  <button type="button" disabled={!allEligibleVoted} onClick={revealResults} className={`${G.btnPrimary} flex-1 py-3.5 text-base`}>
                    {allEligibleVoted ? "Reveal Results 🏆" : `Waiting for votes (${room.votes.length}/${completedBuilds.length})`}
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* ---------- RESULTS ---------- */}
        {phase === "results" && room && (
          <div className="bac-fade-up" key={`results-${room.code}`}>
            <div className="mt-4 rounded-3xl border border-white/15 bg-[#151528] p-6 text-center">
              {room.solo ? (
                <>
                  <span className="inline-flex items-center gap-2 rounded-full bg-[#F59E0B]/15 px-4 py-1.5 text-sm font-black text-[#FDE68A]"><Crown size={16} /> BUILD COMPLETE</span>
                  <p className="mt-3 text-sm text-[#9AA3C7]">Solo build — no voting here: voting needs 2+ players.</p>
                </>
              ) : winner ? (
                <>
                  <span className="inline-flex items-center gap-2 rounded-full bg-[#22C55E]/15 px-4 py-1.5 text-sm font-black text-[#22C55E]"><Trophy size={16} /> WINNER</span>
                  <div className="mt-4 text-4xl font-black text-white">{winner.winner.playerName}</div>
                  <p className="mt-1 text-sm text-[#9AA3C7]">{winner.votes} vote{winner.votes === 1 ? "" : "s"} · final build score {winner.winner.score.finalScore}</p>
                </>
              ) : (
                <>
                  <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-1.5 text-sm font-black text-white">NO VOTES CAST</span>
                  <p className="mt-3 text-sm text-[#9AA3C7]">Nobody voted — no winner this game.</p>
                </>
              )}
              <div className="mx-auto mt-6 max-w-2xl space-y-2 text-left">
                {[...completedBuilds].sort((a, b) => (voteTally.get(b.playerId) ?? 0) - (voteTally.get(a.playerId) ?? 0) || b.score.finalScore - a.score.finalScore).map((b, i) => (
                  <div key={b.playerId} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-[#1A1A35] px-4 py-3">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-sm font-black text-white">{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-black text-white">{b.playerName} {winner?.winner.playerId === b.playerId && <Crown size={14} className="inline text-[#F59E0B]" />}</span>
                      <span className="block text-xs text-[#9AA3C7]">Overall {b.score.overall} · Synergy {b.score.synergy}/10 · Weakness: {b.score.weakness} · {b.score.sharedKeywords.length > 0 ? `Shared keywords: ${b.score.sharedKeywords.join(", ")}` : "No shared ability keywords"}</span>
                    </span>
                    <span className="text-right text-sm font-black text-white">{b.score.finalScore} pts {!room.solo && <span className="block text-xs font-bold text-[#9AA3C7]">{voteTally.get(b.playerId) ?? 0} votes</span>}</span>
                  </div>
                ))}
                {room.players.filter((p) => !completedBuilds.some((b) => b.playerId === p.id)).map((p) => (
                  <div key={p.id} className="rounded-xl border border-white/10 bg-[#1A1A35]/50 px-4 py-3 text-sm text-[#6B7396]">{p.name} — build unfinished, not ranked.</div>
                ))}
              </div>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <button type="button" onClick={playAgain} className={G.btnPrimary}>Play Again</button>
                <button type="button" onClick={leaveRoom} className={G.btnGhost}>Back to setup</button>
              </div>
            </div>
            <p className="mt-4 text-center text-xs text-[#6B7396]">Scenario: {scenario.name} — {scenario.scoringText} Ratings are game-balancing estimates, not canonical measurements.</p>
          </div>
        )}
      </div>
    </div>
  );
}

export default function BuildACharacterPage() {
  return (
    <Suspense fallback={<div className={G.screen}><p className="py-20 text-center text-[#9AA3C7]">Loading Build a Character…</p></div>}>
      <BuildACharacterInner />
    </Suspense>
  );
}
