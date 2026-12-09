"use client";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft, Check, ChevronRight, Clock, Copy, Crown, Eye, EyeOff, Gamepad2,
  LogOut, Play, Send, Share2, Timer, Trophy, UserPlus, Users, VenetianMask,
  Zap, WifiOff, LoaderCircle,
} from "lucide-react";
import { CHARACTERS, getCharacter, UNIVERSES, universeName } from "@/lib/data";
import {
  addImposterPlayer, allCluesIn, allVotesIn, castImposterVote, characterForRoleView,
  createImposterGame, discussionSecondsFor, finalWinner, finishImposterRound,
  guessCandidates, IMPOSTER_MAX_PLAYERS, IMPOSTER_MIN_PLAYERS, MAX_CLUE_LENGTH,
  poolForUniverse, poolLabel, publicImposterState, resolveImposterVote, roleViewForPlayer,
  roundWins, startImposterRound, submitImposterClue, submitImposterFinalGuess,
  validateConfig, type ImposterGameState, type ImposterPlayer, type ImposterSpeed,
} from "@/lib/imposter";
import { AVATAR_COLORS, genRoomCode, getSession, initials, uid } from "@/lib/store";
import { getBackendMode, getSupabase } from "@/lib/supabase";
import { G, formatTimer } from "@/lib/game-ui-tokens";

// Anime Imposter — SPYDEX DRAFTX (14 Games, Phase 1, Mode 4).
// Design: shared tokens (src/lib/game-ui-tokens.ts — G/GC) throughout;
// reference Panels 2 (lobby) + 6 (clue card / input+submit / scoreboard).
// Artwork is original only: roster portraits for secret characters,
// /images/imposter-lobby-art.jpg (original swordsman, lobby right column)
// and /images/imposter-shadow.jpg (original masked figure, Imposter cards).
// Local mode: fully playable pass-and-play on one device + a real two-client
// flow (two pages in the same browser context share localStorage — see the
// two-client section in scripts/e2e-14g-imposter.mjs). The host adds the
// players (3-10 names); each player views ONLY their own role card in turn,
// submits one clue in turn, discusses out loud, and votes in turn.
// Supabase mode: migration 0027 is DRAFTED (not run live), so live Imposter
// tables/RPCs do not exist yet — the page says so honestly (disconnected
// state) and plays the same local pass-and-play game. When 0027 runs live,
// the role fetch below (imposter_my_role) and the Realtime phase
// subscription become the live path.
// SECRECY: the role-card screen renders ONLY the current viewer's card, from
// that viewer's per-player secret key (`sdx_imposter_secret_<code>_<playerId>`).
// The shared game key stores the public state only while a round is live —
// see publicImposterState() in src/lib/imposter.ts. Local mode is not a
// security boundary (same caveat as store.ts plaintext demo passwords): the
// browser owner can open localStorage, but the PAGE never shows another
// player's secret — proven by the DOM-secrecy check in scripts/e2e-14g-imposter.mjs.

const GAME_KEY = (code: string) => `sdx_game_imposter_${code}`;
const SECRET_KEY = (code: string, playerId: string) => `sdx_imposter_secret_${code}_${playerId}`;
const SPEED_OPTIONS: ImposterSpeed[] = ["fast", "normal", "relaxed", "chill"];
const SPEED_LABEL: Record<ImposterSpeed, string> = { fast: "Fast", normal: "Normal", relaxed: "Relaxed", chill: "Chill" };

