"use client";
export const dynamic = "force-dynamic";
import { useEffect, useMemo, useState, useCallback, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { Copy, Check, Play, Pause, Swords, Bot, Search, Users, Gavel, Timer, Crown, Coins, Star, Radio, Sparkles, Sword, Zap, Shield, Flame, Volume2, VolumeX, Share2, ArrowLeft, Layers, LogOut, Plus, QrCode, Settings, Info, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion, type Variants } from "framer-motion";
import { getRoom, getRooms, saveRooms, getSession, upsertRoom, saveBattles, getBattles, statsForUser, detectLevelUp, allCharacters, useBrowserValue, refreshStore, AVATAR_COLORS, initials, type Room, type User } from "@/lib/store";
import { useAuth, playAsGuest } from "@/lib/auth";
import { fetchRoomByCode, dbRoomToRoom, updateRoomInDb, getSupabase, rpcMakeDraftPick, rpcCreateBattle, rpcRecordBattleRounds, rpcCompleteBattle, fetchAuctionState, rpcStartAuction, rpcPlaceAuctionBid, rpcCloseAuctionLot, fetchServerNowMs, fetchPlayerXp, type DbRoomRow, type DbRoomPlayerRow, type DbPickRow } from "@/lib/supabase";
import { subscribeToRoom, trackRoomPresence } from "@/lib/realtime";
import { buildDraftStateFromDb } from "@/lib/mode";
import { startDraft, activePlayer, applyPick, roundOrder, validatePick, affordablePicks, spentFor, remainingBudgetFor, seededShuffle } from "@/lib/draft";
import { startAuction, placeBid, closeLot, minBid, balanceOf, winsOf, botNextBid, auctionSecondsLeft as calcAuctionSecondsLeft, serverClockOffsetMs, AUCTION_BALANCE, AUCTION_STARTING_BID, AUCTION_POOL_SIZE, AUCTION_TEAM_SIZE, AUCTION_LOT_SECONDS, type AuctionState } from "@/lib/auction";
import { simulateBattle, type SimFighter } from "@/lib/simulator";
import { overallRating, teamAverage, teamSynergy, BUDGET_AMOUNT } from "@/lib/rating";
import { getCharacter, universeName, universeColor, matchesCharacterSearch, UNIVERSES } from "@/lib/data";
import CharacterCard, { StatBar } from "@/components/CharacterCard";
import LevelUpModal from "@/components/LevelUpModal";
import YouGotModal from "@/components/YouGotModal";
import SoldStamp from "@/components/SoldStamp";
import InviteFriendsModal from "@/components/qr/InviteFriendsModal";
import LobbyFooter from "./LobbyFooter";
import UserAvatar from "@/components/UserAvatar";
import Logo from "@/components/Logo";
import AnimatedNumber from "@/components/AnimatedNumber";
import { usePreferences, setSound } from "@/lib/preferences";
import { playCue, unlockAudio, cueForLotResult, shouldTick } from "@/lib/sound";

const BOT_NAMES = ["KiraBot", "NovaAI", "RinBot", "ZedAI", "MikaBot", "LeoAI", "AyaBot"];

/** Team showcase slots: won characters as portrait cards (rating + amount
    paid), empty slots as glowing dashed outlines. Purple for the user's team,
    red for the opponent's. */
function TeamSlots({ ids, size, accent, amounts }: { ids: string[]; size: number; accent: "purple" | "red"; amounts?: (id: string) => number | null }) {
  const slots = Array.from({ length: size }, (_, i) => ids[i] ?? null);
  return (
    <div className="grid grid-cols-5 gap-2 mt-3">
      {slots.map((id, i) => {
        if (!id) {
          return (
            <div key={`empty-${i}`} className={`rounded-xl border border-dashed ${accent === "purple" ? "border-[#8B5CF6]/40" : "border-[#FF4567]/40"} bg-white/[0.03] aspect-[3/4] flex flex-col items-center justify-center gap-1`}>
              <Sparkles size={14} className="text-muted/60" />
              <span className="text-caption font-bold text-muted/60">SLOT {i + 1}</span>
            </div>
          );
        }
        const c = allCharacters().find((x) => x.id === id);
        if (!c) return null;
        const amount = amounts?.(id);
        return (
          <div key={id} className={`slot-pop rounded-xl overflow-hidden border ${accent === "purple" ? "border-[#8B5CF6]/50 shadow-[0_0_16px_rgba(139,92,246,0.25)]" : "border-[#FF4567]/50 shadow-[0_0_16px_rgba(255,69,103,0.25)]"} bg-[#10101E]`}>
            <div className="relative aspect-square">
              {c.image ? <Image src={c.image} alt={c.name} fill className="object-cover object-top" sizes="120px" /> : <div className="absolute inset-0 flex items-center justify-center font-black text-lg" style={{ background: `linear-gradient(160deg, ${universeColor(c.universe)}, #1A1A2E)` }}>{c.name.split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase()}</div>}
            </div>
            <div className="px-1.5 py-1.5 text-center">
              <div className="text-xs font-bold leading-tight truncate">{c.name}</div>
              <div className="text-caption font-num font-bold text-muted">{overallRating(c.stats)}{amount !== null && amount !== undefined ? ` · $${amount}` : ""}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Small icon per ability, by keyword — the reference chips each carry their own icon. */
function abilityIcon(a: string) {
  if (/flame|fire|burn|inferno|blaze/i.test(a)) return <Flame size={11} />;
  if (/sword|blade|katana|slash/i.test(a)) return <Sword size={11} />;
  if (/speed|lightning|thunder|flash|dash/i.test(a)) return <Zap size={11} />;
  if (/shield|defen|armor|guard|barrier/i.test(a)) return <Shield size={11} />;
  if (/energy|chakra|aura|power|haki|reiatsu/i.test(a)) return <Zap size={11} />;
  return <Sparkles size={11} />;
}

/** Lobby entrance stagger — hero, title, pills, live bar, players, actions
 * cascade in. Every motion.div that uses these checks `reduce` first, so
 * reduced-motion renders the final frame with no animation. */
const lobbyContainer: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.09, delayChildren: 0.05 } } };
const lobbyItem: Variants = { hidden: { opacity: 0, y: 18 }, show: { opacity: 1, y: 0, transition: { duration: 0.5, ease: "easeOut" } } };

export default function RoomPage() {
  const params = useParams(); const code = String(params.code || "");
  const router = useRouter();
  const { user: authUser, mode, loading: authLoading, refresh: refreshAuth } = useAuth();
  const localUser: User | null = useBrowserValue("session", () => getSession(), null);
  const user = mode === "supabase" ? authUser : localUser;
  const localRoom: Room | null = useBrowserValue(`room-${code}`, () => getRoom(code) || null, null);
  // Supabase mode: room state comes from Postgres (Realtime + fallback poll).
  const [sbData, setSbData] = useState<{ room: DbRoomRow; players: DbRoomPlayerRow[]; picks: DbPickRow[] } | null>(null);
  const [sbOnline, setSbOnline] = useState<{ userId: string; username: string }[]>([]);
  const [sbLoaded, setSbLoaded] = useState(false);
  // Supabase mode: the live auction row (null = no auction started yet).
  const [sbAuction, setSbAuction] = useState<AuctionState | null>(null);
  const sbPlayerIdsRef = useRef<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  // Supplied-lobby modals: read-only room settings, and the Leave Room
  // confirm (the supplied demo left immediately; the app confirms first).
  const [showSettings, setShowSettings] = useState(false);
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const [search, setSearch] = useState("");
  const [universe, setUniverse] = useState("all");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Defect 7: a bid in flight (Supabase RPC round trip) has its own flag —
  // the shared `busy` also gates START/JOIN, so a slow bid used to trap
  // the BID button disabled with no feedback.
  const [bidBusy, setBidBusy] = useState(false);
  // Defect 7: the bid the user just placed, shown at once (optimistic)
  // while the RPC is in flight — merged into `auction` below, and dropped
  // the moment the server state contains it (or the RPC rejects it).
  const [optimisticBid, setOptimisticBid] = useState<{ lotIndex: number; playerId: string; amount: number; at: number } | null>(null);
  // Defect 9: guest-join in flight on the room page itself.
  const [guestJoining, setGuestJoining] = useState(false);
  // Level-up celebration: set when runBattle pushes the CURRENT user over
  // a level boundary — the modal shows first, the battle page opens on
  // dismiss (the battle is already recorded by then).
  const [levelUp, setLevelUp] = useState<{ level: number; xp: number; battleId: string } | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  // Auction UI state: bid input + a ticking clock for the lot countdown.
  const [bidAmount, setBidAmount] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());
  // Server/client clock offset (ms) for the lot countdown — measured per
  // lot in Supabase mode via server_now (migration 0012). 0 in local mode,
  // where the client clock is the authority.
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  // In-flight lot close (a ref, not state — the close effect must not
  // trigger a cascading render by setting state synchronously).
  const auctionClosingRef = useRef(false);
  // Auction animation + sound state (presentation only — rules untouched).
  const prefs = usePreferences();
  // Reduced motion: OS preference or the Settings "Reduce effects" toggle.
  const reduceMotion = useReducedMotion();
  const reduce = reduceMotion || prefs.reduce;
  const [celebration, setCelebration] = useState<{ kind: "you-got" | "sold"; characterId: string; amount: number; winnerName?: string; lotIndex: number } | null>(null);
  // Defect 8: SoldStamp / YouGotModal auto-dismiss on a timer keyed by
  // their onClose prop — an inline arrow is a new function every render,
  // and this page re-renders every 500 ms while a lot ticks, so the timer
  // was reset forever and the toast never dismissed. One stable callback
  // lets the timer actually fire.
  const dismissCelebration = useCallback(() => setCelebration(null), []);
  const [outbidNotice, setOutbidNotice] = useState<{ amount: number; by: string } | null>(null);
  const prevHistoryLenRef = useRef<number | null>(null);
  const prevHighBidRef = useRef<{ playerId: string; amount: number } | null>(null);
  const lastTickedSecondRef = useRef(-1);

  const loadSbRoom = useCallback(async () => {
    const data = await fetchRoomByCode(code);
    if (data) setSbData(data);
    setSbLoaded(true);
  }, [code]);

  const loadSbAuction = useCallback(async () => {
    const a = await fetchAuctionState(code, sbPlayerIdsRef.current);
    if (a) setSbAuction(a);
  }, [code]);

  useEffect(() => {
    if (mode !== "supabase") return;
    let cancelled = false;
    // Initial load inline (async) so the effect body itself sets no state.
    (async () => { const data = await fetchRoomByCode(code); if (!cancelled) { if (data) { setSbData(data); sbPlayerIdsRef.current = data.players.map((p) => p.user_id); void loadSbAuction(); } setSbLoaded(true); } })();
    const unsub = subscribeToRoom(code, (e) => {
      if (e.type === "presence" && e.online) setSbOnline(e.online);
      else if (e.type === "auction") void loadSbAuction();
      else void loadSbRoom();
    }, authUser ? { userId: authUser.id, username: authUser.username } : undefined);
    // Defect 12: re-track presence when the tab comes back or the network
    // does — subscribeToRoom already re-tracks on every re-subscribe, this
    // covers the cases where the channel itself stayed up but the track
    // was lost (sleep, offline spell).
    const retrack = () => { if (authUser) void trackRoomPresence(code, authUser.id, authUser.username); };
    const onVisible = () => { if (!document.hidden) retrack(); };
    window.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", retrack);
    // Polling fallbacks if Realtime is unavailable: the room every 5 s,
    // the auction every 2 s (defect 7 — a bid the Realtime event misses
    // must still show within ~2 s, not 5).
    const roomT = setInterval(() => { void loadSbRoom(); }, 5000);
    const auctionT = setInterval(() => { void loadSbAuction(); }, 2000);
    return () => { cancelled = true; unsub(); clearInterval(roomT); clearInterval(auctionT); window.removeEventListener("visibilitychange", onVisible); window.removeEventListener("online", retrack); };
  }, [mode, code, loadSbRoom, loadSbAuction, authUser]);

  // Keep the player-id ref current (the auction loader needs it to map the
  // DB row, and the Realtime callback cannot read fresh state directly).
  useEffect(() => { sbPlayerIdsRef.current = sbData?.players.map((p) => p.user_id) || []; }, [sbData]);

  // Derive the room + draft the page renders. In Supabase mode the DB rows
  // are converted to the local shapes (draft rebuilt from picks, using the
  // exact turn order the make_draft_pick RPC enforces).
  const prices = useMemo(() => Object.fromEntries(allCharacters().map((c) => [c.id, c.price])), []);
  const room: Room | null = useMemo(() => {
    if (mode === "supabase") {
      if (!sbData) return null;
      const hostName = sbData.players.find((p) => p.user_id === sbData.room.host_id)?.username || "Host";
      const r = dbRoomToRoom(sbData.room, sbData.players, hostName);
      const playerIds = sbData.players.map((p) => p.user_id);
      r.draft = buildDraftStateFromDb(sbData.room, playerIds, sbData.picks, prices);
      return r;
    }
    return localRoom;
  }, [mode, sbData, localRoom, prices]);

  // Store writes already re-render subscribers; the poll only covers the
  // (local-mode) case of another tab changing the same room.
  const refresh = useCallback(() => { if (mode === "supabase") void loadSbRoom(); else refreshStore(); }, [mode, loadSbRoom]);
  useEffect(() => { const t = setInterval(refresh, 1500); return () => clearInterval(t); }, [refresh]);

  const draft = room?.draft;
  // Auction state: the DB row in Supabase mode, the room object in local mode.
  const auctionRaw: AuctionState | null = mode === "supabase" ? sbAuction : (room?.auction ?? null);
  // Defect 7 (optimistic bid): while the bid RPC is in flight, the lot
  // already shows the user's bid as the high bid + in the live feed, so
  // the page never sits on "No bids yet" after a BID click. The merge
  // stops the moment the server state contains the bid (reconciled by the
  // refresh after the RPC), or the lot changes — a stale optimistic bid
  // can never leak into the next lot and cause a double-bid win there.
  const auction: AuctionState | null = useMemo(() => {
    if (!auctionRaw || !optimisticBid || optimisticBid.lotIndex !== auctionRaw.index || auctionRaw.status !== "running") return auctionRaw;
    if (auctionRaw.bids.some((b) => b.playerId === optimisticBid.playerId && b.amount === optimisticBid.amount)) return auctionRaw;
    return {
      ...auctionRaw,
      highBid: { playerId: optimisticBid.playerId, amount: optimisticBid.amount, at: optimisticBid.at },
      bids: [...auctionRaw.bids, { playerId: optimisticBid.playerId, amount: optimisticBid.amount, at: optimisticBid.at }],
    };
  }, [auctionRaw, optimisticBid]);
  // "N online" (defect 12): Realtime presence is best-effort — a lost
  // track (or a down socket) leaves a listed player uncounted while the
  // room itself still polls fine from Postgres, so the header read
  // "1 online" with 2 players listed. The player list is the source of
  // truth for who is IN the room, so the online set is the union of
  // presence-tracked users and the room's human members — the count can
  // no longer undercount the listed players. Bots are not people, so they
  // never count as online. (A non-member viewer who tracked presence
  // still shows in the count; a member whose tab closed still counts
  // until the room ends — the app already treats membership as presence
  // for start/battle purposes. In local mode there is no Realtime, so
  // the member list alone is the online set.)
  // NOTE: this hook sits above the early returns below — hooks must run
  // in the same order on every render.
  const onlineUsers = useMemo(() => {
    const byId = new Map<string, { userId: string; username: string }>();
    for (const p of room?.players || []) if (!p.isBot) byId.set(p.id, { userId: p.id, username: p.name });
    if (mode === "supabase") for (const o of sbOnline) if (!byId.has(o.userId)) byId.set(o.userId, o);
    return [...byId.values()];
  }, [mode, sbOnline, room?.players]);
  // Starting balance is the fixed $20 (room.auctionBalance is a legacy
  // field — rooms created before the rule change stored a chosen balance;
  // the engine ignores it and always starts at $20).
  const auctionStartBalance = AUCTION_BALANCE;
  // No turn order in auction rooms — the "drafting…" tag and the draft
  // auto-pick effects below must stay off while an auction runs.
  const activeId = room?.mode === "auction" ? null : (draft ? activePlayer(draft) : null);
  const isHost = user && room?.hostId === user.id;
  const isMyTurn = activeId === user?.id;
  // Both teams must hold at least one character before the battle can run
  // (an auction can end with an empty team when nobody bids). The RUN
  // BATTLE buttons disable on this instead of silently doing nothing.
  const battlePicksMap = room?.mode === "auction" ? auction?.wins : draft?.picks;
  const battleHalf = room ? Math.ceil(room.players.length / 2) : 0;
  const battleReady = !!room && !!battlePicksMap &&
    room.players.slice(0, battleHalf).some((p) => (battlePicksMap[p.id] || []).length > 0) &&
    room.players.slice(battleHalf).some((p) => (battlePicksMap[p.id] || []).length > 0);

  // Auction countdown clock: ticks while a lot is open. The close is
  // server-validated (the RPC rejects 'lot-open'), so the countdown is
  // display-only — but it must still track the SERVER clock: endsAt is
  // server time, and a slow device clock would make a closed lot look
  // open. clockOffsetMs (server-now minus client-now, measured per lot
  // via server_now) corrects that.
  const auctionSecondsLeft = auction && auction.status === "running" ? calcAuctionSecondsLeft(auction.endsAt, nowMs, clockOffsetMs) : 0;
  const auctionLotKey = auction ? `${auction.index}-${auction.endsAt}-${auction.status}` : "none";
  // Lot identity for the bid-input reset + the celebration clear (defect 8).
  const auctionBidKey = auction ? `${auction.index}-${auction.status}` : "none";
  useEffect(() => {
    if (auction?.status !== "running") return;
    // Tick immediately (so the first displayed second is fresh) and then
    // every 500ms; the interval alone could show a stale first second.
    const immediate = setTimeout(() => setNowMs(Date.now()), 0);
    const t = setInterval(() => setNowMs(Date.now()), 500);
    return () => { clearTimeout(immediate); clearInterval(t); };
  }, [auction?.status, auctionLotKey]);
  // Measure the server/client clock offset once per lot (Supabase mode).
  // A failed or missing RPC (migration 0012 not run yet) leaves the offset
  // at 0 — the previous uncorrected behaviour.
  useEffect(() => {
    if (mode !== "supabase" || auction?.status !== "running") return;
    let cancelled = false;
    (async () => {
      // Midpoint measurement (defect 10): server_now is captured on the
      // server, so comparing it with Date.now() AFTER the round trip
      // underestimates the offset by ~RTT — the lot then looks closed a
      // fraction early and close_auction_lot answers 'lot-open'.
      const t0 = Date.now();
      const serverNow = await fetchServerNowMs();
      const t1 = Date.now();
      if (serverNow === null || cancelled) return;
      setClockOffsetMs(serverClockOffsetMs(serverNow, t0, t1));
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the lot, not the whole auction object
  }, [mode, auctionLotKey]);
  // Close the lot when its timer expires — with retries. Either player's
  // client may call the close RPC; the first call wins, the second sees
  // the new lot still open and gets 'lot-open' (harmless). Defect 10: the
  // old one-shot effect never re-fired after a single failed close (its
  // deps never change again once secondsLeft sticks at 0), so one
  // 'lot-open' — e.g. from the clock-offset round-trip error — stalled
  // the lot until a remount or the other client closed it, which is how
  // lots ran ~60 s instead of the designed 20 s. Retry every 2 s until
  // the lot advances; the ref stops overlapping calls while one is in
  // flight, and the lot key resets the loop for the next lot.
  useEffect(() => {
    if (!auction || auction.status !== "running" || auctionSecondsLeft > 0) return;
    let stopped = false;
    const closeOnce = async () => {
      if (stopped || auctionClosingRef.current) return;
      auctionClosingRef.current = true;
      try {
        if (mode === "supabase") {
          const res = await rpcCloseAuctionLot(code);
          if (res.ok && res.data?.done) await updateRoomInDb(code, { status: "lobby" });
          void loadSbRoom(); void loadSbAuction();
        } else {
          const r = getRoom(code);
          if (r?.auction) {
            const closed = closeLot(r.auction, Date.now());
            if (!("error" in closed)) upsertRoom({ ...r, auction: closed.state, status: closed.state.status === "done" ? "lobby" : "drafting" });
          }
          refresh();
        }
      } finally {
        auctionClosingRef.current = false;
      }
    };
    void closeOnce();
    const t = setInterval(() => { void closeOnce(); }, 2000);
    return () => { stopped = true; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the lot, not the whole auction object
  }, [auctionSecondsLeft, auctionLotKey, mode, code]);

  // Reset the turn timer whenever the turn changes (adjusting state during
  // render — the React-recommended pattern for derived state).
  const turnKey = draft ? `${draft.round}-${draft.currentTurnIndex}-${draft.status}-${draft.paused}` : "none";
  const [prevTurnKey, setPrevTurnKey] = useState("");
  if (prevTurnKey !== turnKey) { setPrevTurnKey(turnKey); setSecondsLeft(room?.timerSec || 0); }
  // Stable primitives derived from the draft, so effects do not re-fire when
  // the 1.5s poll re-reads the room (which creates a new draft object).
  const drafting = draft?.status === "drafting" && !draft?.paused;
  useEffect(() => {
    if (!drafting) return;
    const t = setInterval(() => setSecondsLeft((s) => (s > 0 ? s - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, [turnKey, drafting]);
  // Turn timer is real: on expiry the active player auto-picks the
  // highest-rated available character (so a stalled turn never blocks a draft).
  // In Supabase mode only the ACTIVE player's own browser may auto-pick —
  // the RPC authenticates as the caller, so nobody can pick for someone else.
  useEffect(() => {
    if (room?.mode === "auction") return; // auctions have no turns — the lot timer closes lots instead
    if (!room?.draft || room.draft.status !== "drafting" || room.draft.paused || secondsLeft > 0) return;
    const ap = activePlayer(room.draft); if (!ap) return;
    const timer = setTimeout(async () => {
      if (mode === "supabase") {
        if (ap !== user?.id) return; // only my own client may auto-pick for me
        const pool = allCharacters().filter((c) => (room.universe === "all" || c.universe === room.universe) && !room.draft!.pickedCharacterIds.includes(c.id));
        pool.sort((a, b) => overallRating(b.stats) - overallRating(a.stats));
        // Budget rooms: only picks that keep the team completable within $20.
        const legal = affordablePicks(room.draft!, ap, pool.map((c) => c.id));
        const pick = pool.find((c) => legal.includes(c.id)); if (!pick) return;
        const res = await rpcMakeDraftPick(room.code, pick.id);
        if (res.ok) { setError(`Time ran out — you auto-picked ${pick.name}.`); void loadSbRoom(); }
        return;
      }
      const r = getRoom(code); if (!r?.draft) return;
      const pool = allCharacters().filter((c) => (r.universe === "all" || c.universe === r.universe) && !r.draft!.pickedCharacterIds.includes(c.id));
      pool.sort((a, b) => overallRating(b.stats) - overallRating(a.stats));
      const legal = affordablePicks(r.draft, ap, pool.map((c) => c.id));
      const pick = pool.find((c) => legal.includes(c.id)); if (!pick) return;
      const next = applyPick(r.draft, ap, pick.id);
      if (!("error" in next)) { upsertRoom({ ...r, draft: next, status: next.status === "complete" ? "lobby" : "drafting" }); setError(`Time ran out — ${r.players.find((x) => x.id === ap)?.name || "player"} auto-picked ${pick.name}.`); }
      refresh();
    }, 300);
    return () => clearTimeout(timer);
  }, [secondsLeft, room?.draft, room?.universe, room?.code, room?.mode, code, refresh, mode, user?.id, loadSbRoom]);

  // Bot auto-pick (local mode only — bots don't exist in Supabase rooms).
  const draftKey = draft ? `${draft.round}-${draft.currentTurnIndex}-${draft.status}-${draft.paused}` : "";
  useEffect(() => {
    if (room?.mode === "auction") return; // auctions use the bot-bidding effect below
    if (mode !== "local" || !draftKey) return;
    const r0 = getRoom(code);
    if (!r0?.draft || r0.draft.status !== "drafting" || r0.draft.paused) return;
    const ap = activePlayer(r0.draft);
    if (!r0.players.some((p) => p.id === ap && p.isBot)) return;
    const timer = setTimeout(() => {
      const r = getRoom(code); if (!r?.draft) return;
      const bot = r.players.find((x) => x.id === activePlayer(r.draft!) && x.isBot); if (!bot) return;
      const pool = allCharacters().filter((c) => (r.universe === "all" || c.universe === r.universe) && !r.draft!.pickedCharacterIds.includes(c.id));
      pool.sort((a, b) => overallRating(b.stats) - overallRating(a.stats));
      const legal = affordablePicks(r.draft, bot.id, pool.map((c) => c.id));
      const pick = pool.find((c) => legal.includes(c.id)); if (!pick) return;
      const next = applyPick(r.draft, bot.id, pick.id);
      if (!("error" in next)) upsertRoom({ ...r, draft: next, status: next.status === "complete" ? "lobby" : "drafting" });
      refresh();
    }, 1200);
    return () => clearTimeout(timer);
  }, [draftKey, code, refresh, mode, room?.mode]);

  // Bot bidding (local-mode auction rooms only). Whenever the lot or the
  // high bid changes, the bot re-evaluates: if the lot is still below what
  // it's worth to it, it bids the minimum after a human-like 1.5–4s pause.
  // botNextBid returns null when the bot is already winning, its team is
  // full, or it can't afford / doesn't want the lot — then it stays out.
  const auctionBotKey = auction ? `${auction.index}-${auction.highBid?.playerId || ""}-${auction.highBid?.amount || 0}-${auction.status}` : "";
  useEffect(() => {
    if (mode !== "local" || !auction || auction.status !== "running" || !auction.current) return;
    const r0 = getRoom(code);
    const bot = r0?.players.find((p) => p.isBot && auction.players.includes(p.id));
    if (!bot || !r0?.auction) return;
    const currentId = r0.auction.current;
    if (!currentId) return;
    const char = getCharacter(currentId);
    if (!char) return;
    const amount = botNextBid(r0.auction, bot.id, char.price, Math.random);
    if (amount === null) return;
    const highAtSchedule = r0.auction.highBid?.amount ?? null;
    const timer = setTimeout(() => {
      const r = getRoom(code); if (!r?.auction) return;
      // The high bid moved since scheduling (the human outbid) — skip and
      // let the effect re-run with the new state instead of bidding stale.
      if ((r.auction.highBid?.amount ?? null) !== highAtSchedule) return;
      const next = placeBid(r.auction, bot.id, amount, Date.now());
      if (!("error" in next)) upsertRoom({ ...r, auction: next });
      refresh();
    }, 1500 + Math.random() * 2500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the lot/high-bid, not the whole auction object
  }, [auctionBotKey, code, refresh, mode]);

  // ---------- Auction animation + sound effects (presentation only) ----------
  // Audio unlocks on the first user gesture (browser autoplay rule) — the
  // START AUCTION / BID clicks are gestures, so sound is live by the time
  // the first lot pops. Nothing auto-plays on page load.
  useEffect(() => { unlockAudio(); }, []);
  // ---------- Lobby sounds (all via playCue — gated by the sound setting
  // and the gesture unlock, so nothing ever plays before interaction or
  // while muted; playCue no-ops silently in both cases) ----------
  // Welcome chime the first time the lobby renders (once per mount).
  const welcomedRef = useRef(false);
  useEffect(() => {
    if (welcomedRef.current || !room) return;
    const isLobbyNow = room.mode === "auction" ? !auction : (!room.draft || room.draft.status === "lobby");
    if (!isLobbyNow) return;
    welcomedRef.current = true;
    playCue("welcome");
  }, [room, auction]);
  // Join / leave chimes: the player list gains or loses an id after the
  // first sighting (the first sighting is the baseline — the host already
  // there must not chime). The poll re-reads the room every 1.5s, but ids
  // only change on a real join/leave, so this never re-fires spuriously.
  const prevPlayerIdsRef = useRef<string[] | null>(null);
  useEffect(() => {
    const ids = (room?.players || []).map((p) => p.id);
    const prev = prevPlayerIdsRef.current;
    if (prev === null || prev.length === 0) { prevPlayerIdsRef.current = ids; return; }
    const joined = ids.filter((id) => !prev.includes(id));
    const left = prev.filter((id) => !ids.includes(id));
    prevPlayerIdsRef.current = ids;
    if (joined.length > 0) playCue("join");
    else if (left.length > 0) playCue("leave");
  }, [room?.players]);
  // Gentle error tone whenever a new error message appears.
  const prevErrorRef = useRef("");
  useEffect(() => {
    if (error && error !== prevErrorRef.current) playCue("error");
    prevErrorRef.current = error;
  }, [error]);
  // Lot reveal pop: a new lot starts (keyed on the lot, not the auction object).
  useEffect(() => {
    if (auction?.status === "running" && auction.current) playCue("pop");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the lot
  }, [auctionLotKey]);
  // Lot-close celebration: the history grows by one when a lot closes. The
  // local player gets YOU GOT! + fanfare; the opponent's win gets a SOLD
  // stamp + low note; unsold => silence. The first sighting of an auction
  // (e.g. joining mid-game) never celebrates old lots. Detection happens
  // during render (the same pattern as the turn timer above); the sound
  // plays from an effect watching the celebration state.
  const auctionHistoryLen = auction?.history.length ?? 0;
  if (auction && user) {
    if (prevHistoryLenRef.current === null) {
      prevHistoryLenRef.current = auctionHistoryLen;
    } else if (auctionHistoryLen > prevHistoryLenRef.current) {
      const last = auction.history[auction.history.length - 1];
      prevHistoryLenRef.current = auctionHistoryLen;
      if (last) {
        const cue = cueForLotResult(last.winnerId, user.id);
        if (cue === "win") setCelebration({ kind: "you-got", characterId: last.characterId, amount: last.amount ?? 0, lotIndex: auction.index });
        else if (cue === "lost") setCelebration({ kind: "sold", characterId: last.characterId, amount: last.amount ?? 0, winnerName: room?.players.find((p) => p.id === last.winnerId)?.name || "Opponent", lotIndex: auction.index });
      }
    }
  }
  useEffect(() => {
    if (!celebration) return;
    playCue(celebration.kind === "you-got" ? "win" : "lost");
  }, [celebration]);
  // Outbid: the local player was winning, now someone else is. Pulse a
  // banner + play the descending alert so it cannot be missed. The current
  // high bid is kept in a ref (updated during render) so the effect only
  // re-runs when the high-bid key changes — the 1.5s poll must not reset
  // the banner's auto-dismiss timer.
  const auctionHighBidKey = auction?.highBid ? `${auction.highBid.playerId}-${auction.highBid.amount}` : "none";
  const highBidRef = useRef<{ playerId: string; amount: number } | null>(null);
  // Keep the ref fresh after every render (no dep array — this is a sync,
  // not state, so it never triggers a render itself).
  useEffect(() => {
    highBidRef.current = auction?.highBid ? { playerId: auction.highBid.playerId, amount: auction.highBid.amount } : null;
  });
  useEffect(() => {
    if (!user) return;
    const prev = prevHighBidRef.current;
    const cur = highBidRef.current;
    if (prev?.playerId === user.id && cur && cur.playerId !== user.id) {
      playCue("outbid");
      const by = room?.players.find((p) => p.id === cur.playerId)?.name || "Opponent";
      setOutbidNotice({ amount: cur.amount, by });
      const t = setTimeout(() => setOutbidNotice(null), 3500);
      prevHighBidRef.current = cur;
      return () => clearTimeout(t);
    }
    prevHighBidRef.current = cur;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- high-bid key is the trigger
  }, [auctionHighBidKey, user?.id]);
  // Countdown tick: one short tick per second, last 5s only.
  useEffect(() => {
    if (!auction || auction.status !== "running") { lastTickedSecondRef.current = -1; return; }
    if (shouldTick(auctionSecondsLeft) && lastTickedSecondRef.current !== auctionSecondsLeft) {
      lastTickedSecondRef.current = auctionSecondsLeft;
      playCue("tick");
    }
    if (auctionSecondsLeft > 5) lastTickedSecondRef.current = -1;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the countdown value, not the auction object
  }, [auctionSecondsLeft, auction?.status]);

  // Reset the bid input to the new lot's minimum whenever a new lot starts
  // (adjusting state during render — the React-recommended pattern for
  // derived state, same as the turn timer above; keyed on the lot index
  // only, so an anti-snipe extension doesn't wipe what the user is
  // typing mid-lot).
  const [prevAuctionBidKey, setPrevAuctionBidKey] = useState("");
  if (prevAuctionBidKey !== auctionBidKey) { setPrevAuctionBidKey(auctionBidKey); if (auction && auction.status === "running") setBidAmount(String(minBid(auction))); }

  const roomUniverse = room?.universe;
  const pool = useMemo(() => allCharacters().filter((c) => (roomUniverse === undefined || roomUniverse === "all" || c.universe === roomUniverse) && (universe === "all" || c.universe === universe) && matchesCharacterSearch(c, search)), [roomUniverse, universe, search]);
  if (mode === "supabase" && !sbLoaded) return <p className="text-center py-20 text-muted">Loading room from Supabase…</p>;
  if (!room) return <div className="mx-auto max-w-3xl px-4 py-20 text-center"><h1 className="text-2xl font-black">Room not found</h1><p className="text-muted mt-2">{mode === "supabase" ? "Check the code — the room may not exist in the database." : "Check the code — rooms only exist in this browser in local mode."}</p><Link href="/join" className="text-accent font-bold">Back to Join →</Link></div>;
  const myPicks = draft?.picks[user?.id || ""] || [];
  // In local mode draft is null in the lobby; in Supabase mode the draft
  // object exists from the start with status "lobby" (rebuilt from DB rows).
  // Auction rooms have no draft at all — the lobby is "no auction started yet".
  const inLobby = room?.mode === "auction" ? !auction : (!draft || draft.status === "lobby");
  // Auction derivations (only meaningful in auction rooms).
  const lotChar = auction?.current ? allCharacters().find((c) => c.id === auction.current) : undefined;
  // Universe aura colour for the current lot: drives the hero vignette, the
  // lot-card glow and the portrait aura (Yuji pink, Goku blue, Naruto orange…).
  const auraColor = lotChar ? universeColor(lotChar.universe) : "#EC4899";
  // Amount paid for a won character, from the closed-lot history.
  const auctionAmountFor = (characterId: string) => auction?.history.find((h) => h.characterId === characterId)?.amount ?? null;
  // Room title: the last word ("Battle" in the default "<name>'s Battle")
  // renders in the brand gradient, like the reference design.
  const roomTitle = (() => {
    if (!room) return null;
    const words = room.name.split(" ");
    const last = words[words.length - 1];
    if (last !== "Battle" || words.length < 2) return room.name;
    return <>{words.slice(0, -1).join(" ")} <span className="gradient-text-pink">{last}</span></>;
  })();
  // Same title for the supplied lobby h1, but with the last word in the
  // supplied design's Georgia-serif <em> (the .sdx-h1 em rule styles it).
  const roomTitleSdx = (() => {
    if (!room) return null;
    const words = room.name.split(" ");
    const last = words[words.length - 1];
    if (last !== "Battle" || words.length < 2) return room.name;
    return <>{words.slice(0, -1).join(" ")} <em>{last}</em></>;
  })();
  const myAuctionWins = user && auction ? winsOf(auction, user.id) : [];
  /** Mode pill label for the lobby hero (same labels as the old header). */
  const modeLabel = room.mode === "draft" ? "Anime Power Draft" : room.mode === "budget" ? "$20 Draft Challenge" : room.mode === "1v1" ? "1v1 Character Battle" : room.mode === "team" ? "Team vs Team" : "Character Auction";
  /** Universe chips for the bottom action row: a representative set (up to
   * 6) for Multiverse rooms, the single universe's chip otherwise. The
   * app's universes carry only id/name/color/tagline, so chips use the
   * real color + initials — never the reference's copyrighted emblems. */
  const universeChips = room.universe === "all" ? UNIVERSES.slice(0, 6) : UNIVERSES.filter((u) => u.id === room.universe);
  const myAuctionBalance = user && auction ? balanceOf(auction, user.id) : 0;
  const auctionMin = auction ? minBid(auction) : 0;
  const auctionOpponent = room?.players.find((p) => p.id !== user?.id);
  const canBid = Boolean(user && auction && auction.status === "running" && auctionSecondsLeft > 0 && myAuctionWins.length < AUCTION_TEAM_SIZE && auction.highBid?.playerId !== user.id && !bidBusy);

  const addBot = () => {
    if (room.players.length >= room.playerLimit) { setError("Room is full."); return; }
    const name = BOT_NAMES.find((n) => !room.players.some((p) => p.name === n)) || `Bot-${room.players.length}`;
    upsertRoom({ ...room, players: [...room.players, { id: `bot-${Date.now()}`, name, isBot: true }] }); refresh();
  };
  // A friend opening a shared invite link lands here as a non-member.
  // Joining inserts them into room_players — without this button the lobby
  // was a dead end for them.
  const isMember = user ? room.players.some((p) => p.id === user.id) : false;
  /** join_room (0021) called inline with the existing client — the RPC is
   * the only join path now: it locks the room row, so two joins racing the
   * last slot cannot both succeed, and it answers room-full instead of
   * overfilling (defect 2: ZA5GGE went 4/2). NOTE: joinRoomInDb in
   * src/lib/supabase.ts is now dead code for joins — only its host-insert
   * use inside createRoomInDb is still live; remove it once the
   * supabase.ts owner lands that cleanup. */
  const callJoinRoomRpc = async (): Promise<{ ok: boolean; error?: string }> => {
    const sb = getSupabase();
    if (!sb) return { ok: false, error: "supabase-not-configured" };
    const { data, error } = await sb.rpc("join_room", { p_code: code });
    if (error) return { ok: false, error: error.message };
    const d = data as { ok?: boolean; error?: string; already_member?: boolean; players?: number } | null;
    if (!d || d.ok !== true) return { ok: false, error: d?.error || "rpc-failed" };
    return { ok: true };
  };
  /** Plain-language join_room errors. already_member is success, not an error. */
  const joinErrorText = (err: string | null | undefined): string => {
    switch (err) {
      case "room-full": return "Room is full.";
      case "room-not-lobby": return "This room already started — join a lobby room.";
      case "room-not-found": return "Room not found — check the code and try again.";
      case "not-signed-in":
      case "profile-not-found": return "Sign in (or play as a guest) to join this room.";
      case "supabase-not-configured": return "Supabase is not configured in this build.";
      default: return `Could not join the room: ${err || "unknown error"}`;
    }
  };
  /** Join this room from the room page (defect 2: server-enforced limit). */
  const joinRoom = async () => {
    if (!user) { router.push("/login"); return; }
    setBusy(true);
    setError("");
    // Yield one frame so the JOINING… state paints before the (fast,
    // local) join navigates the lobby into the member view.
    await new Promise((r) => setTimeout(r, 0));
    if (mode === "supabase") {
      const res = await callJoinRoomRpc();
      setBusy(false);
      if (!res.ok) { setError(joinErrorText(res.error)); return; }
      setError("");
      void loadSbRoom();
      return;
    }
    if (room.players.some((p) => p.id === user.id)) { setBusy(false); return; }
    if (room.players.length >= room.playerLimit) { setBusy(false); setError("Room is full."); return; }
    upsertRoom({ ...room, players: [...room.players, { id: user.id, name: user.username }] });
    setBusy(false);
    setError("");
    refresh();
  };
  /** Defect 9: a signed-out visitor joins from the room page itself —
   * anonymous sign-in (the same playAsGuest /login uses), then join_room.
   * No detour through /login. */
  const joinAsGuest = async () => {
    setGuestJoining(true);
    setError("");
    // Yield one frame so JOINING AS GUEST… paints before the sign-in
    // round trip.
    await new Promise((r) => setTimeout(r, 0));
    const g = await playAsGuest();
    if (!g.ok) { setGuestJoining(false); setError(g.error || "Guest sign-in failed — try logging in instead."); return; }
    // Supabase: the anonymous session is live now, so join_room (which
    // trusts only auth.uid()) works immediately; refreshAuth picks the new
    // guest up for the header/presence as well.
    refreshAuth();
    if (mode === "supabase") {
      const res = await callJoinRoomRpc();
      setGuestJoining(false);
      if (!res.ok) { setError(joinErrorText(res.error)); return; }
      setError("");
      void loadSbRoom();
      return;
    }
    const guest = getSession();
    setGuestJoining(false);
    if (!guest) { setError("Guest sign-in failed — try logging in instead."); return; }
    if (room.players.some((p) => p.id === guest.id)) { refresh(); return; }
    if (room.players.length >= room.playerLimit) { setError("Room is full."); return; }
    upsertRoom({ ...room, players: [...room.players, { id: guest.id, name: guest.username }] });
    setError("");
    refresh();
  };
  const start = async () => {
    if (room.players.length < 2) { setError("Need at least 2 players — add an AI opponent or invite a friend."); return; }
    if (room.mode === "auction") {
      // The host shuffles the 10-character pool; in Supabase mode the RPC
      // creates the auction row + sets the room drafting atomically.
      const pool = seededShuffle(allCharacters().map((c) => c.id), `auction-${room.code}-${Date.now()}`).slice(0, AUCTION_POOL_SIZE);
      if (mode === "supabase") {
        setBusy(true);
        const res = await rpcStartAuction(room.code, pool);
        setBusy(false);
        if (!res.ok) { setError(`Could not start the auction: ${res.error || "unknown error"}`); return; }
        setError("");
        void loadSbRoom(); void loadSbAuction();
        return;
      }
      const a = startAuction(room.players.map((p) => p.id), pool, Date.now());
      upsertRoom({ ...room, auction: a, status: "drafting" }); refresh();
      return;
    }
    if (mode === "supabase") {
      const ok = await updateRoomInDb(room.code, { status: "drafting" });
      if (!ok) { setError("Could not start the draft in Supabase."); return; }
      void loadSbRoom();
      return;
    }
    const d = startDraft(room.players.map((p) => p.id), room.teamSize, room.code, room.mode === "budget" ? { budget: room.budget ?? BUDGET_AMOUNT, prices } : undefined);
    upsertRoom({ ...room, draft: d, status: "drafting" }); refresh();
  };
  const pick = async (charId: string) => {
    if (!user || !room.draft) return;
    if (mode === "supabase") {
      setBusy(true);
      const res = await rpcMakeDraftPick(room.code, charId);
      setBusy(false);
      if (!res.ok) {
        setError(res.error === "not-your-turn" ? "It's not your turn yet (server enforced)." : res.error === "already-picked" ? "That character is already picked." : res.error === "draft-paused" ? "The draft is paused." : res.error === "team-full" ? "Your team is full." : res.error === "not-a-member" ? "You are not a member of this room." : res.error === "over-budget" ? "That pick would take you over the $20 budget." : res.error === "budget-incomplete" ? "That pick would leave too little budget to finish your 5-character team." : `Pick rejected by the server: ${res.error}`);
        return;
      }
      setError("");
      void loadSbRoom();
      return;
    }
    const next = applyPick(room.draft, user.id, charId);
    if ("error" in next) { setError(next.error === "not-your-turn" ? "It's not your turn yet." : next.error === "already-picked" ? "That character is already picked." : next.error === "draft-paused" ? "The draft is paused." : next.error === "not-a-player" ? "You are not a player in this room." : next.error === "invalid-character" ? "Invalid character." : next.error === "over-budget" ? "That pick would take you over the $20 budget." : next.error === "budget-incomplete" ? "That pick would leave too little budget to finish your 5-character team." : "Draft is not active."); return; }
    setError("");
    upsertRoom({ ...room, draft: next, status: next.status === "complete" ? "lobby" : "drafting" }); refresh();
  };
  const togglePause = async () => {
    if (!room.draft) return;
    if (mode === "supabase") { await updateRoomInDb(room.code, { paused: !room.draft.paused }); void loadSbRoom(); return; }
    upsertRoom({ ...room, draft: { ...room.draft, paused: !room.draft.paused } }); refresh();
  };

  /** Plain-language auction bid errors (the server/local validator is the authority). */
  const bidErrorText = (err: string | null | undefined): string => {
    const min = auction ? minBid(auction) : 0;
    switch (err) {
      case "too-low": return `That bid is below the minimum — bid at least $${min}.`;
      case "insufficient-balance": return "That bid is more than your remaining balance.";
      case "already-highest": return "You are already the highest bidder on this lot.";
      case "team-full": return "Your team is full (5 characters) — you can't bid any more.";
      case "lot-closed": return "This lot already closed — the next one is starting.";
      case "auction-done": return "The auction is over.";
      case "not-a-member": return "You are not a member of this room.";
      default: return `Bid rejected: ${err || "unknown error"}`;
    }
  };

  /** Place a bid on the current lot (both modes go through the same
   * validation — the RPC server-side, placeBid locally). The bid does NOT
   * deduct anything yet: money only leaves the winner's balance when the
   * lot closes.
   *
   * Defect 7: the bid shows at once (optimistic — high bid + live feed +
   * "You are winning") instead of waiting for the RPC round trip + the
   * next poll, so the page never sits on "No bids yet" after a BID click
   * and the button never traps the user disabled with no feedback: once
   * the optimistic bid lands, the already-highest rule disables BID with
   * the winning message visible. A rejected bid rolls the optimistic bid
   * back and re-fetches server truth. */
  const placeAuctionBid = async (amount: number) => {
    if (!user || !auction || !room) return;
    // Defect 8: a bid on the new lot dismisses the previous lot's SOLD /
    // YOU GOT toast, so it never covers the bid controls while bidding.
    setCelebration(null);
    if (mode === "supabase") {
      setBidBusy(true);
      setError("");
      const at = Date.now();
      setOptimisticBid({ lotIndex: auction.index, playerId: user.id, amount, at });
      const res = await rpcPlaceAuctionBid(room.code, amount);
      setBidBusy(false);
      if (!res.ok) {
        setOptimisticBid(null);
        setError(bidErrorText(res.error));
        void loadSbAuction(); // roll back to server truth
        return;
      }
      setError("");
      setBidAmount(String(amount + 1));
      playCue("bid");
      void loadSbAuction(); // reconcile: server state replaces the optimistic bid
      return;
    }
    const r = getRoom(code); if (!r?.auction) return;
    const next = placeBid(r.auction, user.id, amount, Date.now());
    if ("error" in next) { setError(bidErrorText(next.error)); return; }
    setError("");
    setBidAmount(String(amount + 1));
    playCue("bid");
    upsertRoom({ ...r, auction: next }); refresh();
  };

  const runBattle = async () => {
    // Teams come from the auction wins, or from the draft picks.
    const picksMap = room.mode === "auction" ? auction?.wins : room.draft?.picks;
    if (!picksMap) return;
    if (room.mode === "auction" ? auction?.status !== "done" : room.draft?.status !== "complete") return;
    const players = room.players;
    const half = Math.ceil(players.length / 2);
    const teamAPlayers = players.slice(0, half), teamBPlayers = players.slice(half);
    const toFighters = (ps: typeof players): SimFighter[] => ps.flatMap((p) => (picksMap[p.id] || []).map((id) => { const c = getCharacter(id) || allCharacters().find((x) => x.id === id)!; return { id: c.id, name: c.name, universe: c.universe, stats: c.stats, abilities: c.abilities }; }));
    const teamA = toFighters(teamAPlayers), teamB = toFighters(teamBPlayers);
    if (!teamA.length || !teamB.length) { setError("Both teams need at least one character."); return; }
    const result = simulateBattle(teamA, teamB);
    const mvpId = [...teamA, ...teamB].find((f) => f.name === result.mvp.name)?.id || null;
    // Level-up detection: the current user's XP before the battle, so the
    // modal can fire when this battle pushes them over a level boundary.
    // Guests have no level — skip the check for them.
    const beforeXp = user && !user.isGuest
      ? mode === "supabase" ? (await fetchPlayerXp(user.id)) ?? 0 : statsForUser(user.id).xp
      : null;
    const goToBattle = async (battleId: string) => {
      if (beforeXp === null || !user) { router.push(`/battle/${battleId}`); return; }
      const afterXp = mode === "supabase" ? (await fetchPlayerXp(user.id)) ?? beforeXp : statsForUser(user.id).xp;
      const lvl = detectLevelUp(beforeXp, afterXp);
      if (lvl) setLevelUp({ level: lvl, xp: afterXp, battleId });
      else router.push(`/battle/${battleId}`);
    };
    // One battle per room, local mode (mirrors the Supabase 0022 rule): a
    // second RUN BATTLE click reuses the first battle instead of recording
    // a second one (defect 1: double history rows, double XP).
    if (mode === "local") {
      const existing = getBattles().find((b) => b.roomCode === room.code);
      if (existing) { await goToBattle(existing.id); return; }
    }
    if (mode === "supabase") {
      setBusy(true);
      const created = await rpcCreateBattle(room.code, room.mode, result.seed, teamAPlayers.map((p) => p.id), teamBPlayers.map((p) => p.id), teamA.map((f) => f.id), teamB.map((f) => f.id));
      if (!created.ok || !created.data?.battle_id) { setBusy(false); setError(`Could not create the battle in Supabase: ${created.error || "unknown error"}`); return; }
      // 0022: a room has exactly one battle — a second caller gets the
      // first caller's row back with already_exists:true instead of a
      // second row. Use that id and keep going: the record/complete calls
      // below either finish a still-pending battle, or return the
      // already-* errors that mean the first caller already finished it.
      const createdData = created.data as { battle_id?: string; already_exists?: boolean };
      const battleId = createdData.battle_id!;
      const reusedExistingBattle = createdData.already_exists === true;
      const recorded = await rpcRecordBattleRounds(battleId, result.rounds.map((r) => ({ round: r.round, text: r.text, aScore: r.aScore, bScore: r.bScore })));
      if (!recorded.ok && recorded.error !== "rounds-already-recorded") { setBusy(false); setError(`Battle created but rounds could not be stored: ${recorded.error}${reusedExistingBattle ? " (reusing the existing battle for this room)" : ""}`); return; }
      const done = await rpcCompleteBattle(battleId, result.winner, result.aPoints, result.bPoints, mvpId, result.explanation);
      setBusy(false);
      if (!done.ok && done.error !== "already-complete") { setError(`Battle result could not be recorded: ${done.error}`); return; }
      await updateRoomInDb(room.code, { status: "finished" });
      await goToBattle(battleId);
      return;
    }
    const battle = { id: `battle-${Date.now().toString(36)}`, roomCode: room.code, mode: room.mode, createdAt: new Date().toISOString(), teamA: { name: teamAPlayers.map((p) => p.name).join(" & "), playerIds: teamAPlayers.map((p) => p.id), characterIds: teamA.map((f) => f.id) }, teamB: { name: teamBPlayers.map((p) => p.name).join(" & "), playerIds: teamBPlayers.map((p) => p.id), characterIds: teamB.map((f) => f.id) }, winner: result.winner, aPoints: result.aPoints, bPoints: result.bPoints, mvp: result.mvp.name, seed: result.seed, rounds: result.rounds.map((r) => ({ round: r.round, text: r.text })), explanation: result.explanation };
    saveBattles([battle, ...getBattles()]);
    upsertRoom({ ...room, status: "finished" });
    await goToBattle(battle.id);
  };

  const teamStats = (playerIds: string[], picksMap: Record<string, string[]> | undefined = draft?.picks) => {
    const chars = playerIds.flatMap((id) => (picksMap?.[id] || []).map((cid) => allCharacters().find((c) => c.id === cid)!).filter(Boolean));
    return { chars, avg: teamAverage(chars.map((c) => c.stats)), power: Math.round(chars.reduce((a, c) => a + overallRating(c.stats), 0) * 10) / 10, synergy: teamSynergy(chars.map((c) => c.universe), chars.map((c) => c.abilities)), cost: chars.reduce((a, c) => a + (c.price || 0), 0) };
  };

  const copyLink = async () => { try { await navigator.clipboard.writeText(`${window.location.origin}/room/${room.code}`); setCopied(true); playCue("copied"); setTimeout(() => setCopied(false), 2000); } catch { setCopied(false); } };
  /** Copy just the room code (the hero pill's copy button). */
  const copyCode = async () => { try { await navigator.clipboard.writeText(room.code); setCopiedCode(true); playCue("copied"); setTimeout(() => setCopiedCode(false), 2000); } catch { setCopiedCode(false); } };
  /** Open the invite modal (QR + Copy Link + Download QR) with its sound. */
  const openInvite = () => { playCue("invite"); setShowInvite(true); };
  /** Barely-there hover tick for the lobby's primary buttons. */
  const hoverTick = () => playCue("hover");
  /** Deterministic avatar colour for a player id (initials avatars). */
  const avatarColorFor = (id: string) => {
    let h = 0;
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
    return AVATAR_COLORS[h % AVATAR_COLORS.length];
  };
  /** Leave Room — real in both modes, then home. Never silently nothing.
   * Local: remove the leaver from the room's player list (host transfers
   * to the next remaining player); the last player out deletes the room.
   * Supabase: delete the caller's own room_players row — RLS policy
   * "leave room" (0001) permits `delete ... using (auth.uid() = user_id)`,
   * so this works for signed-in and anonymous (guest) users. There is no
   * server-side host transfer (no leave_room RPC): if the host leaves,
   * the rooms row keeps the departed host_id, so the remaining players
   * cannot start until a host-transfer RPC exists — rejoining by code
   * still works, like the Role Draft rooms. A failed delete still goes
   * home (the member row stays and rejoin works). */
  const leaveRoom = async () => {
    if (leaving) return;
    setLeaving(true);
    playCue("leave");
    if (!user) { router.push("/"); return; }
    if (mode === "supabase") {
      const sb = getSupabase();
      if (sb) {
        try { await sb.from("room_players").delete().eq("room_code", room.code).eq("user_id", user.id); } catch { /* still go home — rejoin by code keeps working */ }
      }
      router.push("/");
      return;
    }
    const r = getRoom(code);
    if (r) {
      const remaining = r.players.filter((p) => p.id !== user.id);
      if (remaining.length === 0) saveRooms(getRooms().filter((x) => x.code !== r.code));
      else upsertRoom({ ...r, players: remaining, hostId: r.hostId === user.id ? remaining[0].id : r.hostId });
    }
    router.push("/");
  };

  return (
    <>
    <div className="relative mx-auto max-w-7xl px-4 py-10">
      {/* Ambient pink/purple grading, like the reference: soft glows behind the content. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-24 right-0 h-96 w-96 rounded-full bg-[#EC4899]/15 blur-[120px]" />
        <div className="absolute top-1/3 -left-32 h-96 w-96 rounded-full bg-[#8B5CF6]/15 blur-[120px]" />
        <div className="absolute bottom-0 right-1/4 h-80 w-80 rounded-full bg-[#DB2777]/10 blur-[100px]" />
      </div>
      <div className="relative z-10">
      {/* Auction rooms: the current lot character's artwork is the page hero
          (dashboard banner art while in the lobby) — title on the left, the
          character large on the right, like the reference design. */}
      {room.mode === "auction" && !inLobby ? (
        <div className="relative rounded-3xl overflow-hidden border border-white/10 bg-[#151522]">
          {/* Atmospheric sparkles over the hero art. */}
          <div aria-hidden className="pointer-events-none absolute inset-0 z-10">
            <span className="absolute top-6 right-[30%] w-1.5 h-1.5 rounded-full bg-[#F9A8D4] pulse-glow" />
            <span className="absolute bottom-8 right-[22%] w-1 h-1 rounded-full bg-[#A78BFA] pulse-glow" />
            <span className="absolute top-10 right-[38%] w-1 h-1 rounded-full bg-[#38BDF8] pulse-glow" />
          </div>
          <div className="relative flex items-stretch">
            <div className="flex-1 min-w-0 px-5 sm:px-8 py-7 sm:py-9">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <h1 className="gaming-title text-3xl sm:text-4xl">{roomTitle}</h1>
                <button onClick={copyLink} className="glass rounded-lg px-4 py-2.5 text-sm font-bold flex items-center gap-2 shrink-0">{copied ? <Check size={16} className="text-green-400" /> : <Copy size={16} />} {copied ? "Copied!" : "Copy invite link"}</button>
                <button onClick={openInvite} className="glass rounded-lg px-4 py-2.5 text-sm font-bold flex items-center gap-2 shrink-0"><Share2 size={16} /> Invite Friends</button>
              </div>
              <p className="text-muted text-sm mt-2">Room code <span className="font-mono font-bold text-white tracking-widest">{room.code}</span> · Character Auction · {room.universe === "all" ? "Multiverse" : universeName(room.universe)} · Team size {room.teamSize} · {room.timerSec}s turns</p>
              <p className="text-xs text-gold mt-1 flex items-center gap-1"><Coins size={12} /> Starting balance ${auctionStartBalance} per player</p>
              {mode === "supabase" && <p className="text-xs text-green-300 mt-1">● Live room — picks and turns sync in realtime via Supabase{onlineUsers.length > 0 ? ` · ${onlineUsers.length} online` : ""}</p>}
              {mode === "local" && <p className="text-xs text-amber-300 mt-1">Local demo room — visible only in this browser.{onlineUsers.length > 0 ? ` · ${onlineUsers.length} online` : ""}</p>}
            </div>
            <div className="relative w-44 sm:w-72 shrink-0">
              <Image src={lotChar?.image || "/images/dashboard-heroes.jpg"} alt="" fill priority className="object-cover object-top" sizes="288px" />
              <div className="absolute inset-0 bg-gradient-to-r from-[#151522] via-[#151522]/20 to-transparent" />
              <div className="absolute inset-0 bg-gradient-to-t from-[#151522]/50 via-transparent to-transparent" />
              <div className="absolute inset-0" style={{ boxShadow: `inset 0 0 70px ${auraColor}55` }} />
            </div>
          </div>
        </div>
      ) : inLobby ? (
        /* Battle Lobby UI — the supplied vanilla design, ported and scoped
           under .sdx-lobby (spydex-lobby.css): its own topbar (the global
           Navbar is hidden on /room/*, so this is the sole header), the
           red-moon hero with flanking roster portraits, the Players panel
           with invite slots, and the bottom action row. Every control is
           wired to the real room/backend — no sample data, no demo note.
           The draft board / auction lot / battle sections below are
           untouched. */
        <div className="sdx-lobby">
          <motion.div variants={lobbyContainer} initial={reduce ? false : "hidden"} animate="show" className="lobby-shell">
            {/* Topbar: back home, brand, share, settings, leave. Back
                goes home (the app's behaviour — the supplied demo maps
                back to leave). */}
            <motion.div variants={lobbyItem} className="topbar">
              <div className="brand-group">
                <button type="button" className="icon-button" onClick={() => { playCue("click"); router.push("/"); }} aria-label="Back to home"><ArrowLeft className="sdx-ic" /></button>
                <div className="brand"><Logo compact /></div>
              </div>
              <div className="header-actions">
                <button type="button" className="icon-button" onClick={() => void copyLink()} aria-label="Share invite link" title="Copy invite link">{copied ? <Check className="sdx-ic" /> : <Share2 className="sdx-ic" />}</button>
                <button type="button" className="icon-button" onClick={() => { playCue("click"); setShowSettings(true); }} aria-label="Room settings" title="Room settings"><Settings className="sdx-ic" /></button>
                <button type="button" className="leave-button button" onClick={() => { playCue("click"); setShowLeaveConfirm(true); }} disabled={leaving} onMouseEnter={hoverTick}><LogOut className="sdx-ic" /> Leave Room</button>
              </div>
            </motion.div>
            {/* Hero: the original red-moon + pagoda art is the .hero
                background (the supplied moon-castle strip is not copied
                — the moon is in this crop); flanking roster portraits in
                the supplied band-crop composition, masked at the inner
                edge by the scoped CSS. */}
            <div className="hero">
              <motion.div aria-hidden animate={reduce ? undefined : { y: [0, -8, 0] }} transition={{ duration: 6, repeat: Infinity, ease: "easeInOut" }} className="hero-art hero-left">
                <Image src="/characters/sasuke-rinnegan.jpg" alt="" fill className="object-cover object-top" sizes="400px" />
              </motion.div>
              <motion.div aria-hidden animate={reduce ? undefined : { y: [0, -8, 0] }} transition={{ duration: 6, repeat: Infinity, ease: "easeInOut", delay: 0.8 }} className="hero-art hero-right">
                <Image src="/characters/naruto-kcm.jpg" alt="" fill className="object-cover object-top" sizes="400px" />
              </motion.div>
              <motion.div variants={lobbyItem} className="hero-content">
                <div className="crown-mark"><span /><Crown className="sdx-ic" fill="currentColor" /><span /></div>
                <h1 className="sdx-h1">{roomTitleSdx}</h1>
                <div className="code-row">
                  <span className="flourish" aria-hidden>✦</span>
                  <button type="button" className="room-code" onClick={() => void copyCode()} aria-label="Copy room code" title="Copy room code"><span>Room Code:</span> <strong>{room.code}</strong>{copiedCode ? <Check className="sdx-ic" /> : <Copy className="sdx-ic" />}</button>
                  <span className="flourish" aria-hidden>✦</span>
                </div>
                <div className="match-meta">
                  <span><Zap className="sdx-ic" /> {modeLabel}</span>
                  <span><Layers className="sdx-ic" /> {room.universe === "all" ? "Multiverse" : universeName(room.universe)}</span>
                  <span><Users className="sdx-ic" /> Team Size: <b>{room.teamSize}</b></span>
                  <span><Timer className="sdx-ic" /> Turn: <b>{room.timerSec}s</b></span>
                </div>
                {room.mode === "auction" && <p className="text-xs text-gold mt-1 flex items-center justify-center gap-1"><Coins size={12} /> Starting balance ${auctionStartBalance} per player</p>}
                <div className="live-line">
                  <svg aria-hidden viewBox="0 0 42 14" className="pulse" fill="none" stroke="currentColor"><polyline points="1,7 9,7 13,2 17,12 21,7 28,7 32,4 36,7 41,7" /></svg>
                  <span className="live-status">
                    <span className="status-dot" />
                    <strong>{mode === "supabase" ? "Live Room" : "Local demo room"}</strong>
                    <span className="status-detail"> — {mode === "supabase" ? "Picks and turns sync in real-time via Supabase" : "visible only in this browser"}</span>{" "}
                    <span className="status-sep">·</span> {onlineUsers.length} Online
                  </span>
                  <svg aria-hidden viewBox="0 0 42 14" className="pulse" fill="none" stroke="currentColor"><polyline points="1,7 9,7 13,2 17,12 21,7 28,7 32,4 36,7 41,7" /></svg>
                </div>
              </motion.div>
            </div>
            {/* Players panel — the supplied design: head, roster with a
                pagoda/mountains crop of the same original hero art on the
                right, invite slots, bottom action row. */}
            <motion.div variants={lobbyItem} className="lobby-panel">
              <div className="panel-head">
                <h2><Users className="sdx-ic" /> Players ({room.players.length}/{room.playerLimit})</h2>
                {isHost && mode === "local" && <button type="button" className="button" onClick={() => { playCue("click"); addBot(); }} style={{ padding: "6px 12px", fontSize: 12 }}><Bot className="sdx-ic" /> Add AI opponent</button>}
                {isHost && mode === "supabase" && <p><Info className="sdx-ic" /> AI opponents are local-mode only — invite real players with the code above.</p>}
              </div>
              <div className="roster-body">
                <div className="roster">
                  <AnimatePresence>
                    {room.players.map((p) => {
                      const isHostCard = p.id === room.hostId;
                      const isOnline = onlineUsers.some((o) => o.userId === p.id);
                      const avUrl = p.id === user?.id ? user.avatarUrl ?? null : null;
                      return (
                        <motion.div key={p.id} layout initial={reduce ? false : { opacity: 0, scale: 0.92, y: 10 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={reduce ? undefined : { opacity: 0, scale: 0.9 }} transition={{ type: "spring", stiffness: 260, damping: 22 }} whileHover={reduce ? undefined : { y: -2 }} className="player-card">
                          <UserAvatar name={p.name} color={p.id === user?.id ? user.avatarColor : avatarColorFor(p.id)} avatarUrl={avUrl} size={56} className={avUrl ? "player-avatar" : "player-avatar initial-avatar"} />
                          <div className="player-info">
                            <div className="player-name">
                              {isHostCard && <Crown className="sdx-ic" />}
                              <span>{p.name}</span>
                              {isHostCard && <span className="host-label">(Host)</span>}
                            </div>
                            <div className={`player-online ${isOnline ? "" : "offline"}`}>
                              <span className="status-dot" />
                              {isOnline ? "Online" : p.isBot ? "AI" : "Offline"}
                              {activeId === p.id && " · drafting…"}
                            </div>
                          </div>
                        </motion.div>
                      );
                    })}
                  </AnimatePresence>
                  {Array.from({ length: Math.max(0, room.playerLimit - room.players.length) }, (_, i) => (
                    /* Entrance is one-shot; the glow pulse lives on a decorative
                       overlay span (an infinite framer animate on the button itself
                       re-runs the entrance scale forever and never settles). */
                    <motion.button key={`invite-seat-${i}`} type="button" onClick={openInvite} onMouseEnter={hoverTick} initial={reduce ? false : { opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.4, delay: i * 0.08 }} whileHover={reduce ? undefined : { y: -2 }} className="empty-card">
                      {!reduce && <span aria-hidden className="pointer-events-none absolute inset-0 rounded-2xl animate-pulse" style={{ boxShadow: "0 0 22px rgba(139,92,246,0.35)" }} />}
                      <span className="empty-icon"><Plus className="sdx-ic" /></span>
                      <span><strong>Invite a Player</strong><small>Share the room code to join</small></span>
                    </motion.button>
                  ))}
                </div>
                <div className="roster-art" aria-hidden />
              </div>
              <div className="panel-actions">
                <div className="invite-actions">
                  <button type="button" className="button" onClick={() => void copyLink()} onMouseEnter={hoverTick}>{copied ? <Check className="sdx-ic" /> : <Copy className="sdx-ic" />} {copied ? "Copied!" : "Copy Invite Link"}</button>
                  <button type="button" className="button" onClick={openInvite} onMouseEnter={hoverTick}><Share2 className="sdx-ic" /> Invite Friends</button>
                  <button type="button" className="button" onClick={openInvite} onMouseEnter={hoverTick}><QrCode className="sdx-ic" /> Show QR Code</button>
                </div>
                <div className="universe-art" title={room.universe === "all" ? "Multiverse" : universeName(room.universe)}>
                  {universeChips.map((u) => (
                    <span key={u.id} title={u.name} aria-label={u.name} className="flex items-center justify-center w-9 h-9 rounded-full text-[11px] font-black text-white ring-1 ring-white/25 shrink-0" style={{ background: u.color }}>{initials(u.name)}</span>
                  ))}
                  {room.universe !== "all" && <span className="text-xs font-bold text-muted ml-1">{universeName(room.universe)}</span>}
                </div>
                {authLoading ? <p className="text-sm text-muted" style={{ flex: 1.04, textAlign: "center" }}>Loading…</p> : isHost ? (
                  /* START is host-only; the ≥2-player rule lives in start()
                     (clicking with 1 player shows the error below). The glow
                     pulse is a decorative overlay span, never the button's
                     own animate — that blocked clicks before. */
                  <motion.button onClick={() => { playCue("start-draft"); void start(); }} disabled={busy} onMouseEnter={hoverTick} whileHover={reduce ? undefined : { y: -2 }} whileTap={{ scale: 0.97 }} className="start-button" title={room.players.length < 2 ? "Need at least 2 players — add an AI opponent or invite a friend." : undefined}>
                    {!reduce && !busy && <span aria-hidden className="pointer-events-none absolute inset-0 animate-pulse" style={{ boxShadow: "0 0 44px rgba(168,85,247,0.6)", borderRadius: "1.2cqw 0.55cqw 1.2cqw 0.55cqw" }} />}
                    <Play className="sdx-ic" /> <span>{room.mode === "auction" ? "START AUCTION" : "START DRAFT"}</span> <span aria-hidden>»</span>
                  </motion.button>
                ) : !isMember ? (
                  user ? (
                    <button type="button" className="start-button" onClick={() => { playCue("click"); void joinRoom(); }} disabled={busy} onMouseEnter={hoverTick}><Users className="sdx-ic" /> {busy ? "JOINING…" : "JOIN THIS ROOM"}</button>
                  ) : (
                    <div style={{ flex: 1.04, display: "flex", flexDirection: "column", gap: 8 }}>
                      <Link href="/login" className="button" style={{ padding: "10px 14px", fontSize: 14, textDecoration: "none" }}>Log in to join this room</Link>
                      <button type="button" className="button" onClick={() => { playCue("click"); void joinAsGuest(); }} disabled={guestJoining} onMouseEnter={hoverTick} style={{ padding: "10px 14px", fontSize: 14 }}><Users className="sdx-ic" /> {guestJoining ? "JOINING AS GUEST…" : "Play as Guest"}</button>
                    </div>
                  )
                ) : <p className="text-sm text-muted" style={{ flex: 1.04, textAlign: "center" }}>Waiting for the host to start the {room.mode === "auction" ? "auction" : "draft"}…</p>}
              </div>
              {error && <p className="text-sm text-red-400 w-full">{error}</p>}
            </motion.div>
          </motion.div>
          {/* Room settings — read-only, real values (the supplied demo's
              settings dialog showed sample data; this one shows the room). */}
          {showSettings && (
            <>
              <div className="sdx-modal-overlay" onClick={() => setShowSettings(false)} aria-hidden />
              <div className="sdx-modal" role="dialog" aria-modal="true" aria-label="Room settings">
                <div className="sdx-modal-head">
                  <h2>Room Settings</h2>
                  <button type="button" className="icon-button" onClick={() => setShowSettings(false)} aria-label="Close settings"><X className="sdx-ic" /></button>
                </div>
                <div className="sdx-modal-body">
                  <dl className="sdx-settings-list">
                    <div><dt>Game mode</dt><dd>{modeLabel}</dd></div>
                    <div><dt>Anime universe</dt><dd>{room.universe === "all" ? "Multiverse" : universeName(room.universe)}</dd></div>
                    <div><dt>Team size</dt><dd>{room.teamSize}</dd></div>
                    <div><dt>Player limit</dt><dd>{room.playerLimit}</dd></div>
                    <div><dt>Turn timer</dt><dd>{room.timerSec}s</dd></div>
                    <div><dt>Visibility</dt><dd>{room.isPublic ? "Public — Listed on Join" : "Private"}</dd></div>
                  </dl>
                  <p>Room settings are set when the room is created and can’t be changed from the lobby.</p>
                </div>
              </div>
            </>
          )}
          {/* Leave Room — confirm first (the supplied demo left
              immediately; the app confirms, then runs the real leave). */}
          {showLeaveConfirm && (
            <>
              <div className="sdx-modal-overlay" onClick={() => setShowLeaveConfirm(false)} aria-hidden />
              <div className="sdx-modal" role="dialog" aria-modal="true" aria-label="Leave room?">
                <div className="sdx-modal-head">
                  <h2>Leave Room?</h2>
                  <button type="button" className="icon-button" onClick={() => setShowLeaveConfirm(false)} aria-label="Close"><X className="sdx-ic" /></button>
                </div>
                <div className="sdx-modal-body">
                  <p>You’ll leave this room and go back home. You can rejoin anytime with the room code.</p>
                  <button type="button" className="button" data-testid="confirm-leave" onClick={() => { setShowLeaveConfirm(false); void leaveRoom(); }} disabled={leaving}>Leave Room</button>
                  <button type="button" className="button" onClick={() => setShowLeaveConfirm(false)}>Stay</button>
                </div>
              </div>
            </>
          )}
        </div>
      ) : (
        /* Compact header once the draft/auction is running or done — the
           lobby hero belongs to the lobby state only. */
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="gaming-title text-3xl sm:text-4xl">{roomTitle}</h1>
            <p className="text-muted text-sm mt-1">Room code <span className="font-mono font-bold text-white tracking-widest">{room.code}</span> · {modeLabel} · {room.universe === "all" ? "Multiverse" : universeName(room.universe)} · Team size {room.teamSize} · {room.timerSec}s turns</p>
            {mode === "supabase" && <p className="text-xs text-green-300 mt-1">● Live room — picks and turns sync in realtime via Supabase{onlineUsers.length > 0 ? ` · ${onlineUsers.length} online` : ""}</p>}
            {mode === "local" && <p className="text-xs text-amber-300 mt-1">Local demo room — visible only in this browser.{onlineUsers.length > 0 ? ` · ${onlineUsers.length} online` : ""}</p>}
          </div>
          <button onClick={copyLink} className="glass rounded-lg px-4 py-2.5 text-sm font-bold flex items-center gap-2">{copied ? <Check size={16} className="text-green-400" /> : <Copy size={16} />} {copied ? "Copied!" : "Copy invite link"}</button>
          <button onClick={openInvite} className="glass rounded-lg px-4 py-2.5 text-sm font-bold flex items-center gap-2"><Share2 size={16} /> Invite Friends</button>
        </div>
      )}

      {/* Players — glass panel, only once the draft/battle is running.
          In the lobby the supplied .lobby-panel above shows the roster
          instead. Same cards as before: real avatar, crown + (Host),
          Online / AI / drafting… states, dashed invite seats. */}
      {!inLobby && (
      <motion.div variants={lobbyContainer} initial={reduce ? false : "hidden"} animate="show" className="glass rounded-2xl p-5 mt-6" style={{ borderColor: "rgba(139,92,246,0.45)", boxShadow: "0 0 40px rgba(139,92,246,0.15)" }}>
        <div className="flex flex-wrap justify-between gap-3 items-center">
          <h2 className="font-black flex items-center gap-2"><Users size={18} className="text-accent" /> Players ({room.players.length}/{room.playerLimit})</h2>
          {room.status === "lobby" && inLobby && isHost && mode === "local" && <button onClick={() => { playCue("click"); addBot(); }} className="text-sm font-bold bg-white/10 rounded-lg px-3 py-2 flex items-center gap-1.5"><Bot size={16} /> Add AI opponent</button>}
          {room.status === "lobby" && inLobby && isHost && mode === "supabase" && <p className="text-xs text-muted">AI opponents are local-mode only — invite real players with the code above.</p>}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mt-4">
          <AnimatePresence>
            {room.players.map((p) => {
              const isHostCard = p.id === room.hostId;
              const isOnline = onlineUsers.some((o) => o.userId === p.id);
              return (
                <motion.div key={p.id} layout initial={reduce ? false : { opacity: 0, scale: 0.92, y: 10 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={reduce ? undefined : { opacity: 0, scale: 0.9 }} transition={{ type: "spring", stiffness: 260, damping: 22 }} whileHover={reduce ? undefined : { y: -2 }} className={`relative overflow-hidden rounded-2xl border p-4 flex items-center gap-3 ${isHostCard ? "border-[#8B5CF6]/60 bg-gradient-to-r from-[#8B5CF6]/25 via-[#151522] to-[#151522] shadow-[0_0_28px_rgba(139,92,246,0.3)]" : activeId === p.id ? "border-[#38BDF8]/50 bg-white/5" : "border-white/10 bg-white/5"}`}>
                  {isHostCard && <Crown aria-hidden size={64} className="absolute -right-2 top-1/2 -translate-y-1/2 text-gold opacity-10 pointer-events-none" />}
                  <UserAvatar name={p.name} color={p.id === user?.id ? user.avatarColor : avatarColorFor(p.id)} avatarUrl={p.id === user?.id ? user.avatarUrl ?? null : null} size={56} className="ring-2 ring-white/10" />
                  <div className="min-w-0 flex-1 relative">
                    <div className="font-black flex items-center gap-1.5 truncate">
                      {isHostCard && <Crown size={15} className="text-gold shrink-0" />}
                      <span className="truncate">{p.name}</span>
                      {isHostCard && <span className="text-accent shrink-0">(Host)</span>}
                    </div>
                    <div className="text-sm mt-0.5">
                      {isOnline ? <span className="text-green-400 font-bold">● Online</span> : !p.isBot ? <span className="text-muted font-bold">○ Offline</span> : null}
                      {p.isBot && <span className="text-muted font-bold"> · AI</span>}
                      {activeId === p.id && <span className="text-accent font-bold"> · drafting…</span>}
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
          {inLobby && Array.from({ length: Math.max(0, room.playerLimit - room.players.length) }, (_, i) => (
            /* Entrance is one-shot; the glow pulse lives on a decorative
               overlay span (an infinite framer animate on the button itself
               re-runs the entrance scale forever and never settles). */
            <motion.button key={`invite-seat-${i}`} type="button" onClick={openInvite} onMouseEnter={hoverTick} initial={reduce ? false : { opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.4, delay: i * 0.08 }} whileHover={reduce ? undefined : { y: -2 }} className="relative rounded-2xl border-2 border-dashed border-[#8B5CF6]/50 bg-[#8B5CF6]/[0.06] p-4 flex items-center gap-3 text-left hover:border-[#8B5CF6]/80 hover:bg-[#8B5CF6]/[0.12]">
              {!reduce && <span aria-hidden className="pointer-events-none absolute inset-0 rounded-2xl animate-pulse" style={{ boxShadow: "0 0 22px rgba(139,92,246,0.35)" }} />}
              <span className="relative flex items-center justify-center w-14 h-14 shrink-0 rounded-full border-2 border-[#C084FC]/70 bg-[#8B5CF6]/15 text-[#E9D5FF]"><Plus size={26} /></span>
              <span className="relative min-w-0">
                <span className="block font-black text-base">Invite a Player</span>
                <span className="block text-sm text-muted mt-0.5">Share the room code to join</span>
              </span>
            </motion.button>
          ))}
        </div>
        {room.status === "lobby" && inLobby && (
          <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-white/10 pt-5">
            <button onClick={() => void copyLink()} onMouseEnter={hoverTick} className="glass rounded-lg px-4 py-2.5 text-sm font-bold flex items-center gap-2 hover:bg-white/15 transition w-full sm:w-auto justify-center">{copied ? <Check size={16} className="text-green-400" /> : <Copy size={16} />} {copied ? "Copied!" : "Copy Invite Link"}</button>
            <button onClick={openInvite} onMouseEnter={hoverTick} className="glass rounded-lg px-4 py-2.5 text-sm font-bold flex items-center gap-2 hover:bg-white/15 transition w-full sm:w-auto justify-center"><Share2 size={16} /> Invite Friends</button>
            <button onClick={openInvite} onMouseEnter={hoverTick} className="glass rounded-lg px-4 py-2.5 text-sm font-bold flex items-center gap-2 hover:bg-white/15 transition w-full sm:w-auto justify-center"><QrCode size={16} /> Show QR Code</button>
            <div className="flex items-center gap-1.5" title={room.universe === "all" ? "Multiverse" : universeName(room.universe)}>
              {universeChips.map((u) => (
                <span key={u.id} title={u.name} aria-label={u.name} className="flex items-center justify-center w-9 h-9 rounded-full text-[11px] font-black text-white ring-1 ring-white/25" style={{ background: u.color }}>{initials(u.name)}</span>
              ))}
              {room.universe !== "all" && <span className="text-xs font-bold text-muted ml-1">{universeName(room.universe)}</span>}
            </div>
            <div className="flex flex-wrap gap-3 items-center w-full sm:w-auto sm:ms-auto">
              {authLoading ? <p className="text-sm text-muted">Loading…</p> : isHost ? (
                <motion.button onClick={() => { playCue("start-draft"); void start(); }} disabled={busy} onMouseEnter={hoverTick} whileHover={reduce ? undefined : { y: -2 }} whileTap={{ scale: 0.97 }} className="relative gradient-bg rounded-xl px-6 sm:px-8 py-3.5 font-black flex items-center gap-2 disabled:opacity-50 w-full sm:w-auto justify-center text-base shadow-[0_0_30px_rgba(168,85,247,0.45)]">
                  {!reduce && !busy && <span aria-hidden className="pointer-events-none absolute inset-0 rounded-xl animate-pulse" style={{ boxShadow: "0 0 44px rgba(168,85,247,0.6)" }} />}
                  <Play size={18} className="relative" /> <span className="relative">{room.mode === "auction" ? "START AUCTION" : "START DRAFT"}</span> <span aria-hidden className="relative">»</span>
                </motion.button>
              ) : !isMember ? (
                <div className="flex flex-wrap gap-3 items-center">
                  {user ? <button onClick={() => { playCue("click"); void joinRoom(); }} disabled={busy} className="gradient-bg rounded-lg px-6 py-2.5 font-black flex items-center gap-2 disabled:opacity-50"><Users size={16} /> {busy ? "JOINING…" : "JOIN THIS ROOM"}</button> : (
                    <>
                      <Link href="/login" className="gradient-bg rounded-lg px-6 py-2.5 font-black">Log in to join this room</Link>
                      <button onClick={() => { playCue("click"); void joinAsGuest(); }} disabled={guestJoining} className="bg-white/10 rounded-lg px-6 py-2.5 font-black flex items-center gap-2 disabled:opacity-50"><Users size={16} /> {guestJoining ? "JOINING AS GUEST…" : "Play as Guest"}</button>
                    </>
                  )}
                </div>
              ) : <p className="text-sm text-muted">Waiting for the host to start the {room.mode === "auction" ? "auction" : "draft"}…</p>}
            </div>
            {error && <p className="text-sm text-red-400 w-full">{error}</p>}
          </div>
        )}
      </motion.div>
      )}
      <InviteFriendsModal open={showInvite} onClose={() => setShowInvite(false)} inviteUrl={`${typeof window !== "undefined" ? window.location.origin : ""}/room/${room.code}`} roomCode={room.code} />

      {/* Draft */}
      {draft && draft.status === "drafting" && room.mode !== "auction" && (
        <div className="mt-6">
          <div className="glass rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-black text-lg">{draft.paused ? "Draft paused" : isMyTurn ? "Your turn — pick a character!" : `${room.players.find((p) => p.id === activeId)?.name || ""}'s turn`}</div>
              <p className="text-sm text-muted">Round {draft.round}/{draft.totalRounds} · Snake order: {roundOrder(draft.turnOrder, draft.round).map((id) => room.players.find((p) => p.id === id)?.name).join(" → ")}</p>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono font-bold text-xl">{Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}</span>
              {isHost && <button onClick={togglePause} className="bg-white/10 rounded-lg px-3 py-2 text-sm font-bold flex items-center gap-1.5">{draft.paused ? <Play size={15} /> : <Pause size={15} />} {draft.paused ? "Resume" : "Pause"}</button>}
            </div>
          </div>
          {error && <p className="text-sm text-red-400 mt-3">{error}</p>}
          {room.mode === "budget" && draft && user && (
            <>
              <div className="glass rounded-2xl p-5 mt-4">
                <div className="flex items-baseline justify-between">
                  <h3 className="font-black tracking-wide">YOUR DRAFT BUDGET</h3>
                  <span className="text-3xl font-black text-accent">${BUDGET_AMOUNT}</span>
                </div>
                <div className="grid grid-cols-3 gap-3 mt-4">
                  <div className="bg-white/5 rounded-xl p-3"><div className="text-xl font-black text-green-400">${spentFor(draft, user.id)}</div><div className="text-xs text-muted font-bold mt-1">Spent</div></div>
                  <div className="bg-white/5 rounded-xl p-3"><div className="text-xl font-black">${remainingBudgetFor(draft, user.id)}</div><div className="text-xs text-muted font-bold mt-1">Remaining</div></div>
                  <div className="bg-white/5 rounded-xl p-3"><div className="text-xl font-black">{myPicks.length}/{room.teamSize}</div><div className="text-xs text-muted font-bold mt-1">Picks</div></div>
                </div>
                <p className="text-xs text-muted mt-3">Prices come from ratings ($2–$9). Picks that would break the budget — or leave too little to finish your team — are blocked.</p>
              </div>
            {/* Compact sticky budget strip (usability audit): the full panel
                above scrolls away on this long page, so Remaining / Picks /
                the turn timer stay visible while browsing the grid. Sticks
                just under the fixed 66px header. aria-live announces the
                Remaining value when a pick changes it. */}
            <div className="sticky top-[10px] z-30 glass-strong rounded-2xl px-4 py-2.5 mt-4 flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm font-bold">Remaining <b aria-live="polite" className="text-accent">${remainingBudgetFor(draft, user.id)}</b></span>
              <span className="text-sm font-bold">Picks {myPicks.length}/{room.teamSize}</span>
              <span className="text-sm font-bold">Spent ${spentFor(draft, user.id)} / ${BUDGET_AMOUNT}</span>
              <span className="font-mono font-bold">{Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}</span>
            </div>
            </>
          )}
          <div className="flex flex-col sm:flex-row gap-3 mt-4">
            <div className="relative flex-1"><Search size={16} className="absolute left-3 top-3 text-muted" /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search characters…" className="w-full bg-white/5 border border-white/10 rounded-lg pl-9 pr-3 py-2.5" /></div>
            <select value={universe} onChange={(e) => setUniverse(e.target.value)} className="bg-white/5 border border-white/10 rounded-lg px-3 py-2.5"><option value="all">All universes</option>{[...new Set(allCharacters().map((c) => c.universe))].map((u) => <option key={u} value={u}>{universeName(u)}</option>)}</select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mt-4">
            {pool.map((c) => {
              const pickErr = user && draft ? validatePick(draft, user.id, c.id) : null;
              const unaffordable = pickErr === "over-budget" || pickErr === "budget-incomplete";
              return <CharacterCard key={c.id} c={c} picked={draft.pickedCharacterIds.includes(c.id)} disabled={!isMyTurn || draft.paused || busy || unaffordable} onPick={() => pick(c.id)} />;
            })}
          </div>
          {pool.length === 0 && <p className="text-muted text-sm mt-4">No characters match that search.</p>}
          <div className="glass rounded-2xl p-5 mt-6" style={{ borderColor: "rgba(139,92,246,0.45)" }}>
            <h3 className="font-black flex items-center gap-2"><Users size={16} className="text-accent" /> Your team ({myPicks.length}/{room.teamSize}){room.mode === "budget" && draft && user ? <span className="text-sm text-muted font-bold"> · Spent ${spentFor(draft, user.id)} / ${BUDGET_AMOUNT} · ${remainingBudgetFor(draft, user.id)} left</span> : ""}</h3>
            <TeamSlots ids={myPicks} size={room.teamSize} accent="purple" amounts={room.mode === "budget" ? (id) => allCharacters().find((x) => x.id === id)?.price ?? null : undefined} />
          </div>
        </div>
      )}

      {/* Character Auction — live lot */}
      {room.mode === "auction" && auction && auction.status === "running" && lotChar && (
        <div className="mt-6">
          <div className="relative overflow-hidden rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3 border border-[#C084FC]/60 bg-gradient-to-r from-[#8B5CF6] via-[#A855F7] to-[#EC4899] shadow-[0_0_45px_rgba(168,85,247,0.45)]">
            <div>
              <div className="font-black text-lg flex items-center gap-2"><Gavel size={20} className="text-gold" /> Lot {auction.index + 1}/{auction.pool.length} — {lotChar.name} is up for auction</div>
              <p className="text-sm text-white/85">Highest bidder wins when the timer ends. A bid in the last 5s extends the lot by 5s. Money leaves the winner&apos;s balance only when the lot closes.</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => { const next = !prefs.sound; setSound(next); if (next) playCue("click"); }}
                aria-label={prefs.sound ? "Mute sound effects" : "Unmute sound effects"}
                aria-pressed={prefs.sound}
                title={prefs.sound ? "Sound on — click to mute" : "Sound off — click to unmute"}
                className="rounded-xl bg-[#09090F]/70 border border-white/25 p-2.5 text-white hover:bg-[#09090F]/90"
              >
                {prefs.sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
              </button>
              <div className={`flex items-center gap-2 rounded-xl bg-[#09090F]/70 border px-4 py-2 ${auctionSecondsLeft <= 5 ? "border-[#FF4567]/70 animate-pulse" : "border-white/25"}`}>
                <Timer size={18} className={auctionSecondsLeft <= 5 ? "text-danger" : "text-blush"} />
                <motion.span
                  animate={auctionSecondsLeft <= 5 ? { scale: [1, 1.18, 1] } : { scale: 1 }}
                  transition={auctionSecondsLeft <= 5 ? { repeat: Infinity, duration: 0.6 } : { duration: 0.2 }}
                  className={`font-num font-bold text-3xl inline-block ${auctionSecondsLeft <= 5 ? "text-danger" : "text-blush"}`}
                >
                  {Math.floor(auctionSecondsLeft / 60)}:{String(auctionSecondsLeft % 60).padStart(2, "0")}
                </motion.span>
              </div>
            </div>
            {/* Countdown progress: drains as the lot runs; red pulse under 5s. */}
            <div aria-hidden className={`absolute bottom-0 left-0 h-1 transition-[width] duration-500 ${auctionSecondsLeft <= 5 ? "bg-[#FF4567] animate-pulse" : "bg-gradient-to-r from-[#EC4899] via-[#E040FB] to-[#38BDF8]"}`} style={{ width: `${Math.max(0, Math.min(100, (auctionSecondsLeft / AUCTION_LOT_SECONDS) * 100))}%` }} />
          </div>
          {/* Lot reveal: the whole lot slides/fades in when a new lot starts
              (keyed on the lot index — a fresh mount per lot). Reduced motion
              collapses it to a still frame via MotionConfig. */}
          <motion.div
            key={`lot-${auction.index}`}
            initial={{ opacity: 0, x: 60 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ type: "spring", stiffness: 200, damping: 24 }}
            className="grid md:grid-cols-2 gap-4 mt-4"
          >
            <div className="rounded-2xl overflow-hidden flex" style={{ background: "linear-gradient(#17172A,#17172A) padding-box, linear-gradient(135deg, rgba(139,92,246,.75), rgba(236,72,153,.25) 45%, rgba(56,189,248,.4)) border-box", border: "1px solid transparent", boxShadow: `0 0 55px ${auraColor}4D` }}>
              <div className="relative w-44 sm:w-60 shrink-0">
                {lotChar.image ? (
                  <Image src={lotChar.image} alt={lotChar.name} fill className="object-cover object-top" sizes="240px" />
                ) : (
                  <div className="absolute inset-0 flex items-center justify-center font-black text-4xl" style={{ background: `linear-gradient(160deg, ${UNIVERSES.find((u) => u.id === lotChar.universe)?.color || "#8B5CF6"}, #1A1A2E)` }}>{lotChar.name.split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase()}</div>
                )}
                <div className="absolute inset-0 bg-gradient-to-r from-transparent via-transparent to-[#17172A]/60" />
                <div className="absolute inset-0" style={{ boxShadow: `inset 0 0 70px ${auraColor}66` }} />
              </div>
              <div className="flex-1 min-w-0 p-5 flex flex-col">
                <div className="text-xs font-bold text-accent uppercase tracking-wide">{universeName(lotChar.universe)}{lotChar.form ? ` · ${lotChar.form}` : ""}</div>
                <h3 className="text-3xl sm:text-4xl font-black mt-1 leading-tight">{lotChar.name}</h3>
                <div className="flex flex-wrap gap-2 mt-3">
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#8B5CF6]/20 border border-[#8B5CF6]/40 text-lavender px-2.5 py-1 text-sm font-bold"><Star size={13} /> Rating <b className="font-num text-white">{overallRating(lotChar.stats)}</b></span>
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-green-400/15 border border-green-400/30 text-green-300 px-2.5 py-1 text-sm font-bold"><Coins size={13} /> Starting bid <b className="font-num text-white">${AUCTION_STARTING_BID}</b></span>
                </div>
                <p className="text-sm text-silver mt-3">{lotChar.description}</p>
                <div className="space-y-2 mt-4">
                  <StatBar label="Attack" value={lotChar.stats.attack} color="#FF4567" icon={<Sword size={13} />} />
                  <StatBar label="Speed" value={lotChar.stats.speed} color="#38BDF8" icon={<Zap size={13} />} />
                  <StatBar label="Durability" value={lotChar.stats.durability} color="#00E89D" icon={<Shield size={13} />} />
                  <StatBar label="Abilities" value={lotChar.stats.abilities} color="#8B5CF6" icon={<Star size={13} />} />
                </div>
                <div className="flex flex-wrap gap-1.5 mt-4">{lotChar.abilities.slice(0, 3).map((a) => <span key={a} className="inline-flex items-center gap-1 text-xs bg-[#8B5CF6]/20 text-lavender rounded-full px-2.5 py-1">{abilityIcon(a)}{a}</span>)}</div>
              </div>
            </div>
            <div className="glass rounded-2xl p-5" style={{ background: "linear-gradient(#17172A,#17172A) padding-box, linear-gradient(135deg, rgba(139,92,246,.75), rgba(236,72,153,.25) 45%, rgba(56,189,248,.4)) border-box", border: "1px solid transparent", boxShadow: `0 0 55px ${auraColor}40` }}>
              <div className="flex items-baseline justify-between">
                <h3 className="font-black tracking-wide flex items-center gap-2"><Coins size={18} className="text-accent" /> YOUR AUCTION BALANCE</h3>
                <span className="text-4xl font-bold gradient-text-pink"><AnimatedNumber value={myAuctionBalance} prefix="$" /></span>
              </div>
              <div className="grid grid-cols-3 gap-3 mt-4">
                <div className="bg-white/5 rounded-xl p-3"><div className="text-xl font-black flex items-center gap-1.5"><Crown size={16} className="text-gold shrink-0" /><motion.span key={auction.highBid ? auction.highBid.amount : "none"} initial={{ scale: 1.35 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 300, damping: 15 }}>{auction.highBid ? `$${auction.highBid.amount}` : "—"}</motion.span></div><div className="text-xs text-muted font-bold mt-1">Highest bid{auction.highBid ? ` · ${room.players.find((p) => p.id === auction.highBid!.playerId)?.name || "Player"}` : ""}</div></div>
                <div className="bg-white/5 rounded-xl p-3"><div className="text-xl font-black flex items-center gap-1.5"><Coins size={16} className="text-green-400 shrink-0" />${auctionMin}</div><div className="text-xs text-muted font-bold mt-1">Minimum bid</div></div>
                <div className="bg-white/5 rounded-xl p-3"><div className="text-xl font-black flex items-center gap-1.5"><Users size={16} className="text-secondary shrink-0" />{myAuctionWins.length}/{AUCTION_TEAM_SIZE}</div><div className="text-xs text-muted font-bold mt-1">Your team</div></div>
              </div>
              <div className="flex gap-2 mt-4">
                <input type="number" min={auctionMin} max={myAuctionBalance} value={bidAmount} onChange={(e) => setBidAmount(e.target.value)} placeholder={`Min $${auctionMin}`} aria-label="Bid amount" className="flex-1 min-w-0 bg-white/5 border border-white/10 rounded-lg px-3 py-2.5 font-num font-bold text-lg" />
                <motion.button whileTap={{ scale: 0.94 }} onClick={() => void placeAuctionBid(Number(bidAmount) || auctionMin)} disabled={!canBid} className="gradient-bg rounded-lg px-6 py-2.5 font-black flex items-center gap-2 disabled:opacity-50 transition hover:-translate-y-0.5 hover:shadow-[0_8px_30px_rgba(224,64,251,0.45)]"><Gavel size={16} /> {bidBusy ? "BIDDING…" : "BID"}</motion.button>
              </div>
              <div className="flex flex-wrap gap-2 mt-2">
                <button onClick={() => { playCue("click"); setBidAmount(String(auctionMin)); }} className="text-xs font-bold bg-white/10 rounded-lg px-3 py-1.5">Min ${auctionMin}</button>
                <button onClick={() => { playCue("click"); setBidAmount(String(auctionMin + 5)); }} className="text-xs font-bold bg-white/10 rounded-lg px-3 py-1.5">+ $5 (${auctionMin + 5})</button>
                <button onClick={() => { playCue("click"); setBidAmount(String(auctionMin + 10)); }} className="text-xs font-bold bg-white/10 rounded-lg px-3 py-1.5">+ $10 (${auctionMin + 10})</button>
              </div>
              {error && <p role="alert" className="text-sm text-danger mt-3">{error}</p>}
              {auction.highBid && auction.highBid.playerId === user?.id && <p className="text-sm text-success mt-3">You are winning this lot at ${auction.highBid.amount}.</p>}
              <AnimatePresence>
                {outbidNotice && (
                  <motion.p
                    key={`outbid-${outbidNotice.amount}`}
                    initial={{ opacity: 0, y: -6, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0 }}
                    role="alert"
                    className="text-sm font-black text-danger bg-[#FF4567]/10 border border-[#FF4567]/40 rounded-lg px-3 py-2 mt-3"
                  >
                    Outbid! {outbidNotice.by} bid ${outbidNotice.amount} — raise to stay in the lot.
                  </motion.p>
                )}
              </AnimatePresence>
              {myAuctionWins.length >= AUCTION_TEAM_SIZE && <p className="text-sm text-gold mt-3">Your team is full — you can&apos;t bid any more.</p>}
              <div className="mt-4">
                <h4 className="text-xs font-black tracking-wide text-muted flex items-center gap-1.5"><Radio size={13} className="text-pink-deep" /> LIVE BIDS</h4>
                {auction.bids.length === 0 ? <p className="text-sm text-muted mt-2">No bids yet — the opening bid is ${AUCTION_STARTING_BID}.</p> : (
                  <div className="space-y-1 mt-2 max-h-28 overflow-y-auto">
                    {[...auction.bids].reverse().slice(0, 6).map((b) => (
                      <div key={`${b.playerId}-${b.amount}-${b.at}`} className="text-sm flex justify-between"><span>{room.players.find((p) => p.id === b.playerId)?.name || "Player"}{b.playerId === user?.id ? " (you)" : ""}</span><b>${b.amount}</b></div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </motion.div>
          <div className="grid md:grid-cols-2 gap-4 mt-4">
            <div className="glass rounded-2xl p-5" style={{ borderColor: "rgba(139,92,246,0.45)" }}>
              <h3 className="font-black flex items-center gap-2"><Users size={16} className="text-accent" /> Your team ({myAuctionWins.length}/{AUCTION_TEAM_SIZE}) · ${auctionStartBalance - myAuctionBalance} spent</h3>
              <TeamSlots ids={myAuctionWins} size={AUCTION_TEAM_SIZE} accent="purple" amounts={auctionAmountFor} />
            </div>
            <div className="glass rounded-2xl p-5" style={{ borderColor: "rgba(255,69,103,0.45)" }}>
              <h3 className="font-black flex items-center gap-2"><Bot size={16} className="text-danger" /> {auctionOpponent?.name || "Opponent"}&apos;s team ({auctionOpponent ? winsOf(auction, auctionOpponent.id).length : 0}/{AUCTION_TEAM_SIZE}) · ${auctionOpponent ? auctionStartBalance - balanceOf(auction, auctionOpponent.id) : 0} spent</h3>
              <TeamSlots ids={auctionOpponent ? winsOf(auction, auctionOpponent.id) : []} size={AUCTION_TEAM_SIZE} accent="red" amounts={auctionAmountFor} />
            </div>
          </div>
          {auction.history.length > 0 && (
            <div className="glass rounded-2xl p-5 mt-4">
              <h3 className="font-black">Auction history</h3>
              <div className="flex flex-wrap gap-2 mt-3">{auction.history.map((h, i) => { const c = allCharacters().find((x) => x.id === h.characterId); return <span key={`${h.characterId}-${i}`} className="bg-white/10 rounded-full px-3 py-1.5 text-sm font-bold">{c?.name || h.characterId} → {h.winnerId ? `${room.players.find((p) => p.id === h.winnerId)?.name || "Player"} $${h.amount}` : "unsold"}</span>; })}</div>
            </div>
          )}
        </div>
      )}

      {/* Auction complete → team analysis */}
      {room.mode === "auction" && auction && auction.status === "done" && (
        <div className="mt-6">
          <h2 className="text-2xl font-black">Auction Complete — Team Power Analysis</h2>
          <p className="text-sm text-muted mt-1">{auction.history.filter((h) => h.winnerId).length} characters sold · {auction.unsold.length} unsold{auction.unsold.length ? ` (${auction.unsold.map((id) => allCharacters().find((c) => c.id === id)?.name || id).join(", ")})` : ""}</p>
          <div className="grid md:grid-cols-2 gap-4 mt-4">
            {[room.players.slice(0, Math.ceil(room.players.length / 2)), room.players.slice(Math.ceil(room.players.length / 2))].map((group, gi) => {
              const s = teamStats(group.map((p) => p.id), auction.wins);
              const spent = group.reduce((sum, p) => sum + (auctionStartBalance - balanceOf(auction, p.id)), 0);
              return (
                <div key={gi} className="glass rounded-2xl p-5">
                  <h3 className="font-black">Team {gi === 0 ? "A" : "B"} — {group.map((p) => p.name).join(" & ")}</h3>
                  <div className="flex gap-6 mt-3 text-sm"><span>Total power <b className="text-lg">{s.power}</b></span><span>Avg rating <b className="text-lg">{s.avg}</b></span><span>Synergy <b className="text-lg">{s.synergy}/10</b></span><span>Spent <b className="text-lg">${spent} / ${auctionStartBalance}</b></span></div>
                  <div className="space-y-2 mt-4">
                    <StatBar label="Attack" value={Math.round(s.chars.reduce((a, c) => a + c.stats.attack, 0) / Math.max(1, s.chars.length))} color="#FF4567" />
                    <StatBar label="Speed" value={Math.round(s.chars.reduce((a, c) => a + c.stats.speed, 0) / Math.max(1, s.chars.length))} color="#38BDF8" />
                    <StatBar label="Durability" value={Math.round(s.chars.reduce((a, c) => a + c.stats.durability, 0) / Math.max(1, s.chars.length))} color="#00E89D" />
                    <StatBar label="Abilities" value={Math.round(s.chars.reduce((a, c) => a + c.stats.abilities, 0) / Math.max(1, s.chars.length))} />
                  </div>
                  <div className="flex flex-wrap gap-2 mt-4">{s.chars.map((c) => <span key={c.id} className="bg-white/10 rounded-full px-3 py-1 text-xs font-bold">{c.name} · {overallRating(c.stats)}</span>)}</div>
                </div>
              );
            })}
          </div>
          {error && <p className="text-sm text-red-400 mt-4">{error}</p>}
          {!battleReady && <p className="text-sm text-red-400 mt-4">Both teams need at least one character to battle.</p>}
          <button onClick={runBattle} disabled={busy || !battleReady} className="mt-6 gradient-bg glow rounded-xl px-8 py-3.5 font-black flex items-center gap-2 disabled:opacity-50"><Swords size={18} /> {busy ? "RECORDING BATTLE…" : "RUN BATTLE SIMULATION"}</button>
          <p className="text-xs text-muted mt-3">The simulator uses seeded rounds, speed edges, ability counters and synergy — the higher-rated team does not automatically win.{mode === "supabase" ? " The result is recorded in Supabase (create_battle → record_battle_rounds → complete_battle) and XP is awarded server-side, exactly once." : ""}</p>
        </div>
      )}

      {/* Draft complete → team analysis */}
      {draft && draft.status === "complete" && room.mode !== "auction" && (
        <div className="mt-6">
          <h2 className="text-2xl font-black">Draft Complete — Team Power Analysis</h2>
          <div className="grid md:grid-cols-2 gap-4 mt-4">
            {[room.players.slice(0, Math.ceil(room.players.length / 2)), room.players.slice(Math.ceil(room.players.length / 2))].map((group, gi) => {
              const s = teamStats(group.map((p) => p.id));
              return (
                <div key={gi} className="glass rounded-2xl p-5">
                  <h3 className="font-black">Team {gi === 0 ? "A" : "B"} — {group.map((p) => p.name).join(" & ")}</h3>
                  <div className="flex gap-6 mt-3 text-sm"><span>Total power <b className="text-lg">{s.power}</b></span><span>Avg rating <b className="text-lg">{s.avg}</b></span><span>Synergy <b className="text-lg">{s.synergy}/10</b></span>{room.mode === "budget" && <span>Cost <b className="text-lg">${s.cost} / ${BUDGET_AMOUNT}</b></span>}</div>
                  <div className="space-y-2 mt-4">
                    <StatBar label="Attack" value={Math.round(s.chars.reduce((a, c) => a + c.stats.attack, 0) / Math.max(1, s.chars.length))} color="#FF4567" />
                    <StatBar label="Speed" value={Math.round(s.chars.reduce((a, c) => a + c.stats.speed, 0) / Math.max(1, s.chars.length))} color="#38BDF8" />
                    <StatBar label="Durability" value={Math.round(s.chars.reduce((a, c) => a + c.stats.durability, 0) / Math.max(1, s.chars.length))} color="#00E89D" />
                    <StatBar label="Abilities" value={Math.round(s.chars.reduce((a, c) => a + c.stats.abilities, 0) / Math.max(1, s.chars.length))} />
                  </div>
                  <div className="flex flex-wrap gap-2 mt-4">{s.chars.map((c) => <span key={c.id} className="bg-white/10 rounded-full px-3 py-1 text-xs font-bold">{c.name} · {overallRating(c.stats)}</span>)}</div>
                </div>
              );
            })}
          </div>
          {error && <p className="text-sm text-red-400 mt-4">{error}</p>}
          <button onClick={runBattle} disabled={busy || !battleReady} className="mt-6 gradient-bg glow rounded-xl px-8 py-3.5 font-black flex items-center gap-2 disabled:opacity-50"><Swords size={18} /> {busy ? "RECORDING BATTLE…" : "RUN BATTLE SIMULATION"}</button>
          <p className="text-xs text-muted mt-3">The simulator uses seeded rounds, speed edges, ability counters and synergy — the higher-rated team does not automatically win.{mode === "supabase" ? " The result is recorded in Supabase (create_battle → record_battle_rounds → complete_battle) and XP is awarded server-side, exactly once." : ""}</p>
        </div>
      )}
      {levelUp && <LevelUpModal level={levelUp.level} xp={levelUp.xp} onClose={() => { const id = levelUp.battleId; setLevelUp(null); router.push(`/battle/${id}`); }} />}
      {/* Defect 8: the toast belongs to the lot that just closed (its
          lotIndex is the lot running when it was set) — it renders only
          while that lot is still current, so it can never linger over a
          later lot's bid controls. Its own 2.6 s / 4 s auto-dismiss
          (stable onClose above) clears it within its lot. */}
      {celebration?.kind === "you-got" && celebration.lotIndex === auction?.index && (() => { const c = allCharacters().find((x) => x.id === celebration.characterId); return c ? <YouGotModal character={c} amount={celebration.amount} onClose={dismissCelebration} /> : null; })()}
      {celebration?.kind === "sold" && celebration.lotIndex === auction?.index && (() => { const c = allCharacters().find((x) => x.id === celebration.characterId); return <SoldStamp characterName={c?.name || celebration.characterId} amount={celebration.amount} winnerName={celebration.winnerName || "Opponent"} onClose={dismissCelebration} />; })()}
    </div>
    </div>
    {/* Supplied anime footer (exact mode) — normal document flow after
        all page content, full-width outside the max-w-7xl container, so
        it appears only when the user scrolls to the end. The global
        Footer is hidden on /room/* (AppChrome), so there is no
        duplication. Everything above this line is untouched. */}
    <LobbyFooter />
  </>
  );
}
