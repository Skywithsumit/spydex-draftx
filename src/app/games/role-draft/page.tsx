// Multiplayer Room Role Draft — SPYDEX DRAFTX (14 Games, Phase 1, Mode 1).
// Setup → lobby → play → results. Design: the shared tokens in
// src/lib/game-ui-tokens.ts (G/GC/formatTimer) — one design system for all
// 14 games — matched to reference Panels 2 (lobby) and 3 (Role Draft).
// Artwork: SPYDEX's own original portraits only (public/characters/ +
// public/images/role-draft-lobby-art.jpg + role-draft-hidden-card.jpg,
// both original compositions generated for this mode — never the
// reference's copyrighted characters).
//
// Local mode: fully working pass-and-play in this browser AND a real
// two-client flow — two pages in the SAME browser context share one
// localStorage room (localStorage is per-context). A `storage` listener
// keeps every open page in sync: lobby → playing → results, turns and
// the live scoreboard update live on all pages. Picks and timer expiry
// always re-read the freshest stored state first, so two pages can never
// apply the same turn twice from a stale copy.
// Supabase mode: the same pass-and-play flow until migration 0024
// (supabase/migrations/0024_role_draft_rooms.sql) runs live — the page
// says so honestly instead of pretending Realtime sync exists. XP in
// Supabase mode is awarded through the existing award_role_draft_xp RPC
// (0016). The signed-in host earns the solo XP rule (+25 complete, +75
// Beat-the-Boss win, one award per draft, guests none).
"use client";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft, Brain, Check, ChevronLeft, Clock, Copy, Crown, Eye, Flame,
  Heart, Link2, LogOut, Play, Share2, Shield, Star, Swords, Trophy, Users,
  Wind, Zap, type LucideIcon,
} from "lucide-react";
import { G, formatTimer } from "@/lib/game-ui-tokens";
import { getCharacter, ratingOf, universeColor, universeName } from "@/lib/data";
import {
  ANIME_OPTIONS, ROOM_ROLE_DRAFT_MAX_PLAYERS, ROOM_ROLE_DRAFT_MIN_PLAYERS,
  SPEED_OPTIONS, applyRoomPick, applyTimerExpiry, bossBenchmarkFor,
  bossWonFor, createRoomGame, rankRoomPlayers, roleScoreFor,
  rolesForRoomAnime, roomGameDraftId, roomXpFor, scoreRoomPlayer,
  startRoomGame, turnSecondsFor,
  type RoomGameState, type RoomPlayer, type RoomRoleDraftAnime,
  type RoomRoleDraftConfig, type RoomRoleDraftGoal, type RoomRoleDraftSpeed,
  type RoomRoleDraftStyle,
} from "@/lib/role-draft-room";
import { genRoomCode, getSession, recordRoleDraftAttempt } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { rpcAwardRoleDraftXp } from "@/lib/supabase";
import { AVATAR_COLORS, uid } from "@/lib/store";

const ROLE_ICONS: Record<string, LucideIcon> = {
  zap: Zap, swords: Swords, eye: Eye, flame: Flame, wind: Wind, brain: Brain,
  shield: Shield, star: Star, crown: Crown, heart: Heart, users: Users,
};

const KEY_FOR = (code: string) => `sdx_game_role_draft_${code}`;

function loadGame(code: string): RoomGameState | null {
  try {
    const raw = window.localStorage.getItem(KEY_FOR(code.toUpperCase()));
    return raw ? (JSON.parse(raw) as RoomGameState) : null;
  } catch { return null; }
}

/** Wall-clock now, as a module-level function: the purity lint rule flags
 * a bare Date.now() inside component-defined handlers, so handlers call
 * this instead. */
function now(): number { return Date.now(); }

function phaseForStatus(status: RoomGameState["status"]): Phase {
  return status === "complete" ? "result" : status === "playing" ? "playing" : "lobby";
}

type Phase = "setup" | "lobby" | "playing" | "result";

