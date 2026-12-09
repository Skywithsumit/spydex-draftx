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
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  bossWonFor, createRoomGame, firstEmptyRole, poolForRoomAnime,
  rankRoomPlayers, roleScoreFor, rolesForRoomAnime, roomGameDraftId,
  roomXpFor, scoreRoomPlayer, startRoomGame, turnSecondsFor,
  type RoomGameState, type RoomOffer, type RoomPick, type RoomPlayer,
  type RoomRoleDraftAnime, type RoomRoleDraftConfig, type RoomRoleDraftGoal,
  type RoomRoleDraftSpeed, type RoomRoleDraftStyle,
} from "@/lib/role-draft-room";
import { bossForPool } from "@/lib/role-draft";
import { serverClockOffsetMs } from "@/lib/auction";
import { genRoomCode, getSession, recordRoleDraftAttempt } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { fetchServerNowMs, getSupabase, rpcAwardRoleDraftXp } from "@/lib/supabase";
import LobbyPlayers, { type LobbyPlayer } from "@/components/qr/LobbyPlayers";
import InviteFriendsModal from "@/components/qr/InviteFriendsModal";
import QrScanner from "@/components/qr/QrScanner";
import { scanTarget } from "@/lib/qr-invite";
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

// Role Draft room RPC error codes (0024) in plain language. The RPCs
// return {ok:false, error:"code"} inside data — NOT a PostgREST error —
// so every caller must check data?.ok (same lesson as Mystery Auction).
function roleDraftRpcErrorText(err: string | null | undefined): string {
  switch (err) {
    case "not-logged-in": return "Sign in to play a live room.";
    case "room-not-found": return "No live room with that code. Check the code and try again.";
    case "room-exists": return "That room code is already in use — try creating again.";
    case "room-full": return "That room is full (8 players).";
    case "game-started": return "That game already started.";
    case "game-not-in-lobby": return "That game already started.";
    case "game-not-active": return "That game is not in play right now.";
    case "game-not-complete": return "That game is not finished yet.";
    case "not-host": return "Only the host can do that.";
    case "not-a-player": return "You are not in this game.";
    case "not-your-turn": return "It is not your turn yet.";
    case "not-enough-players": return "Add at least one more player to start.";
    case "invalid-room-code": return "Enter the 6-character room code.";
    case "invalid-anime": return "Pick an anime first.";
    case "invalid-style": return "Pick a draft style first.";
    case "invalid-goal": return "Pick a goal first.";
    case "invalid-role-count": return "Pick how many roles to draft.";
    case "invalid-speed": return "Pick a game speed first.";
    case "invalid-boss": return "The Boss could not be picked for this anime.";
    case "invalid-role": return "Pick an empty role.";
    case "no-offer": return "You have no card this round yet — wait for the deal.";
    case "role-filled-or-duplicate": return "That role is already filled.";
    case "missing-ratings": return "The results could not be scored — a drafted character has no rating.";
    default: return typeof err === "string" && err ? err : "The live room request was rejected.";
  }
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
  // Supabase mode: the database is the source of truth (migration 0024
  // tables + RPCs; reads fixed by 0028). Local mode keeps localStorage.
  const [sbBusy, setSbBusy] = useState(false);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const finishDoneRef = useRef(false);
  // QR invite / scan-to-join (shared components in src/components/qr/).
  const [showInvite, setShowInvite] = useState(false);
  const [showScanner, setShowScanner] = useState(false);

  useEffect(() => { gameRef.current = game; }, [game]);

  // Supabase mode: read the room (rooms + members + my offer + picks) and
  // map it onto the same RoomGameState the render already uses, so the
  // lobby/play/results UI is shared with local mode. Reads surface their
  // real error instead of "room not found" (the 0024 RLS recursion bug
  // used to make every read fail that way — fixed by migration 0028).
  // Offers are blind by design: RLS returns only MY offer rows, so
  // `offers` holds my card when I am the active player and is empty
  // otherwise — other players' cards stay hidden, as the game intends.
  const fetchSbGame = useCallback(async (code: string, opts?: { quiet?: boolean }): Promise<RoomGameState | null> => {
    const quiet = opts?.quiet ?? false;
    const sb = getSupabase();
    if (!sb) { if (!quiet) setError("Live connection is not configured in this build — switch to local mode to play here."); return null; }
    try {
      const { data: room, error: roomErr } = await sb.from("role_draft_rooms").select("*").eq("code", code.toUpperCase()).maybeSingle();
      if (roomErr) { if (!quiet) setError(`The live room could not be loaded (${roomErr.message}).`); return null; }
      if (!room) { if (!quiet) setError(`No live Role Draft room ${code.toUpperCase()} found. Check the code and try again.`); return null; }
      const { data: members, error: membersErr } = await sb.from("role_draft_members").select("*").eq("room_code", room.code).order("join_order");
      const { data: offers, error: offersErr } = await sb.from("role_draft_offers").select("*").eq("room_code", room.code).eq("round_no", room.current_round);
      const { data: picks, error: picksErr } = await sb.from("role_draft_picks").select("*").eq("room_code", room.code).order("picked_at");
      const readErr = membersErr ?? offersErr ?? picksErr;
      if (readErr) { if (!quiet) setError(`The live room could not be loaded (${readErr.message}).`); return null; }
      const memberRows = members ?? [];
      const players: RoomPlayer[] = memberRows.map((m, i) => ({
        id: m.player_id,
        name: m.player_name,
        avatarColor: AVATAR_COLORS[i % AVATAR_COLORS.length],
        isHost: m.player_id === room.host_id,
        isGuest: user?.id === m.player_id ? Boolean(user?.isGuest) : false,
      }));
      const pickMap: Record<string, RoomPick[]> = Object.fromEntries(players.map((p) => [p.id, [] as RoomPick[]]));
      const usedCharacterIds: string[] = [];
      const finishedAtMs: Record<string, number> = {};
      for (const pk of picks ?? []) {
        (pickMap[pk.player_id] ??= []).push({ roleIndex: pk.role_index, characterId: pk.character_id, autoAssigned: Boolean(pk.auto_assigned) });
        usedCharacterIds.push(pk.character_id);
        const at = new Date(pk.picked_at).getTime();
        finishedAtMs[pk.player_id] = Math.max(finishedAtMs[pk.player_id] ?? 0, at);
      }
      const state: RoomGameState = {
        code: room.code,
        seed: room.seed,
        config: {
          anime: room.anime as RoomRoleDraftAnime,
          style: room.style as RoomRoleDraftStyle,
          goal: room.goal as RoomRoleDraftGoal,
          roleCount: room.role_count,
          speed: room.speed as RoomRoleDraftSpeed,
        },
        players,
        status: room.status as RoomGameState["status"],
        round: room.current_round,
        turnIndex: room.current_turn_index,
        offers: (offers ?? []).map((o): RoomOffer => ({
          playerId: o.player_id, characterId: o.character_id,
          tier: o.tier as RoomOffer["tier"], isFill: Boolean(o.is_fill),
        })),
        picks: pickMap,
        usedCharacterIds,
        bossId: room.boss_id,
        startedAt: room.status === "lobby" ? null : room.created_at,
        finishedAtMs,
        turnDeadlineMs: room.turn_deadline_at ? new Date(room.turn_deadline_at).getTime() : null,
      };
      if (!quiet) setError("");
      setGame(state);
      setPhase(phaseForStatus(state.status));
      return state;
    } catch {
      if (!quiet) setError("The live room could not be loaded — check your connection and retry.");
      return null;
    }
  }, [user?.id, user?.isGuest]);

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
  // Supabase mode reads the live room from the database; local mode reads
  // this browser's localStorage. A signed-in account is required live —
  // guests sign in anonymously (Play as Guest) and join the same way.
  useEffect(() => {
    const code = sp.get("code");
    let cancelled = false;
    (async () => {
      if (cancelled) return;
      if (!code) { setBooted(true); return; }
      if (mode === "supabase") {
        if (!user) {
          setError("Sign in (or continue as Guest) to join this live room, then open the invite link again.");
          setBooted(true);
          return;
        }
        // A friend opening an invite is usually NOT a member yet, and RLS
        // hides the room from non-members — so a failed read is followed
        // by a join attempt, then a re-read. The invite link itself is
        // the join action.
        const loaded = await fetchSbGame(code);
        if (loaded) { setBooted(true); return; }
        const sb = getSupabase();
        if (sb) {
          const { data, error } = await sb.rpc("join_role_draft_room", { p_code: code.toUpperCase() });
          if (error || !data?.ok) {
            setError(`Could not join (${roleDraftRpcErrorText((data?.error as string | undefined) ?? error?.message)}).`);
          } else {
            await fetchSbGame(code);
          }
        }
        setBooted(true);
        return;
      }
      const saved = loadGame(code);
      if (!saved) {
        setError(`No Role Draft room ${code.toUpperCase()} in this browser — rooms are pass-and-play on this device.`);
      } else {
        setGame(saved);
        setPhase(phaseForStatus(saved.status));
      }
      setBooted(true);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sp, mode, user?.id, fetchSbGame]);

  // Persist every game change (local mode only — in Supabase mode the
  // database is the source of truth and nothing is stored here).
  useEffect(() => {
    if (mode === "supabase" || !game) return;
    try { window.localStorage.setItem(KEY_FOR(game.code), JSON.stringify(game)); } catch { /* storage unavailable — the state box covers it */ }
  }, [game, mode]);

  // Two-client live sync (local mode only): another page in this same
  // browser context wrote our room — reload it and follow its phase. The
  // compare prevents echo loops (our own writes don't fire `storage` here
  // anyway). Supabase mode syncs through polling + Realtime instead.
  useEffect(() => {
    if (mode === "supabase" || !game?.code) return;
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
  }, [mode, game?.code]);

  // Supabase mode: measure the server/client clock offset once (the turn
  // deadline is server time), then poll every 2s + subscribe to Realtime
  // so lobby joins, picks and round changes arrive live on every device.
  // The poll is quiet — it never clears an error a pick just showed.
  useEffect(() => {
    if (mode !== "supabase") return;
    let cancelled = false;
    (async () => {
      const t0 = Date.now();
      const serverNow = await fetchServerNowMs();
      const t1 = Date.now();
      if (!cancelled && serverNow !== null) setClockOffsetMs(serverClockOffsetMs(serverNow, t0, t1));
    })();
    return () => { cancelled = true; };
  }, [mode]);
  useEffect(() => {
    if (mode !== "supabase" || !game?.code) return;
    const code = game.code;
    const t = window.setInterval(() => { void fetchSbGame(code, { quiet: true }); }, 2000);
    const sb = getSupabase();
    if (!sb) return () => window.clearInterval(t);
    const channel = sb
      .channel(`sdx-role-draft-${code}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "role_draft_rooms", filter: `code=eq.${code}` }, () => { void fetchSbGame(code, { quiet: true }); })
      .on("postgres_changes", { event: "*", schema: "public", table: "role_draft_members", filter: `room_code=eq.${code}` }, () => { void fetchSbGame(code, { quiet: true }); })
      .on("postgres_changes", { event: "*", schema: "public", table: "role_draft_offers", filter: `room_code=eq.${code}` }, () => { void fetchSbGame(code, { quiet: true }); })
      .on("postgres_changes", { event: "*", schema: "public", table: "role_draft_picks", filter: `room_code=eq.${code}` }, () => { void fetchSbGame(code, { quiet: true }); })
      .subscribe();
    return () => { window.clearInterval(t); void sb.removeChannel(channel); };
  }, [mode, game?.code, fetchSbGame]);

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
  // Supabase mode is real multiplayer: the role list + team panel show MY
  // picks (only I can pick on my turn), not the active player's. Local
  // mode is pass-and-play, so the active player holds the device.
  const myPicks = user && game ? game.picks[user.id] ?? [] : [];
  const viewPicks = mode === "supabase" ? myPicks : activePicks;
  const viewPlayer = mode === "supabase"
    ? game?.players.find((p) => p.id === user?.id) ?? null
    : activePlayer;
  const boss = game?.bossId ? getCharacter(game.bossId) ?? null : null;
  const ranking = useMemo(() => (game && game.status === "complete" ? rankRoomPlayers(game) : []), [game]);
  const benchmark = useMemo(() => (game ? bossBenchmarkFor(game) : null), [game]);
  // The turn deadline is server time in Supabase mode — apply the
  // measured clock offset so the countdown is right on a slow device.
  const secondsLeft = game?.turnDeadlineMs != null && nowMs > 0
    ? Math.max(0, Math.ceil((game.turnDeadlineMs - (mode === "supabase" ? nowMs - clockOffsetMs : nowMs)) / 1000))
    : null;

  // Turn timer (local mode): tick from the stored deadline; on expiry the
  // engine auto-assigns the offered card to the first empty role. The
  // countdown display is derived from nowMs during render (no setState in
  // the effect body); expiry handling runs inside the interval callback
  // and always re-reads the freshest stored state first, so two open
  // pages can never expire the same turn twice from a stale copy.
  useEffect(() => {
    if (mode !== "local" || phase !== "playing" || !game || game.status !== "playing" || game.turnDeadlineMs === null) return;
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
  }, [mode, phase, game?.code, game?.status, game?.round, game?.turnIndex, game?.turnDeadlineMs]);

  // Turn timer (Supabase mode): the deadline is server time, so the
  // countdown uses the measured clock offset. On expiry the ACTIVE
  // player's own client auto-picks their first empty role through the
  // same server-validated pick RPC (0024 has no server-side expiry, so a
  // turn can only advance while the active player's client is open — the
  // game waits if they closed the tab). Other players' clients just wait
  // for the poll/Realtime update.
  useEffect(() => {
    if (mode !== "supabase" || phase !== "playing" || !game || game.status !== "playing" || game.turnDeadlineMs === null) return;
    const code = game.code;
    const deadline = game.turnDeadlineMs;
    const id = window.setInterval(() => {
      const at = Date.now();
      setNowMs(at);
      if (at - clockOffsetMs < deadline) return;
      const fresh = gameRef.current;
      if (!fresh || fresh.code !== code || fresh.status !== "playing" || fresh.turnDeadlineMs !== deadline) return;
      const order = fresh.round % 2 === 1 ? fresh.players.map((p) => p.id) : [...fresh.players.map((p) => p.id)].reverse();
      const active = order[fresh.turnIndex] ?? null;
      if (!active || !user || active !== user.id) return;
      const role = firstEmptyRole(fresh, active);
      if (role === null) return;
      void (async () => {
        const sb = getSupabase();
        if (!sb) return;
        const { data, error } = await sb.rpc("role_draft_pick", { p_code: code, p_role_index: role });
        if (error || !data?.ok) return; // the turn already moved on — the poll will show it
        setNote(`Time up — your card was auto-assigned to ${rolesForRoomAnime(fresh.config.anime, fresh.config.roleCount)[role]?.name ?? "a role"}.`);
        await fetchSbGame(code, { quiet: true });
      })();
    }, 500);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, phase, game?.code, game?.status, game?.round, game?.turnIndex, game?.turnDeadlineMs, clockOffsetMs, user?.id, fetchSbGame]);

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
    if (mode === "supabase") {
      void (async () => {
        const sb = getSupabase();
        if (!sb || !user) { setError("Sign in (or continue as Guest) to create a live room."); return; }
        const code = genRoomCode();
        const config: RoomRoleDraftConfig = { anime, style, goal, roleCount, speed };
        // The server deals the cards; the boss must still be chosen
        // client-side first (same rule as the local engine) and passed in.
        const bossId = goal === "beat-boss" ? bossForPool(poolForRoomAnime(anime))?.id ?? null : null;
        if (goal === "beat-boss" && !bossId) { setError("The Boss could not be picked for this anime."); return; }
        setSbBusy(true);
        const { data, error } = await sb.rpc("create_role_draft_room", {
          p_code: code, p_anime: config.anime, p_style: config.style, p_goal: config.goal,
          p_role_count: config.roleCount, p_speed: config.speed,
          p_seed: `rd-room-${code}-${Date.now().toString(36)}`, p_boss_id: bossId,
        });
        setSbBusy(false);
        if (error || !data?.ok) { setError(`Could not create the room (${roleDraftRpcErrorText((data?.error as string | undefined) ?? error?.message)}).`); return; }
        await fetchSbGame(code);
      })();
      return;
    }
    const config: RoomRoleDraftConfig = { anime, style, goal, roleCount, speed };
    const created = createRoomGame(genRoomCode(), config, buildPlayers());
    if ("error" in created) { setError(`Could not create the room: ${created.error}`); return; }
    setGame(created);
    setPhase("lobby");
  };

  const joinRoom = (codeOverride?: string) => {
    setError(""); setNote("");
    const code = (codeOverride ?? joinCode).trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) { setError("Enter the 6-character room code."); return; }
    if (mode === "supabase") {
      void (async () => {
        const sb = getSupabase();
        if (!sb || !user) { setError("Sign in (or continue as Guest) to join a live room."); return; }
        setSbBusy(true);
        const { data, error } = await sb.rpc("join_role_draft_room", { p_code: code });
        setSbBusy(false);
        if (error || !data?.ok) { setError(`Could not join (${roleDraftRpcErrorText((data?.error as string | undefined) ?? error?.message)}).`); return; }
        await fetchSbGame(code);
      })();
      return;
    }
    const saved = loadGame(code);
    if (!saved) { setError(`No Role Draft room ${code} in this browser — rooms are pass-and-play on this device.`); return; }
    setGame(saved);
    setPhase(phaseForStatus(saved.status));
  };

  const startGame = () => {
    if (!game) return;
    if (game.status === "playing") { setPhase("playing"); return; }
    if (mode === "supabase") {
      void (async () => {
        const sb = getSupabase();
        if (!sb || !user) { setError("Sign in to start a live game."); return; }
        setSbBusy(true);
        const { data, error } = await sb.rpc("start_role_draft_game", { p_code: game.code });
        setSbBusy(false);
        if (error || !data?.ok) { setError(`Could not start (${roleDraftRpcErrorText((data?.error as string | undefined) ?? error?.message)}).`); return; }
        await fetchSbGame(game.code);
      })();
      return;
    }
    const started = startRoomGame(game, Date.now());
    if ("error" in started) { setError(started.error); return; }
    setGame(started);
    setPhase("playing");
  };

  const pickRole = (roleIndex: number) => {
    if (!game || !activeId) return;
    if (mode === "supabase") {
      if (!user || activeId !== user.id) { setError("It is not your turn yet."); return; }
      void (async () => {
        const sb = getSupabase();
        if (!sb) return;
        setSbBusy(true);
        const { data, error } = await sb.rpc("role_draft_pick", { p_code: game.code, p_role_index: roleIndex });
        setSbBusy(false);
        if (error || !data?.ok) { setError(`That pick isn't allowed: ${roleDraftRpcErrorText((data?.error as string | undefined) ?? error?.message)}`); return; }
        setError("");
        await fetchSbGame(game.code);
      })();
      return;
    }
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
    if (mode === "local" && game) { try { window.localStorage.removeItem(KEY_FOR(game.code)); } catch { /* ignore */ } }
    // Supabase mode: leaving just closes this view — the member row stays
    // in the live room, so the same code rejoins it later.
    setGame(null); setPhase("setup"); setNote(""); setError(""); setAwardedXp(null); setAwardError(""); xpDoneRef.current = false; finishDoneRef.current = false;
  };

  // XP award (host only, once per draft): the solo rule via
  // recordRoleDraftAttempt (local) or award_role_draft_xp (Supabase).
  // Guests earn none. The award itself is an async function called from
  // the effect (mirroring the solo page's awardSoloXp). Idempotent by
  // draft id, so two open pages awarding at once still pay exactly once.
  const awardHostXp = async (finished: RoomGameState) => {
    const host = finished.players[0];
    if (!host || !user || user.isGuest || host.isGuest) { setAwardedXp(0); return; }
    // Supabase mode: every player's client reaches the result screen, but
    // only the host's client awards the host's XP (the RPC is idempotent
    // by draft id, so a double award still pays once — this just avoids
    // the attempt from the wrong client).
    if (mode === "supabase" && user.id !== host.id) { setAwardedXp(0); return; }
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

  // Supabase mode: when the game completes, the host's client writes the
  // server-computed results (role_draft_finish, idempotent — a repeat
  // call returns already_finished). Best-effort: the results screen is
  // rendered from the picks either way.
  useEffect(() => {
    if (mode !== "supabase" || !game || game.status !== "complete" || !user || finishDoneRef.current) return;
    if (game.players[0]?.id !== user.id) return;
    finishDoneRef.current = true;
    void (async () => {
      const sb = getSupabase();
      if (!sb) return;
      await sb.rpc("role_draft_finish", { p_code: game.code });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, game?.status, game?.code, user?.id]);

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
        <Link href="/" className="inline-flex items-center gap-1 text-sm font-bold text-accent transition hover:text-white"><ArrowLeft size={16} /> Back home</Link>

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
              <p className="rd-fade-up mt-4 rounded-xl border border-[#A855F7]/40 bg-[#A855F7]/10 px-4 py-3 text-sm font-bold text-lilac">
                Live rooms: create a room and friends join from their own device with the room code or QR — no more pass-and-play on one screen.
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
                  {mode === "supabase" ? (
                    <p className="mt-3 text-sm leading-relaxed text-slate">
                      You create the room as <span className="font-black text-white">{user?.username ?? "your account"}</span> — friends join with the room code or QR from their own device. 2–8 players; the host starts when everyone is in.
                    </p>
                  ) : (
                    <>
                  <label className="mt-4 block text-xs font-bold text-fog" htmlFor="host-name">Your name (Host)</label>
                  <input id="host-name" value={hostName} onChange={(e) => { setHostName(e.target.value); setNames((prev) => { const n = [...prev]; n[0] = e.target.value; return n; }); }} placeholder="Your name" className={`${G.input} mt-1`} />
                  <label className="mt-4 block text-xs font-bold text-fog" htmlFor="player-count">Number of players</label>
                  <select id="player-count" aria-label="Number of players" value={playerCount} onChange={(e) => { const n = Number(e.target.value); setPlayerCount(n); setNames((prev) => Array.from({ length: 8 }, (_, i) => prev[i] ?? "")); }} className="mt-1 w-full rounded-xl border border-[#A855F7]/40 bg-[#1A1A35] px-3 py-2.5 text-sm font-bold text-white outline-none focus:border-[#A855F7]">
                    {Array.from({ length: ROOM_ROLE_DRAFT_MAX_PLAYERS - ROOM_ROLE_DRAFT_MIN_PLAYERS + 1 }, (_, i) => i + ROOM_ROLE_DRAFT_MIN_PLAYERS).map((n) => (
                      <option key={n} value={n}>{n} players</option>
                    ))}
                  </select>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    {Array.from({ length: playerCount - 1 }, (_, k) => k + 1).map((i) => (
                      <div key={i}>
                        <label className="block text-xs font-bold text-fog" htmlFor={`player-${i}-name`}>Player {i + 1} name</label>
                        <input id={`player-${i}-name`} value={names[i] ?? ""} onChange={(e) => setNames((prev) => { const n = [...prev]; n[i] = e.target.value; return n; })} placeholder={`Player ${i + 1}`} className={`${G.input} mt-1`} />
                      </div>
                    ))}
                  </div>
                  <p className="mt-3 text-xs text-fog">Pass-and-play: players share this device and take turns. 2–8 players. Open the same room in a second tab to play two-client live — both tabs stay in sync.</p>
                    </>
                  )}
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
                        <span className="mt-1 block text-xs text-fog">{o.text}</span>
                      </button>
                    ))}
                  </div>
                  <h2 className={`${G.label} mt-6`}>Goal</h2>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    {([{ id: "high-score", title: "High score", text: "Highest team score wins" }, { id: "beat-boss", title: "Beat the Boss", text: "Out-score the biggest villain" }] as const).map((o) => (
                      <button key={o.id} type="button" onClick={() => setGoal(o.id)} aria-pressed={goal === o.id} className={`rounded-xl border-2 p-4 text-left transition hover:-translate-y-0.5 active:scale-[0.98] ${goal === o.id ? G.optionSelected : G.optionIdle}`}>
                        <span className="block text-sm font-black text-white">{o.title}</span>
                        <span className="mt-1 block text-xs text-fog">{o.text}</span>
                      </button>
                    ))}
                  </div>
                  <div className="mt-6 grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-bold text-fog" htmlFor="role-count">Roles to draft (Rounds)</label>
                      <select id="role-count" aria-label="Roles to draft" value={roleCount} onChange={(e) => setRoleCount(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-[#A855F7]/40 bg-[#1A1A35] px-3 py-2.5 text-sm font-bold text-white outline-none focus:border-[#A855F7]">
                        {[3, 4, 5, 6, 7, 8].map((n) => <option key={n} value={n}>{n} roles</option>)}
                      </select>
                    </div>
                    <div>
                      <span className="block text-xs font-bold text-fog">Speed</span>
                      <div className="mt-1 grid grid-cols-4 gap-1.5">
                        {SPEED_OPTIONS.map((s) => (
                          <button key={s.id} type="button" onClick={() => setSpeed(s.id)} aria-pressed={speed === s.id} title={`${s.label} — ${s.seconds}s per turn`} className={`rounded-lg border px-1 py-2 text-xs font-black transition hover:-translate-y-0.5 active:scale-[0.98] ${speed === s.id ? "border-[#A855F7] bg-[#A855F7]/20 text-white" : "border-white/15 bg-white/5 text-fog hover:text-white"}`}>{s.label}<span className="block text-caption font-bold opacity-70">{s.seconds}s</span></button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <p className="mt-3 text-xs text-fog">Roles: {rolesForRoomAnime(anime, roleCount).map((r) => r.name).join(" · ")}. Role 1 counts ×3, role 2 counts ×2, the rest ×1. Turn timer: {turnSecondsFor(speed)}s — expiry auto-assigns to the first empty role.</p>
                </section>

                {error && (
                  <div className={`${G.stateBox} rd-fade-up !border-[#EF4444]/50`} role="alert">
                    <p className={G.stateTitle}>Couldn&apos;t open that room</p>
                    <p className={G.stateText}>{error}</p>
                    <button type="button" onClick={() => setError("")} className={`${G.btnGhost} mt-4`}>Dismiss</button>
                  </div>
                )}
                <button type="button" onClick={createRoom} disabled={sbBusy} className={`${G.btnPrimary} rd-fade-up w-full !px-6 !py-4 !text-lg`}>Create Room</button>
              </div>

              <div>
                <section className={`${G.panel} rd-fade-up p-5`}>
                  <h2 className={G.label}>Join a room</h2>
                  <p className="mt-2 text-xs leading-relaxed text-fog">{mode === "supabase" ? "Have a 6-character code from a friend? Enter it — or scan their QR — to join their live lobby from your own device." : "Have a 6-character code from a friend on this device? Enter it to rejoin their lobby."}</p>
                  <label className="mt-4 block text-xs font-bold text-fog" htmlFor="join-code">Room code</label>
                  <input id="join-code" value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase())} placeholder="ABCDEF" maxLength={6} className={`${G.input} mt-1 text-center !text-lg font-black uppercase tracking-[0.3em]`} />
                  <button type="button" onClick={() => joinRoom()} disabled={sbBusy} className={`${G.btnGhost} mt-3 w-full`}>Join by Code</button>
                  {mode === "supabase" && (
                    <button type="button" onClick={() => setShowScanner(true)} className={`${G.btnPrimary} mt-3 w-full`}>
                      Scan QR to Join
                    </button>
                  )}
                </section>
                <section className={`${G.panel} rd-fade-up mt-5 p-5`}>
                  <h2 className={G.label}>How it plays</h2>
                  <ol className="mt-3 list-decimal space-y-2 pl-5 text-xs leading-relaxed text-fog">
                    <li>Each round, every player gets one blind card — identity and stats hidden.</li>
                    <li>On your turn, assign your card to an empty role. A filled role is locked.</li>
                    <li>No character repeats across the whole game.</li>
                    <li>Snake turn order: round 1 runs P1→Pn, round 2 runs Pn→P1.</li>
                    <li>Highest team score wins. Ties: best single role, then earliest finish.</li>
                  </ol>
                </section>
              </div>
            </div>
            {showScanner && (
              <QrScanner
                onScan={(text) => {
                  const target = scanTarget(text);
                  if (!target) { setError("That QR code is not a SPYDEX room invite — it should link to a 6-character room code."); return; }
                  setShowScanner(false);
                  if (target.kind === "url") { window.location.assign(target.url); return; }
                  setJoinCode(target.code);
                  joinRoom(target.code);
                }}
                onClose={() => setShowScanner(false)}
                onError={(msg) => setError(msg)}
              />
            )}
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
                {copiedLink ? <><Check size={14} className="text-leaf" /> Copied!</> : <><Link2 size={14} /> Copy Link</>}
              </button>
            </div>

            <div className="mt-6 grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)] xl:grid-cols-[320px_minmax(0,1fr)_290px]">
              <div className="space-y-5">
                <section className={`${G.panel} rd-fade-up p-5`}>
                  <h2 className={`${G.label} flex items-center gap-2`}><Users size={16} className="text-accent" /> Room Code</h2>
                  <div className="mt-3 flex items-center justify-center gap-3">
                    <span className="font-mono text-4xl font-black tracking-[0.25em] text-white" data-testid="room-code">{game.code}</span>
                    <button type="button" onClick={() => void copyText(game.code, "code")} aria-label="Copy room code" className="rounded-lg border border-white/15 p-2 text-fog transition hover:-translate-y-0.5 hover:text-white active:scale-95">{copied ? <Check size={18} className="text-leaf" /> : <Copy size={18} />}</button>
                  </div>
                  <button type="button" onClick={() => setShowInvite(true)} className={`${G.btnPrimary} mt-4 w-full`}>
                    <Share2 size={16} /> Invite Friends
                  </button>
                </section>

                <section className={`${G.panel} rd-fade-up p-5`}>
                  <h2 className={G.label}>Game Settings</h2>
                  <ul className="mt-3 space-y-2.5 text-sm">
                    <li className="flex items-center gap-2.5 text-slate"><Swords size={16} className="text-accent" /> Game: <span className="font-black text-white">Role Draft</span></li>
                    <li className="flex items-center gap-2.5 text-slate"><Star size={16} className="text-amber" /> Anime: <span className="font-black text-white">{game.config.anime === "all" ? "All Anime" : game.config.anime === "naruto" ? "Naruto" : game.config.anime === "one-piece" ? "One Piece" : "Jujutsu Kaisen"}</span></li>
                    <li className="flex items-center gap-2.5 text-slate"><Zap size={16} className="text-secondary" /> Mode: <span className="font-black text-white">{game.config.style === "fair" ? "Fair" : "Chaos"}</span></li>
                    <li className="flex items-center gap-2.5 text-slate"><Trophy size={16} className="text-leaf" /> Goal: <span className="font-black text-white">{game.config.goal === "beat-boss" ? "Beat the Boss" : "High score"}</span></li>
                    <li className="flex items-center gap-2.5 text-slate"><Clock size={16} className="text-pink-deep" /> Rounds: <span className="font-black text-white">{game.config.roleCount}</span></li>
                    <li className="flex items-center gap-2.5 text-slate"><Zap size={16} className="text-amber" /> Speed: <span className="font-black text-white">{game.config.speed === "fast" ? "Fast" : game.config.speed === "normal" ? "Normal" : game.config.speed === "relaxed" ? "Relaxed" : "Chill"} ({turnSecondsFor(game.config.speed)}s)</span></li>
                    {boss && <li className="flex items-center gap-2.5 text-slate"><Crown size={16} className="text-amber" /> Boss: <span className="font-black text-white">{boss.name} ({ratingOf(boss).toFixed(1)}) — sits out</span></li>}
                  </ul>
                </section>
              </div>

              <div className="rd-fade-up">
                <LobbyPlayers
                  players={game.players.map((p): LobbyPlayer => ({
                    id: p.id,
                    name: p.name,
                    avatarColor: p.avatarColor,
                    avatarUrl: mode === "supabase" && user?.id === p.id ? user.avatarUrl ?? undefined : undefined,
                    isHost: p.isHost,
                    isYou: user?.id === p.id,
                    // Local mode is pass-and-play on this device, so every
                    // player is online. Live rooms have no presence
                    // channel yet — never guess, so no pill is shown.
                    isOnline: mode === "local" ? true : undefined,
                  }))}
                  maxPlayers={ROOM_ROLE_DRAFT_MAX_PLAYERS}
                />
                <p className="mt-4 text-xs text-fog">{mode === "supabase" ? "Share the room code or QR — friends join from their own device. The host starts when everyone is in." : "Pass-and-play: all players are on this device and ready. Open the invite link in a second tab to watch the lobby live — both tabs stay in sync."}</p>
              </div>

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
              <button
                type="button"
                onClick={startGame}
                disabled={sbBusy || (mode === "supabase" && !game.players.some((p) => p.isHost && p.id === user?.id))}
                title={mode === "supabase" && !game.players.some((p) => p.isHost && p.id === user?.id) ? "Waiting for the host to start the draft…" : undefined}
                className={`${G.btnPrimary} flex-1 !px-6 !py-3.5 !text-base`}
              >
                {game.status === "playing" ? "Resume Game" : "Start Game"} <Play size={18} />
              </button>
            </div>
            {mode === "supabase" && !game.players.some((p) => p.isHost && p.id === user?.id) && (
              <p className="mt-3 text-center text-sm font-bold text-fog">Waiting for the host to start the draft…</p>
            )}
            <InviteFriendsModal open={showInvite} onClose={() => setShowInvite(false)} inviteUrl={inviteLink} roomCode={game.code} />
          </>
        )}

        {!showLoading && phase === "playing" && game && game.status === "playing" && (
          <>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <button type="button" onClick={() => setPhase("lobby")} className="inline-flex items-center gap-1 text-sm font-bold text-accent transition hover:text-white"><ChevronLeft size={18} /> Role Draft</button>
              <div className="flex items-center gap-4">
                <span className="text-sm font-black text-white">Round {game.round} / {game.config.roleCount}</span>
                <span className={secondsLeft !== null && secondsLeft <= 10 ? G.timerUrgent : G.timer}><Clock size={15} className="text-accent" /> {secondsLeft !== null ? formatTimer(secondsLeft) : formatTimer(turnSecondsFor(game.config.speed))}</span>
              </div>
            </div>

            {activePlayer && mode === "local" && (
              <p className={`${G.panel} rd-fade-up mt-4 px-4 py-3 text-center text-sm font-bold text-white`}>
                {activePlayer.name}&apos;s turn — pass the device to {activePlayer.name}. <span className="text-fog">Their card is hidden until they draft it.</span>
              </p>
            )}
            {activePlayer && mode === "supabase" && activeId === user?.id && (
              <p className={`${G.panel} rd-fade-up mt-4 px-4 py-3 text-center text-sm font-bold text-white`}>
                Your turn — assign your card to an empty role. <span className="text-fog">Your card is hidden until you draft it.</span>
              </p>
            )}
            {activePlayer && mode === "supabase" && activeId !== user?.id && (
              <p className={`${G.panel} rd-fade-up mt-4 px-4 py-3 text-center text-sm font-bold text-white`}>
                Waiting for {activePlayer.name} to pick… <span className="text-fog">Their card is hidden until they draft it.</span>
              </p>
            )}
            {note && <p className="mt-3 rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-4 py-3 text-center text-sm font-bold text-gold-light" role="status">{note}</p>}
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
                  <span key={p.id} className={`rd-fade-up rounded-full border px-3 py-1.5 text-xs font-bold transition ${p.id === activeId ? "border-[#A855F7] bg-[#A855F7]/20 text-white shadow-[0_0_16px_rgba(168,85,247,0.4)]" : "border-white/15 bg-white/5 text-fog"}`}>
                    {p.name} · {sc.picks.length}/{game.config.roleCount} · {sc.teamScore.toFixed(1)}
                  </span>
                );
              })}
            </div>

            <div className="mt-5 grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)_280px]">
              {/* Left: role list */}
              <section className={`${G.panel} rd-fade-up p-4`}>
                <h2 className="text-sm font-black text-white">{mode === "supabase" && activeId !== user?.id ? `Waiting for ${activePlayer?.name ?? "the next player"} to pick…` : "Select a role for this character:"}</h2>
                <ul className="mt-3 space-y-2">
                  {roles.map((role, i) => {
                    const Icon = ROLE_ICONS[role.icon] ?? Star;
                    const filled = viewPicks.find((p) => p.roleIndex === i);
                    const filledChar = filled ? getCharacter(filled.characterId) : null;
                    // Supabase mode: only the active player may pick, and
                    // only on their own client — the server enforces
                    // not-your-turn, but the buttons stay disabled here so
                    // nobody taps a pick that cannot go through.
                    const pickDisabled = Boolean(filled) || (mode === "supabase" && activeId !== user?.id);
                    return (
                      <li key={role.name}>
                        <button
                          type="button"
                          onClick={() => pickRole(i)}
                          disabled={pickDisabled}
                          aria-label={`Assign to ${role.name}`}
                          className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition hover:-translate-y-0.5 active:scale-[0.98] ${filled ? "cursor-not-allowed border-white/10 bg-white/5 opacity-70" : "border-[#A855F7]/40 bg-[#1A1A35] hover:border-[#A855F7] hover:shadow-[0_0_16px_rgba(168,85,247,0.35)]"}`}
                        >
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ background: `${role.color}26`, color: role.color }}><Icon size={16} /></span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-bold text-white">{role.name}</span>
                            <span className="block text-xs text-fog">
                              {filled && filledChar ? `${filledChar.name} · ${roleScoreFor(filledChar, role).toFixed(1)} ×${i === 0 ? 3 : i === 1 ? 2 : 1}` : i === 0 ? "Counts ×3" : i === 1 ? "Counts ×2" : "Counts ×1"}
                            </span>
                          </span>
                          {filled && <Check size={16} className="shrink-0 text-leaf" />}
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
                    {activeOffer?.isFill && <span className="mt-1 block rounded-full bg-[#F59E0B]/20 px-2 py-0.5 text-caption font-bold text-amber-light">Multiverse fill — outside the picked anime</span>}
                  </div>
                </div>
                <p className="relative z-10 mt-4 text-sm font-bold text-fog">Character is hidden until you draft!</p>
                {boss && <p className="relative z-10 mt-2 rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-3 py-2 text-xs font-bold text-gold-light">Boss {boss.name} sits out — out-score {bossBenchmarkFor(game)?.toFixed(1)} to beat them.</p>}
              </section>

              {/* Right: Your Team */}
              <section className={`${G.panel} rd-fade-up p-4`}>
                <h2 className="text-sm font-black text-white">Your Team{viewPlayer ? ` — ${viewPlayer.name}` : ""}</h2>
                <ul className="mt-3 space-y-2">
                  {roles.map((role, i) => {
                    const filled = viewPicks.find((p) => p.roleIndex === i);
                    const filledChar = filled ? getCharacter(filled.characterId) : null;
                    return (
                      <li key={role.name} className={filledChar ? "rd-pop flex items-center gap-3 rounded-xl border border-[#A855F7]/40 bg-[#1A1A35] px-3 py-2.5" : "flex items-center gap-3 rounded-xl border border-white/10 bg-[#1A1A35] px-3 py-2.5"}>
                        {filledChar ? (
                          <>
                            <span className="relative h-9 w-9 shrink-0 overflow-hidden rounded-lg">
                              {filledChar.image ? <Image src={filledChar.image} alt={filledChar.name} fill className="object-cover object-top" sizes="72px" /> : <span className="absolute inset-0 flex items-center justify-center text-caption font-black text-white" style={{ background: universeColor(filledChar.universe) }}>{filledChar.name.slice(0, 2).toUpperCase()}</span>}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-xs font-bold text-white">{filledChar.name}</span>
                              <span className="block truncate text-xs text-fog">{role.name} · {universeName(filledChar.universe)}</span>
                            </span>
                            <span className="font-mono text-sm font-black text-accent">{roleScoreFor(filledChar, role).toFixed(1)}</span>
                          </>
                        ) : (
                          <>
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-dashed border-white/20 text-lg font-black text-fog">+</span>
                            <span className="min-w-0 flex-1 truncate text-xs font-bold text-fog">{role.name}</span>
                            <span className="text-xs font-bold text-fog">×{i === 0 ? 3 : i === 1 ? 2 : 1}</span>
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
              <span className="inline-flex items-center gap-2 rounded-full bg-[#F59E0B]/15 px-4 py-1.5 text-sm font-black text-gold-light"><Trophy size={16} /> {ranking[0] ? `Winner: ${ranking[0].player.name}` : "DRAFT COMPLETE"}</span>
              <h1 className={`${G.headline} mt-4 text-3xl md:text-4xl`}>Draft Complete</h1>
              <p className={`${G.subhead} mt-2`}>Role 1 ×3 · Role 2 ×2 · the rest ×1 · Ties: best single role, then earliest finish.</p>
              {benchmark !== null && boss && (
                <p className="mx-auto mt-4 max-w-lg rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-4 py-3 text-sm font-bold text-gold-light">
                  Boss benchmark: {benchmark.toFixed(1)} ({boss.name} drafted into every role). Win iff your team score ≥ {benchmark.toFixed(1)}.
                </p>
              )}
              {user && !user.isGuest && awardedXp !== null && awardedXp > 0 && (
                <p className="mt-4 text-sm font-black text-leaf">+{awardedXp} XP earned — saved to your account.</p>
              )}
              {user && !user.isGuest && awardedXp === 0 && (
                <p className="mt-4 text-sm font-bold text-fog">XP for this draft was already recorded — one award per draft.</p>
              )}
              {user?.isGuest && <p className="mt-4 text-sm font-bold text-fog">Guests play for fun only, no saved XP. Log in to earn XP.</p>}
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
                          {entry.isWinner && <span className="inline-flex items-center gap-1 rounded-full bg-[#F59E0B]/20 px-2 py-0.5 text-caption font-black uppercase text-gold-light"><Crown size={11} /> Winner</span>}
                        </div>
                        <p className="text-xs text-fog">Total Power: <span className="font-mono font-black text-white">{entry.teamScore.toFixed(1)}</span>{entry.bossWon !== null && <> · Boss: <span className={entry.bossWon ? "font-black text-leaf" : "font-black text-red-300"}>{entry.bossWon ? "Win" : "Defeat"}</span></>}</p>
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
                            {c.image ? <Image src={c.image} alt={c.name} fill className="object-cover object-top" sizes="80px" /> : <span className="absolute inset-0 flex items-center justify-center text-caption font-black text-white" style={{ background: universeColor(c.universe) }}>{c.name.slice(0, 2).toUpperCase()}</span>}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-bold text-white">{c.name}</span>
                            <span className="block truncate text-xs text-fog">{pick.roleName} · {c.form} · {universeName(c.universe)}{pick.autoAssigned ? " · auto-assigned" : ""}</span>
                          </span>
                          <span className="shrink-0 text-xs font-black text-accent">{pick.roleScore.toFixed(1)} ×{pick.multiplier} = {pick.contribution.toFixed(1)}</span>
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
            <p className="mt-4 text-center text-xs text-fog">Fictional simulation for fun; ratings are game-balancing estimates. XP: +25 per completed draft, +50 extra for beating the Boss.</p>
          </>
        )}
      </div>
    </div>
  );
}

export default function RoleDraftRoomPage() {
  return (
    <Suspense fallback={<div className={G.screen}><p className="py-20 text-center text-fog">Loading Role Draft…</p></div>}>
      <RoleDraftRoomInner />
    </Suspense>
  );
}