function loadGame(code: string): ImposterGameState | null {
  try {
    const raw = localStorage.getItem(GAME_KEY(code));
    return raw ? (JSON.parse(raw) as ImposterGameState) : null;
  } catch { return null; }
}
function saveGame(g: ImposterGameState) {
  try { localStorage.setItem(GAME_KEY(g.code), JSON.stringify(g)); } catch { /* storage full — game continues in memory */ }
}
function saveSecrets(g: ImposterGameState) {
  if (!g.round) return;
  for (const p of g.players) {
    try {
      localStorage.setItem(SECRET_KEY(g.code, p.id), JSON.stringify(
        roleViewForPlayer({ characterId: g.round.characterId, imposterId: g.round.imposterId }, p.id, g.config.universeId),
      ));
    } catch { /* ignore */ }
  }
}
function loadSecret(code: string, playerId: string) {
  try {
    const raw = localStorage.getItem(SECRET_KEY(code, playerId));
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function Avatar({ name, color, size = 40 }: { name: string; color?: string; size?: number }) {
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-full font-bold text-white transition-transform hover:scale-110"
      style={{ width: size, height: size, background: color || "#8B5CF6", fontSize: size * 0.38 }}
    >
      {initials(name)}
    </span>
  );
}

function Panel({ title, right, children, className = "" }: { title?: string; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`${G.panel} p-4 sm:p-5 ${className}`}>
      {title && (
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold uppercase tracking-wider text-white">{title}</h2>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

/** Motion keyframes for this mode (card reveals, phase transitions). */
function MotionStyles() {
  return (
    <style>{`
      @keyframes sdx-fade-up { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
      @keyframes sdx-card-reveal { from { opacity: 0; transform: scale(0.92) rotateY(12deg); } to { opacity: 1; transform: scale(1) rotateY(0); } }
      @keyframes sdx-pop { 0% { transform: scale(0.9); opacity: 0; } 60% { transform: scale(1.04); } 100% { transform: scale(1); opacity: 1; } }
      @keyframes sdx-shimmer { from { background-position: -200% 0; } to { background-position: 200% 0; } }
      .sdx-fade-up { animation: sdx-fade-up 0.45s ease both; }
      .sdx-card-reveal { animation: sdx-card-reveal 0.55s cubic-bezier(0.22, 1, 0.36, 1) both; }
      .sdx-pop { animation: sdx-pop 0.35s ease both; }
      @media (prefers-reduced-motion: reduce) {
        .sdx-fade-up, .sdx-card-reveal, .sdx-pop { animation: none; }
      }
    `}</style>
  );
}

function ImposterInner() {
  const searchParams = useSearchParams();
  const [mode] = useState(() => getBackendMode());
  const [hydrated, setHydrated] = useState(false);
  const [game, setGame] = useState<ImposterGameState | null>(null);
  const [setupTab, setSetupTab] = useState<"create" | "join">("create");
  const [myName, setMyName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [universeId, setUniverseId] = useState("all");
  const [rounds, setRounds] = useState(3);
  const [speed, setSpeed] = useState<ImposterSpeed>("normal");
  const [extraNames, setExtraNames] = useState<string[]>(["", ""]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);
  // Pass-and-play turn state (whose turn it is to act on this device).
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [cardRevealed, setCardRevealed] = useState(false);
  const [viewedIds, setViewedIds] = useState<string[]>([]);
  const [clueDone, setClueDone] = useState<string[]>([]);
  const [voteDone, setVoteDone] = useState<string[]>([]);
  const [clueText, setClueText] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [guessText, setGuessText] = useState("");
  const [guessId, setGuessId] = useState<string | null>(null);
  const [supabaseNote, setSupabaseNote] = useState("");
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Resume a game from ?code= on first load. (Mount-load of persisted
  // state is a legitimate effect; the set-state-in-effect rule is
  // suppressed here deliberately, as in the other room pages.)
  useEffect(() => {
    const code = (searchParams.get("code") || "").toUpperCase();
    if (code) {
      const g = loadGame(code);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (g) { setGame(g); setViewerId(g.players[0]?.id ?? null); }
      else setError(`No local Imposter game found for code ${code}. Create a new room below.`);
    }
    setHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist the game + per-player secrets on every change.
  useEffect(() => {
    if (!game) return;
    saveGame(game);
    saveSecrets(game);
  }, [game]);

  // Discussion countdown.
  useEffect(() => {
    if (game?.phase === "discussion") {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSecondsLeft(discussionSecondsFor(game.config.speed));
      timerRef.current = setInterval(() => {
        setSecondsLeft((s) => {
          if (s <= 1) { if (timerRef.current) clearInterval(timerRef.current); return 0; }
          return s - 1;
        });
      }, 1000);
      return () => { if (timerRef.current) clearInterval(timerRef.current); };
    }
    return undefined;
  }, [game?.phase, game?.roundNo, game?.config.speed]);

  // Supabase mode: subscribe to public round-phase changes (never secrets)
  // and try the live role RPC; fall back to local play with an honest note.
  useEffect(() => {
    if (mode !== "supabase" || !game) return;
    const sb = getSupabase();
    if (!sb) return;
    const ch = sb.channel(`imposter-${game.code}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "imposter_rounds", filter: `room_code=eq.${game.code}` }, () => {
        setSupabaseNote("Live update received — refresh the page to sync the public round state.");
      })
      .subscribe();
    return () => { void sb.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, game?.code]);

  const pub = useMemo(() => (game ? publicImposterState(game) : null), [game]);
  // Scoreboard wins: game.results only gains the current round when the
  // player advances, so during round-result / between-rounds include the
  // live round's winner here (game-over already has it recorded).
  const wins = useMemo(() => {
    if (!game) return { group: 0, imposter: 0 };
    const w = roundWins(game.results);
    if ((game.phase === "round-result" || game.phase === "between-rounds") && game.round?.winner) {
      w[game.round.winner] += 1;
    }
    return w;
  }, [game]);
  const winner = game ? finalWinner(game.results) : null;
  const pool = useMemo(() => poolForUniverse(game?.config.universeId ?? universeId), [game, universeId]);
  const myRoleView = game?.round && viewerId ? loadSecret(game.code, viewerId) : null;
  const myCharacter = myRoleView?.role === "player" ? characterForRoleView(myRoleView) : undefined;
  const discussionTotal = game ? discussionSecondsFor(game.config.speed) : 60;
  const isHost = game ? viewerId === game.hostId : true;
  const timerUp = secondsLeft <= 0;

  function update(g: ImposterGameState) {
    setGame(g);
    setError("");
  }

  function createRoom() {
    const name = myName.trim();
    if (!name) { setError("Enter your name first."); return; }
    const names = [name, ...extraNames.map((n) => n.trim()).filter(Boolean)];
    if (names.length < IMPOSTER_MIN_PLAYERS) { setError(`Add at least ${IMPOSTER_MIN_PLAYERS} players in total (you + ${IMPOSTER_MIN_PLAYERS - 1} friends).`); return; }
    if (names.length > IMPOSTER_MAX_PLAYERS) { setError(`At most ${IMPOSTER_MAX_PLAYERS} players.`); return; }
    if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) { setError("Player names must be different."); return; }
    const cfgErr = validateConfig({ universeId, rounds, speed });
    if (cfgErr) { setError(cfgErr); return; }
    const session = getSession();
    const host: ImposterPlayer = { id: session?.id ?? uid(), name, avatarColor: session?.avatarColor ?? AVATAR_COLORS[0], isHost: true };
    let g = createImposterGame(genRoomCode(), host, { universeId, rounds, speed });
    for (let i = 1; i < names.length; i++) {
      const r = addImposterPlayer(g, { id: uid(), name: names[i], avatarColor: AVATAR_COLORS[i % AVATAR_COLORS.length] });
      if ("error" in r) { setError(r.error); return; }
      g = r;
    }
    setViewerId(host.id);
    setViewedIds([]); setClueDone([]); setVoteDone([]);
    update(g);
    if (mode === "supabase") setSupabaseNote("Supabase mode: migration 0027 (Imposter tables/RPCs) is drafted, not run live yet — this room is playing locally in pass-and-play. No live sync until Sumit approves the migration.");
  }

  function joinRoom() {
    const name = myName.trim();
    const code = joinCode.trim().toUpperCase();
    if (!name) { setError("Enter your name first."); return; }
    if (!/^[A-Z0-9]{6}$/.test(code)) { setError("Enter the 6-character room code."); return; }
    const g = loadGame(code);
    if (!g) { setError(`No local Imposter game found for code ${code}. Ask the host for the code — or create a room.`); return; }
    if (g.phase !== "lobby") { setError("That game has already started — you can only join from the lobby."); return; }
    const session = getSession();
    const r = addImposterPlayer(g, { id: session?.id ?? uid(), name, avatarColor: AVATAR_COLORS[g.players.length % AVATAR_COLORS.length] });
    if ("error" in r) { setError(r.error); return; }
    setViewerId(r.players[r.players.length - 1].id);
    setViewedIds([]); setClueDone([]); setVoteDone([]);
    update(r);
  }

  function startGame() {
    if (!game) return;
    try {
      const g = startImposterRound(game);
      setViewedIds([]); setClueDone([]); setVoteDone([]); setCardRevealed(false);
      setViewerId(g.players[0].id);
      update(g);
      if (mode === "supabase") {
        // Live role fetch: the caller's own row only, via SECURITY DEFINER
        // RPC — never a direct table read. This room is local
        // pass-and-play, so no live secret exists for it and the fetch
        // returns not-ok; the note says so honestly instead of blaming
        // the migration (0027 IS live — the room itself is what is local).
        void getSupabase()?.rpc("imposter_my_role", { p_code: g.code, p_round_no: g.roundNo }).then(({ data, error }) => {
          if (error || !data?.ok) setSupabaseNote("This room is local pass-and-play, so roles come from this device — the live role fetch has no live room to read.");
        });
      }
    } catch (e) { setError(e instanceof Error ? e.message : "Could not start the round."); }
  }

  function beginClues() {
    if (!game) return;
    update({ ...game, phase: "clue" });
    setViewerId(game.players[0].id);
    setClueText("");
  }

  function submitClue() {
    if (!game || !viewerId) return;
    const r = submitImposterClue(game, viewerId, clueText);
    if ("error" in r) { setError(r.error ?? "Could not submit the clue."); return; }
    const done = [...clueDone, viewerId];
    setClueDone(done);
    setClueText("");
    const next = game.players.find((p) => !done.includes(p.id));
    if (next) { setViewerId(next.id); update(r); }
    else if (allCluesIn(r)) {
      // Clues done: the device goes back to the host, who runs the
      // discussion and may open voting before the timer ends.
      setViewerId(game.hostId);
      update({ ...r, phase: "discussion" });
    }
    else update(r);
  }

  function openVoting() {
    if (!game) return;
    update({ ...game, phase: "vote" });
    setViewerId(game.players[0].id);
  }

  function castVote(choiceId: string) {
    if (!game || !viewerId) return;
    const r = castImposterVote(game, viewerId, choiceId);
    if ("error" in r) { setError(r.error ?? "Could not vote."); return; }
    const done = [...voteDone, viewerId];
    setVoteDone(done);
    const next = game.players.find((p) => !done.includes(p.id));
    if (next) { setViewerId(next.id); update(r); }
    else update(r);
  }

  function revealAccusation() {
    if (!game) return;
    try { update(resolveImposterVote(game)); } catch (e) { setError(e instanceof Error ? e.message : "Could not resolve the vote."); }
  }

  function submitGuess() {
    if (!game || !viewerId || !guessId) return;
    const r = submitImposterFinalGuess(game, viewerId, guessId);
    if ("error" in r) { setError(r.error ?? "Could not submit the guess."); return; }
    update(r);
  }

  function nextRound() {
    if (!game) return;
    try {
      const finished = finishImposterRound(game);
      if (finished.phase === "game-over") { update(finished); return; }
      const g = startImposterRound(finished);
      setViewedIds([]); setClueDone([]); setVoteDone([]); setCardRevealed(false); setGuessText(""); setGuessId(null);
      setViewerId(g.players[0].id);
      update(g);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not advance."); }
  }

  function leaveRoom() {
    if (game) { try { localStorage.removeItem(GAME_KEY(game.code)); } catch { /* ignore */ } }
    setGame(null); setViewerId(null); setError(""); setNotice("");
  }

  async function copyCode() {
    if (!game) return;
    const link = `${window.location.origin}/games/imposter?code=${game.code}`;
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { setNotice(`Copy this link manually: ${link}`); }
  }

  // ---------------- Scoreboard (right panel, Panel 6 language) ----------------
  const scoreboard = game && (
    <Panel title="Scoreboard">
      <div className="mb-3 flex items-center justify-between rounded-xl bg-[#0B0B1E] px-3 py-2 text-sm font-bold">
        <span className="text-emerald-300">GROUP {wins.group}</span>
        <span className="text-slate-400">—</span>
        <span className="text-fuchsia-300">IMPOSTER {wins.imposter}</span>
      </div>
      <ul className="space-y-2">
        {game.players.map((p) => {
          const isImposter = game.phase === "round-result" || game.phase === "game-over" ? game.round?.imposterId === p.id : false;
          const clueIn = game.round ? Object.prototype.hasOwnProperty.call(game.round.clues, p.id) : false;
          const voted = game.round?.votes.some((v) => v.voterId === p.id) ?? false;
          return (
            <li key={p.id} className="flex items-center gap-2 rounded-xl bg-[#0B0B1E] px-3 py-2 transition hover:border-[#A855F7]/50 hover:bg-[#1A1A35]">
              <Avatar name={p.name} color={p.avatarColor} size={32} />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-white">{p.name}</span>
              {p.id === game.hostId && <span className={G.badgeHost}><Crown className="mr-1 inline h-3 w-3" />Host</span>}
              {isImposter && <span className="rounded-full bg-fuchsia-600 px-2 py-0.5 text-caption font-bold uppercase text-white">Imposter</span>}
              {game.phase === "clue" && clueIn && <span className={G.check}><Check className="h-4 w-4" /></span>}
              {game.phase === "vote" && voted && <span className={G.check}><Check className="h-4 w-4" /></span>}
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-xs leading-relaxed text-slate-400">
        Score = rounds won. Group vs Imposter. Tied at the end? The side that won the last round takes the game.
      </p>
    </Panel>
  );

  const phaseKey = game ? `${game.phase}-${game.roundNo}` : "setup";

  // ---------------- Loading state ----------------
  if (!hydrated) {
    return (
      <div className={G.screen}>
        <MotionStyles />
        <main className="mx-auto flex w-full max-w-3xl flex-col items-center px-4 py-16">
          <div className={G.stateBox}>
            <LoaderCircle className="mx-auto h-8 w-8 animate-spin text-violet" />
            <p className={`${G.stateTitle} mt-3`}>Loading Anime Imposter…</p>
            <p className={G.stateText}>Setting up your secret roles.</p>
          </div>
        </main>
      </div>
    );
  }

  // ---------------- Setup screen ----------------
  if (!game) {
    return (
      <div className={G.screen} key={phaseKey}>
        <MotionStyles />
        <main className="sdx-fade-up mx-auto w-full max-w-5xl px-4 py-6 sm:py-8">
          <Link href="/" className="mb-4 inline-flex items-center gap-1 text-sm font-semibold text-slate-300 transition hover:text-white">
            <ArrowLeft className="h-4 w-4" /> Back to home
          </Link>
          <div className="mb-6 text-center">
            <p className="text-xs font-bold uppercase tracking-[0.3em] text-fuchsia-400">SPYDEX DRAFTX · Party Game 4</p>
            <h1 className={`${G.headline} mt-2 text-4xl sm:text-5xl`}>Anime Imposter</h1>
            <p className="mx-auto mt-3 max-w-xl text-sm text-slate-400">
              One secret character for the group. One Imposter who only knows the anime.
              Drop clues, discuss, vote — and catch the Imposter before they steal the round.
            </p>
          </div>
          {mode === "supabase" && (
            <div className={`${G.stateBox} mx-auto mb-4 flex max-w-2xl items-start gap-3 border-amber-500/40 bg-amber-500/10 text-left`}>
              <WifiOff className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
              <div>
                <p className="text-sm font-bold text-amber-200">Live Imposter tables not connected yet</p>
                <p className="mt-1 text-xs leading-relaxed text-amber-200/80">
                  Supabase mode is on, but the Imposter tables (migration 0027) are drafted, not run live yet — rooms below play locally in pass-and-play until Sumit approves the migration. Nothing is faked: this is the real local game.
                </p>
              </div>
            </div>
          )}
          <div className="mb-4 flex justify-center gap-2">
            {(["create", "join"] as const).map((t) => (
              <button key={t} onClick={() => { setSetupTab(t); setError(""); }} className={`rounded-full px-5 py-2 text-sm font-bold transition active:scale-[0.98] ${setupTab === t ? "bg-gradient-to-r from-[#7C3AED] to-[#A855F7] text-white shadow-[0_0_20px_rgba(168,85,247,0.55)]" : "border border-[#A855F7]/40 bg-[#151528] text-slate-300 hover:border-[#A855F7]"}`}>
                {t === "create" ? "Create Room" : "Join by Code"}
              </button>
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
            <Panel title={setupTab === "create" ? "Create a room" : "Join a room"}>
              <label className={`${G.label} mb-1 block`}>Your name</label>
              <input value={myName} onChange={(e) => setMyName(e.target.value)} placeholder="e.g. RexAnime" maxLength={24}
                className={`${G.input} mb-4`} />
              {setupTab === "join" ? (
                <>
                  <label className={`${G.label} mb-1 block`}>Room code (6 characters)</label>
                  <input value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase())} placeholder="ABCDEF" maxLength={6}
                    className={`${G.input} mb-4 text-2xl font-extrabold tracking-[0.3em]`} />
                  <button onClick={joinRoom} className={`${G.btnPrimary} w-full`}>Join Room</button>
                </>
              ) : (
                <>
                  <label className={`${G.label} mb-1 block`}>Anime (character pool)</label>
                  <select value={universeId} onChange={(e) => setUniverseId(e.target.value)}
                    className={`${G.input} mb-4`}>
                    <option value="all">All Anime ({CHARACTERS.length} characters)</option>
                    {UNIVERSES.map((u) => (
                      <option key={u.id} value={u.id}>{u.name} ({poolForUniverse(u.id).length} characters)</option>
                    ))}
                  </select>
                  <div className="mb-4 grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className={`${G.label} mb-1 block`}>Rounds (1–5)</label>
                      <div className="flex items-center gap-2">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <button key={n} onClick={() => setRounds(n)} className={`h-10 w-10 rounded-xl font-bold transition hover:scale-105 active:scale-95 ${rounds === n ? "bg-gradient-to-r from-[#7C3AED] to-[#A855F7] text-white shadow-[0_0_16px_rgba(168,85,247,0.5)]" : "border border-[#A855F7]/40 bg-[#0B0B1E] text-slate-300"}`}>{n}</button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label className={`${G.label} mb-1 block`}>Speed</label>
                      <div className="flex flex-wrap gap-2">
                        {SPEED_OPTIONS.map((s) => (
                          <button key={s} onClick={() => setSpeed(s)} className={`rounded-full px-3 py-2 text-xs font-bold transition hover:scale-105 active:scale-95 ${speed === s ? "bg-gradient-to-r from-[#7C3AED] to-[#A855F7] text-white shadow-[0_0_16px_rgba(168,85,247,0.5)]" : "border border-[#A855F7]/40 bg-[#0B0B1E] text-slate-300"}`}>
                            {SPEED_LABEL[s]} · {discussionSecondsFor(s)}s
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <label className={`${G.label} mb-1 block`}>Other players (pass-and-play — {IMPOSTER_MIN_PLAYERS}–{IMPOSTER_MAX_PLAYERS} total)</label>
                  <div className="mb-2 space-y-2">
                    {extraNames.map((n, i) => (
                      <div key={i} className="flex items-center gap-2">
                        <UserPlus className="h-4 w-4 shrink-0 text-slate-500" />
                        <input value={n} onChange={(e) => setExtraNames(extraNames.map((x, j) => (j === i ? e.target.value : x)))} placeholder={`Player ${i + 2} name`}
                          maxLength={24} className={G.input} />
                        {extraNames.length > 2 && (
                          <button onClick={() => setExtraNames(extraNames.filter((_, j) => j !== i))} className="text-xs font-bold text-red-300 transition hover:text-red-200">Remove</button>
                        )}
                      </div>
                    ))}
                  </div>
                  {extraNames.length + 1 < IMPOSTER_MAX_PLAYERS && (
                    <button onClick={() => setExtraNames([...extraNames, ""])} className="mb-4 text-sm font-bold text-fuchsia-300 transition hover:text-fuchsia-200">+ Add another player</button>
                  )}
                  <button onClick={createRoom} className={`${G.btnPrimary} w-full text-base`}><Play className="h-5 w-5" />Create Room</button>
                </>
              )}
              {error && <p role="alert" className="mt-3 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
              {notice && <p className="mt-3 break-all rounded-xl bg-[#0B0B1E] px-3 py-2 text-xs text-slate-300">{notice}</p>}
            </Panel>
            <Panel title="How to play">
              <ol className="space-y-2 text-sm leading-relaxed text-slate-300">
                <li><b className="text-white">1. Roles.</b> Everyone gets the same secret character — except one Imposter, who only knows the anime.</li>
                <li><b className="text-white">2. Clues.</b> Each player writes ONE clue (max 140 characters). All clues are revealed together.</li>
                <li><b className="text-white">3. Discuss.</b> {discussionSecondsFor(speed)}s on the clock (speed changes it). Talk it out — out loud, pass-and-play.</li>
                <li><b className="text-white">4. Vote.</b> Everyone votes for one suspected Imposter. No voting for yourself. Most votes = accused; a tie goes to whoever got the first vote.</li>
                <li><b className="text-white">5. The twist.</b> Caught the Imposter? They get ONE guess at the secret character — get it right and they steal the round. Accuse the wrong player and the Imposter wins at once.</li>
              </ol>
              <p className="mt-3 text-xs text-slate-500">3–10 players · 1–5 rounds · default 3 rounds, Normal speed. No fake chat, no bot players — real people only.</p>
            </Panel>
          </div>
        </main>
      </div>
    );
  }

  // ---------------- Shared game header ----------------
  const header = (
    <div className="mb-4 flex items-center justify-between gap-3">
      <button onClick={leaveRoom} className="flex items-center gap-1 text-sm font-bold text-slate-300 transition hover:text-white" aria-label="Back to setup">
        <ArrowLeft className="h-5 w-5" /> <span className="hidden sm:inline">Anime Imposter</span>
      </button>
      <div className="flex items-center gap-3">
        <span className="rounded-full bg-[#151528] px-3 py-1.5 text-sm font-bold text-white">Round {Math.max(1, game.roundNo)} / {game.config.rounds}</span>
        {game.phase === "discussion" && (
          <span className={secondsLeft <= 10 ? G.timerUrgent : G.timer}>
            <Clock className="h-4 w-4" /> {formatTimer(secondsLeft)}
          </span>
        )}
      </div>
    </div>
  );

  // ---------------- Lobby (Panel 2) ----------------
  if (game.phase === "lobby") {
    const emptySlots = Math.max(0, IMPOSTER_MAX_PLAYERS - game.players.length);
    const shownEmpty = Math.min(emptySlots, 4);
    return (
      <div className={G.screen} key={phaseKey}>
        <MotionStyles />
        <main className="sdx-fade-up mx-auto w-full max-w-6xl px-4 py-6 sm:py-8">
          {header}
          <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className={`${G.headline} text-3xl sm:text-4xl`}>Multiplayer Lobby</h1>
              <p className={`${G.subhead} mt-1`}>Get ready for an epic anime battle!</p>
            </div>
            <button onClick={copyCode} className={G.btnGhost}>
              <Copy className="h-4 w-4" /> {copied ? "Copied!" : "Copy Link"}
            </button>
          </div>
          {supabaseNote && (
            <div className={`${G.stateBox} mb-4 flex items-start gap-3 border-amber-500/40 bg-amber-500/10 text-left`}>
              <WifiOff className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
              <p className="text-xs leading-relaxed text-amber-200">{supabaseNote}</p>
            </div>
          )}
          <div className="grid gap-4 lg:grid-cols-[320px_1fr_320px]">
            <div className="space-y-4">
              <Panel title="Room Code">
                <div className="flex items-center gap-2">
                  <span className="text-4xl font-extrabold tracking-[0.15em] text-white">{game.code}</span>
                  <button onClick={copyCode} aria-label="Copy room code" className="rounded-lg border border-[#A855F7]/40 p-2 text-slate-300 transition hover:scale-105 hover:text-white"><Copy className="h-4 w-4" /></button>
                </div>
                <button onClick={copyCode} className={`${G.btnPrimary} mt-4 w-full`}><Share2 className="h-4 w-4" />Invite Friends</button>
              </Panel>
              <Panel title="Game Settings">
                <ul className="space-y-2 text-sm">
                  <li className="flex items-center gap-2 text-slate-300"><Gamepad2 className="h-4 w-4 text-fuchsia-400" /> Game: <b className="text-white">Anime Imposter</b></li>
                  <li className="flex items-center gap-2 text-slate-300"><Zap className="h-4 w-4 text-amber-400" /> Anime: <b className="text-white">{poolLabel(game.config.universeId)}</b></li>
                  <li className="flex items-center gap-2 text-slate-300"><Users className="h-4 w-4 text-sky-400" /> Rounds: <b className="text-white">{game.config.rounds}</b></li>
                  <li className="flex items-center gap-2 text-slate-300"><Timer className="h-4 w-4 text-emerald-400" /> Speed: <b className="text-white">{SPEED_LABEL[game.config.speed]} · {discussionSecondsFor(game.config.speed)}s discussion</b></li>
                  <li className="flex items-center gap-2 text-slate-300"><VenetianMask className="h-4 w-4 text-fuchsia-400" /> Players: <b className="text-white">{IMPOSTER_MIN_PLAYERS}–{IMPOSTER_MAX_PLAYERS} · 1 Imposter per round</b></li>
                </ul>
              </Panel>
            </div>
            <Panel title={`Players (${game.players.length}/${IMPOSTER_MAX_PLAYERS})`}>
              <ul className="space-y-2">
                {game.players.map((p) => (
                  <li key={p.id} className="sdx-pop flex items-center gap-3 rounded-xl bg-[#0B0B1E] px-3 py-2.5 transition hover:bg-[#1A1A35]">
                    <Avatar name={p.name} color={p.avatarColor} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-white">{p.name}</span>
                      <span className="block text-xs text-slate-500">{p.id === game.hostId ? "Host" : "Player"}</span>
                    </span>
                    {p.id === game.hostId && <span className={G.badgeHost}><Crown className="mr-1 inline h-3 w-3" />Host</span>}
                    <span className={G.check} aria-label="Ready"><Check className="h-4 w-4" /></span>
                  </li>
                ))}
                {Array.from({ length: shownEmpty }).map((_, i) => (
                  <li key={`empty-${i}`} className="flex items-center gap-3 rounded-xl bg-[#0B0B1E] px-3 py-2.5 opacity-60">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#1A1A35] text-lg font-bold text-slate-500">?</span>
                    <span className="text-sm text-slate-500">Waiting for player...</span>
                  </li>
                ))}
                {emptySlots > shownEmpty && (
                  <li className="px-3 py-1 text-center text-xs font-semibold text-slate-500">+{emptySlots - shownEmpty} more open slots — friends can still join by code</li>
                )}
              </ul>
              <p className="mt-3 text-xs text-slate-500">Pass-and-play: everyone shares this device. Each player sees only their own role card — never anyone else&apos;s. A second device can join with the same code in this browser.</p>
            </Panel>
            <div className="flex flex-col overflow-hidden rounded-2xl border border-[#A855F7]/35 bg-[#151528]/90 shadow-[0_0_24px_rgba(168,85,247,0.15)]">
              <div className="relative flex-1">
                <Image src="/images/imposter-lobby-art.jpg" alt="Original SPYDEX swordsman art — are you ready?" width={640} height={800} className="absolute inset-0 h-full w-full object-cover object-top" priority />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0B0B1E] via-[#0B0B1E99] to-transparent px-5 pb-4 pt-16 text-center">
                  <p className="font-serif text-3xl italic text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">Are you ready?</p>
                  <p className="mt-1 text-xs text-slate-300">One of you is lying. Find them — before they guess the secret.</p>
                </div>
              </div>
            </div>
          </div>
          {error && <p role="alert" className="mt-4 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
          {notice && <p className="mt-4 break-all rounded-xl bg-[#0B0B1E] px-3 py-2 text-xs text-slate-300">{notice}</p>}
          <div className="mt-5 flex flex-col gap-3 sm:flex-row">
            <button onClick={leaveRoom} className={`${G.btnDanger} sm:w-48`}><LogOut className="h-4 w-4" />Leave Room</button>
            <button onClick={startGame} disabled={game.players.length < IMPOSTER_MIN_PLAYERS} className={`${G.btnPrimary} flex-1 text-lg`}>
              Start Game <Play className="h-5 w-5" />
            </button>
          </div>
          {game.players.length < IMPOSTER_MIN_PLAYERS && (
            <p className="mt-2 text-center text-sm text-amber-300">Need at least {IMPOSTER_MIN_PLAYERS} players to start (currently {game.players.length}).</p>
          )}
        </main>
      </div>
    );
  }

  // ---------------- Role phase (private cards, pass-and-play) ----------------
  if (game.phase === "role" && game.round) {
    const current = game.players.find((p) => p.id === viewerId) ?? game.players[0];
    const remaining = game.players.filter((p) => !viewedIds.includes(p.id));
    const allViewed = viewedIds.length >= game.players.length;
    const secret = loadSecret(game.code, current.id);
    return (
      <div className={G.screen} key={phaseKey}>
        <MotionStyles />
        <main className="sdx-fade-up mx-auto w-full max-w-6xl px-4 py-6 sm:py-8">
          {header}
          <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
            <Panel title={`Your secret role — ${viewedIds.length}/${game.players.length} viewed`}>
              {!allViewed && (
                <div className="mb-4 flex flex-wrap items-center gap-2">
                  <span className={G.label}>Viewing as:</span>
                  {remaining.map((p) => (
                    <button key={p.id} onClick={() => { setViewerId(p.id); setCardRevealed(false); }}
                      className={`rounded-full px-3 py-1.5 text-xs font-bold transition hover:scale-105 active:scale-95 ${p.id === current.id ? "bg-gradient-to-r from-[#7C3AED] to-[#A855F7] text-white" : "border border-[#A855F7]/40 bg-[#0B0B1E] text-slate-300"}`}>
                      {p.name}
                    </button>
                  ))}
                </div>
              )}
              {!cardRevealed ? (
                <div className="py-8 text-center">
                  <EyeOff className="mx-auto h-10 w-10 text-slate-500" />
                  <p className="mt-3 text-lg font-bold text-white">{current.name}, it&apos;s your turn.</p>
                  <p className="mx-auto mt-1 max-w-md text-sm text-slate-400">
                    Tap below to reveal <b className="text-white">only your</b> role card. Make sure nobody else is looking, then hide it before you pass the device on.
                  </p>
                  <button onClick={() => setCardRevealed(true)} data-testid="reveal-role" className={`${G.btnPrimary} mt-5`}><Eye className="h-5 w-5" />Reveal my role card</button>
                </div>
              ) : secret ? (
                <div className="sdx-card-reveal py-4 text-center" data-testid="role-card" key={current.id}>
                  {secret.role === "player" && myCharacter ? (
                    <>
                      <p className="text-xs font-bold uppercase tracking-[0.3em] text-emerald-400">You are a normal player</p>
                      <p className="mt-1 text-sm text-slate-400">The secret character is:</p>
                      {myCharacter.image ? (
                        <Image src={myCharacter.image} alt={myCharacter.name} width={220} height={220} className="mx-auto mt-4 h-52 w-52 rounded-2xl border-2 border-[#A855F7] object-cover shadow-[0_0_32px_rgba(168,85,247,0.5)]" />
                      ) : (
                        <div className="mx-auto mt-4 flex h-52 w-52 items-center justify-center rounded-2xl border-2 border-[#A855F7] bg-[#0B0B1E] text-4xl font-extrabold text-white">{initials(myCharacter.name)}</div>
                      )}
                      <p className="mt-3 text-2xl font-extrabold text-white">{myCharacter.name}</p>
                      <p className="text-sm text-slate-400">{myCharacter.form} · {universeName(myCharacter.universe)}</p>
                    </>
                  ) : (
                    <>
                      <p className="text-xs font-bold uppercase tracking-[0.3em] text-fuchsia-400">You are the Imposter</p>
                      <Image src="/images/imposter-shadow.jpg" alt="The Imposter — original masked figure" width={220} height={220} className="mx-auto mt-4 h-52 w-52 rounded-2xl border-2 border-fuchsia-500 object-cover shadow-[0_0_32px_rgba(217,70,239,0.4)]" />
                      <p className="mt-3 text-2xl font-extrabold text-white">{secret.animeName}</p>
                      <p className="mx-auto mt-1 max-w-sm text-sm text-slate-400">
                        That&apos;s all you know — the anime name only. Blend in: invent a clue that sounds like you know the character.
                      </p>
                    </>
                  )}
                  <button
                    onClick={() => {
                      setCardRevealed(false);
                      const done = viewedIds.includes(current.id) ? viewedIds : [...viewedIds, current.id];
                      setViewedIds(done);
                      const next = game.players.find((p) => !done.includes(p.id));
                      if (next) setViewerId(next.id);
                    }}
                    className={`${G.btnPrimary} mt-5`}
                  >
                    Hide &amp; pass the device <ChevronRight className="h-5 w-5" />
                  </button>
                </div>
              ) : (
                <div className={G.stateBox}>
                  <p className={G.stateTitle}>Couldn&apos;t load your role card</p>
                  <p className={G.stateText}>Ask the host to restart the round — your secret may not have been saved on this device.</p>
                </div>
              )}
              {allViewed && (
                <div className="mt-4 border-t border-[#A855F7]/20 pt-4 text-center">
                  <p className="text-sm text-slate-300">Everyone has seen their card. Time for clues.</p>
                  <button onClick={beginClues} className={`${G.btnPrimary} mt-3`}>Begin clue phase <ChevronRight className="h-5 w-5" /></button>
                </div>
              )}
              {remaining.length > 0 && !allViewed && (
                <p className="mt-4 text-center text-xs text-slate-500">Still to view: {remaining.map((p) => p.name).join(", ")}</p>
              )}
            </Panel>
            {scoreboard}
          </div>
        </main>
      </div>
    );
  }

  // ---------------- Clue phase ----------------
  if (game.phase === "clue" && game.round) {
    const current = game.players.find((p) => p.id === viewerId) ?? game.players[0];
    const doneCount = Object.keys(game.round.clues).length;
    return (
      <div className={G.screen} key={phaseKey}>
        <MotionStyles />
        <main className="sdx-fade-up mx-auto w-full max-w-6xl px-4 py-6 sm:py-8">
          {header}
          <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
            <Panel title={`Clue ${doneCount + 1} of ${game.players.length} — clues are revealed together`}>
              <div className="py-4">
                <p className="text-center text-lg font-bold text-white">{current.name}, write your clue.</p>
                <p className="mx-auto mt-1 max-w-md text-center text-sm text-slate-400">
                  One short clue about the secret character (max {MAX_CLUE_LENGTH} characters). The Imposter invents theirs — the game never writes clues for anyone.
                </p>
                <div className="mx-auto mt-5 max-w-xl">
                  <div className="flex gap-2">
                    <input
                      value={clueText}
                      onChange={(e) => setClueText(e.target.value.slice(0, MAX_CLUE_LENGTH))}
                      onKeyDown={(e) => { if (e.key === "Enter") submitClue(); }}
                      placeholder="Type your clue..."
                      aria-label="Type your clue"
                      className={G.input}
                    />
                    <button onClick={submitClue} disabled={!clueText.trim()} className={G.btnPrimary}><Send className="h-4 w-4" />Submit</button>
                  </div>
                  <p className="mt-1 text-right text-xs text-slate-500">{clueText.length}/{MAX_CLUE_LENGTH}</p>
                  {error && <p role="alert" className="mt-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
                  <p className="mt-3 text-center text-sm text-slate-400">Clues in: <b className="text-white">{doneCount}/{game.players.length}</b> — nobody sees a clue until everyone has submitted.</p>
                </div>
              </div>
            </Panel>
            {scoreboard}
          </div>
        </main>
      </div>
    );
  }

  // ---------------- Discussion phase ----------------
  if (game.phase === "discussion" && game.round) {
    const clues = pub?.round?.clues ?? [];
    return (
      <div className={G.screen} key={phaseKey}>
        <MotionStyles />
        <main className="sdx-fade-up mx-auto w-full max-w-6xl px-4 py-6 sm:py-8">
          {header}
          <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
            <div className="space-y-4">
              <Panel title={`Discussion — ${formatTimer(secondsLeft)} left`}>
                <p className="text-sm text-slate-400">Talk it out — out loud, around the table. Which clue sounds fake? Who is dodging? When you&apos;re ready, open the vote{isHost || timerUp ? "." : " (the host can open it now, or anyone once the timer hits 0:00)."}</p>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#0B0B1E]">
                  <div className="h-full rounded-full bg-gradient-to-r from-[#7C3AED] to-[#A855F7] transition-all duration-1000" style={{ width: `${(secondsLeft / discussionTotal) * 100}%` }} />
                </div>
              </Panel>
              <Panel title="All clues — revealed together">
                <ul className="space-y-2">
                  {clues.map((c) => {
                    const p = game.players.find((x) => x.id === c.playerId);
                    return (
                      <li key={c.playerId} className="sdx-pop flex items-start gap-3 rounded-xl bg-[#0B0B1E] px-3 py-2.5 transition hover:bg-[#1A1A35]">
                        <Avatar name={p?.name ?? "?"} color={p?.avatarColor} size={32} />
                        <div className="min-w-0">
                          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">{p?.name}</p>
                          <p className="text-sm text-white">{c.clue}</p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </Panel>
              <button onClick={openVoting} disabled={!isHost && !timerUp} className={`${G.btnPrimary} w-full text-lg`}>
                Start vote <ChevronRight className="h-5 w-5" />
              </button>
              {!isHost && !timerUp && <p className="text-center text-xs text-slate-500">Only the host can open voting before the timer ends.</p>}
            </div>
            {scoreboard}
          </div>
        </main>
      </div>
    );
  }

  // ---------------- Vote phase ----------------
  if (game.phase === "vote" && game.round) {
    const current = game.players.find((p) => p.id === viewerId) ?? game.players[0];
    const votedCount = game.round.votes.length;
    const everyoneVoted = allVotesIn(game);
    return (
      <div className={G.screen} key={phaseKey}>
        <MotionStyles />
        <main className="sdx-fade-up mx-auto w-full max-w-6xl px-4 py-6 sm:py-8">
          {header}
          <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
            <Panel title={everyoneVoted ? "All votes are in" : `Vote — ${current.name}, who is the Imposter? (${votedCount}/${game.players.length})`}>
              {everyoneVoted ? (
                <div className="py-6 text-center">
                  <p className="text-sm text-slate-400">Every player has voted. The accusation is ready to reveal.</p>
                  <button onClick={revealAccusation} className={`${G.btnPrimary} mt-4`}>Reveal the accusation</button>
                  {error && <p role="alert" className="mt-3 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
                </div>
              ) : (
                <>
                  <p className="mb-3 text-sm text-slate-400">Tap one player to accuse them. You cannot vote for yourself.</p>
                  <ul className="space-y-2">
                    {game.players.filter((p) => p.id !== current.id).map((p) => (
                      <li key={p.id} className="sdx-pop">
                        <button onClick={() => castVote(p.id)} data-testid={`vote-${p.id}`}
                          className="flex w-full items-center gap-3 rounded-xl border border-[#A855F7]/40 bg-[#0B0B1E] px-3 py-3 text-left transition hover:scale-[1.01] hover:border-[#A855F7] hover:bg-[#1A1A35] active:scale-[0.99]">
                          <Avatar name={p.name} color={p.avatarColor} />
                          <span className="min-w-0 flex-1 font-semibold text-white">{p.name}</span>
                          {p.id === game.hostId && <span className={G.badgeHost}>Host</span>}
                          <ChevronRight className="h-4 w-4 text-slate-500" />
                        </button>
                      </li>
                    ))}
                  </ul>
                  {error && <p role="alert" className="mt-3 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
                  <p className="mt-3 text-center text-xs text-slate-500">Most votes = accused. A tie goes to whoever got the first vote.</p>
                </>
              )}
            </Panel>
            {scoreboard}
          </div>
        </main>
      </div>
    );
  }

  // ---------------- Final guess phase ----------------
  if (game.phase === "final-guess" && game.round) {
    const imposter = game.players.find((p) => p.id === game.round!.imposterId);
    const accused = game.players.find((p) => p.id === game.round!.accusedId);
    const isMyTurn = viewerId === game.round.imposterId;
    const candidates = guessCandidates(pool, guessText);
    return (
      <div className={G.screen} key={phaseKey}>
        <MotionStyles />
        <main className="sdx-fade-up mx-auto w-full max-w-6xl px-4 py-6 sm:py-8">
          {header}
          <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
            <Panel title="The group caught the Imposter!">
              <div className="py-4 text-center">
                <Image src="/images/imposter-shadow.jpg" alt="The caught Imposter — original masked figure" width={120} height={120} className="sdx-pop mx-auto h-28 w-28 rounded-2xl border-2 border-fuchsia-500 object-cover shadow-[0_0_28px_rgba(217,70,239,0.4)]" />
                <p className="mt-3 text-lg font-bold text-white">
                  {accused?.name} was accused — and {accused?.name} {imposter?.id === accused?.id ? "IS" : "is"} the Imposter.
                </p>
                <p className="mx-auto mt-1 max-w-md text-sm text-slate-400">
                  The group has provisionally won the round. But the Imposter gets ONE final guess at the secret character — get it right and they steal the round.
                </p>
                {isMyTurn || viewerId === imposter?.id ? (
                  <div className="mx-auto mt-5 max-w-xl text-left">
                    <label className={`${G.label} mb-1 block`}>{imposter?.name}, guess the secret character (one guess only)</label>
                    <input
                      value={guessText}
                      onChange={(e) => { setGuessText(e.target.value); setGuessId(null); }}
                      placeholder="Type a character name..."
                      aria-label="Guess the secret character"
                      className={G.input}
                    />
                    {guessText.trim().length > 0 && (
                      <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto rounded-xl border border-[#A855F7]/40 bg-[#0B0B1E] p-2">
                        {candidates.slice(0, 8).map((c) => (
                          <li key={c.id}>
                            <button onClick={() => { setGuessId(c.id); setGuessText(`${c.name} — ${c.form}`); }}
                              className={`w-full rounded-lg px-3 py-2 text-left text-sm transition hover:bg-[#1A1A35] ${guessId === c.id ? "bg-[#7C3AED] text-white" : "text-slate-200"}`}>
                              {c.name} <span className="text-slate-400">· {c.form} · {universeName(c.universe)}</span>
                            </button>
                          </li>
                        ))}
                        {candidates.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">No character in the {poolLabel(game.config.universeId)} pool matches that.</li>}
                      </ul>
                    )}
                    <button onClick={submitGuess} disabled={!guessId} className={`${G.btnPrimary} mt-3 w-full`}>Submit my one guess</button>
                    {error && <p role="alert" className="mt-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
                  </div>
                ) : (
                  <div className="mx-auto mt-5 max-w-md">
                    <p className="text-sm text-slate-300">Pass the device to <b className="text-white">{imposter?.name}</b> — only the Imposter may make the final guess.</p>
                    <button onClick={() => setViewerId(imposter?.id ?? null)} className={`${G.btnPrimary} mt-3`}>I am {imposter?.name} — let me guess</button>
                  </div>
                )}
                {/* The secret name is rendered NOWHERE on this screen — the Imposter must guess it. */}
              </div>
            </Panel>
            {scoreboard}
          </div>
        </main>
      </div>
    );
  }

  // ---------------- Round result / between rounds ----------------
  if ((game.phase === "round-result" || game.phase === "between-rounds") && game.round) {
    const round = game.round;
    const roundWinner = round.winner;
    // The current round is NOT in game.results yet (it is recorded when the
    // player advances) — derive the result text AND the displayed score from
    // the live round, not from the last recorded result.
    const stolen = roundWinner === "imposter" && round.finalGuess?.correct === true;
    const guessedWrong = round.finalGuess !== null && round.finalGuess.correct === false;
    const wrongAccusation = roundWinner === "imposter" && round.finalGuess === null;
    const displayWins = wins;
    const secretChar = getCharacter(round.characterId);
    const imposter = game.players.find((p) => p.id === round.imposterId);
    const accused = game.players.find((p) => p.id === round.accusedId);
    const isLastRound = game.roundNo >= game.config.rounds;
    return (
      <div className={G.screen} key={phaseKey}>
        <MotionStyles />
        <main className="sdx-fade-up mx-auto w-full max-w-6xl px-4 py-6 sm:py-8">
          {header}
          <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
            <Panel title={`Round ${game.roundNo} result`}>
              <div className="sdx-pop py-4 text-center">
                <Trophy className={`mx-auto h-12 w-12 ${roundWinner === "group" ? "text-emerald-400" : "text-fuchsia-400"}`} />
                <p className="mt-2 text-2xl font-extrabold uppercase text-white">
                  {roundWinner === "group" ? "The group wins the round!" : "The Imposter wins the round!"}
                </p>
                <p className="mx-auto mt-1 max-w-md text-sm text-slate-400">
                  {stolen
                    ? `${imposter?.name} was caught — but guessed the secret right and STOLE the round.`
                    : guessedWrong
                      ? `${imposter?.name} was caught and guessed wrong — the group keeps the win.`
                      : wrongAccusation
                        ? `${accused?.name} was accused, but was not the Imposter — the Imposter wins immediately.`
                        : "Round resolved."}
                </p>
                <div className="mx-auto mt-5 flex max-w-md items-center gap-4 rounded-2xl border border-[#A855F7]/40 bg-[#0B0B1E] p-4 text-left transition hover:border-[#A855F7]">
                  {secretChar?.image ? (
                    <Image src={secretChar.image} alt={secretChar.name} width={96} height={96} className="h-24 w-24 shrink-0 rounded-xl object-cover" />
                  ) : (
                    <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-xl bg-[#1A1A35] text-2xl font-extrabold text-white">{initials(secretChar?.name ?? "?")}</div>
                  )}
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-400">The secret character was</p>
                    <p className="text-xl font-extrabold text-white">{secretChar?.name}</p>
                    <p className="text-sm text-slate-400">{secretChar?.form} · {secretChar ? universeName(secretChar.universe) : ""}</p>
                    <p className="mt-1 text-sm text-slate-300">The Imposter was <b className="text-white">{imposter?.name}</b></p>
                  </div>
                </div>
                <p className="mt-4 text-sm font-bold text-white">Score — Group {displayWins.group} · Imposter {displayWins.imposter}</p>
                <button onClick={nextRound} className={`${G.btnPrimary} mt-4`}>
                  {isLastRound ? "See final results" : `Start Round ${game.roundNo + 1}`} <ChevronRight className="h-5 w-5" />
                </button>
              </div>
            </Panel>
            {scoreboard}
          </div>
        </main>
      </div>
    );
  }

  // ---------------- Game over ----------------
  if (game.phase === "game-over") {
    const tied = wins.group === wins.imposter;
    return (
      <div className={G.screen} key={phaseKey}>
        <MotionStyles />
        <main className="sdx-fade-up mx-auto w-full max-w-6xl px-4 py-6 sm:py-8">
          {header}
          <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
            <Panel title="Final results">
              <div className="sdx-pop py-4 text-center">
                <Trophy className="mx-auto h-14 w-14 text-amber" />
                <p className="mt-2 text-3xl font-extrabold uppercase text-white">
                  {winner === "group" ? "The group wins the game!" : "The Imposter wins the game!"}
                </p>
                <p className="mt-1 text-sm text-slate-400">
                  Group {wins.group} — Imposter {wins.imposter} across {game.results.length} rounds.
                  {tied ? " Tied on rounds — the side that won the last round takes the game." : ""}
                </p>
                <ul className="mx-auto mt-5 max-w-lg space-y-2 text-left">
                  {game.results.map((r) => {
                    const ch = getCharacter(r.characterId);
                    const imp = game.players.find((p) => p.id === r.imposterId);
                    return (
                      <li key={r.roundNo} className="flex items-center gap-3 rounded-xl bg-[#0B0B1E] px-3 py-2.5 text-sm transition hover:bg-[#1A1A35]">
                        <span className="font-bold text-slate-400">R{r.roundNo}</span>
                        <span className="min-w-0 flex-1 truncate text-white">{ch?.name} <span className="text-slate-500">· Imposter: {imp?.name}</span></span>
                        <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${r.winner === "group" ? "bg-emerald-500/20 text-emerald-300" : "bg-fuchsia-500/20 text-fuchsia-300"}`}>
                          {r.winner === "group" ? "GROUP" : "IMPOSTER"}{r.stolenByFinalGuess ? " (stolen!)" : ""}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                <div className="mt-5 flex flex-col justify-center gap-3 sm:flex-row">
                  <button onClick={() => { const g = createImposterGame(genRoomCode(), { ...game.players[0], isHost: true }, game.config); let ng = g; for (const p of game.players.slice(1)) { const r = addImposterPlayer(ng, p); if (!("error" in r)) ng = r; } setViewedIds([]); setClueDone([]); setVoteDone([]); setGuessText(""); setGuessId(null); update(ng); }} className={G.btnPrimary}>
                    Play again (same players)
                  </button>
                  <button onClick={leaveRoom} className={G.btnDanger}>Back to setup</button>
                </div>
              </div>
            </Panel>
            {scoreboard}
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className={G.screen}>
      <MotionStyles />
      <main className="mx-auto w-full max-w-3xl px-4 py-8">
        <div className={G.stateBox}>
          <LoaderCircle className="mx-auto h-8 w-8 animate-spin text-violet" />
          <p className={`${G.stateTitle} mt-3`}>Loading your Imposter game…</p>
          <p className={G.stateText}>If this takes more than a few seconds, go back and create a new room.</p>
          <Link href="/games/imposter" className={`${G.btnGhost} mt-4`}>Back to setup</Link>
        </div>
      </main>
    </div>
  );
}

export default function ImposterPage() {
  return (
    <Suspense fallback={<main className="mx-auto w-full max-w-3xl px-4 py-8 text-center"><p className="text-slate-400">Loading Anime Imposter…</p></main>}>
      <ImposterInner />
    </Suspense>
  );
}