function RoleDraftRoomInner() {
  const sp = useSearchParams();
  const { user, mode } = useAuth();
  const [phase, setPhase] = useState<Phase>("setup");
  const [game, setGame] = useState<RoomGameState | null>(null);
  const gameRef = useRef<RoomGameState | null>(null);
  const [booted, setBooted] = useState(false);
  const [storageOk, setStorageOk] = useState(true);
  const [hostName, setHostName] = useState("");
  const [playerCount, setPlayerCount] = useState(4);
  const [names, setNames] = useState<string[]>(["", "", "", ""]);
  const [anime, setAnime] = useState<RoomRoleDraftAnime>("naruto");
  const [style, setStyle] = useState<RoomRoleDraftStyle>("fair");
  const [goal, setGoal] = useState<RoomRoleDraftGoal>("high-score");
  const [roleCount, setRoleCount] = useState(6);
  const [speed, setSpeed] = useState<RoomRoleDraftSpeed>("normal");
  const [joinCode, setJoinCode] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [note, setNote] = useState("");
  const [nowMs, setNowMs] = useState(0);
  const [awardedXp, setAwardedXp] = useState<number | null>(null);
  const [awardError, setAwardError] = useState("");
  const xpDoneRef = useRef(false);

  useEffect(() => { gameRef.current = game; }, [game]);

  // Local storage must work for local play — check once, honestly.
  useEffect(() => {
    (async () => {
      try {
        window.localStorage.setItem("sdx_game_role_draft_probe", "1");
        window.localStorage.removeItem("sdx_game_role_draft_probe");
      } catch { setStorageOk(false); }
    })();
  }, []);

  // Host name defaults to the signed-in username (or the local session).
  // Async callback, mirroring the solo page's load effect.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (cancelled) return;
      const n = user?.username || getSession()?.username || "";
      if (n) { setHostName(n); setNames((prev) => { const next = [...prev]; next[0] = n; return next; }); }
    })();
    return () => { cancelled = true; };
  }, [user?.username]);

  // ?code=XXXXXX opens a saved room (invite link / join by code).
  useEffect(() => {
    const code = sp.get("code");
    let cancelled = false;
    (async () => {
      if (cancelled) return;
      if (!code) { setBooted(true); return; }
      const saved = loadGame(code);
      if (!saved) {
        setError(`No Role Draft room ${code.toUpperCase()} in this browser — rooms are pass-and-play on this device until migration 0024 runs live.`);
      } else {
        setGame(saved);
        setPhase(phaseForStatus(saved.status));
      }
      setBooted(true);
    })();
    return () => { cancelled = true; };
  }, [sp]);

  // Persist every game change (local mode is the source of truth here).
  useEffect(() => {
    if (!game) return;
    try { window.localStorage.setItem(KEY_FOR(game.code), JSON.stringify(game)); } catch { /* storage unavailable — the state box covers it */ }
  }, [game]);

  // Two-client live sync: another page in this same browser context wrote
  // our room — reload it and follow its phase. The compare prevents
  // echo loops (our own writes don't fire `storage` here anyway).
  useEffect(() => {
    if (!game?.code) return;
    const key = KEY_FOR(game.code);
    const onStorage = (e: StorageEvent) => {
      if (e.key !== key) return;
      const fresh = loadGame(game.code);
      if (!fresh) return;
      if (JSON.stringify(fresh) === JSON.stringify(gameRef.current)) return;
      gameRef.current = fresh;
      setGame(fresh);
      setPhase(phaseForStatus(fresh.status));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [game?.code]);

  const roles = useMemo(
    () => (game ? rolesForRoomAnime(game.config.anime, game.config.roleCount) : rolesForRoomAnime(anime, roleCount)),
    [game, anime, roleCount],
  );
  const activeId = useMemo(() => {
    if (!game || game.status !== "playing") return null;
    const order = game.round % 2 === 1 ? game.players.map((p) => p.id) : [...game.players.map((p) => p.id)].reverse();
    return order[game.turnIndex] ?? null;
  }, [game]);
  const activePlayer = game?.players.find((p) => p.id === activeId) ?? null;
  const activeOffer = game?.offers.find((o) => o.playerId === activeId);
  const activePicks = activeId && game ? game.picks[activeId] ?? [] : [];
  const boss = game?.bossId ? getCharacter(game.bossId) ?? null : null;
  const ranking = useMemo(() => (game && game.status === "complete" ? rankRoomPlayers(game) : []), [game]);
  const benchmark = useMemo(() => (game ? bossBenchmarkFor(game) : null), [game]);
  const secondsLeft = game?.turnDeadlineMs != null && nowMs > 0
    ? Math.max(0, Math.ceil((game.turnDeadlineMs - nowMs) / 1000))
    : null;

  // Turn timer: tick from the stored deadline; on expiry the engine
  // auto-assigns the offered card to the first empty role. The countdown
  // display is derived from nowMs during render (no setState in the
  // effect body); expiry handling runs inside the interval callback and
  // always re-reads the freshest stored state first, so two open pages
  // can never expire the same turn twice from a stale copy.
  useEffect(() => {
    if (phase !== "playing" || !game || game.status !== "playing" || game.turnDeadlineMs === null) return;
    const id = window.setInterval(() => {
      const at = Date.now();
      setNowMs(at);
      const fresh = loadGame(game.code) ?? game;
      if (fresh.turnDeadlineMs !== game.turnDeadlineMs || fresh.status !== "playing" || fresh.round !== game.round || fresh.turnIndex !== game.turnIndex) {
        gameRef.current = fresh;
        setGame(fresh);
        setPhase(phaseForStatus(fresh.status));
        return;
      }
      if (at < fresh.turnDeadlineMs!) return;
      const res = applyTimerExpiry(fresh, at);
      if (!res.expired) return;
      const roleName = roles[res.roleIndex ?? 0]?.name ?? "a role";
      setNote(`Time up — ${fresh.players.find((p) => p.id === res.playerId)?.name ?? "a player"}'s card was auto-assigned to ${roleName}.`);
      gameRef.current = res.state;
      setGame(res.state);
      if (res.state.status === "complete") setPhase("result");
    }, 250);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, game?.code, game?.status, game?.round, game?.turnIndex, game?.turnDeadlineMs]);

  const copyText = async (text: string, which: "code" | "link") => {
    let ok = false;
    try { if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); ok = true; } } catch { ok = false; }
    if (ok) {
      if (which === "code") { setCopied(true); window.setTimeout(() => setCopied(false), 2000); }
      else { setCopiedLink(true); window.setTimeout(() => setCopiedLink(false), 2000); }
    } else {
      setError("Automatic copy isn't available in this browser — select the code and copy it manually.");
    }
  };

  const buildPlayers = (): RoomPlayer[] => {
    const list: RoomPlayer[] = [];
    for (let i = 0; i < playerCount; i++) {
      const name = (i === 0 ? hostName : names[i])?.trim() || `Player ${i + 1}`;
      list.push({
        id: `rdp-${uid()}-${i}`, name,
        avatarColor: AVATAR_COLORS[i % AVATAR_COLORS.length],
        isHost: i === 0, isGuest: i === 0 ? Boolean(user?.isGuest) : false,
      });
    }
    return list;
  };

  const createRoom = () => {
    setError(""); setNote("");
    const config: RoomRoleDraftConfig = { anime, style, goal, roleCount, speed };
    const created = createRoomGame(genRoomCode(), config, buildPlayers());
    if ("error" in created) { setError(`Could not create the room: ${created.error}`); return; }
    setGame(created);
    setPhase("lobby");
  };

  const joinRoom = () => {
    setError(""); setNote("");
    const code = joinCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) { setError("Enter the 6-character room code."); return; }
    const saved = loadGame(code);
    if (!saved) { setError(`No Role Draft room ${code} in this browser — rooms are pass-and-play on this device until migration 0024 runs live.`); return; }
    setGame(saved);
    setPhase(phaseForStatus(saved.status));
  };

  const startGame = () => {
    if (!game) return;
    if (game.status === "playing") { setPhase("playing"); return; }
    const started = startRoomGame(game, Date.now());
    if ("error" in started) { setError(started.error); return; }
    setGame(started);
    setPhase("playing");
  };

  const pickRole = (roleIndex: number) => {
    if (!game || !activeId) return;
    // Two-client safety: apply the pick to the freshest stored state, so
    // a turn that already moved on another page fails cleanly instead of
    // overwriting it.
    const base = loadGame(game.code) ?? game;
    if (base.status !== "playing") { setGame(base); setPhase(phaseForStatus(base.status)); return; }
    const next = applyRoomPick(base, activeId, roleIndex, now());
    if ("error" in next) {
      setError(`That pick isn't allowed: ${next.error}`);
      if (JSON.stringify(base) !== JSON.stringify(game)) { setGame(base); }
      return;
    }
    setError("");
    setGame(next);
    if (next.status === "complete") setPhase("result");
  };

  const leaveRoom = () => {
    if (game) { try { window.localStorage.removeItem(KEY_FOR(game.code)); } catch { /* ignore */ } }
    setGame(null); setPhase("setup"); setNote(""); setError(""); setAwardedXp(null); setAwardError(""); xpDoneRef.current = false;
  };

  // XP award (host only, once per draft): the solo rule via
  // recordRoleDraftAttempt (local) or award_role_draft_xp (Supabase).
  // Guests earn none. The award itself is an async function called from
  // the effect (mirroring the solo page's awardSoloXp). Idempotent by
  // draft id, so two open pages awarding at once still pay exactly once.
  const awardHostXp = async (finished: RoomGameState) => {
    const host = finished.players[0];
    if (!host || !user || user.isGuest || host.isGuest) { setAwardedXp(0); return; }
    const won = finished.config.goal === "beat-boss"
      ? bossWonFor(finished, host.id) === true
      : rankRoomPlayers(finished)[0]?.playerId === host.id;
    const xp = roomXpFor(finished, host.id);
    const score = scoreRoomPlayer(finished, host.id).teamScore;
    const draftId = roomGameDraftId(finished.code);
    if (mode === "supabase") {
      const res = await rpcAwardRoleDraftXp(draftId, xp, won, score);
      if (!res.ok) setAwardError(`Your +${xp} XP could not be saved yet (${res.error || "unknown error"}) — it will be recorded once the Role Draft update is live.`);
      else setAwardedXp(res.data?.already_awarded ? 0 : xp);
      return;
    }
    const granted = recordRoleDraftAttempt({ draftId, userId: user.id, xp, won, score, at: new Date().toISOString() });
    setAwardedXp(granted);
  };

  useEffect(() => {
    if (phase !== "result" || !game || game.status !== "complete" || xpDoneRef.current) return;
    xpDoneRef.current = true;
    void awardHostXp(game);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, game?.status, game?.code]);

  const inviteLink = game ? `${typeof window !== "undefined" ? window.location.origin : ""}/games/role-draft?code=${game.code}` : "";
  const showLoading = sp.get("code") !== null && !booted;

  return (
    <div className={G.screen}>
      <style>{`
        @keyframes rd-fade-up { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
        @keyframes rd-pop { 0% { opacity: 0; transform: scale(0.92) translateY(10px); } 60% { transform: scale(1.02) translateY(-2px); } 100% { opacity: 1; transform: scale(1) translateY(0); } }
        @keyframes rd-float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-8px); } }
        @keyframes rd-spin-slow { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        @keyframes rd-shimmer { 0% { background-position: -200% 0; } 100% { background-position: 200% 0; } }
        .rd-fade-up { animation: rd-fade-up 0.45s ease both; }
        .rd-pop { animation: rd-pop 0.5s cubic-bezier(0.22, 1.4, 0.36, 1) both; }
        .rd-float { animation: rd-float 6s ease-in-out infinite; }
        .rd-spin-slow { animation: rd-spin-slow 28s linear infinite; }
        @media (prefers-reduced-motion: reduce) {
          .rd-fade-up, .rd-pop, .rd-float, .rd-spin-slow { animation: none !important; }
        }
      `}</style>
      {/* Energy-swirl backdrop: layered violet/blue glows, pointer-transparent. */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/4 h-[480px] w-[480px] rounded-full opacity-25 blur-3xl" style={{ background: "radial-gradient(circle, #7C3AED 0%, transparent 65%)" }} />
        <div className="absolute bottom-0 right-0 h-[420px] w-[420px] rounded-full opacity-20 blur-3xl" style={{ background: "radial-gradient(circle, #38BDF8 0%, transparent 65%)" }} />
        <div className="absolute left-0 top-1/3 h-[360px] w-[360px] rounded-full opacity-15 blur-3xl" style={{ background: "radial-gradient(circle, #EC4899 0%, transparent 65%)" }} />
      </div>

      <div className="relative mx-auto max-w-6xl px-4 py-6 md:py-8">
        <Link href="/" className="inline-flex items-center gap-1 text-sm font-bold text-[#A78BFA] transition hover:text-white"><ArrowLeft size={16} /> Back home</Link>

        {showLoading && (
          <div className={`${G.stateBox} rd-fade-up mx-auto mt-10 max-w-md`} role="status">
            <p className={G.stateTitle}>Loading room…</p>
            <p className={G.stateText}>Opening your Role Draft room.</p>
          </div>
        )}

        {!showLoading && phase === "setup" && (
          <>
            <div className="rd-fade-up mt-4">
              <h1 className={`${G.headline} text-3xl md:text-4xl`}>Role Draft</h1>
              <p className={`${G.subhead} mt-2`}>Multiplayer Role Draft — blind character cards, one per player per round. Draft a team, beat the Boss, out-score your friends.</p>
            </div>
            {mode === "supabase" && (
              <p className="rd-fade-up mt-4 rounded-xl border border-[#38BDF8]/40 bg-[#38BDF8]/10 px-4 py-3 text-sm font-bold text-[#BAE6FD]">
                Supabase mode: this room plays pass-and-play in this browser until migration 0024 runs live — your XP still saves to your account.
              </p>
            )}
            {!storageOk && (
              <div className={`${G.stateBox} rd-fade-up mt-4`} role="alert">
                <p className={G.stateTitle}>Local play unavailable</p>
                <p className={G.stateText}>This browser blocks local storage, so rooms can&apos;t be saved on this device. Allow storage for this site and reload.</p>
                <button type="button" onClick={() => window.location.reload()} className={`${G.btnPrimary} mt-4`}>Reload page</button>
              </div>
            )}
            <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_340px]">
              <div className="space-y-5">
                <section className={`${G.panel} rd-fade-up p-5`}>
                  <h2 className={G.label}>Players</h2>
                  <label className="mt-4 block text-xs font-bold text-[#9AA3C7]" htmlFor="host-name">Your name (Host)</label>
                  <input id="host-name" value={hostName} onChange={(e) => { setHostName(e.target.value); setNames((prev) => { const n = [...prev]; n[0] = e.target.value; return n; }); }} placeholder="Your name" className={`${G.input} mt-1`} />
                  <label className="mt-4 block text-xs font-bold text-[#9AA3C7]" htmlFor="player-count">Number of players</label>
                  <select id="player-count" aria-label="Number of players" value={playerCount} onChange={(e) => { const n = Number(e.target.value); setPlayerCount(n); setNames((prev) => Array.from({ length: 8 }, (_, i) => prev[i] ?? "")); }} className="mt-1 w-full rounded-xl border border-[#A855F7]/40 bg-[#1A1A35] px-3 py-2.5 text-sm font-bold text-white outline-none focus:border-[#A855F7]">
                    {Array.from({ length: ROOM_ROLE_DRAFT_MAX_PLAYERS - ROOM_ROLE_DRAFT_MIN_PLAYERS + 1 }, (_, i) => i + ROOM_ROLE_DRAFT_MIN_PLAYERS).map((n) => (
                      <option key={n} value={n}>{n} players</option>
                    ))}
                  </select>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    {Array.from({ length: playerCount - 1 }, (_, k) => k + 1).map((i) => (
                      <div key={i}>
                        <label className="block text-xs font-bold text-[#9AA3C7]" htmlFor={`player-${i}-name`}>Player {i + 1} name</label>
                        <input id={`player-${i}-name`} value={names[i] ?? ""} onChange={(e) => setNames((prev) => { const n = [...prev]; n[i] = e.target.value; return n; })} placeholder={`Player ${i + 1}`} className={`${G.input} mt-1`} />
                      </div>
                    ))}
                  </div>
                  <p className="mt-3 text-xs text-[#9AA3C7]">Pass-and-play: players share this device and take turns. 2–8 players. Open the same room in a second tab to play two-client live — both tabs stay in sync.</p>
                </section>

                <section className={`${G.panel} rd-fade-up p-5`}>
                  <h2 className={G.label}>Anime</h2>
                  <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {ANIME_OPTIONS.map((a) => (
                      <button key={a.id} type="button" onClick={() => setAnime(a.id)} aria-pressed={anime === a.id} className={`rounded-xl border-2 px-3 py-3 text-sm font-black transition hover:-translate-y-0.5 active:scale-[0.98] ${anime === a.id ? G.optionSelected : G.optionIdle}`}>{a.label}</button>
                    ))}
                  </div>
                  <h2 className={`${G.label} mt-6`}>Draft style</h2>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    {([{ id: "fair", title: "Fair", text: "Same tier for everyone each round" }, { id: "chaos", title: "Chaos", text: "Tiers randomized per player" }] as const).map((o) => (
                      <button key={o.id} type="button" onClick={() => setStyle(o.id)} aria-pressed={style === o.id} className={`rounded-xl border-2 p-4 text-left transition hover:-translate-y-0.5 active:scale-[0.98] ${style === o.id ? G.optionSelected : G.optionIdle}`}>
                        <span className="block text-sm font-black text-white">{o.title}</span>
                        <span className="mt-1 block text-xs text-[#9AA3C7]">{o.text}</span>
                      </button>
                    ))}
                  </div>
                  <h2 className={`${G.label} mt-6`}>Goal</h2>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    {([{ id: "high-score", title: "High score", text: "Highest team score wins" }, { id: "beat-boss", title: "Beat the Boss", text: "Out-score the biggest villain" }] as const).map((o) => (
                      <button key={o.id} type="button" onClick={() => setGoal(o.id)} aria-pressed={goal === o.id} className={`rounded-xl border-2 p-4 text-left transition hover:-translate-y-0.5 active:scale-[0.98] ${goal === o.id ? G.optionSelected : G.optionIdle}`}>
                        <span className="block text-sm font-black text-white">{o.title}</span>
                        <span className="mt-1 block text-xs text-[#9AA3C7]">{o.text}</span>
                      </button>
                    ))}
                  </div>
                  <div className="mt-6 grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-bold text-[#9AA3C7]" htmlFor="role-count">Roles to draft (Rounds)</label>
                      <select id="role-count" aria-label="Roles to draft" value={roleCount} onChange={(e) => setRoleCount(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-[#A855F7]/40 bg-[#1A1A35] px-3 py-2.5 text-sm font-bold text-white outline-none focus:border-[#A855F7]">
                        {[3, 4, 5, 6, 7, 8].map((n) => <option key={n} value={n}>{n} roles</option>)}
                      </select>
                    </div>
                    <div>
                      <span className="block text-xs font-bold text-[#9AA3C7]">Speed</span>
                      <div className="mt-1 grid grid-cols-4 gap-1.5">
                        {SPEED_OPTIONS.map((s) => (
                          <button key={s.id} type="button" onClick={() => setSpeed(s.id)} aria-pressed={speed === s.id} title={`${s.label} — ${s.seconds}s per turn`} className={`rounded-lg border px-1 py-2 text-[11px] font-black transition hover:-translate-y-0.5 active:scale-[0.98] ${speed === s.id ? "border-[#A855F7] bg-[#A855F7]/20 text-white" : "border-white/15 bg-white/5 text-[#9AA3C7] hover:text-white"}`}>{s.label}<span className="block text-[10px] font-bold opacity-70">{s.seconds}s</span></button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <p className="mt-3 text-xs text-[#9AA3C7]">Roles: {rolesForRoomAnime(anime, roleCount).map((r) => r.name).join(" · ")}. Role 1 counts ×3, role 2 counts ×2, the rest ×1. Turn timer: {turnSecondsFor(speed)}s — expiry auto-assigns to the first empty role.</p>
                </section>

                {error && (
                  <div className={`${G.stateBox} rd-fade-up !border-[#EF4444]/50`} role="alert">
                    <p className={G.stateTitle}>Couldn&apos;t open that room</p>
                    <p className={G.stateText}>{error}</p>
                    <button type="button" onClick={() => setError("")} className={`${G.btnGhost} mt-4`}>Dismiss</button>
                  </div>
                )}
                <button type="button" onClick={createRoom} className={`${G.btnPrimary} rd-fade-up w-full !px-6 !py-4 !text-lg`}>Create Room</button>
              </div>

              <div>
                <section className={`${G.panel} rd-fade-up p-5`}>
                  <h2 className={G.label}>Join a room</h2>
                  <p className="mt-2 text-xs leading-relaxed text-[#9AA3C7]">Have a 6-character code from a friend on this device? Enter it to rejoin their lobby.</p>
                  <label className="mt-4 block text-xs font-bold text-[#9AA3C7]" htmlFor="join-code">Room code</label>
                  <input id="join-code" value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase())} placeholder="ABCDEF" maxLength={6} className={`${G.input} mt-1 text-center !text-lg font-black uppercase tracking-[0.3em]`} />
                  <button type="button" onClick={joinRoom} className={`${G.btnGhost} mt-3 w-full`}>Join by Code</button>
                </section>
                <section className={`${G.panel} rd-fade-up mt-5 p-5`}>
                  <h2 className={G.label}>How it plays</h2>
                  <ol className="mt-3 list-decimal space-y-2 pl-5 text-xs leading-relaxed text-[#9AA3C7]">
                    <li>Each round, every player gets one blind card — identity and stats hidden.</li>
                    <li>On your turn, assign your card to an empty role. A filled role is locked.</li>
                    <li>No character repeats across the whole game.</li>
                    <li>Snake turn order: round 1 runs P1→Pn, round 2 runs Pn→P1.</li>
                    <li>Highest team score wins. Ties: best single role, then earliest finish.</li>
                  </ol>
                </section>
              </div>
            </div>
          </>
        )}

        {!showLoading && phase === "lobby" && game && (
          <>
            <div className="rd-fade-up mt-4 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h1 className={`${G.headline} text-3xl md:text-4xl`}>Multiplayer Lobby</h1>
                <p className={`${G.subhead} mt-2`}>Get ready for an epic anime battle!</p>
              </div>
              <button type="button" onClick={() => void copyText(inviteLink, "link")} className={G.btnGhost}>
                {copiedLink ? <><Check size={14} className="text-[#22C55E]" /> Copied!</> : <><Link2 size={14} /> Copy Link</>}
              </button>
            </div>

            <div className="mt-6 grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)] xl:grid-cols-[320px_minmax(0,1fr)_290px]">
              <div className="space-y-5">
                <section className={`${G.panel} rd-fade-up p-5`}>
                  <h2 className={`${G.label} flex items-center gap-2`}><Users size={16} className="text-[#A78BFA]" /> Room Code</h2>
                  <div className="mt-3 flex items-center justify-center gap-3">
                    <span className="font-mono text-4xl font-black tracking-[0.25em] text-white" data-testid="room-code">{game.code}</span>
                    <button type="button" onClick={() => void copyText(game.code, "code")} aria-label="Copy room code" className="rounded-lg border border-white/15 p-2 text-[#9AA3C7] transition hover:-translate-y-0.5 hover:text-white active:scale-95">{copied ? <Check size={18} className="text-[#22C55E]" /> : <Copy size={18} />}</button>
                  </div>
                  <button type="button" onClick={() => void copyText(inviteLink, "link")} className={`${G.btnPrimary} mt-4 w-full`}>
                    <Share2 size={16} /> {copiedLink ? "Link copied!" : "Invite Friends"}
                  </button>
                </section>

                <section className={`${G.panel} rd-fade-up p-5`}>
                  <h2 className={G.label}>Game Settings</h2>
                  <ul className="mt-3 space-y-2.5 text-sm">
                    <li className="flex items-center gap-2.5 text-[#CBD5E1]"><Swords size={16} className="text-[#A78BFA]" /> Game: <span className="font-black text-white">Role Draft</span></li>
                    <li className="flex items-center gap-2.5 text-[#CBD5E1]"><Star size={16} className="text-[#F59E0B]" /> Anime: <span className="font-black text-white">{game.config.anime === "all" ? "All Anime" : game.config.anime === "naruto" ? "Naruto" : game.config.anime === "one-piece" ? "One Piece" : "Jujutsu Kaisen"}</span></li>
                    <li className="flex items-center gap-2.5 text-[#CBD5E1]"><Zap size={16} className="text-[#38BDF8]" /> Mode: <span className="font-black text-white">{game.config.style === "fair" ? "Fair" : "Chaos"}</span></li>
                    <li className="flex items-center gap-2.5 text-[#CBD5E1]"><Trophy size={16} className="text-[#22C55E]" /> Goal: <span className="font-black text-white">{game.config.goal === "beat-boss" ? "Beat the Boss" : "High score"}</span></li>
                    <li className="flex items-center gap-2.5 text-[#CBD5E1]"><Clock size={16} className="text-[#EC4899]" /> Rounds: <span className="font-black text-white">{game.config.roleCount}</span></li>
                    <li className="flex items-center gap-2.5 text-[#CBD5E1]"><Zap size={16} className="text-[#F59E0B]" /> Speed: <span className="font-black text-white">{game.config.speed === "fast" ? "Fast" : game.config.speed === "normal" ? "Normal" : game.config.speed === "relaxed" ? "Relaxed" : "Chill"} ({turnSecondsFor(game.config.speed)}s)</span></li>
                    {boss && <li className="flex items-center gap-2.5 text-[#CBD5E1]"><Crown size={16} className="text-[#F59E0B]" /> Boss: <span className="font-black text-white">{boss.name} ({ratingOf(boss).toFixed(1)}) — sits out</span></li>}
                  </ul>
                </section>
              </div>

              <section className={`${G.panel} rd-fade-up p-5`}>
                <h2 className={G.label}>Players ({game.players.length}/{ROOM_ROLE_DRAFT_MAX_PLAYERS})</h2>
                <ul className="mt-4 space-y-3">
                  {game.players.map((p) => (
                    <li key={p.id} className="rd-fade-up flex items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-black text-white" style={{ background: p.avatarColor }}>{p.name.slice(0, 2).toUpperCase()}</span>
                      <span className="min-w-0 flex-1 truncate text-sm font-bold text-white">{p.name}</span>
                      {p.isHost && <span className={G.badgeHost}>Host</span>}
                      <span className={G.check} title="Ready"><Check size={14} /></span>
                    </li>
                  ))}
                  {Array.from({ length: ROOM_ROLE_DRAFT_MAX_PLAYERS - game.players.length }, (_, i) => (
                    <li key={`empty-${i}`} className="flex items-center gap-3 opacity-60">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-sm font-black text-[#9AA3C7]">?</span>
                      <span className="text-sm text-[#9AA3C7]">Waiting for player...</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-4 text-xs text-[#9AA3C7]">Pass-and-play: all {game.players.length} players are on this device and ready. Open the invite link in a second tab to watch the lobby live — both tabs stay in sync.</p>
              </section>

              {/* Right-side lobby art (reference Panel 2): original swordsman + "Are you ready?" */}
              <aside className="rd-fade-up relative hidden overflow-hidden rounded-2xl border border-[#A855F7]/35 shadow-[0_0_24px_rgba(168,85,247,0.2)] lg:block" aria-label="Lobby artwork">
                <div className="rd-float relative h-full min-h-[420px] w-full">
                  <Image src="/images/role-draft-lobby-art.jpg" alt="Original anime swordsman wreathed in purple energy" fill className="object-cover object-top" sizes="300px" priority={false} />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0B0B1E]/85 via-transparent to-transparent" />
                  <p className="absolute bottom-5 left-0 right-0 -rotate-3 text-center text-3xl font-black italic text-white drop-shadow-[0_2px_12px_rgba(168,85,247,0.9)]" style={{ fontFamily: "'Segoe Script', 'Brush Script MT', cursive" }}>Are you<br />ready?</p>
                </div>
              </aside>
            </div>

            {error && (
              <div className={`${G.stateBox} rd-fade-up mt-5 !border-[#EF4444]/50`} role="alert">
                <p className={G.stateTitle}>Something went wrong</p>
                <p className={G.stateText}>{error}</p>
                <button type="button" onClick={() => setError("")} className={`${G.btnGhost} mt-4`}>Dismiss</button>
              </div>
            )}
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button type="button" onClick={leaveRoom} className={G.btnDanger}><LogOut size={16} /> Leave Room</button>
              <button type="button" onClick={startGame} className={`${G.btnPrimary} flex-1 !px-6 !py-3.5 !text-base`}>
                {game.status === "playing" ? "Resume Game" : "Start Game"} <Play size={18} />
              </button>
            </div>
          </>
        )}

        {!showLoading && phase === "playing" && game && game.status === "playing" && (
          <>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <button type="button" onClick={() => setPhase("lobby")} className="inline-flex items-center gap-1 text-sm font-bold text-[#A78BFA] transition hover:text-white"><ChevronLeft size={18} /> Role Draft</button>
              <div className="flex items-center gap-4">
                <span className="text-sm font-black text-white">Round {game.round} / {game.config.roleCount}</span>
                <span className={secondsLeft !== null && secondsLeft <= 10 ? G.timerUrgent : G.timer}><Clock size={15} className="text-[#A78BFA]" /> {secondsLeft !== null ? formatTimer(secondsLeft) : formatTimer(turnSecondsFor(game.config.speed))}</span>
              </div>
            </div>

            {activePlayer && (
              <p className={`${G.panel} rd-fade-up mt-4 px-4 py-3 text-center text-sm font-bold text-white`}>
                {activePlayer.name}&apos;s turn — pass the device to {activePlayer.name}. <span className="text-[#9AA3C7]">Their card is hidden until they draft it.</span>
              </p>
            )}
            {note && <p className="mt-3 rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-4 py-3 text-center text-sm font-bold text-[#FDE68A]" role="status">{note}</p>}
            {error && (
              <div className={`${G.stateBox} rd-fade-up mt-3 !border-[#EF4444]/50`} role="alert">
                <p className={G.stateTitle}>That pick didn&apos;t go through</p>
                <p className={G.stateText}>{error}</p>
                <button type="button" onClick={() => setError("")} className={`${G.btnGhost} mt-4`}>Dismiss</button>
              </div>
            )}

            {/* Live scoreboard: every player's picks + live team score. */}
            <div className="mt-4 flex flex-wrap gap-2" aria-label="Live scoreboard">
              {game.players.map((p) => {
                const sc = scoreRoomPlayer(game, p.id);
                return (
                  <span key={p.id} className={`rd-fade-up rounded-full border px-3 py-1.5 text-xs font-bold transition ${p.id === activeId ? "border-[#A855F7] bg-[#A855F7]/20 text-white shadow-[0_0_16px_rgba(168,85,247,0.4)]" : "border-white/15 bg-white/5 text-[#9AA3C7]"}`}>
                    {p.name} · {sc.picks.length}/{game.config.roleCount} · {sc.teamScore.toFixed(1)}
                  </span>
                );
              })}
            </div>

            <div className="mt-5 grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)_280px]">
              {/* Left: role list */}
              <section className={`${G.panel} rd-fade-up p-4`}>
                <h2 className="text-sm font-black text-white">Select a role for this character:</h2>
                <ul className="mt-3 space-y-2">
                  {roles.map((role, i) => {
                    const Icon = ROLE_ICONS[role.icon] ?? Star;
                    const filled = activePicks.find((p) => p.roleIndex === i);
                    const filledChar = filled ? getCharacter(filled.characterId) : null;
                    return (
                      <li key={role.name}>
                        <button
                          type="button"
                          onClick={() => pickRole(i)}
                          disabled={Boolean(filled)}
                          aria-label={`Assign to ${role.name}`}
                          className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition hover:-translate-y-0.5 active:scale-[0.98] ${filled ? "cursor-not-allowed border-white/10 bg-white/5 opacity-70" : "border-[#A855F7]/40 bg-[#1A1A35] hover:border-[#A855F7] hover:shadow-[0_0_16px_rgba(168,85,247,0.35)]"}`}
                        >
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ background: `${role.color}26`, color: role.color }}><Icon size={16} /></span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-bold text-white">{role.name}</span>
                            <span className="block text-[11px] text-[#9AA3C7]">
                              {filled && filledChar ? `${filledChar.name} · ${roleScoreFor(filledChar, role).toFixed(1)} ×${i === 0 ? 3 : i === 1 ? 2 : 1}` : i === 0 ? "Counts ×3" : i === 1 ? "Counts ×2" : "Counts ×1"}
                            </span>
                          </span>
                          {filled && <Check size={16} className="shrink-0 text-[#22C55E]" />}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>

              {/* Centre: blind card (reference Panel 3) */}
              <section className="relative flex flex-col items-center justify-center rounded-2xl border border-[#A855F7]/35 bg-[#151528]/60 p-6 text-center">
                <div aria-hidden="true" className="rd-spin-slow pointer-events-none absolute left-1/2 top-1/2 -z-0 h-[420px] w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-30 blur-2xl" style={{ background: "conic-gradient(from 0deg, #7C3AED, #38BDF8, #EC4899, #7C3AED)" }} />
                <div key={`${game.round}-${game.turnIndex}`} className="rd-pop relative z-10 w-full max-w-[320px] overflow-hidden rounded-2xl border-2 border-[#A855F7] bg-gradient-to-b from-[#1A1A35] to-[#0B0B1E] shadow-[0_0_40px_rgba(168,85,247,0.45)]">
                  <div className="relative aspect-[3/4] w-full">
                    <Image src="/images/role-draft-hidden-card.jpg" alt="Hidden character — a hooded figure wreathed in purple mystery energy" fill className="object-cover object-top" sizes="320px" priority={false} />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0B0B1E]/60 via-transparent to-transparent" />
                  </div>
                  <div className="relative border-t border-[#A855F7]/40 bg-[#151528] px-4 py-3">
                    <span className="font-mono text-2xl font-black text-white">???</span>
                    {activeOffer?.isFill && <span className="mt-1 block rounded-full bg-[#F59E0B]/20 px-2 py-0.5 text-[10px] font-bold text-[#FBBF24]">Multiverse fill — outside the picked anime</span>}
                  </div>
                </div>
                <p className="relative z-10 mt-4 text-sm font-bold text-[#9AA3C7]">Character is hidden until you draft!</p>
                {boss && <p className="relative z-10 mt-2 rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-3 py-2 text-xs font-bold text-[#FDE68A]">Boss {boss.name} sits out — out-score {bossBenchmarkFor(game)?.toFixed(1)} to beat them.</p>}
              </section>

              {/* Right: Your Team */}
              <section className={`${G.panel} rd-fade-up p-4`}>
                <h2 className="text-sm font-black text-white">Your Team{activePlayer ? ` — ${activePlayer.name}` : ""}</h2>
                <ul className="mt-3 space-y-2">
                  {roles.map((role, i) => {
                    const filled = activePicks.find((p) => p.roleIndex === i);
                    const filledChar = filled ? getCharacter(filled.characterId) : null;
                    return (
                      <li key={role.name} className={filledChar ? "rd-pop flex items-center gap-3 rounded-xl border border-[#A855F7]/40 bg-[#1A1A35] px-3 py-2.5" : "flex items-center gap-3 rounded-xl border border-white/10 bg-[#1A1A35] px-3 py-2.5"}>
                        {filledChar ? (
                          <>
                            <span className="relative h-9 w-9 shrink-0 overflow-hidden rounded-lg">
                              {filledChar.image ? <Image src={filledChar.image} alt={filledChar.name} fill className="object-cover object-top" sizes="72px" /> : <span className="absolute inset-0 flex items-center justify-center text-[10px] font-black text-white" style={{ background: universeColor(filledChar.universe) }}>{filledChar.name.slice(0, 2).toUpperCase()}</span>}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-xs font-bold text-white">{filledChar.name}</span>
                              <span className="block truncate text-[11px] text-[#9AA3C7]">{role.name} · {universeName(filledChar.universe)}</span>
                            </span>
                            <span className="font-mono text-sm font-black text-[#A78BFA]">{roleScoreFor(filledChar, role).toFixed(1)}</span>
                          </>
                        ) : (
                          <>
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-dashed border-white/20 text-lg font-black text-[#9AA3C7]">+</span>
                            <span className="min-w-0 flex-1 truncate text-xs font-bold text-[#9AA3C7]">{role.name}</span>
                            <span className="text-[11px] font-bold text-[#9AA3C7]">×{i === 0 ? 3 : i === 1 ? 2 : 1}</span>
                          </>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            </div>
          </>
        )}

        {!showLoading && phase === "result" && game && game.status === "complete" && (
          <>
            <div className={`${G.panel} rd-fade-up mt-6 p-6 text-center`}>
              <span className="inline-flex items-center gap-2 rounded-full bg-[#F59E0B]/15 px-4 py-1.5 text-sm font-black text-[#FDE68A]"><Trophy size={16} /> {ranking[0] ? `Winner: ${ranking[0].player.name}` : "DRAFT COMPLETE"}</span>
              <h1 className={`${G.headline} mt-4 text-3xl md:text-4xl`}>Draft Complete</h1>
              <p className={`${G.subhead} mt-2`}>Role 1 ×3 · Role 2 ×2 · the rest ×1 · Ties: best single role, then earliest finish.</p>
              {benchmark !== null && boss && (
                <p className="mx-auto mt-4 max-w-lg rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-4 py-3 text-sm font-bold text-[#FDE68A]">
                  Boss benchmark: {benchmark.toFixed(1)} ({boss.name} drafted into every role). Win iff your team score ≥ {benchmark.toFixed(1)}.
                </p>
              )}
              {user && !user.isGuest && awardedXp !== null && awardedXp > 0 && (
                <p className="mt-4 text-sm font-black text-[#22C55E]">+{awardedXp} XP earned — saved to your account.</p>
              )}
              {user && !user.isGuest && awardedXp === 0 && (
                <p className="mt-4 text-sm font-bold text-[#9AA3C7]">XP for this draft was already recorded — one award per draft.</p>
              )}
              {user?.isGuest && <p className="mt-4 text-sm font-bold text-[#9AA3C7]">Guests play for fun only, no saved XP. Log in to earn XP.</p>}
              {awardError && <p className="mt-4 text-sm text-amber-300" role="alert">{awardError}</p>}
            </div>

            <div className="mt-6 space-y-5">
              {ranking.map((entry) => (
                <section key={entry.playerId} className={`rd-fade-up rounded-2xl border p-5 ${entry.isWinner ? "border-[#F59E0B]/60 bg-[#151528] shadow-[0_0_30px_rgba(245,158,11,0.2)]" : G.panel}`}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="flex h-10 w-10 items-center justify-center rounded-full text-sm font-black text-white" style={{ background: entry.player.avatarColor }}>{entry.player.name.slice(0, 2).toUpperCase()}</span>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-black text-white">#{entry.rank} {entry.player.name}</span>
                          {entry.player.isHost && <span className={G.badgeHost}>Host</span>}
                          {entry.isWinner && <span className="inline-flex items-center gap-1 rounded-full bg-[#F59E0B]/20 px-2 py-0.5 text-[10px] font-black uppercase text-[#FDE68A]"><Crown size={11} /> Winner</span>}
                        </div>
                        <p className="text-xs text-[#9AA3C7]">Total Power: <span className="font-mono font-black text-white">{entry.teamScore.toFixed(1)}</span>{entry.bossWon !== null && <> · Boss: <span className={entry.bossWon ? "font-black text-[#22C55E]" : "font-black text-red-300"}>{entry.bossWon ? "Win" : "Defeat"}</span></>}</p>
                      </div>
                    </div>
                    <span className="font-mono text-2xl font-black text-white">{entry.teamScore.toFixed(1)}</span>
                  </div>
                  <ul className="mt-4 space-y-2">
                    {entry.picks.map((pick) => {
                      const c = getCharacter(pick.characterId);
                      if (!c) return null;
                      return (
                        <li key={`${pick.characterId}-${pick.roleIndex}`} className="flex items-center gap-3 rounded-xl border border-white/10 bg-[#1A1A35] px-3 py-2 transition hover:border-[#A855F7]/50">
                          <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg">
                            {c.image ? <Image src={c.image} alt={c.name} fill className="object-cover object-top" sizes="80px" /> : <span className="absolute inset-0 flex items-center justify-center text-[10px] font-black text-white" style={{ background: universeColor(c.universe) }}>{c.name.slice(0, 2).toUpperCase()}</span>}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-bold text-white">{c.name}</span>
                            <span className="block truncate text-xs text-[#9AA3C7]">{pick.roleName} · {c.form} · {universeName(c.universe)}{pick.autoAssigned ? " · auto-assigned" : ""}</span>
                          </span>
                          <span className="shrink-0 text-xs font-black text-[#A78BFA]">{pick.roleScore.toFixed(1)} ×{pick.multiplier} = {pick.contribution.toFixed(1)}</span>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>

            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <button type="button" onClick={leaveRoom} className={G.btnPrimary}>Draft again</button>
              <Link href="/" className={G.btnGhost}>Back home</Link>
            </div>
            <p className="mt-4 text-center text-xs text-[#9AA3C7]">Fictional simulation for fun; ratings are game-balancing estimates. XP: +25 per completed draft, +50 extra for beating the Boss.</p>
          </>
        )}
      </div>
    </div>
  );
}

export default function RoleDraftRoomPage() {
  return (
    <Suspense fallback={<div className={G.screen}><p className="py-20 text-center text-[#9AA3C7]">Loading Role Draft…</p></div>}>
      <RoleDraftRoomInner />
    </Suspense>
  );
}
