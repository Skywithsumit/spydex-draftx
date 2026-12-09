"use client";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle, ArrowLeft, Check, Clock, Coins, Copy, Crown, Gavel, Home, Link2,
  LogOut, Play, RotateCcw, Share2, Sparkles, Swords, Trophy, UserPlus, Users,
  WifiOff, Zap,
} from "lucide-react";
import { CHARACTERS, getCharacter, ratingOf, UNIVERSES, universeName } from "@/lib/data";
import { THEMES, themeMembers } from "@/lib/role-draft";
import { G, GC, formatTimer } from "@/lib/game-ui-tokens";
import {
  MYSTERY_CLUE_MODES, MYSTERY_MAX_PLAYERS, MYSTERY_MIN_SLOT, MYSTERY_SPEEDS,
  MYSTERY_TEAM_SIZE, MYSTERY_THEME_BONUS, addMysteryPlayer, auctionSecondsLeft,
  battleMysteryTeams, buildMysteryPool, closeMysteryLot,
  clueFor, createMysteryGame, currentLot, dbMysteryLotToState,
  lotSecondsForSpeed, mysteryAuctionTeams, mysteryMinBid, mysteryResults,
  placeMysteryBid, poolSizeForPlayers, publicStateView,
  serverClockOffsetMs, slotsLeftFor, startMysteryAuction, submitThemeGuess,
  themeSourceLabel, themeSourceMembers, validateMysteryBid,
  type MysteryAuctionState, type MysteryBidError, type MysteryClueMode,
  type MysteryPlayer, type MysterySpeed, type MysteryThemeGuess,
  type MysteryThemeSource, type PublicMysteryLot, type ThemeGuessError,
} from "@/lib/mystery-auction";
import { AVATAR_COLORS, createGuestSession, initials, uid } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { fetchServerNowMs, getSupabase } from "@/lib/supabase";
import LobbyPlayers, { type LobbyPlayer } from "@/components/qr/LobbyPlayers";
import InviteFriendsModal from "@/components/qr/InviteFriendsModal";
import QrScanner from "@/components/qr/QrScanner";
import { scanTarget } from "@/lib/qr-invite";
import type { SimResult } from "@/lib/simulator";

function nowTs(): number { return Date.now(); }

const gameKey = (code: string) => `sdx_game_mystery_${code}`;
const seatKey = (code: string) => `sdx_ma_seat_${code}`;
const GEN_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function genCode(): string {
  let c = "";
  for (let i = 0; i < 6; i++) c += GEN_CHARS[Math.floor(Math.random() * GEN_CHARS.length)];
  return c;
}

function bidErrorText(err: MysteryBidError | string | null | undefined): string {
  switch (err) {
    case "auction-done": return "The auction is over.";
    case "not-a-player": return "You are not in this game.";
    case "lot-closed": return "This lot already closed.";
    case "team-full": return "Your team is full (4 characters).";
    case "already-highest": return "You already hold the high bid.";
    case "too-low": return "Your bid must beat the current high by at least $1.";
    case "insufficient-balance": return "That bid is more than your remaining budget.";
    case "would-strand": return "That bid would leave you unable to afford $5 for each remaining slot.";
    case "invalid-lot": return "There is no open lot right now.";
    default: return typeof err === "string" && err ? err : "Bid rejected.";
  }
}
function guessErrorText(err: ThemeGuessError | string | null | undefined): string {
  switch (err) {
    case "auction-done": return "The auction is over — the theme has been revealed.";
    case "not-a-player": return "You are not in this game.";
    case "already-guessed": return "You already used your one theme guess.";
    case "empty-guess": return "Type a theme guess first.";
    default: return typeof err === "string" && err ? err : "Guess rejected.";
  }
}

// Room RPC error codes (0025) mapped to plain language. The RPCs return
// {ok:false, error:"code"} inside data — NOT a PostgREST error — so callers
// must check data?.ok. Ignoring it used to swallow real failures and the
// page then blamed the read ("No live room found") for a create/join that
// had actually failed.
function roomRpcErrorText(err: string | null | undefined): string {
  switch (err) {
    case "code-taken": return "That room code is already in use — try creating again.";
    case "room-not-found": return "No live room with that code. Check the code and try again.";
    case "room-full": return "That room is full (8 players).";
    case "already-in-room": return "You are already in that room.";
    case "already-started": return "That game already started.";
    case "game-started": return "That game already started.";
    case "not-host": return "Only the host can do that.";
    case "not-a-member": return "You are not a member of that room.";
    case "need-two-players": return "Add at least one more player to start.";
    case "invalid-name": return "Enter a name to join.";
    case "invalid-room-code": return "Enter the 6-character room code.";
    case "invalid-theme": return "That theme is not available — pick another.";
    case "invalid-theme-members": return "That theme has no characters to draft.";
    case "invalid-character": return "One of the theme characters is missing — pick another theme.";
    case "invalid-clue-mode": return "Pick a clue mode first.";
    case "invalid-speed": return "Pick a game speed first.";
    case "invalid-pool": return "The character pool could not be built — try again.";
    case "invalid-clues": return "The clues could not be built — try again.";
    default: return typeof err === "string" && err ? err : "The live room request was rejected.";
  }
}

/** Fade/slide reveal for cards and screens (premium motion, cheap). */
function Reveal({ children, delay = 0, className = "" }: { children: React.ReactNode; delay?: number; className?: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay, ease: "easeOut" }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

function Avatar({ name, color, size = 40 }: { name: string; color: string; size?: number }) {
  return (
    <div
      className="flex shrink-0 items-center justify-center rounded-full font-bold text-white"
      style={{ width: size, height: size, background: color, fontSize: Math.round(size * 0.36) }}
      aria-hidden
    >
      {initials(name)}
    </div>
  );
}

function CharThumb({ id, size = 56 }: { id: string; size?: number }) {
  const c = getCharacter(id);
  if (!c) return null;
  if (c.image) {
    return (
      <Image
        src={c.image}
        alt={c.name}
        width={size}
        height={size}
        loading="lazy"
        className="shrink-0 rounded-xl border border-[#A855F7]/40 object-cover"
        style={{ width: size, height: size }}
      />
    );
  }
  return <Avatar name={c.name} color={GC.primary1} size={size} />;
}

/** Mystery-lot art: SPYDEX's own silhouette treatment — an original
 * hooded "?" silhouette on a fiery orange/gold background
 * (public/images/mystery-silhouette.jpg, generated for this mode).
 * Never a copied character. In Open Mode the real portrait shows instead
 * (that mode names the character by design). */
function MysteryArt({ revealedId }: { revealedId: string | null }) {
  const c = revealedId ? getCharacter(revealedId) : null;
  if (c?.image) {
    return (
      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl border border-[#A855F7]/40">
        <Image src={c.image} alt={c.name} fill sizes="(max-width: 1024px) 100vw, 33vw" className="object-cover" />
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-3 pb-2 pt-8">
          <p className={`${G.headline} text-lg`}>{c.name}</p>
          <p className="text-xs text-white/70">{c.form} · {universeName(c.universe)}</p>
        </div>
      </div>
    );
  }
  return (
    <div className="relative aspect-[4/3] overflow-hidden rounded-2xl border border-orange-500/40">
      <Image
        src="/images/mystery-silhouette.jpg"
        alt="Mystery character — hidden behind a question mark until the reveal"
        fill
        sizes="(max-width: 1024px) 100vw, 33vw"
        className="object-cover"
        priority
      />
      <span className="absolute bottom-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-black/55 px-3 py-1 text-xs font-bold uppercase tracking-[0.2em] text-amber-200">
        ??? · Mystery lot
      </span>
    </div>
  );
}

/** Players panel (lobby + game): avatar + name, gold Host badge, green
 * ready checks in the lobby, live budget + win dots during play. */
function MysteryPlayersPanel({ game, lot, mySeatId }: {
  game: MysteryAuctionState;
  lot: PublicMysteryLot | null;
  mySeatId: string | null;
}) {
  return (
    <div className={`${G.panel} p-4 sm:p-5`}>
      <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-white">
        <Users size={16} style={{ color: GC.primary2 }} />
        Players ({game.players.length}/{MYSTERY_MAX_PLAYERS})
      </h3>
      <div className="mt-3 space-y-2">
        {game.players.map((p) => {
          const wins = game.wins[p.id]?.length ?? 0;
          const bal = game.balances[p.id] ?? 0;
          const isHigh = lot?.highBid?.playerId === p.id;
          return (
            <motion.div
              key={p.id}
              layout
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.25 }}
              className={`flex items-center gap-3 rounded-xl border px-3 py-2 ${p.id === mySeatId ? "border-[#A855F7]/60 bg-[#7C3AED]/15" : "border-[#2A2A4A] bg-[#0B0B1E]"}`}
            >
              <Avatar name={p.name} color={p.avatarColor} size={36} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold">
                  {p.name}
                  {p.id === mySeatId && <span className="ml-2 rounded-full bg-[#7C3AED] px-2 py-0.5 text-caption font-black uppercase">You</span>}
                  {isHigh && <span className="ml-2 rounded-full bg-[#F59E0B] px-2 py-0.5 text-caption font-black uppercase text-black">Winning</span>}
                </p>
                <p className="text-xs" style={{ color: GC.muted }}>
                  {game.status === "lobby" ? (p.id === game.hostId ? "Host · Ready" : "Ready") : `${wins}/${MYSTERY_TEAM_SIZE} won`}
                </p>
              </div>
              {p.id === game.hostId && (
                <span className={G.badgeHost}><Crown size={11} className="mr-1" /> Host</span>
              )}
              {game.status === "lobby" ? (
                <span className={G.check}><Check size={14} strokeWidth={3} /></span>
              ) : (
                <span className={`flex shrink-0 items-center gap-1 text-sm font-bold ${G.money}`}>
                  <Coins size={14} /> ${bal}
                </span>
              )}
              {game.status === "running" && (
                <span className="hidden text-xs tracking-widest text-fog sm:block" aria-label={`${wins} of 4 characters won`}>
                  {"●".repeat(wins)}{"○".repeat(MYSTERY_TEAM_SIZE - wins)}
                </span>
              )}
            </motion.div>
          );
        })}
        {game.status === "lobby" && Array.from({ length: MYSTERY_MAX_PLAYERS - game.players.length }).map((_, i) => (
          <div key={`empty-${i}`} className="flex items-center gap-3 rounded-xl border border-dashed border-[#2A2A4A] bg-[#0B0B1E]/60 px-3 py-2">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#1A1A35] text-lg font-black text-slate-dim">?</div>
            <p className="text-sm text-slate-dim">Waiting for player...</p>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Bid stepper + Place Bid. Owns the amount state; keyed by lot so the
 * stepper resets to the new lot's minimum automatically (no effect). */
function BidControls({ minBid, maxBid, canBid, busy, onBid }: {
  minBid: number; maxBid: number; canBid: boolean; busy: boolean;
  onBid: (amount: number) => void;
}) {
  const [amount, setAmount] = useState(minBid);
  const shown = Math.min(Math.max(amount, minBid), Math.max(minBid, maxBid));
  return (
    <div>
      <div className="mt-4 flex items-center justify-center gap-3">
        <button
          type="button"
          onClick={() => setAmount((v) => Math.max(minBid, v - 1))}
          disabled={!canBid}
          className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#A855F7]/50 bg-[#0B0B1E] text-2xl font-black transition hover:border-[#A855F7] active:scale-95 disabled:opacity-30"
          aria-label="Decrease bid"
        >
          −
        </button>
        <span className="min-w-[5rem] text-center text-3xl font-black">${shown}</span>
        <button
          type="button"
          onClick={() => setAmount((v) => Math.min(Math.max(minBid, maxBid), v + 1))}
          disabled={!canBid}
          className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#A855F7]/50 bg-[#0B0B1E] text-2xl font-black transition hover:border-[#A855F7] active:scale-95 disabled:opacity-30"
          aria-label="Increase bid"
        >
          +
        </button>
      </div>
      <button type="button" onClick={() => onBid(shown)} disabled={!canBid || busy} className={`${G.btnPrimary} mt-4 w-full py-3.5 text-base`}>
        <Gavel size={18} /> Place Bid
      </button>
    </div>
  );
}

function Panel({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`${G.panel} ${className}`}>{children}</div>;
}

function MysteryAuctionInner() {
  const sp = useSearchParams();
  const { user, loading, mode } = useAuth();
  const [game, setGame] = useState<MysteryAuctionState | null>(null);
  const [mySeatId, setMySeatId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  // Setup form
  const [hostName, setHostName] = useState("");
  const [clueMode, setClueMode] = useState<MysteryClueMode>("mixed");
  const [themeKind, setThemeKind] = useState<"theme" | "universe">("theme");
  const [themeId, setThemeId] = useState("villains");
  const [speed, setSpeed] = useState<MysterySpeed>("normal");
  const [joinCode, setJoinCode] = useState("");
  const [joinName, setJoinName] = useState("");
  const [formMsg, setFormMsg] = useState("");
  const [copied, setCopied] = useState("");
  // Play
  const [bidMsg, setBidMsg] = useState("");
  const [guessInput, setGuessInput] = useState("");
  const [guessMsg, setGuessMsg] = useState("");
  const [battle, setBattle] = useState<SimResult | null>(null);
  const [battleNote, setBattleNote] = useState("");
  const [sbBusy, setSbBusy] = useState(false);
  const [sbError, setSbError] = useState("");
  const [loadingRoom, setLoadingRoom] = useState(false);
  const [seatName, setSeatName] = useState("");
  // QR invite / scan-to-join (shared components in src/components/qr/).
  const [showInvite, setShowInvite] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const gameRef = useRef(game);
  const userRef = useRef<string>("");

  const setupTheme: MysteryThemeSource = useMemo(
    () => (themeKind === "theme" ? { kind: "theme", themeId } : { kind: "universe", universeId: themeId }),
    [themeKind, themeId],
  );
  const setupMembers = useMemo(() => themeSourceMembers(setupTheme).length, [setupTheme]);

  // Keep the ref current without writing it during render.
  useEffect(() => { gameRef.current = game; });

  // Prefill the host name from the signed-in user / guest session.
  useEffect(() => {
    if (!user || userRef.current === user.id) return;
    userRef.current = user.id;
    let cancelled = false;
    (async () => {
      if (cancelled) return;
      setHostName((prev) => prev || user.username);
      setJoinName((prev) => prev || user.username);
    })();
    return () => { cancelled = true; };
  }, [user]);

  // ---------- Supabase fetch (public rows only — never the secrets) ----------
  // Returns true when the room loaded (the caller — e.g. an invite link
  // for a non-member — joins first and retries when it returns false).
  const fetchSbGame = useCallback(async (code: string): Promise<boolean> => {
    const sb = getSupabase();
    if (!sb) {
      setSbError("Live connection is not configured in this build — switch to local mode to play here.");
      return false;
    }
    setLoadingRoom(true);
    setSbError("");
    try {
      const { data: room, error: roomErr } = await sb.from("mystery_auction_rooms").select("*").eq("code", code).maybeSingle();
      if (roomErr) {
        // Surface the real read error (e.g. an RLS policy error) instead of
        // blaming the code — a denied/errored read is not "room not found".
        setSbError(`The live room could not be loaded (${roomErr.message}).`);
        return false;
      }
      if (!room) {
        setSbError(`No live Mystery Auction room ${code} found. Check the code and try again.`);
        return false;
      }
      const { data: players, error: playersErr } = await sb.from("mystery_auction_players").select("*").eq("room_code", code).order("joined_at");
      const { data: lots, error: lotsErr } = await sb.from("mystery_auction_lots").select("*").eq("room_code", code).order("lot_index");
      const { data: myGuess, error: guessErr } = await sb.from("mystery_auction_theme_guesses").select("*").eq("room_code", code).maybeSingle();
      const readErr = playersErr ?? lotsErr ?? guessErr;
      if (readErr) {
        setSbError(`The live room could not be loaded (${readErr.message}).`);
        return false;
      }
      const lotRows = lots ?? [];
      const openIdx = lotRows.findIndex((l) => l.status === "open");
      const lastWinAt: Record<string, number> = {};
      for (const [k, v] of Object.entries<string>((room.last_win_at ?? {}) as Record<string, string>)) {
        lastWinAt[k] = new Date(v).getTime();
      }
      const guesses: Record<string, MysteryThemeGuess> = {};
      if (myGuess) {
        guesses[myGuess.player_id] = { guess: myGuess.guess, correct: myGuess.correct, at: new Date(myGuess.created_at).getTime() };
      }
      setGame({
        code: room.code,
        hostId: room.host_id,
        players: (players ?? []).map((p) => ({ id: p.player_id, name: p.player_name, avatarColor: p.avatar_color })),
        clueMode: room.clue_mode,
        // The theme id is secret until the reveal; the kind alone is public.
        theme: { kind: room.theme_kind, themeId: room.revealed_theme_id ?? "" },
        speed: room.speed,
        seed: room.seed,
        status: room.status,
        lots: lotRows.map(dbMysteryLotToState),
        lotIndex: openIdx === -1 ? lotRows.length : openIdx,
        balances: (room.balances ?? {}) as Record<string, number>,
        wins: (room.wins ?? {}) as Record<string, string[]>,
        lastWinAt,
        guesses,
        themeBonus: (room.theme_bonus ?? {}) as Record<string, number>,
        createdAt: new Date(room.created_at).getTime(),
        startedAt: null,
      });
      setFormMsg("");
      return true;
    } catch {
      setSbError("The live room could not be loaded — check your connection and retry.");
      return false;
    } finally {
      setLoadingRoom(false);
    }
  }, []);

  // Join a live room by code (Supabase mode). Called by the Join form,
  // the QR scanner, and the ?code= invite flow — so it lives here, before
  // the ?code= effect that uses it.
  const joinSb = useCallback(async (codeOverride?: string) => {
    const sb = getSupabase();
    if (!sb || !user) { setFormMsg("Sign in to join a live Mystery Auction room."); return; }
    const code = (codeOverride ?? joinCode).trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) { setFormMsg("Enter the 6-character room code."); return; }
    setSbBusy(true);
    const { data, error } = await sb.rpc("join_mystery_auction_room", {
      p_code: code, p_name: joinName.trim() || user.username, p_avatar_color: user.avatarColor ?? "#8B5CF6",
    });
    setSbBusy(false);
    if (error || !data?.ok) { setFormMsg(`Could not join (${roomRpcErrorText((data?.error as string | undefined) ?? error?.message)}).`); return; }
    await fetchSbGame(code);
  }, [joinCode, joinName, user, fetchSbGame]);

  // Load ?code= on mount (invite links). Supabase mode: a friend opening
  // an invite is usually NOT a member yet, and RLS hides the room from
  // non-members — so a failed read is followed by a join attempt, then a
  // re-read. The invite link itself is the join action.
  useEffect(() => {
    const code = (sp.get("code") || "").toUpperCase();
    if (!code || !/^[A-Z0-9]{6}$/.test(code)) return;
    let cancelled = false;
    (async () => {
      if (cancelled) return;
      if (mode === "supabase") {
        const loaded = await fetchSbGame(code);
        if (loaded || cancelled) return;
        if (!user) { setFormMsg("Sign in (or continue as Guest) to join this live room, then open the invite link again."); return; }
        await joinSb(code);
        return;
      }
      try {
        const raw = window.localStorage.getItem(gameKey(code));
        if (!raw) {
          if (!cancelled) setFormMsg(`No local Mystery Auction room ${code} in this browser.`);
          return;
        }
        const g = JSON.parse(raw) as MysteryAuctionState;
        if (cancelled) return;
        setGame(g);
        const seat = window.localStorage.getItem(seatKey(code));
        if (seat && g.players.some((p) => p.id === seat)) setMySeatId(seat);
        else if (g.players[0]) setMySeatId(g.players[0].id);
      } catch {
        if (!cancelled) setFormMsg("That room code could not be read in this browser.");
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, user?.id]);

  // Local mode: persist the game + seat (write only when changed, so two
  // tabs in the same context don't ping-pong storage events at each other).
  useEffect(() => {
    if (mode !== "local" || !game) return;
    try {
      const raw = JSON.stringify(game);
      if (window.localStorage.getItem(gameKey(game.code)) !== raw) {
        window.localStorage.setItem(gameKey(game.code), raw);
      }
    } catch { /* storage full — the game still runs in memory */ }
  }, [game, mode]);
  useEffect(() => {
    if (mode !== "local" || !game || !mySeatId) return;
    try { window.localStorage.setItem(seatKey(game.code), mySeatId); } catch { /* ignore */ }
  }, [game, mode, mySeatId]);

  // Local mode, two-client flow: another tab in the SAME browser context
  // shares localStorage, so a storage event means the other client moved
  // — reload the game (only when it actually changed).
  const gameCode = game?.code ?? null;
  const gameStatus = game?.status ?? null;
  useEffect(() => {
    if (mode !== "local" || !gameCode) return;
    const onStorage = (e: StorageEvent) => {
      if (e.key !== gameKey(gameCode) || !e.newValue) return;
      try {
        const incoming = JSON.parse(e.newValue) as MysteryAuctionState;
        if (JSON.stringify(gameRef.current) !== JSON.stringify(incoming)) setGame(incoming);
      } catch { /* corrupt value — keep the current game */ }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [mode, gameCode]);

  // Supabase mode: my seat is my auth id; measure the clock offset once.
  useEffect(() => {
    if (mode !== "supabase" || !user) return;
    let cancelled = false;
    (async () => {
      if (!cancelled) setMySeatId(user.id);
    })();
    return () => { cancelled = true; };
  }, [mode, user]);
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

  // Ticker (500ms). Local mode: close expired lots from the FRESHEST
  // stored state (not the possibly-stale in-memory copy), so two tabs
  // racing the same close converge on one identical close instead of
  // double-charging the winner.
  useEffect(() => {
    const t = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      if (mode !== "local") return;
      const code = gameRef.current?.code;
      if (!code) return;
      try {
        const raw = window.localStorage.getItem(gameKey(code));
        if (!raw) return;
        const fresh = JSON.parse(raw) as MysteryAuctionState;
        if (fresh.status !== "running") return;
        const lot = currentLot(fresh);
        if (!lot || now < lot.endsAt) return;
        const res = closeMysteryLot(fresh, now);
        if (!("error" in res)) setGame(res.state);
      } catch { /* corrupt save — the in-memory game keeps running */ }
    }, 500);
    return () => window.clearInterval(t);
  }, [mode]);

  // Supabase mode: poll + close expired lots + Realtime refetch.
  useEffect(() => {
    if (mode !== "supabase" || !gameCode || gameStatus !== "running") return;
    const t = window.setInterval(() => {
      void (async () => {
        const g = gameRef.current;
        if (!g) return;
        const lot = currentLot(g);
        const sb = getSupabase();
        if (lot && sb && Date.now() - clockOffsetMs >= lot.endsAt) {
          await sb.rpc("close_mystery_lot", { p_room: g.code });
        }
        await fetchSbGame(g.code);
      })();
    }, 2000);
    return () => window.clearInterval(t);
  }, [mode, gameCode, gameStatus, clockOffsetMs, fetchSbGame]);
  useEffect(() => {
    if (mode !== "supabase" || !gameCode) return;
    const sb = getSupabase();
    if (!sb) return;
    const channel = sb
      .channel(`sdx-mystery-${gameCode}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "mystery_auction_lots", filter: `room_code=eq.${gameCode}` }, () => { void fetchSbGame(gameCode); })
      .on("postgres_changes", { event: "*", schema: "public", table: "mystery_auction_rooms", filter: `code=eq.${gameCode}` }, () => { void fetchSbGame(gameCode); })
      .on("postgres_changes", { event: "*", schema: "public", table: "mystery_auction_players", filter: `room_code=eq.${gameCode}` }, () => { void fetchSbGame(gameCode); })
      .subscribe();
    return () => { void sb.removeChannel(channel); };
  }, [mode, gameCode, fetchSbGame]);

  // ---------- Derived (rendering uses the PUBLIC view only) ----------
  const pub = game ? publicStateView(game) : null;
  const lot: PublicMysteryLot | null = pub && pub.status === "running" ? pub.lots[pub.lotIndex] ?? null : null;
  const secondsLeft = lot ? auctionSecondsLeft(lot.endsAt, nowMs, clockOffsetMs) : 0;
  const isHost = !!game && !!mySeatId && game.hostId === mySeatId;
  const myBalance = game && mySeatId ? game.balances[mySeatId] ?? 0 : 0;
  const mySlots = game && mySeatId ? slotsLeftFor(game, mySeatId) : 0;
  const myWins = game && mySeatId ? game.wins[mySeatId]?.length ?? 0 : 0;
  const minBid = game ? mysteryMinBid(game) : MYSTERY_MIN_SLOT;
  // Budget protection caps the bid: after winning this lot, $5 must remain
  // per empty slot.
  const maxBid = Math.max(0, myBalance - MYSTERY_MIN_SLOT * Math.max(0, mySlots - 1));
  const myGuess = game && mySeatId ? game.guesses[mySeatId] : undefined;
  const canBid = !!game && game.status === "running" && !!mySeatId && mySlots > 0
    && maxBid >= minBid && lot?.highBid?.playerId !== mySeatId;
  const results = game && game.status === "done" ? mysteryResults(game) : null;
  const lotKey = game ? `${game.code}-${game.lotIndex}` : "";

  // ---------- Handlers (passed directly as event handlers) ----------
  // Colour is deterministic per seat (no randomness at render time).
  const myPlayer = (name: string): MysteryPlayer => {
    const u = user;
    return {
      id: u?.id ?? `local-${uid()}`,
      name: name.trim() || u?.username || "Player",
      avatarColor: u?.avatarColor ?? AVATAR_COLORS[(name.trim().length + (game?.players.length ?? 0)) % AVATAR_COLORS.length],
    };
  };

  const handleCreate = () => {
    if (mode === "supabase") { void createSb(); return; }
    const code = genCode();
    const host = myPlayer(hostName);
    const g = createMysteryGame({
      code, host, clueMode, theme: setupTheme, speed,
      seed: `ma-${code}-${uid()}`, now: nowTs(),
    });
    setGame(g);
    setMySeatId(host.id);
    setFormMsg("");
  };

  const createSb = async () => {
    const sb = getSupabase();
    if (!sb || !user) { setFormMsg("Sign in to create a live Mystery Auction room."); return; }
    setSbBusy(true);
    const code = genCode();
    const members = themeSourceMembers(setupTheme).map((c) => c.id);
    const { data, error } = await sb.rpc("create_mystery_auction_room", {
      p_code: code, p_clue_mode: clueMode, p_speed: speed,
      p_theme_kind: setupTheme.kind,
      p_theme_id: setupTheme.kind === "theme" ? setupTheme.themeId : setupTheme.universeId,
      p_theme_members: members,
      p_name: hostName.trim() || user.username,
      p_avatar_color: user.avatarColor ?? "#8B5CF6",
    });
    setSbBusy(false);
    if (error || !data?.ok) { setFormMsg(`Could not create the room (${roomRpcErrorText((data?.error as string | undefined) ?? error?.message)}).`); return; }
    await fetchSbGame(code);
  };

  const handleJoin = (codeOverride?: string) => {
    if (mode === "supabase") { void joinSb(codeOverride); return; }
    const code = (codeOverride ?? joinCode).trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) { setFormMsg("Enter the 6-character room code."); return; }
    try {
      const raw = window.localStorage.getItem(gameKey(code));
      if (!raw) { setFormMsg(`No local Mystery Auction room ${code} in this browser.`); return; }
      const existing = JSON.parse(raw) as MysteryAuctionState;
      const me = myPlayer(joinName);
      if (existing.players.some((p) => p.id === me.id)) {
        setGame(existing);
        setMySeatId(me.id);
        setFormMsg("");
        return;
      }
      const res = addMysteryPlayer(existing, me);
      if ("error" in res) {
        setFormMsg(res.error === "room-full" ? "That room is full (8 players)." : "That game already started.");
        return;
      }
      setGame(res);
      setMySeatId(me.id);
      setFormMsg("");
    } catch {
      setFormMsg("That room code could not be read in this browser.");
    }
  };

  const handleAddSeat = () => {
    if (!game) return;
    const seat: MysteryPlayer = {
      id: `seat-${uid()}`,
      name: seatName.trim() || `Player ${game.players.length + 1}`,
      avatarColor: AVATAR_COLORS[game.players.length % AVATAR_COLORS.length],
    };
    const res = addMysteryPlayer(game, seat);
    if ("error" in res) {
      setFormMsg(res.error === "room-full" ? "The room is full (8 players)." : "The game already started.");
      return;
    }
    setGame(res);
    setMySeatId(seat.id);
    setSeatName("");
    setFormMsg("");
  };

  const handleStart = () => {
    if (!game) return;
    if (mode === "supabase") {
      void (async () => {
        const sb = getSupabase();
        if (!sb) return;
        setSbBusy(true);
        const pool = buildMysteryPool(setupTheme, game.players.length, game.seed);
        const clues = pool.map((id, i) => {
          const c = getCharacter(id)!;
          const cl = clueFor(c, game.clueMode, `${game.seed}-lot-${i}`);
          return { clue_type: cl.type, clue_text: cl.text };
        });
        const { data, error } = await sb.rpc("start_mystery_auction", { p_room: game.code, p_pool: pool, p_clues: clues });
        setSbBusy(false);
        if (error || !data?.ok) { setFormMsg(`Could not start (${roomRpcErrorText((data?.error as string | undefined) ?? error?.message)}).`); return; }
        await fetchSbGame(game.code);
      })();
      return;
    }
    const res = startMysteryAuction(game, Date.now());
    if ("error" in res) {
      setFormMsg(res.error === "need-two-players" ? "Add at least one more player to start." : "This game cannot start.");
      return;
    }
    setGame(res);
    setFormMsg("");
  };

  const placeBid = async (amount: number) => {
    if (!game || !mySeatId) return;
    if (mode === "supabase") {
      const sb = getSupabase();
      if (!sb) return;
      const { data, error } = await sb.rpc("place_mystery_bid", { p_room: game.code, p_amount: amount });
      if (error || !data?.ok) {
        setBidMsg(bidErrorText((data?.error as string | undefined) ?? error?.message));
        return;
      }
      setBidMsg(`Bid $${amount} placed!`);
      await fetchSbGame(game.code);
      return;
    }
    const err = validateMysteryBid(game, mySeatId, amount, Date.now());
    if (err) { setBidMsg(bidErrorText(err)); return; }
    const res = placeMysteryBid(game, mySeatId, amount, Date.now());
    if ("error" in res) { setBidMsg(bidErrorText(res.error)); return; }
    setGame(res);
    setBidMsg(`Bid $${amount} placed!`);
  };

  const submitGuess = async () => {
    if (!game || !mySeatId) return;
    if (mode === "supabase") {
      const sb = getSupabase();
      if (!sb) return;
      const { data, error } = await sb.rpc("guess_mystery_theme", { p_room: game.code, p_guess: guessInput });
      if (error || !data?.ok) {
        setGuessMsg(guessErrorText((data?.error as string | undefined) ?? error?.message));
        return;
      }
      setGuessMsg(data.correct ? "Correct! +$3 added to your budget." : "Not the theme — the secret stays hidden. (One guess per game.)");
      setGuessInput("");
      await fetchSbGame(game.code);
      return;
    }
    const res = submitThemeGuess(game, mySeatId, guessInput, Date.now());
    if ("error" in res) { setGuessMsg(guessErrorText(res.error)); return; }
    setGame(res);
    const g = res.guesses[mySeatId];
    setGuessMsg(g?.correct ? "Correct! +$3 added to your budget." : "Not the theme — the secret stays hidden. (One guess per game.)");
    setGuessInput("");
  };

  const leaveGame = () => {
    setGame(null);
    setMySeatId(null);
    setBattle(null);
    setBattleNote("");
    setBidMsg("");
    setGuessMsg("");
  };

  const runBattle = () => {
    if (!game) return;
    const res = battleMysteryTeams(game);
    if (!res) {
      setBattleNote("Every player needs at least one won character before the teams can battle — so this result stands on its own.");
      return;
    }
    setBattle(res);
    setBattleNote("");
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
    } catch {
      setCopied("Copy failed — select the text manually.");
    }
    window.setTimeout(() => setCopied(""), 2500);
  };

  const inviteUrl = game ? `${typeof window !== "undefined" ? window.location.origin : ""}/games/mystery-auction?code=${game.code}` : "";

  // ---------- Loading / disconnected states ----------
  if (loadingRoom) {
    return (
      <main className={G.screen}>
        <div className="mx-auto flex min-h-screen max-w-xl items-center px-4">
          <div className={`${G.stateBox} w-full`}>
            <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-[#A855F7]/30 border-t-[#A855F7]" />
            <p className={`${G.stateTitle} mt-4`}>Loading the room…</p>
            <p className={G.stateText}>Fetching the lobby from the live game.</p>
          </div>
        </div>
      </main>
    );
  }

  // ---------- Setup screen ----------
  if (!game) {
    return (
      <main className={G.screen}>
        <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
          <Reveal>
            <Link href="/" className="inline-flex items-center gap-1 text-sm font-semibold text-fog transition hover:text-white">
              <ArrowLeft size={16} /> Back home
            </Link>
          </Reveal>
          <Reveal delay={0.05} className="mt-4 text-center">
            <p className="inline-flex items-center gap-2 rounded-full border border-[#A855F7]/40 bg-[#151528] px-3 py-1 text-xs font-bold uppercase tracking-[0.2em] text-accent">
              <Gavel size={14} /> Mystery Auction · 2–8 players
            </p>
            <h1 className={`${G.headline} mt-3 text-4xl sm:text-5xl`}>Mystery Auction</h1>
            <p className="mx-auto mt-2 max-w-xl text-sm" style={{ color: GC.muted }}>
              Bid on characters you cannot see. Every lot hides behind a clue, every lot shares one secret theme —
              guess it right and win +$3. $20 each, 4 characters per team, $5 minimum per slot.
            </p>
            {!loading && !user && (
              <button
                type="button"
                onClick={() => { createGuestSession(); }}
                className="mt-3 text-sm font-bold text-accent underline underline-offset-4 transition hover:text-white"
              >
                Continue as Guest to play
              </button>
            )}
          </Reveal>

          {sbError && (
            <div className={`${G.stateBox} mt-6 border-[#EF4444]/50`}>
              <WifiOff size={24} className="mx-auto text-rose-light" />
              <p className={`${G.stateTitle} mt-2`}>Live connection issue</p>
              <p className={G.stateText}>{sbError}</p>
              <button type="button" onClick={() => setSbError("")} className={`${G.btnGhost} mt-4`}>Dismiss</button>
            </div>
          )}

          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            <Reveal delay={0.1}>
              <Panel className="p-5 sm:p-6">
                <h2 className={`${G.headline} text-xl`}>Create a room</h2>
                <label className={`${G.label} mt-4 block`} htmlFor="ma-host-name">Your name</label>
                <input
                  id="ma-host-name"
                  value={hostName}
                  onChange={(e) => setHostName(e.target.value)}
                  placeholder="Your name"
                  maxLength={40}
                  className={`${G.input} mt-1`}
                />
                <p className={`${G.label} mt-4`}>Clue mode</p>
                <div className="mt-2 grid gap-2">
                  {MYSTERY_CLUE_MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setClueMode(m.id)}
                      className={`rounded-xl border px-3 py-2.5 text-left transition active:scale-[0.99] ${clueMode === m.id ? G.optionSelected : G.optionIdle}`}
                      aria-pressed={clueMode === m.id}
                    >
                      <span className="flex items-center justify-between text-sm font-bold">
                        {m.label}
                        {clueMode === m.id && <Check size={16} style={{ color: GC.green }} />}
                      </span>
                      <span className="mt-0.5 block text-xs" style={{ color: GC.muted }}>{m.blurb}</span>
                    </button>
                  ))}
                </div>
                <p className={`${G.label} mt-4`}>Secret theme — hidden from everyone until the end</p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => { setThemeKind("theme"); setThemeId("villains"); }}
                    className={`flex-1 rounded-xl border px-3 py-2 text-sm font-bold transition active:scale-[0.99] ${themeKind === "theme" ? G.optionSelected : G.optionIdle}`}
                    aria-pressed={themeKind === "theme"}
                  >
                    Themes
                  </button>
                  <button
                    type="button"
                    onClick={() => { setThemeKind("universe"); setThemeId("naruto"); }}
                    className={`flex-1 rounded-xl border px-3 py-2 text-sm font-bold transition active:scale-[0.99] ${themeKind === "universe" ? G.optionSelected : G.optionIdle}`}
                    aria-pressed={themeKind === "universe"}
                  >
                    Single universe
                  </button>
                </div>
                <div className="mt-2 grid max-h-56 grid-cols-2 gap-2 overflow-y-auto pr-1">
                  {themeKind === "theme"
                    ? THEMES.map((t) => {
                        const n = themeMembers(t).length;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setThemeId(t.id)}
                            className={`rounded-xl border px-3 py-2 text-left transition active:scale-[0.99] ${themeId === t.id ? G.optionSelected : G.optionIdle}`}
                            aria-pressed={themeId === t.id}
                          >
                            <span className="block text-sm font-bold">{t.title}</span>
                            <span className="block text-xs" style={{ color: GC.muted }}>{n} characters · up to {Math.min(12, n)} lots (2p)</span>
                          </button>
                        );
                      })
                    : UNIVERSES.map((u) => {
                        const n = CHARACTERS.filter((c) => c.universe === u.id).length;
                        return (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() => setThemeId(u.id)}
                            className={`rounded-xl border px-3 py-2 text-left transition active:scale-[0.99] ${themeId === u.id ? G.optionSelected : G.optionIdle}`}
                            aria-pressed={themeId === u.id}
                          >
                            <span className="block text-sm font-bold">{u.name}</span>
                            <span className="block text-xs" style={{ color: GC.muted }}>{n} characters · up to {Math.min(12, n)} lots (2p)</span>
                          </button>
                        );
                      })}
                </div>
                <p className="mt-2 text-xs" style={{ color: GC.muted }}>
                  Pool: 4 × players + 4 lots, drawn only from the {themeSourceLabel(setupTheme)} pool
                  ({setupMembers} characters). Thin themes cap the pool at their size — never padded with outsiders.
                </p>
                <p className={`${G.label} mt-4`}>Game speed</p>
                <div className="mt-2 grid grid-cols-4 gap-2">
                  {MYSTERY_SPEEDS.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSpeed(s.id)}
                      className={`rounded-xl border px-2 py-2 text-center transition active:scale-[0.99] ${speed === s.id ? G.optionSelected : G.optionIdle}`}
                      aria-pressed={speed === s.id}
                    >
                      <span className="block text-sm font-bold">{s.label.split(" ")[0]}</span>
                      <span className="block text-xs" style={{ color: GC.muted }}>{s.seconds}s / lot</span>
                    </button>
                  ))}
                </div>
                <button type="button" onClick={handleCreate} disabled={sbBusy} className={`${G.btnPrimary} mt-5 w-full`}>
                  <Play size={16} /> Create room
                </button>
                <p className="mt-2 text-center text-xs" style={{ color: GC.muted }}>
                  {mode === "supabase" ? "Live room — friends join with the code." : "Local pass-and-play — friends join on this device."}
                </p>
              </Panel>
            </Reveal>

            <Reveal delay={0.15}>
              <Panel className="p-5 sm:p-6">
                <h2 className={`${G.headline} text-xl`}>Join by code</h2>
                <p className="mt-1 text-sm" style={{ color: GC.muted }}>Got a 6-character room code from a friend? Enter it to join their lobby.</p>
                <label className={`${G.label} mt-4 block`} htmlFor="ma-join-code">Room code</label>
                <input
                  id="ma-join-code"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))}
                  placeholder="ABCDEF"
                  maxLength={6}
                  className={`${G.input} mt-1 font-mono text-lg font-bold uppercase tracking-[0.3em]`}
                />
                <label className={`${G.label} mt-4 block`} htmlFor="ma-join-name">Your name</label>
                <input
                  id="ma-join-name"
                  value={joinName}
                  onChange={(e) => setJoinName(e.target.value)}
                  placeholder="Your name"
                  maxLength={40}
                  className={`${G.input} mt-1`}
                />
                <button type="button" onClick={() => handleJoin()} disabled={sbBusy} className={`${G.btnPrimary} mt-5 w-full`}>
                  <Users size={16} /> Join room
                </button>
                {mode === "supabase" && (
                  <button type="button" onClick={() => setShowScanner(true)} className={`${G.btnGhost} mt-3 w-full`}>
                    Scan QR to Join
                  </button>
                )}
                {showScanner && (
                  <QrScanner
                    onScan={(text) => {
                      const target = scanTarget(text);
                      if (!target) { setFormMsg("That QR code is not a SPYDEX room invite — it should link to a 6-character room code."); return; }
                      setShowScanner(false);
                      if (target.kind === "url") { window.location.assign(target.url); return; }
                      setJoinCode(target.code);
                      handleJoin(target.code);
                    }}
                    onClose={() => setShowScanner(false)}
                    onError={(msg) => setFormMsg(msg)}
                  />
                )}
                {formMsg && (
                  <div className="mt-3 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-sm text-rose-light" role="alert">
                    {formMsg}
                  </div>
                )}
                {copied && <p className="mt-3 text-center text-sm" style={{ color: GC.green }}>{copied}</p>}
                <div className="mt-6 rounded-xl border border-[#2A2A4A] bg-[#0B0B1E] p-4">
                  <p className="flex items-center gap-2 text-sm font-bold"><Sparkles size={16} style={{ color: GC.gold }} /> How it works</p>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm" style={{ color: GC.muted }}>
                    <li>Every lot is a mystery — bid on the clue, not the name.</li>
                    <li>Minimum bid $5 · bids rise by $1 · last-5-seconds bids extend the lot by 5s.</li>
                    <li>You can never bid yourself into a corner: $5 stays reserved for each empty slot.</li>
                    <li>Guess the secret theme once per game — right guess pays +$3 on the spot.</li>
                    <li>Winner: strongest team · tie → most money left · then earliest final win.</li>
                  </ul>
                </div>
              </Panel>
            </Reveal>
          </div>
        </div>
      </main>
    );
  }

  // ---------- Lobby screen (Panel 2) ----------
  // In Supabase mode the theme id is secret until the reveal, so the lot
  // cap can only be computed when the id is known (local mode).
  const knownThemeId = game.theme.kind === "theme" ? game.theme.themeId : game.theme.universeId;
  const lobbyLots = Math.min(
    poolSizeForPlayers(game.players.length),
    knownThemeId ? themeSourceMembers(game.theme).length : Infinity,
  );

  if (game.status === "lobby") {
    return (
      <main className={G.screen}>
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
          <Reveal>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h1 className={`${G.headline} text-3xl sm:text-4xl`}>Multiplayer Lobby</h1>
                <p className={`${G.subhead} mt-1`}>Get ready for an epic anime battle!</p>
              </div>
              <button type="button" onClick={() => void copyText(inviteUrl, "Invite link copied!")} className={G.btnGhost}>
                <Link2 size={16} /> Copy Link
              </button>
            </div>
          </Reveal>
          {copied && <p className="mt-2 text-sm" style={{ color: GC.green }}>{copied}</p>}

          <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_1.2fr_1fr]">
            <Reveal delay={0.05} className="space-y-4">
              <Panel className="p-5">
                <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider">
                  <Users size={16} style={{ color: GC.primary2 }} /> Room Code
                </h2>
                <div className="mt-3 flex items-center gap-3">
                  <span className="font-mono text-4xl font-black tracking-[0.2em] text-white">{game.code}</span>
                  <button
                    type="button"
                    onClick={() => void copyText(game.code, "Room code copied!")}
                    className="rounded-lg border border-[#A855F7]/40 bg-[#0B0B1E] p-2 transition hover:border-[#A855F7] active:scale-95"
                    aria-label="Copy room code"
                  >
                    <Copy size={16} />
                  </button>
                </div>
                <button type="button" onClick={() => setShowInvite(true)} className={`${G.btnPrimary} mt-4 w-full`}>
                  <Share2 size={16} /> Invite Friends
                </button>
              </Panel>
              <Panel className="p-5">
                <h2 className="text-sm font-bold uppercase tracking-wider">Game Settings</h2>
                <ul className="mt-3 space-y-2.5 text-sm">
                  <li className="flex items-center gap-2.5"><Gavel size={16} className="shrink-0" style={{ color: GC.primary2 }} /><span style={{ color: GC.muted }}>Game:</span><span className="font-bold">Mystery Auction</span></li>
                  <li className="flex items-center gap-2.5"><Sparkles size={16} className="shrink-0" style={{ color: GC.gold }} /><span style={{ color: GC.muted }}>Clue mode:</span><span className="font-bold">{MYSTERY_CLUE_MODES.find((m) => m.id === game.clueMode)?.label}</span></li>
                  <li className="flex items-center gap-2.5"><Zap size={16} className="shrink-0" style={{ color: GC.cyan }} /><span style={{ color: GC.muted }}>Theme:</span><span className="font-bold">Hidden until the end</span></li>
                  <li className="flex items-center gap-2.5"><Swords size={16} className="shrink-0" style={{ color: "#EC4899" }} /><span style={{ color: GC.muted }}>Lots:</span><span className="font-bold">{lobbyLots} · 4-char teams · $5 min / slot</span></li>
                  <li className="flex items-center gap-2.5"><Clock size={16} className="shrink-0" style={{ color: GC.green }} /><span style={{ color: GC.muted }}>Speed:</span><span className="font-bold">{lotSecondsForSpeed(game.speed)}s / lot · +5s anti-snipe</span></li>
                </ul>
              </Panel>
            </Reveal>

            <Reveal delay={0.1}>
              <LobbyPlayers
                players={game.players.map((p): LobbyPlayer => ({
                  id: p.id,
                  name: p.name,
                  avatarColor: p.avatarColor,
                  avatarUrl: mode === "supabase" && user?.id === p.id ? user.avatarUrl ?? undefined : undefined,
                  isHost: p.id === game.hostId,
                  isYou: p.id === mySeatId,
                  subtitle: p.id === game.hostId ? "Host · Ready" : "Ready",
                  // Local mode is pass-and-play on this device, so every
                  // player is online. Live rooms have no presence
                  // channel yet — never guess, so no pill is shown.
                  isOnline: mode === "local" ? true : undefined,
                }))}
                maxPlayers={MYSTERY_MAX_PLAYERS}
              />
            </Reveal>

            <Reveal delay={0.15} className="relative min-h-[280px] overflow-hidden rounded-2xl border border-[#A855F7]/35 lg:min-h-0">
              <Image
                src="/characters/sasuke-rinnegan.jpg"
                alt="A swordsman waiting for the battle to begin"
                fill
                sizes="(max-width: 1024px) 100vw, 33vw"
                className="object-cover object-top"
                priority
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0B0B1E] via-transparent to-transparent" />
              <p className={`${G.headline} absolute bottom-5 right-5 -rotate-6 text-3xl italic drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]`}>
                Are you ready?
              </p>
            </Reveal>
          </div>

          {mode === "local" && (
            <Reveal delay={0.2}>
              <Panel className="mt-4 p-4 sm:p-5">
                <p className="text-sm font-bold">Pass-and-play: add another player on this device</p>
                <p className="mt-0.5 text-xs" style={{ color: GC.muted }}>Local mode is one browser — each player joins as a seat here, then bids from their own seat during the auction.</p>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <input
                    value={seatName}
                    onChange={(e) => setSeatName(e.target.value)}
                    placeholder="Player name"
                    maxLength={40}
                    className={`${G.input} flex-1`}
                  />
                  <button
                    type="button"
                    onClick={handleAddSeat}
                    disabled={game.players.length >= MYSTERY_MAX_PLAYERS}
                    className={G.btnGhost}
                  >
                    <UserPlus size={16} /> Join as a player
                  </button>
                </div>
              </Panel>
            </Reveal>
          )}
          {mode === "local" && game.players.length > 1 && (
            <Reveal delay={0.22}>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <span className={G.label}>Acting as:</span>
                {game.players.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => { setMySeatId(p.id); setFormMsg(""); }}
                    className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-bold transition active:scale-95 ${p.id === mySeatId ? "border-[#A855F7] bg-[#7C3AED]/30" : "border-[#2A2A4A] bg-[#151528] hover:border-[#A855F7]/60"}`}
                    aria-pressed={p.id === mySeatId}
                  >
                    <Avatar name={p.name} color={p.avatarColor} size={20} />
                    {p.name}
                    {p.id === game.hostId && " · Host"}
                  </button>
                ))}
                <span className="text-xs" style={{ color: GC.muted }}>Only the host seat can start the game — switch seats to start.</span>
              </div>
            </Reveal>
          )}
          {formMsg && (
            <div className="mt-4 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-sm text-rose-light" role="alert">
              {formMsg}
            </div>
          )}

          <Reveal delay={0.25}>
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <button type="button" onClick={leaveGame} className={G.btnDanger}>
                <LogOut size={16} /> Leave Room
              </button>
              <button
                type="button"
                onClick={handleStart}
                disabled={!isHost || game.players.length < 2 || sbBusy}
                className={`${G.btnPrimary} w-full px-8 py-4 text-base sm:w-auto`}
              >
                <Play size={18} /> Start Game
              </button>
            </div>
            {!isHost && <p className="mt-2 text-center text-xs" style={{ color: GC.muted }}>Only the host can start the game.</p>}
            {isHost && game.players.length < 2 && <p className="mt-2 text-center text-xs" style={{ color: GC.muted }}>Add at least one more player to start.</p>}
            {mode === "supabase" && !isHost && <p className="mt-2 text-center text-sm font-bold text-fog">Waiting for the host to start the draft…</p>}
          </Reveal>
          <InviteFriendsModal open={showInvite} onClose={() => setShowInvite(false)} inviteUrl={inviteUrl} roomCode={game.code} />
        </div>
      </main>
    );
  }

  // ---------- Play screen (Panel 4) ----------
  if (game.status === "running" && lot) {
    const clueLabel = lot.clueType === "open" ? "Character:" : lot.clueType === "troll" ? "Troll clue:" : "Clue:";
    return (
      <main className={G.screen}>
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button type="button" onClick={leaveGame} className="inline-flex items-center gap-1 text-lg font-bold transition hover:text-accent" aria-label="Leave game">
              <ArrowLeft size={22} /> <span className={`${G.headline} text-lg`}>Mystery Auction</span>
            </button>
            <div className="flex items-center gap-4 text-sm font-bold">
              <span className="rounded-full border border-[#A855F7]/40 bg-[#151528] px-3 py-1.5">
                Round {game.lotIndex + 1} / {game.lots.length}
              </span>
              <span className={secondsLeft <= 5 ? G.timerUrgent : G.timer}>
                <Clock size={15} /> {formatTimer(secondsLeft)}
              </span>
            </div>
          </div>

          {mode === "local" && game.players.length > 1 && (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className={G.label}>Acting as:</span>
              {game.players.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => { setMySeatId(p.id); setBidMsg(""); }}
                  className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-bold transition active:scale-95 ${p.id === mySeatId ? "border-[#A855F7] bg-[#7C3AED]/30" : "border-[#2A2A4A] bg-[#151528] hover:border-[#A855F7]/60"}`}
                  aria-pressed={p.id === mySeatId}
                >
                  <Avatar name={p.name} color={p.avatarColor} size={20} />
                  {p.name} · ${game.balances[p.id] ?? 0}
                </button>
              ))}
              <span className="text-xs" style={{ color: GC.muted }}>Pass-and-play — switch seats to bid as each player.</span>
            </div>
          )}

          <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_1.15fr_1fr]">
            <Reveal delay={0.05}>
              <AnimatePresence mode="wait">
                <motion.div
                  key={`art-${lotKey}`}
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  transition={{ duration: 0.3 }}
                >
                  <MysteryArt revealedId={lot.revealedCharacterId} />
                </motion.div>
              </AnimatePresence>
              <Panel className="mt-4 p-4">
                <p className={G.label}>Your budget</p>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-2xl font-black">
                  <span className={`flex items-center gap-2 ${G.money}`}><Coins size={22} /> ${myBalance}</span>
                  <span className="text-sm font-semibold" style={{ color: GC.muted }}>· {myWins}/{MYSTERY_TEAM_SIZE} won · {mySlots} slot{mySlots === 1 ? "" : "s"} left</span>
                </p>
                {myGuess?.correct && (
                  <p className="mt-1 text-sm font-bold" style={{ color: GC.green }}>Theme guessed — +${MYSTERY_THEME_BONUS} bonus banked.</p>
                )}
              </Panel>
            </Reveal>

            <Reveal delay={0.1}>
              <div className={`${G.panel} flex flex-col p-5 sm:p-6`}>
                <AnimatePresence mode="wait">
                  <motion.div
                    key={`clue-${lotKey}`}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.3 }}
                  >
                    <p className="text-center text-xs font-bold uppercase tracking-[0.25em]" style={{ color: GC.muted }}>{clueLabel}</p>
                    <p className="mt-2 text-center text-lg font-bold leading-snug sm:text-xl">{lot.clueText}</p>
                  </motion.div>
                </AnimatePresence>
                {game.clueMode === "troll" && (
                  <p className="mt-2 text-center text-xs" style={{ color: GC.gold }}>Troll Mode — every clue is true, but framed to mislead. Trust nothing at face value.</p>
                )}
                {game.clueMode === "mixed" && (
                  <p className="mt-2 text-center text-xs" style={{ color: GC.muted }}>
                    {lot.clueType === "stats" && "Stats clue — real numbers, no name."}
                    {lot.clueType === "group" && "Canon-group clue — a real affiliation."}
                    {lot.clueType === "traits" && "Traits clue — the character's own strengths."}
                    {lot.clueType === "story" && "Story clue — the character's own description, name masked."}
                  </p>
                )}

                <div className="mt-5 flex items-center justify-center gap-2 text-lg font-black">
                  Current Bid:
                  <span className={`flex items-center gap-1 ${G.money}`}>
                    ${lot.highBid ? lot.highBid.amount : 0} <Coins size={18} />
                  </span>
                  {lot.highBid && (
                    <span className="text-sm font-semibold" style={{ color: GC.muted }}>
                      by {game.players.find((p) => p.id === lot.highBid!.playerId)?.name ?? "Unknown"}
                    </span>
                  )}
                </div>

                <BidControls key={lotKey} minBid={minBid} maxBid={maxBid} canBid={canBid} busy={sbBusy} onBid={(amount) => void placeBid(amount)} />
                {!canBid && game.status === "running" && (
                  <p className="mt-2 text-center text-xs" style={{ color: GC.muted }}>
                    {mySlots <= 0
                      ? "Your team is full — you cannot bid any more."
                      : lot.highBid?.playerId === mySeatId
                        ? "You hold the high bid — wait for someone to outbid you."
                        : maxBid < minBid
                          ? `You need $${minBid} for this lot and $${MYSTERY_MIN_SLOT} reserved for each of your ${mySlots} remaining slot${mySlots === 1 ? "" : "s"} — not enough budget to bid.`
                          : "Bidding is closed for you right now."}
                  </p>
                )}
                {bidMsg && <p className="mt-2 text-center text-sm font-semibold text-accent">{bidMsg}</p>}

                <div className="mt-5 border-t border-[#2A2A4A] pt-4">
                  <p className={G.label}>Secret theme — one guess per game, +$3 if right</p>
                  {myGuess ? (
                    <p className="mt-2 text-sm font-bold" style={{ color: myGuess.correct ? GC.green : GC.muted }}>
                      {myGuess.correct ? "You guessed the theme — +$3 is in your budget." : "You guessed wrong — the theme stays hidden until the end."}
                    </p>
                  ) : (
                    <div className="mt-2 flex gap-2">
                      <input
                        value={guessInput}
                        onChange={(e) => setGuessInput(e.target.value)}
                        placeholder="Guess the secret theme…"
                        maxLength={60}
                        className={`${G.input} min-w-0 flex-1`}
                        aria-label="Guess the secret theme"
                      />
                      <button
                        type="button"
                        onClick={submitGuess}
                        disabled={sbBusy || !guessInput.trim()}
                        className={`${G.btnPrimary} shrink-0 px-4 py-2.5 text-sm`}
                      >
                        Guess
                      </button>
                    </div>
                  )}
                  {guessMsg && <p className="mt-2 text-sm font-semibold text-accent">{guessMsg}</p>}
                </div>

                <div className="mt-4 border-t border-[#2A2A4A] pt-3">
                  <p className={G.label}>Bid feed</p>
                  {lot.bids.length === 0 ? (
                    <p className="mt-1 text-sm" style={{ color: GC.muted }}>No bids yet — be the first to bid ${MYSTERY_MIN_SLOT}.</p>
                  ) : (
                    <ul className="mt-1 max-h-24 space-y-1 overflow-y-auto text-sm">
                      {[...lot.bids].reverse().slice(0, 5).map((b, i) => (
                        <li key={`${b.at}-${i}`} className="flex justify-between text-silver">
                          <span>{game.players.find((p) => p.id === b.playerId)?.name ?? "Unknown"}</span>
                          <span className={`font-bold ${G.money}`}>${b.amount}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </Reveal>

            <Reveal delay={0.15}>
              <MysteryPlayersPanel game={game} lot={lot} mySeatId={mySeatId} />
            </Reveal>
          </div>
          <p className="mt-3 text-center text-xs" style={{ color: GC.muted2 }}>
            {lotSecondsForSpeed(game.speed)}s per lot · a bid in the last 5s extends the lot by 5s · minimum bid ${MYSTERY_MIN_SLOT} · $5 stays reserved for every empty slot.
          </p>
        </div>
      </main>
    );
  }

  // ---------- Result screen (simultaneous reveal) ----------
  if (game.status === "done" && results) {
    const winner = results.players.find((p) => p.playerId === results.winnerId) ?? null;
    const battleTeams = battle ? mysteryAuctionTeams(game) : null;
    const teamName = (ids: string[]) =>
      ids.map((id) => game.players.find((p) => p.id === id)?.name ?? "Player").join(" + ");
    return (
      <main className={G.screen}>
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
          <Reveal>
            <div className="text-center">
              <p className="inline-flex items-center gap-2 rounded-full border border-[#F59E0B]/50 bg-[#F59E0B]/10 px-3 py-1 text-xs font-bold uppercase tracking-[0.2em]" style={{ color: GC.gold }}>
                <Trophy size={14} /> Auction over — the mystery is revealed
              </p>
              <h1 className={`${G.headline} mt-3 text-4xl sm:text-5xl`}>{winner ? `${winner.name} wins!` : "Auction complete!"}</h1>
              <p className="mt-2 text-sm sm:text-base" style={{ color: GC.muted }}>
                Secret theme: <span className="font-bold text-white">{results.themeLabel}</span>
                {" "}· Highest team strength takes the crown.
              </p>
            </div>
          </Reveal>

          <div className="mt-8 grid gap-4 md:grid-cols-2">
            {results.players.map((rp, idx) => {
              const player = game.players.find((p) => p.id === rp.playerId);
              const isWinner = winner?.playerId === rp.playerId;
              return (
                <Reveal key={rp.playerId} delay={0.1 + idx * 0.05}>
                  <div
                    className={`relative overflow-hidden rounded-2xl border p-5 transition ${
                      isWinner ? "border-[#F59E0B]/70 shadow-[0_0_40px_rgba(245,158,11,0.25)]" : "border-[#A855F7]/30"
                    }`}
                    style={{ background: "linear-gradient(180deg,#151528,#1A1A35)" }}
                  >
                    {isWinner && (
                      <span className="absolute right-4 top-4 flex items-center gap-1 rounded-full bg-[#F59E0B] px-2.5 py-1 text-xs font-black text-ink">
                        <Crown size={13} /> WINNER
                      </span>
                    )}
                    <div className="flex items-center gap-3">
                      <Avatar name={player?.name ?? "Player"} color={player?.avatarColor ?? "#8B5CF6"} size={44} />
                      <div>
                        <p className="text-lg font-black">{player?.name ?? "Player"}</p>
                        <p className="text-sm font-bold" style={{ color: GC.gold }}>Team strength {rp.teamStrength.toFixed(1)}</p>
                      </div>
                    </div>
                    <div className="mt-4 grid grid-cols-4 gap-2">
                      {rp.characterIds.map((cid) => {
                        const c = getCharacter(cid);
                        if (!c) return null;
                        return (
                          <div key={cid} className="overflow-hidden rounded-xl border border-[#2A2A4A] bg-[#0B0B1E]">
                            <CharThumb id={c.id} size={160} />
                            <p className="truncate px-1.5 py-1 text-center text-xs font-bold leading-tight">{c.name}</p>
                            <p className="pb-1.5 text-center text-xs font-bold" style={{ color: GC.gold }}>
                              Overall {ratingOf(c).toFixed(1)}
                            </p>
                          </div>
                        );
                      })}
                      {Array.from({ length: Math.max(0, MYSTERY_TEAM_SIZE - rp.characterIds.length) }).map((_, i) => (
                        <div key={`empty-${i}`} className="flex min-h-[120px] flex-col items-center justify-center rounded-xl border border-dashed border-[#2A2A4A] text-center text-xs font-semibold" style={{ color: GC.muted2 }}>
                          <span className="text-xl font-black">?</span>
                          Empty slot
                        </div>
                      ))}
                    </div>
                    <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm" style={{ color: GC.muted }}>
                      <span>Spent <span className={`font-bold ${G.money}`}>${rp.spent}</span></span>
                      <span>Left <span className={`font-bold ${G.money}`}>${rp.remaining}</span></span>
                      {rp.themeBonus > 0 && <span style={{ color: GC.green }}>Theme bonus +${rp.themeBonus}</span>}
                      {rp.characterIds.length < MYSTERY_TEAM_SIZE && (
                        <span className="font-semibold text-rose-light">Finished with {rp.characterIds.length}/{MYSTERY_TEAM_SIZE} characters</span>
                      )}
                    </div>
                    <p className="mt-2 text-xs" style={{ color: GC.muted2 }}>
                      {rp.characterIds.length < MYSTERY_TEAM_SIZE
                        ? "This team is what they won — short teams stay short, honestly."
                        : "A full team of four."}
                    </p>
                  </div>
                </Reveal>
              );
            })}
          </div>

          {results.unsoldCharacterIds.length > 0 && (
            <Reveal delay={0.3}>
              <Panel className="mt-4 p-4 sm:p-5">
                <p className={G.label}>Unsold lots — nobody bid on these</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {results.unsoldCharacterIds.map((cid) => {
                    const c = getCharacter(cid);
                    if (!c) return null;
                    return (
                      <span key={cid} className="flex items-center gap-2 rounded-full border border-[#2A2A4A] bg-[#0B0B1E] py-1 pl-1 pr-3 text-sm font-bold">
                        <CharThumb id={c.id} size={48} />
                        {c.name}
                      </span>
                    );
                  })}
                </div>
              </Panel>
            </Reveal>
          )}

          <Reveal delay={0.35}>
            <div className="mt-6 flex flex-col items-center gap-3">
              {!battle && (
                <button type="button" onClick={runBattle} className={`${G.btnPrimary} px-8 py-4 text-base`}>
                  <Swords size={18} /> Battle these teams
                </button>
              )}
              {battleNote && <p className="max-w-lg text-center text-sm" style={{ color: GC.muted }}>{battleNote}</p>}
              {battle && battleTeams && (
                <div className={`w-full max-w-3xl ${G.panel} p-5 text-center`}>
                  <p className="text-sm font-bold uppercase tracking-wider" style={{ color: GC.muted }}>Battle result · {battle.rounds.length} rounds</p>
                  <p className="mt-3 text-3xl font-black">
                    <span style={{ color: GC.gold }}>{battle.winner === "A" ? teamName(battleTeams.teamA.playerIds) : teamName(battleTeams.teamB.playerIds)}</span>
                    <span className="text-white"> wins {battle.aPoints}–{battle.bPoints}!</span>
                  </p>
                  <p className="mt-2 text-sm" style={{ color: GC.muted }}>
                    Team 1 ({teamName(battleTeams.teamA.playerIds)}): {battleTeams.teamA.characterIds.map((id) => getCharacter(id)?.name ?? id).join(" · ")}
                  </p>
                  <p className="text-sm" style={{ color: GC.muted }}>
                    Team 2 ({teamName(battleTeams.teamB.playerIds)}): {battleTeams.teamB.characterIds.map((id) => getCharacter(id)?.name ?? id).join(" · ")}
                  </p>
                  <p className="mt-2 text-sm font-bold" style={{ color: GC.gold }}>MVP: {battle.mvp.name} (Team {battle.mvp.team})</p>
                </div>
              )}
              <div className="flex flex-wrap justify-center gap-3">
                <button type="button" onClick={leaveGame} className={G.btnGhost}>
                  <RotateCcw size={16} /> New game
                </button>
                <Link href="/" className={G.btnGhost}>
                  <Home size={16} /> Back home
                </Link>
              </div>
            </div>
          </Reveal>
        </div>
      </main>
    );
  }

  // ---------- Fallback: unknown state (never a blank screen) ----------
  return (
    <main className={G.screen}>
      <div className="mx-auto flex min-h-screen max-w-xl items-center px-4">
        <div className={`${G.stateBox} w-full`}>
          <AlertTriangle size={28} className="mx-auto text-rose-light" />
          <p className={`${G.stateTitle} mt-3`}>Something went wrong with this game</p>
          <p className={G.stateText}>The game state could not be shown. Your room data was not changed.</p>
          <button type="button" onClick={leaveGame} className={`${G.btnPrimary} mt-4`}>Back to setup</button>
        </div>
      </div>
    </main>
  );
}

// ---------- Default export (Suspense for useSearchParams) ----------
export default function MysteryAuctionPage() {
  return (
    <Suspense
      fallback={
        <main className={G.screen}>
          <div className="mx-auto flex min-h-screen max-w-xl items-center px-4">
            <div className={`${G.stateBox} w-full`}>
              <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-[#A855F7]/30 border-t-[#A855F7]" />
              <p className={`${G.stateTitle} mt-4`}>Loading Mystery Auction…</p>
            </div>
          </div>
        </main>
      }
    >
      <MysteryAuctionInner />
    </Suspense>
  );
}
