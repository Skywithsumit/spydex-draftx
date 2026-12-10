"use client";
export const dynamic = "force-dynamic";
import { useEffect, useMemo, useState, useCallback, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { Copy, Check, Play, Pause, Swords, Bot, Search, Users, Timer, Crown, Coins, Star, Radio, Sparkles, Zap, Volume2, VolumeX, Share2, ArrowLeft, Layers, LogOut, Plus, QrCode, Settings, Info, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion, type Variants } from "framer-motion";
import { getRoom, getRooms, saveRooms, getSession, upsertRoom, saveBattles, getBattles, statsForUser, detectLevelUp, allCharacters, useBrowserValue, refreshStore, AVATAR_COLORS, initials, type Room, type User } from "@/lib/store";
import { useAuth, playAsGuest, guestNameForId } from "@/lib/auth";
import { fetchRoomByCode, dbRoomToRoom, updateRoomInDb, getSupabase, rpcMakeDraftPick, rpcCreateBattle, rpcRecordBattleRounds, rpcCompleteBattle, rpcCompleteAuctionResult, rpcRematchAuction, fetchAuctionState, rpcStartAuction, rpcPlaceAuctionBid, rpcPassAuctionLot, rpcCloseAuctionLot, rpcUseAuctionAbility, rpcLogAuctionInteraction, rpcSubmitAuctionVote, rpcCompleteAuctionResultAlternate, rpcGetAuctionVotes, fetchServerNowMs, fetchPlayerXp, type DbRoomRow, type DbRoomPlayerRow, type DbPickRow } from "@/lib/supabase";
import { subscribeToRoom, trackRoomPresence } from "@/lib/realtime";
import { buildDraftStateFromDb } from "@/lib/mode";
import { startDraft, activePlayer, applyPick, roundOrder, validatePick, affordablePicks, spentFor, remainingBudgetFor } from "@/lib/draft";
import { startAuction, placeBid, passLot, closeLot, minBid, balanceOf, winsOf, botNextBid, auctionTeams, teamOfSeatIndex, auctionSecondsLeft as calcAuctionSecondsLeft, serverClockOffsetMs, normalizeAuctionState, lotSecondsOf, AUCTION_STARTING_BID, AUCTION_FIRST_BID, AUCTION_INSUFFICIENT_CASH_WARNING, type AuctionState } from "@/lib/auction";
import { LOT_TRANSITION_MS, isLotTransitionActive, guardLotAction, shouldClearTransientForLot, auctionTurnBanner, lotRevealText, type LotActionSnapshot } from "@/lib/auction-ux";
import { computeAuctionResult, auctionTeamSynergy, applyPersistedAuctionResult } from "@/lib/auction-result";
import { CLASSIC_AUCTION_CONFIG, resolveAuctionConfig, selectAuctionPool, withPlayerCount, type AuctionModeConfig } from "@/lib/auction-modes";
import { applySteal, applyPlus5, applyInteraction, activeInteractionEffects, type InteractionId } from "@/lib/auction-abilities-engine";
import type { AuctionAbilityDef } from "@/lib/auction-abilities";
import { resolvePlayerVoting, castPlayerVote, validateHostJudgement, hostJudgementExplanation } from "@/lib/auction-result-methods";
import { isPracticeMatch, practiceResultText } from "@/lib/auction-practice";
import { simulateBattle, type SimFighter } from "@/lib/simulator";
import { overallRating, teamAverage, teamSynergy, BUDGET_AMOUNT } from "@/lib/rating";
import { getCharacter, universeName, universeColor, matchesCharacterSearch, UNIVERSES, ratingOf } from "@/lib/data";
import CharacterCard, { StatBar, initialsTextColor } from "@/components/CharacterCard";
import LevelUpModal from "@/components/LevelUpModal";
import AuctionAbilities from "@/components/AuctionAbilities";
import YouGotModal from "@/components/YouGotModal";
import SoldStamp from "@/components/SoldStamp";
import InviteFriendsModal from "@/components/qr/InviteFriendsModal";
import { SakuraSprig, ToriiGate } from "./LobbyArt";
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
            <div key={`empty-${i}`} className={`rounded-xl border border-dashed ${accent === "purple" ? "border-[#f2a0bc]/40" : "border-[#FF4567]/40"} bg-white/[0.03] aspect-[3/4] flex flex-col items-center justify-center gap-1`}>
              <Sparkles size={14} className="text-muted/60" />
              <span className="text-caption font-bold text-muted/60">SLOT {i + 1}</span>
            </div>
          );
        }
        const c = allCharacters().find((x) => x.id === id);
        if (!c) return null;
        const amount = amounts?.(id);
        return (
          <div key={id} className={`slot-pop rounded-xl overflow-hidden border ${accent === "purple" ? "border-[#f2a0bc]/50" : "border-[#FF4567]/50"} bg-[#3c4043]`}>
            <div className="relative aspect-square">
              {c.image ? <Image src={c.image} alt={c.name} fill className="object-cover object-top" sizes="120px" /> : <div className="absolute inset-0 flex items-center justify-center font-black text-lg" style={{ background: `linear-gradient(160deg, ${universeColor(c.universe)}, #3c4043)`, textShadow: "0 1px 6px rgba(0,0,0,.55)" }}>{c.name.split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase()}</div>}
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

/** Auction side-panel drafted list (redesign): portrait rows with the
    series name + the price actually paid per win, or the honest empty
    state when nobody is drafted yet. A win with no recorded price shows
    no price pill — the draft price is NOT the price paid, so it is never
    substituted. */
/* +$1 / PASS bid buttons, rendered in TWO places: inside the bid box
   (desktop + the in-flow mobile layout) and inside the mobile sticky bar
   (a direct child of .sdx-auction, so it sticks while scrolling the whole
   lot section). Exactly one copy is visible at any width — the in-flow
   copy is display:none on mobile (≤650px) and the sticky bar is
   display:none on desktop — so getByRole("+ $1") never sees two matches.
   Same handlers, same disabled logic in both copies. */
function AuctionBidButtons({ canBid, canPass, auctionMin, onBid, onPass }: { canBid: boolean; canPass: boolean; auctionMin: number; onBid: () => void; onPass: () => void }) {
  return (
    <div className="sdx-auc-actions">
      <button type="button" onClick={onBid} disabled={!canBid} className="sdx-auc-raise" title={`Bid the minimum — $${auctionMin}`}>+${1}</button>
      <button type="button" onClick={onPass} disabled={!canPass} className="sdx-auc-pass" title="Pass now — the lot settles at once: the highest bidder wins, or your opponent takes it for $0 if nobody has bid">PASS</button>
    </div>
  );
}

function AuctionDraftedList({ ids, amounts }: { ids: string[]; amounts: (id: string) => number | null }) {
  if (ids.length === 0) {
    return (
      <div className="sdx-auc-empty">
        <Layers size={34} aria-hidden />
        <span>No fighters drafted yet. Start winning bids!</span>
      </div>
    );
  }
  return (
    <div className="sdx-auc-fighters">
      {ids.map((id) => {
        const c = allCharacters().find((x) => x.id === id);
        if (!c) return null;
        const amount = amounts(id);
        return (
          <div key={id} className="sdx-auc-fighter">
            {c.image ? <Image src={c.image} alt={c.name} width={56} height={48} className="sdx-auc-thumb" /> : <div className="sdx-auc-thumb-fallback" style={{ background: `linear-gradient(160deg, ${universeColor(c.universe)}, #3c4043)` }}>{c.name.split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase()}</div>}
            <div className="min-w-0"><strong>{c.name}</strong><small>{universeName(c.universe)}{c.form ? ` · ${c.form}` : ""}</small></div>
            {amount !== null && amount !== undefined ? <span className="sdx-auc-cost">${amount}</span> : null}
          </div>
        );
      })}
    </div>
  );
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
  // Defect 12: synchronous mirror of sbData for the optimistic join
  // (applyOptimisticJoin runs in an event handler and must read the
  // current room without waiting for a re-render).
  const sbDataRef = useRef<{ room: DbRoomRow; players: DbRoomPlayerRow[]; picks: DbPickRow[] } | null>(null);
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
  // Auction UI state: a ticking clock for the lot countdown. There is no
  // bid-amount input any more — bids are always exactly +$1 (the only
  // legal bid), so there is nothing to type.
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
  // Purchase-result banner (§11): the video-verified message for the lot
  // that just closed — "You bought it for $X!" / "{name} bought it for $X".
  // Shown for ~2.8 s (the spec's 2–3 s), then it clears on its own; the
  // next lot is already revealed by the engine at settlement, so the
  // banner never blocks play. Set from the same history-growth detection
  // as the celebration below (never on first sighting of old lots).
  const [settlement, setSettlement] = useState<{ winnerId: string; amount: number; winnerName: string; lotIndex: number } | null>(null);
  useEffect(() => {
    if (!settlement) return;
    const t = setTimeout(() => setSettlement(null), 2800);
    return () => clearTimeout(t);
  }, [settlement]);
  // Defect 8: SoldStamp / YouGotModal auto-dismiss on a timer keyed by
  // their onClose prop — an inline arrow is a new function every render,
  // and this page re-renders every 500 ms while a lot ticks, so the timer
  // was reset forever and the toast never dismissed. One stable callback
  // lets the timer actually fire.
  const dismissCelebration = useCallback(() => setCelebration(null), []);
  // Defect 5: the outbid banner is tagged with the lot it belongs to, so
  // a lot change can clear it (and the render can refuse to show it on
  // any other lot) — an untagged banner survived into the next lot live.
  const [outbidNotice, setOutbidNotice] = useState<{ amount: number; by: string; lotIndex: number } | null>(null);
  // Defect 6: the lot-transition reveal — set when the lot index changes
  // (and when the auction first appears). While it is up, the bid
  // controls are locked and the "LOT N OF 9" banner owns the screen, so
  // a lot change is unmissable and no click aimed at the old lot can
  // slip through mid-transition. `until` is wall-clock; nowMs ticks
  // every 500 ms while a lot runs, which flips it off within half a
  // second of expiry. The ref mirror lets the bid/pass handlers read
  // the freshest reveal without waiting for a re-render.
  const [lotReveal, setLotReveal] = useState<{ lotIndex: number; until: number } | null>(null);
  const lotRevealRef = useRef<{ lotIndex: number; until: number } | null>(null);
  // Previous lot key for the render-phase lot-change adjustment (below):
  // React's "adjusting state when a prop changes" pattern — the previous
  // lot is state so the adjustment runs exactly once per lot change.
  const [prevLotKey, setPrevLotKey] = useState<string | null>(null);
  useEffect(() => { lotRevealRef.current = lotReveal; });
  // Modes + abilities (Worker 3, spec §12–§17, §21, §27): Steal target
  // picker + confirmation, visual-effects toggle (interactions are
  // disable-able), practice result (in-room, no battle record, no XP),
  // Player Voting votes (local mode; Supabase votes live in auction_votes
  // and are read back via rpcGetAuctionVotes).
  const [stealPicking, setStealPicking] = useState(false);
  const [stealConfirm, setStealConfirm] = useState<string | null>(null);
  const [effectsOn, setEffectsOn] = useState(true);
  const [practiceResult, setPracticeResult] = useState<{ winner: "A" | "B" | "DRAW"; scoreA: number; scoreB: number } | null>(null);
  const [playerVotes, setPlayerVotes] = useState<Record<string, "A" | "B">>({});
  const prevHistoryLenRef = useRef<number | null>(null);
  const prevHighBidRef = useRef<{ playerId: string; amount: number } | null>(null);
  const lastTickedSecondRef = useRef(-1);

  // Defect 12 — poll guards. The room reloads every 1.5 s (refresh) + 5 s
  // (roomT) + on every Realtime event, and the auction every 2 s, all
  // through fetchRoomByCode / fetchAuctionState. With no guard a slow
  // fetch (several sequential round trips on a mobile connection)
  // overlapped the next poll, the fetches piled up, and a slow STALE
  // response could land after a fresh one and flick the roster back to
  // 1 player — "the player joins very late". Three guards, all in refs
  // (no renders of their own):
  //   (1) in-flight: at most one fetch per loader; a call that arrives
  //       mid-flight only sets `pending`, and the loader re-runs once
  //       the flight lands, so no event is ever lost to the guard.
  //   (2) version: every applied change bumps the version; a fetch that
  //       started before a newer change drops its result instead of
  //       overwriting fresher state (e.g. an optimistic join).
  //   (3) change-only: identical payloads never call setState, so the
  //       1.5 s poll stops re-rendering the whole room page (and its
  //       motion layout animations) when nothing changed.
  const sbRoomGuardRef = useRef({ inFlight: false, pending: false, version: 0, lastJson: "" });
  const sbAuctionGuardRef = useRef({ inFlight: false, pending: false, version: 0, lastJson: "" });
  const applySbRoomData = useCallback((data: { room: DbRoomRow; players: DbRoomPlayerRow[]; picks: DbPickRow[] } | null): boolean => {
    if (!data) return false;
    const json = JSON.stringify(data);
    if (json === sbRoomGuardRef.current.lastJson) return false;
    sbRoomGuardRef.current.lastJson = json;
    sbRoomGuardRef.current.version += 1;
    setSbData(data);
    return true;
  }, []);
  // Defect 12 — optimistic join. The join_room RPC already confirmed
  // membership server-side, so show the player in the roster at once
  // instead of waiting for the refetch (live, Bob's JOIN click took
  // seconds to resolve with no feedback). The refetch still runs right
  // after and corrects the row if the server disagrees; an already-
  // member rejoin is a no-op. Reads the current room from a ref mirror
  // (sbDataRef, kept by the effect below) so no setState updater — and
  // no impure ref writes inside one — is involved.
  const applyOptimisticJoin = useCallback((id: string, username: string) => {
    const prev = sbDataRef.current;
    if (!prev || prev.players.some((p) => p.user_id === id)) return;
    const next = { ...prev, players: [...prev.players, { user_id: id, username, joined_at: new Date().toISOString() }] };
    sbRoomGuardRef.current.lastJson = JSON.stringify(next);
    sbRoomGuardRef.current.version += 1;
    sbPlayerIdsRef.current = [...new Set([...sbPlayerIdsRef.current, id])];
    setSbData(next);
  }, []);

  const loadSbRoom = useCallback(async (): Promise<void> => {
    const g = sbRoomGuardRef.current;
    if (g.inFlight) { g.pending = true; return; }
    g.inFlight = true;
    const baseVersion = g.version;
    try {
      const data = await fetchRoomByCode(code);
      setSbLoaded(true);
      // A newer change landed while this fetch was in flight (an
      // optimistic join, or the mount load) — this result predates it,
      // so drop it rather than flicking the roster backwards.
      if (g.version !== baseVersion) return;
      if (data) applySbRoomData(data);
    } finally {
      g.inFlight = false;
      if (g.pending) { g.pending = false; void loadSbRoom(); }
    }
  }, [code, applySbRoomData]);

  const loadSbAuction = useCallback(async (): Promise<void> => {
    const g = sbAuctionGuardRef.current;
    if (g.inFlight) { g.pending = true; return; }
    g.inFlight = true;
    const baseVersion = g.version;
    try {
      const a = await fetchAuctionState(code, sbPlayerIdsRef.current);
      // Defect 1 (reload 0/0): fetchAuctionState maps the teams from the
      // player ids passed in — before the room row loads the ref is still
      // [], so the mapped state has players: [] and auctionTeams() is
      // empty. Never let that poisoned state into sbAuction: a later poll
      // (ref populated from the room row) fetches the real teams. A room
      // always has at least the host, so an empty player list is never
      // legitimate here.
      if (a && a.players.length === 0) return;
      if (g.version !== baseVersion) return;
      if (a) {
        const json = JSON.stringify(a);
        if (json !== g.lastJson) { g.lastJson = json; g.version += 1; setSbAuction(a); }
      }
    } finally {
      g.inFlight = false;
      if (g.pending) { g.pending = false; void loadSbAuction(); }
    }
  }, [code]);

  // Defect 12: the room effect subscribes to Realtime keyed on the
  // AUTH IDENTITY (id + username), not the `authUser` object — useAuth
  // builds a fresh object on every load() (token refresh, refreshAuth()
  // after a guest join), and keying on the object tore the channel down
  // and re-subscribed it + refetched room and auction on every one of
  // those, right at join/start moments. The id/username only change
  // when the actual user changes (null -> guest id once at sign-in).
  const authUserId = authUser?.id ?? null;
  const authUserName = authUser?.username ?? null;

  useEffect(() => {
    if (mode !== "supabase") return;
    let cancelled = false;
    // Initial load inline (async) so the effect body itself sets no state.
    (async () => { const data = await fetchRoomByCode(code); if (!cancelled) { if (data) { applySbRoomData(data); sbPlayerIdsRef.current = data.players.map((p) => p.user_id); void loadSbAuction(); } setSbLoaded(true); } })();
    const unsub = subscribeToRoom(code, (e) => {
      if (e.type === "presence" && e.online) setSbOnline(e.online);
      else if (e.type === "auction") void loadSbAuction();
      else void loadSbRoom();
    }, authUserId ? { userId: authUserId, username: authUserName || "Player" } : undefined);
    // Defect 12: re-track presence when the tab comes back or the network
    // does — subscribeToRoom already re-tracks on every re-subscribe, this
    // covers the cases where the channel itself stayed up but the track
    // was lost (sleep, offline spell).
    const retrack = () => { if (authUserId) void trackRoomPresence(code, authUserId, authUserName || "Player"); };
    const onVisible = () => { if (!document.hidden) retrack(); };
    window.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", retrack);
    // Polling fallbacks if Realtime is unavailable: the room every 5 s,
    // the auction every 2 s (defect 7 — a bid the Realtime event misses
    // must still show within ~2 s, not 5).
    const roomT = setInterval(() => { void loadSbRoom(); }, 5000);
    const auctionT = setInterval(() => { void loadSbAuction(); }, 2000);
    return () => { cancelled = true; unsub(); clearInterval(roomT); clearInterval(auctionT); window.removeEventListener("visibilitychange", onVisible); window.removeEventListener("online", retrack); };
  }, [mode, code, loadSbRoom, loadSbAuction, applySbRoomData, authUserId, authUserName]);

  // Keep the player-id ref current (the auction loader needs it to map the
  // DB row, and the Realtime callback cannot read fresh state directly).
  useEffect(() => { sbDataRef.current = sbData; sbPlayerIdsRef.current = sbData?.players.map((p) => p.user_id) || []; }, [sbData]);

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
  // Local rows may predate the Classic engine (no turn/version fields) —
  // normalizeAuctionState fills the defaults so an old room stays playable.
  const auctionRaw: AuctionState | null = mode === "supabase" ? sbAuction : (room?.auction ? normalizeAuctionState(room.auction) : null);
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
  // Starting balance is the MODE's budget (Classic $20, Mega $50, Custom
  // as configured). room.auctionBalance is a legacy field — rooms created
  // before the rule change stored a chosen balance; the engine ignores it.
  // Resolved mode config for this match: the live auction state's config
  // wins (Supabase mode), else the room's mode + host settings, else
  // Classic. A bad stored config can never break the page (Classic fallback).
  // Lots follow the player count (9/12/18 — see effectiveAuctionLots):
  // the live state's config already carries the effective lots from start
  // time, so only the pre-start resolved config is adjusted, using the
  // room's configured player_limit (the start gate requires exactly that
  // many players, so the count at start is this number).
  // The room/auction fields this config depends on are hoisted into plain
  // locals first: reading `room?.auctionConfig?.singleUniverse` (nested
  // optional chains) inside the useMemo made the React Compiler infer the
  // whole `room` object as a dependency, which did not match the manual
  // dep list and tripped react-hooks/preserve-manual-memoization. With
  // plain locals the inferred deps match the manual deps exactly, and the
  // recompute points are unchanged (same values, same identities).
  const liveAuctionConfig = auction?.config;
  const roomAuctionMode = room?.auctionMode;
  const roomAuctionConfig = room?.auctionConfig;
  const roomPlayerLimit = room?.playerLimit;
  const roomPlayerCount = room?.players.length;
  const auctionConfig: AuctionModeConfig = useMemo(() => {
    if (liveAuctionConfig) return liveAuctionConfig;
    try {
      const base = resolveAuctionConfig(roomAuctionMode ?? "classic", roomAuctionConfig ?? null, roomAuctionConfig?.singleUniverse ?? null);
      return withPlayerCount(base, roomPlayerLimit ?? roomPlayerCount ?? 2);
    } catch {
      return CLASSIC_AUCTION_CONFIG;
    }
  }, [liveAuctionConfig, roomAuctionMode, roomAuctionConfig, roomPlayerLimit, roomPlayerCount]);
  const auctionStartBalance = auctionConfig.budget;
  /** Defect 8 (live-test 2026-12-10): the lobby showed "60s turns" but the
   * auction lot timer is 20 s per turn. `room.timerSec` is the DRAFT turn
   * timer (60 s) and never applies to lots — auction rooms show the
   * auction's real per-lot seconds from its mode config instead (20 s
   * Classic / Ranked / Chaos / Mega / Legendary / Practice, 5 s Speed, the
   * host's custom value for Custom). Draft rooms keep `room.timerSec`. */
  const auctionLotSeconds = auctionConfig.lotSeconds;
  /** Auction start gate (Phase 2): an auction starts ONLY when the room
   * holds EXACTLY its configured player_limit (2, 4 or 6) — a 4-player
   * room with 3 players cannot start, and a full room cannot overfill
   * (join_room already enforces the cap server-side). Draft/1v1/team
   * modes keep their own ≥2 rule in start(). */
  const auctionPlayersFull = room?.mode === "auction" ? room.players.length === room.playerLimit : true;
  const auctionWaitingCount = room?.mode === "auction" ? Math.max(0, room.playerLimit - room.players.length) : 0;
  const auctionStartWaitText = room?.mode === "auction" && auctionWaitingCount > 0
    ? `Waiting for ${auctionWaitingCount} more player${auctionWaitingCount === 1 ? "" : "s"} — Team A vs Team B needs ${room.playerLimit}.`
    : "";
  /** Practice match: the opponent is a bot, clearly labelled, and the
   * match awards no XP and creates no battle record (auction-practice.ts). */
  const isPracticeAuction = isPracticeMatch(room?.isPractice || auction?.isPractice);
  /** Remaining ability uses for the current player (AuctionAbilities). */
  const abilityUsesLeft = auction?.abilities?.usesLeft?.[user?.id || ""];
  /** Active cosmetic effects for display (honours the effects toggle). */
  const visibleInteractionEffects = auction && effectsOn ? activeInteractionEffects(auction, nowMs) : [];
  // No turn order in auction rooms — the "drafting…" tag and the draft
  // auto-pick effects below must stay off while an auction runs.
  const activeId = room?.mode === "auction" ? null : (draft ? activePlayer(draft) : null);
  const isHost = user && room?.hostId === user.id;
  const isMyTurn = activeId === user?.id;
  // Both teams must hold at least one character before the battle can run
  // (a draft can end with an empty team). AUCTION is different: every lot
  // awards a character, so at most one team can be empty (one player wins
  // all 9 lots) — and the empty team simply scores 0 under §20 Power
  // Scaling. An auction is battle-ready the moment it is done.
  const battlePicksMap = room?.mode === "auction" ? auction?.wins : draft?.picks;
  /** Split the room's players into the two battle teams. Auction rooms
   * use INTERLEAVED seats (Phase 2: odd seats Team A, even seats Team B);
   * draft / 1v1 / team / budget rooms keep their first-half/second-half
   * split — that is how draft teams are formed, and changing it would
   * break every non-auction battle. Every team split on this page goes
   * through this helper so the two rules can never drift apart. */
  const splitIntoTeams = (ps: NonNullable<typeof room>["players"]): [NonNullable<typeof room>["players"], NonNullable<typeof room>["players"]] =>
    room?.mode === "auction"
      ? [ps.filter((_, i) => i % 2 === 0), ps.filter((_, i) => i % 2 === 1)]
      : [ps.slice(0, Math.ceil(ps.length / 2)), ps.slice(Math.ceil(ps.length / 2))];
  const battleTeams = room ? splitIntoTeams(room.players) : [[], []];
  const battleReady = room?.mode === "auction"
    ? !!auction && auction.status === "done"
    : !!room && !!battlePicksMap &&
      battleTeams[0].some((p) => (battlePicksMap[p.id] || []).length > 0) &&
      battleTeams[1].some((p) => (battlePicksMap[p.id] || []).length > 0);

  // Auction countdown clock: ticks while a lot is open. The close is
  // server-validated (the RPC rejects 'lot-open'), so the countdown is
  // display-only — but it must still track the SERVER clock: endsAt is
  // server time, and a slow device clock would make a closed lot look
  // open. clockOffsetMs (server-now minus client-now, measured per lot
  // via server_now) corrects that.
  const auctionSecondsLeft = auction && auction.status === "running" ? calcAuctionSecondsLeft(auction.endsAt, nowMs, clockOffsetMs) : 0;
  const auctionLotKey = auction ? `${auction.index}-${auction.endsAt}-${auction.status}` : "none";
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

  // Bot bidding (local-mode auction rooms only, Phase 2: ALL bot players).
  // The bot acts ONLY on its own turn: when the lot or the turn changes,
  // the bot WHOSE turn it is re-evaluates — if the lot is still below what
  // it's worth to it, it bids the minimum after a human-like 1.5–4s pause;
  // if it doesn't want the lot (or can't afford the minimum) it PASSES,
  // settling the lot (with no bids the next opposing-team player takes the
  // character for $0 — the correct Classic behaviour). A human's turn is
  // never acted on: the acting bot is found by turnPlayerId, not by
  // "the first bot in the room". The in-timeout re-check (turn still this
  // bot's, same lot) plus the effect key (lot + turn + high bid) means one
  // turn can never double-act, even with several bots in a row.
  const auctionBotKey = auction ? `${auction.index}-${auction.turnPlayerId || ""}-${auction.highBid?.amount || 0}-${auction.status}` : "";
  useEffect(() => {
    if (mode !== "local" || !auction || auction.status !== "running" || !auction.current) return;
    const r0 = getRoom(code);
    // Whose turn is it — and is that player a bot? (With 4/6 players
    // there are up to 5 bots; exactly one of them holds any given turn.)
    const bot = r0?.players.find((p) => p.isBot && r0.auction?.turnPlayerId === p.id);
    if (!bot || !r0?.auction) return;
    const currentId = r0.auction.current;
    if (!currentId) return;
    const char = getCharacter(currentId);
    if (!char) return;
    const amount = botNextBid(r0.auction, bot.id, char.price, Math.random);
    const timer = setTimeout(() => {
      const r = getRoom(code); if (!r?.auction) return;
      // The turn or the lot moved since scheduling (timer expiry settled
      // the lot, or the state changed) — skip and let the effect re-run
      // with the new state instead of acting stale.
      if (r.auction.turnPlayerId !== bot.id || r.auction.current !== currentId) return;
      if (amount !== null) {
        const next = placeBid(r.auction, bot.id, amount, Date.now());
        if (!("error" in next)) upsertRoom({ ...r, auction: next });
      } else {
        const passed = passLot(r.auction, bot.id, Date.now());
        if (!("error" in passed)) upsertRoom({ ...r, auction: passed.state });
      }
      refresh();
    }, 1500 + Math.random() * 2500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the lot/turn/high-bid, not the whole auction object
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
        // §11 purchase-result banner (2.8 s, see the settlement state
        // above). A $0 win is a real win — the check is winnerId + amount
        // !== null, never amount truthiness, so $0 is never misread.
        if (last.winnerId && last.amount !== null && last.amount !== undefined) {
          setSettlement({ winnerId: last.winnerId, amount: last.amount, winnerName: room?.players.find((p) => p.id === last.winnerId)?.name || "Opponent", lotIndex: auction.index });
        }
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
      // Defect 5: tagged with the lot it belongs to (see the state above).
      setOutbidNotice({ amount: cur.amount, by, lotIndex: auction?.index ?? 0 });
      const t = setTimeout(() => setOutbidNotice(null), 3500);
      prevHighBidRef.current = cur;
      return () => clearTimeout(t);
    }
    prevHighBidRef.current = cur;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- high-bid key is the trigger
  }, [auctionHighBidKey, user?.id]);
  // Defect 6 (lot-change signal + lock) + defect 5 (per-lot transient
  // clearing): whenever the lot index changes — including the first
  // sighting of a running auction — raise the "LOT N" reveal for
  // LOT_TRANSITION_MS and lock the controls for its duration. The
  // reveal is the unmistakable signal the live test lacked (Bob lost
  // lots waiting for a turn cue; Alice passed a lot she thought was
  // still open). Per-lot transient UI is cleared here, not by its own
  // timer alone: the outbid banner and any stale action error belong
  // to the old lot and must never survive into the new one. The
  // celebration is NOT cleared here — it is set on this same render
  // (history growth, lotIndex = the new lot) and belongs to the lot
  // that just closed. It lives out its own timer instead (YouGotModal
  // 4 s, SoldStamp 2.6 s, or the player's dismiss click): killing it
  // when the reveal ends would leave it up for only ~1.4 s — too short
  // to read, and it broke the animated-auction E2E (the "won for" check
  // raced the dismiss). It cannot cover a live button anyway — the
  // modals are top-anchored (defect 4) and the sticky bar sits above
  // them (z-index 100). The settlement banner needs no clearing: it is
  // already lotIndex-guarded in the render.
  // Render-phase adjustment (React docs, "adjusting state when a prop
  // changes"): the reveal must rise synchronously with the new lot, so
  // it is set during render, NOT in an effect — react-hooks/
  // set-state-in-effect forbids synchronous setState in an effect body.
  // The lot key is a primitive — the 2 s poll rebuilds the auction
  // object, which must not re-fire this.
  const lotKey = auction && auction.status === "running" ? String(auction.index) : null;
  if (lotKey !== prevLotKey) {
    setPrevLotKey(lotKey);
    if (lotKey === null) {
      setLotReveal(null);
    } else {
      // `until` is based on nowMs (state, so reading it here is pure —
      // Date.now() must not be called during render, react-hooks/purity).
      // nowMs ticks every 500 ms while a lot runs, so the lock lasts
      // 1400–1900 ms from the lot change.
      setLotReveal({ lotIndex: auction!.index, until: nowMs + LOT_TRANSITION_MS });
      if (outbidNotice && shouldClearTransientForLot(outbidNotice.lotIndex, auction!.index)) setOutbidNotice(null);
      setError("");
    }
  }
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

  const myAuctionBalance = user && auction ? balanceOf(auction, user.id) : 0;
  const auctionMin = auction ? minBid(auction) : 0;
  // My latest bid on THIS lot (the live feed, reversed) — the YOU panel's
  // CURRENT BID figure. Other players' latest bids are computed per player
  // in their own panel block (there is no single "opponent" with 4/6).
  const myLatestBid = user && auction ? [...auction.bids].reverse().find((b) => b.playerId === user.id)?.amount ?? null : null;
  /** Steal target (Chaos only): the FIRST other player in seat order.
   * Used ONLY for the right-panel "OPPONENT" heading in a 2-player room
   * — the steal picker itself (below) offers every opposing-team player,
   * not just this one. */
  const auctionOpponent = room?.players.find((p) => p.id !== user?.id);
  /** Steal targets (Phase 2, migration 0032): EVERY opposing-team player
   * in seat order — odd seats Team A, even seats Team B. The picker
   * offers each opponent's drafted characters grouped under their name,
   * and never a teammate's. With 2 players this is exactly the one
   * opponent, so the picker is unchanged there. */
  const myAuctionTeam = user && room ? teamOfSeatIndex(room.players.findIndex((p) => p.id === user.id)) : null;
  const stealOpponents = (room?.players || [])
    .map((p, i) => ({ player: p, team: teamOfSeatIndex(i) }))
    .filter(({ player, team }) => player.id !== user?.id && myAuctionTeam !== null && team !== myAuctionTeam);
  /** The player whose decision it is right now, and their team — the
   * turn indicator names both (Phase 2: "the opponent" is ambiguous
   * with 4/6 players). Seat order is join order, so the team is the
   * seat's parity (even seats Team A, odd seats Team B). */
  const activeAuctionPlayer = auction?.turnPlayerId ? room?.players.find((p) => p.id === auction.turnPlayerId) : undefined;
  const activeAuctionTeam = activeAuctionPlayer && room ? teamOfSeatIndex(room.players.findIndex((p) => p.id === activeAuctionPlayer.id)) : null;
  const activeAuctionLabel = activeAuctionPlayer ? `${activeAuctionPlayer.name}${activeAuctionTeam ? ` (Team ${activeAuctionTeam})` : ""}` : "Opponent";
  const auctionLeader = auction?.highBid ? room?.players.find((p) => p.id === auction.highBid!.playerId) : undefined;
  // Turns (Classic): only the active player may act. No team cap — a
  // player may win any number of the 9 lots.
  const isMyAuctionTurn = Boolean(user && auction && auction.status === "running" && auction.turnPlayerId === user.id);
  // Insufficient cash: the minimum legal bid (+$1) is more than my balance,
  // so no bid I could place would be legal — the warning shows and only
  // PASS stays open (the server would reject such a bid anyway).
  const insufficientCash = Boolean(auction && auction.status === "running" && isMyAuctionTurn && auctionMin > myAuctionBalance);
  // Defect 6: while the lot-transition reveal is up, no bid action is
  // possible — the buttons are disabled AND the handlers re-check (the
  // lock alone cannot stop a click whose handler was bound before the
  // lot changed). nowMs ticks every 500 ms while a lot runs.
  const lotTransitioning = isLotTransitionActive(lotReveal?.until ?? null, nowMs);
  const canBid = Boolean(isMyAuctionTurn && auctionSecondsLeft > 0 && !bidBusy && !insufficientCash && !lotTransitioning);
  // PASS stays open exactly when a bid could still be placed — including
  // when cash is short (passing is the only move left then). PASS settles
  // the lot at once (highest bidder wins, or the opponent takes it for
  // $0 with no bids) — it is a real game action, not a sit-out.
  const canPass = Boolean(isMyAuctionTurn && auctionSecondsLeft > 0 && !bidBusy && !lotTransitioning);
  // Defect 3: the unmissable turn banner (null during the transition —
  // the LOT N reveal owns the screen then — and when no lot is running).
  // The waiting text names the ACTIVE player (Phase 2), not "the opponent".
  const turnBanner = auctionTurnBanner({ running: auction?.status === "running", isMyTurn: isMyAuctionTurn, transitionActive: lotTransitioning, activePlayerName: activeAuctionPlayer?.name || "Opponent" });

  // Lot status line — the video-verified texts, now turn-aware. "Your
  // call" means it is YOUR turn; otherwise the named active player (with
  // their team) is deciding. The insufficient-cash warning is the same
  // red verbatim text from the video; the +$1 button is grey/disabled
  // with it (canBid) while PASS stays open (canPass).
  const lotStatus: { text: string; warn: boolean } = lotTransitioning && auction
    ? { text: `${lotRevealText(auction.index, auction.poolSize)} — starting…`, warn: false }
    : bidBusy
    ? { text: "Raising...", warn: false }
    : insufficientCash
      ? { text: AUCTION_INSUFFICIENT_CASH_WARNING, warn: true }
      : !auction?.highBid
        ? isMyAuctionTurn
          ? { text: "NO BIDS — Opening bid, your call", warn: false }
          : { text: `${activeAuctionLabel} is deciding...`, warn: false }
        : auction.highBid.playerId === user?.id
          ? { text: `${activeAuctionLabel} is deciding...`, warn: false }
          : isMyAuctionTurn
            ? { text: `Price is $${auctionMin} — your call`, warn: false }
            : { text: `${auctionLeader?.name || "Opponent"} leads $${auction.highBid.amount}`, warn: false };

  // §20 Power Scaling result for a finished auction (auction-only path —
  // never the simulator). Computed from the real drafted teams + the
  // prices actually paid, so the panel shows honest scores.
  //
  // Defect 1 (reload 0/0 — DO NOT re-introduce a memo here): this used
  // to be a useMemo with deps [room?.mode, auction?.status,
  // auction?.history.length], but its real inputs are auction.players +
  // auction.wins (via auctionTeams) and the prices in auction.history —
  // none of which those deps tracked. On a fresh load the first fetch
  // could map the done row with players: [] (see loadSbAuction — the
  // player-id ref is still empty before the room row loads), so the memo
  // computed 0/0 from empty teams; later polls repopulated the players
  // but the deps never changed, so 0/0 stuck forever while teamStats
  // (computed inline every render, straight from auction.wins) showed
  // the correct rosters. The roster itself was never the problem —
  // allCharacters() is a synchronous static roster, not an async load.
  // So this is computed inline every render, exactly like teamStats:
  // the computation is O(9 fighters) and can never go stale. When the
  // server has persisted the result (auction_states.result, written by
  // complete_auction_result after RUN BATTLE), that server-decided
  // result wins — it survives any reload.
  // NOTE: this sits above the early returns below — hooks must run in
  // the same order on every render (no hook here, just a plain value).
  const auctionFinalResult = (() => {
    if (room?.mode !== "auction" || !auction || auction.status !== "done") return null;
    const teams = auctionTeams(auction);
    const toF = (ids: string[]) => ids.map((id) => allCharacters().find((c) => c.id === id)).filter((c): c is NonNullable<typeof c> => Boolean(c)).map((c) => ({ id: c.id, stats: c.stats, universe: c.universe }));
    const prices: Record<string, number> = {};
    for (const h of auction.history) if (h.winnerId && h.amount !== null && h.amount !== undefined) prices[h.characterId] = h.amount;
    const local = computeAuctionResult(toF(teams.teamA.characterIds), toF(teams.teamB.characterIds), prices);
    return applyPersistedAuctionResult(local, auction.result);
  })();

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
  const auraColor = lotChar ? universeColor(lotChar.universe) : "#f2a0bc";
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
  // supplied design's Georgia-serif <em> (the .sd-hero h1 em rule styles it).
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
      // Defect 12: show the join at once (the RPC already confirmed it)
      // instead of waiting for the refetch to paint the member view.
      if (user) applyOptimisticJoin(user.id, user.username);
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
      // Defect 12: optimistic join — the guest id came back from
      // playAsGuest (auth has not resolved yet, so `user` is still null
      // here) and the Guest- name is derived exactly as the
      // handle_new_user trigger does (migration 0007, guestNameForId).
      if (g.userId) applyOptimisticJoin(g.userId, guestNameForId(g.userId));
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
    // Auction rooms start only at the exact configured count (2/4/6) —
    // the button is disabled until full, and this guard is the backstop
    // for a stale render or a race at the moment the last player joins.
    if (room.mode === "auction" && room.players.length !== room.playerLimit) { setError(auctionStartWaitText || `Waiting for more players — Team A vs Team B needs ${room.playerLimit}.`); return; }
    // Defect 12: the START button used to sit disabled with a static
    // "START AUCTION" label while the start RPC + refetches ran — on a
    // slow connection that looked dead for seconds, which is the "lag at
    // match start" Sumit reported. `busy` now covers the whole start
    // (both modes — the local branch never set it) and both START
    // buttons render "STARTING…" while it is set. The one-frame yield
    // lets that label paint before the start work runs — the same yield
    // the JOIN button already uses for "JOINING…". Busy clears only
    // after the fresh room + auction rows are in hand, so the button
    // never flips back to START while the auction UI is still loading
    // underneath it. (The loaders are guarded — defect 12 — so a poll
    // already in flight just queues a re-run instead of piling up.)
    setBusy(true);
    await new Promise((r) => setTimeout(r, 0));
    try {
      if (room.mode === "auction") {
        // Supabase mode: the SERVER picks the character sequence
        // (migration 0032 — 9/12/18 lots by player count) — the client
        // never supplies or sees the pool. Local mode: shuffle here
        // (single-browser demo, no secrecy need).
        if (mode === "supabase") {
          const res = await rpcStartAuction(room.code);
          if (!res.ok) { setError(`Could not start the auction: ${res.error || "unknown error"}`); return; }
          setError("");
          await Promise.all([loadSbRoom(), loadSbAuction()]).catch(() => undefined);
          return;
        }
        // Local mode: the pool is picked here from the MODE's config
        // (legendary / single / balanced / random — selectAuctionPool) and
        // the auction starts with the mode's budget / lots / timer.
        const pool = selectAuctionPool(allCharacters().map((c) => ({ id: c.id, universe: c.universe, overall: ratingOf(c) })), auctionConfig, Math.random);
        const a = startAuction(room.players.map((p) => p.id), pool, Date.now(), auctionConfig);
        upsertRoom({ ...room, auction: a, status: "drafting" }); refresh();
        return;
      }
      if (mode === "supabase") {
        const ok = await updateRoomInDb(room.code, { status: "drafting" });
        if (!ok) { setError("Could not start the draft in Supabase."); return; }
        await loadSbRoom().catch(() => undefined);
        return;
      }
      const d = startDraft(room.players.map((p) => p.id), room.teamSize, room.code, room.mode === "budget" ? { budget: room.budget ?? BUDGET_AMOUNT, prices } : undefined);
      upsertRoom({ ...room, draft: d, status: "drafting" }); refresh();
    } catch {
      // A throwing start (e.g. the RPC's network request failed) used to
      // be an unhandled rejection with no message at all — the button
      // just went quiet. Say so, so a retry is possible.
      setError("Could not start — check your connection and try again.");
    } finally {
      setBusy(false);
    }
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

  /** Plain-language auction bid/pass errors (the server/local validator is the authority). */
  const auctionActionErrorText = (err: string | null | undefined): string => {
    const min = auction ? minBid(auction) : 0;
    switch (err) {
      case "too-low": return `That bid is below the minimum — bid exactly $${min}.`;
      case "too-high": return `Bids rise by exactly $1 — bid exactly $${min}, no more.`;
      case "not-your-turn": return "It's not your turn — wait for your opponent to act.";
      case "insufficient-balance": return "That bid is more than your remaining balance.";
      case "already-highest": return "You are already the highest bidder on this lot.";
      case "lot-closed": return "This lot already closed — the next one is starting.";
      case "stale-lot": return "That lot already moved on — your action was for the previous lot.";
      case "transition": return "A new lot is starting — wait a moment, then decide.";
      case "stale-state": return "The auction moved on — refreshing to the latest state.";
      case "rate-limited": return "Too many bids too fast — wait a moment and try again.";
      case "auction-done": return "The auction is over.";
      case "not-a-member": return "You are not a member of this room.";
      default: return `Action rejected: ${err || "unknown error"}`;
    }
  };

  /** Defect 6: re-validate a bid/pass click against the FRESHEST lot
   * state before it acts. The 2 s poll can lag a lot change by a whole
   * round trip, so the lot on screen is not proof of the lot on the
   * server: a click aimed at the previous lot must never settle the new
   * one. Two layers: (1) the displayed state — catches a lot whose
   * timer already expired by the (offset-corrected) clock, no fetch
   * needed; (2) a fresh read — the server row in Supabase mode, the
   * store room in local mode — compared by lot index, turn and
   * deadline. A failed fresh read fails OPEN (returns true): the RPC /
   * local validator still checks turn + deadline, so a flaky read
   * never bricks bidding outright. On failure it also shows the plain
   * message and refreshes to server truth. Never changes the rules —
   * it only refuses to send an action aimed at a lot that is gone. */
  const guardAuctionAction = async (actionLotIndex: number): Promise<boolean> => {
    if (!user || !auction) return false;
    const snapshotOf = (a: AuctionState): LotActionSnapshot => ({ lotIndex: a.index, turnPlayerId: a.turnPlayerId, endsAtMs: a.endsAt, running: a.status === "running" });
    const transitionNow = () => isLotTransitionActive(lotRevealRef.current?.until ?? null, Date.now());
    const shownGuard = guardLotAction({ actionLotIndex, current: snapshotOf(auction), playerId: user.id, nowMs: Date.now(), clockOffsetMs, transitionActive: transitionNow() });
    if (!shownGuard.ok) {
      setError(auctionActionErrorText(shownGuard.reason));
      if (mode === "supabase") void loadSbAuction(); else refresh();
      return false;
    }
    if (mode === "supabase") {
      const fresh = await fetchAuctionState(code, sbPlayerIdsRef.current);
      const g = guardLotAction({ actionLotIndex, current: fresh ? snapshotOf(fresh) : null, playerId: user.id, nowMs: Date.now(), clockOffsetMs, transitionActive: transitionNow() });
      if (!g.ok) { setError(auctionActionErrorText(g.reason)); void loadSbAuction(); return false; }
    } else {
      const r = getRoom(code);
      const g = guardLotAction({ actionLotIndex, current: r?.auction ? snapshotOf(r.auction) : null, playerId: user.id, nowMs: Date.now(), clockOffsetMs, transitionActive: transitionNow() });
      if (!g.ok) { setError(auctionActionErrorText(g.reason)); refresh(); return false; }
    }
    return true;
  };

  /** Place a bid on the current lot — always exactly +$1 (the only legal
   * bid). Both modes go through the same validation — the RPC server-side,
   * placeBid locally. The bid does NOT deduct anything yet: money only
   * leaves the winner's balance when the lot closes (settlement-only).
   * A fresh idempotency key per click makes a retried request a replay,
   * not a second bid; the lot index + version guard it against a lot
   * that already moved on.
   *
   * Defect 7: the bid shows at once (optimistic — high bid + live feed +
   * "You are winning") instead of waiting for the RPC round trip + the
   * next poll, so the page never sits on "No bids yet" after a BID click
   * and the button never traps the user disabled with no feedback: once
   * the optimistic bid lands, the already-highest rule disables BID with
   * the winning message visible. A rejected bid rolls the optimistic bid
   * back and re-fetches server truth.
   *
   * Defect 6: the lot index + version sent are the ones the UI showed
   * when the player decided (captured before the guard), and the guard
   * above re-validates them against fresh state first — a click aimed
   * at the previous lot is refused before any RPC / engine call. */
  const placeAuctionBid = async (amount: number) => {
    if (!user || !auction || !room) return;
    // Defect 8: a bid on the new lot dismisses the previous lot's SOLD /
    // YOU GOT toast, so it never covers the bid controls while bidding.
    setCelebration(null);
    const lotIndexAtClick = auction.index;
    const versionAtClick = auction.version;
    setBidBusy(true);
    const allowed = await guardAuctionAction(lotIndexAtClick);
    if (!allowed) { setBidBusy(false); return; }
    if (mode === "supabase") {
      setError("");
      const at = Date.now();
      setOptimisticBid({ lotIndex: lotIndexAtClick, playerId: user.id, amount, at });
      const res = await rpcPlaceAuctionBid(room.code, amount, crypto.randomUUID(), lotIndexAtClick, versionAtClick);
      setBidBusy(false);
      if (!res.ok) {
        setOptimisticBid(null);
        setError(auctionActionErrorText(res.error));
        void loadSbAuction(); // roll back to server truth
        return;
      }
      setError("");
      playCue("bid");
      void loadSbAuction(); // reconcile: server state replaces the optimistic bid
      return;
    }
    const r = getRoom(code); if (!r?.auction) { setBidBusy(false); return; }
    const next = placeBid(r.auction, user.id, amount, Date.now());
    setBidBusy(false);
    if ("error" in next) { setError(auctionActionErrorText(next.error)); return; }
    setError("");
    playCue("bid");
    upsertRoom({ ...r, auction: next }); refresh();
  };

  /** PASS — settles the current lot at once: the highest bidder wins, or
   * the opponent takes the character for $0 when nobody has bid. Only the
   * active player may pass (the server enforces the turn). Same
   * idempotency / lot-index / version guards as a bid, plus the defect 6
   * fresh-state guard above — a PASS aimed at the previous lot is
   * refused instead of settling the new lot for $0. */
  const passAuctionLot = async () => {
    if (!user || !auction || !room) return;
    setCelebration(null);
    const lotIndexAtClick = auction.index;
    const versionAtClick = auction.version;
    setBidBusy(true);
    const allowed = await guardAuctionAction(lotIndexAtClick);
    if (!allowed) { setBidBusy(false); return; }
    if (mode === "supabase") {
      setError("");
      const res = await rpcPassAuctionLot(room.code, crypto.randomUUID(), lotIndexAtClick, versionAtClick);
      setBidBusy(false);
      if (!res.ok) {
        setError(auctionActionErrorText(res.error));
        void loadSbAuction();
        return;
      }
      setError("");
      playCue("click");
      void loadSbAuction();
      return;
    }
    const r = getRoom(code); if (!r?.auction) { setBidBusy(false); return; }
    const next = passLot(r.auction, user.id, Date.now());
    setBidBusy(false);
    if ("error" in next) { setError(auctionActionErrorText(next.error)); return; }
    setError("");
    playCue("click");
    upsertRoom({ ...r, auction: next.state }); refresh();
  };

  /** Plain-language ability / interaction errors (the engine/RPC is the authority). */
  const abilityErrorText = (err: string | null | undefined): string => {
    switch (err) {
      case "abilities-disabled": return "Abilities are disabled in this mode — they unlock in Chaos Auction.";
      case "interactions-disabled": return "Interactions are disabled in this mode — they unlock in Chaos Auction.";
      case "already-used": return "That ability was already used this match.";
      case "invalid-target": return "Pick a character from your opponent's drafted team.";
      case "duplicate-ownership": return "You already own that character.";
      case "usage-limit": return "That item is used up for this match (3 uses).";
      case "cooldown": return "That item is on cooldown — wait a moment.";
      case "auction-done": return "The auction is over — abilities can't be used now.";
      case "not-a-member": return "You are not a member of this room.";
      default: return `Ability rejected: ${err || "unknown error"}`;
    }
  };

  /** Use a special ability or cosmetic interaction (§12–§17). Steal with
   * no target opens the target picker instead of acting (the player picks
   * one eligible character from the opponent's team and confirms). Local
   * mode applies the pure engine functions; Supabase mode calls the
   * server-validated RPCs (use_auction_ability / log_auction_interaction)
   * and reconciles from server truth. The bot never uses abilities. */
  const applyAuctionAbility = async (id: AuctionAbilityDef["id"], targetCharacterId?: string | null) => {
    if (!user || !auction || !room) return;
    if (id === "steal" && !targetCharacterId) { setStealPicking(true); return; }
    if (mode === "supabase") {
      setBidBusy(true);
      setError("");
      if (id === "steal" || id === "plus5") {
        const res = await rpcUseAuctionAbility(room.code, id, id === "steal" ? targetCharacterId ?? null : null, crypto.randomUUID(), auction.version);
        setBidBusy(false);
        if (!res.ok) { setError(abilityErrorText(res.error)); void loadSbAuction(); return; }
        setError("");
        playCue("click");
        void loadSbAuction();
      } else {
        const res = await rpcLogAuctionInteraction(room.code, id as InteractionId, crypto.randomUUID());
        setBidBusy(false);
        if (!res.ok) { setError(abilityErrorText(res.error)); void loadSbAuction(); return; }
        setError("");
        playCue("click");
        void loadSbAuction();
      }
      setStealPicking(false);
      setStealConfirm(null);
      return;
    }
    const r = getRoom(code); if (!r?.auction) return;
    if (id === "steal") {
      const next = applySteal(r.auction, user.id, targetCharacterId!, Date.now());
      if ("error" in next) { setError(abilityErrorText(next.error)); return; }
      setError("");
      playCue("click");
      upsertRoom({ ...r, auction: next.state });
    } else if (id === "plus5") {
      const next = applyPlus5(r.auction, user.id, Date.now());
      if ("error" in next) { setError(abilityErrorText(next.error)); return; }
      setError("");
      playCue("click");
      upsertRoom({ ...r, auction: next.state });
    } else {
      const next = applyInteraction(r.auction, user.id, id as InteractionId, Date.now());
      if ("error" in next) { setError(abilityErrorText(next.error)); return; }
      setError("");
      playCue("click");
      upsertRoom({ ...r, auction: next.state });
    }
    setStealPicking(false);
    setStealConfirm(null);
    refresh();
  };

  /** Rematch — a fresh match session (new match ID, reset budgets/teams/
   * lots/timers, fresh character sequence, previous history preserved in
   * the old room + battle record). Supabase: the server creates a fresh
   * room and the page navigates to it; the other player finds it via the
   * rematch code on the old room. Local: the same room restarts with a
   * fresh auction state (single-browser demo). */
  const rematchAuctionMatch = async () => {
    if (!room || !auction) return;
    if (mode === "supabase") {
      setBusy(true);
      const res = await rpcRematchAuction(room.code);
      setBusy(false);
      if (!res.ok || !res.data?.new_code) { setError(`Could not start a rematch: ${res.error || "unknown error"}`); return; }
      setError("");
      router.push(`/room/${res.data.new_code}`);
      return;
    }
    const pool = selectAuctionPool(allCharacters().map((c) => ({ id: c.id, universe: c.universe, overall: ratingOf(c) })), auctionConfig, Math.random);
    const a = startAuction(room.players.map((p) => p.id), pool, Date.now(), auctionConfig);
    upsertRoom({ ...room, auction: a, status: "drafting", rematchCode: null });
    setError("");
    refresh();
  };

  const runBattle = async () => {
    // Teams come from the auction wins, or from the draft picks.
    const picksMap = room.mode === "auction" ? auction?.wins : room.draft?.picks;
    if (!picksMap) return;
    if (room.mode === "auction" ? auction?.status !== "done" : room.draft?.status !== "complete") return;
    const players = room.players;
    const [teamAPlayers, teamBPlayers] = splitIntoTeams(players);
    const toFighters = (ps: typeof players): SimFighter[] => ps.flatMap((p) => (picksMap[p.id] || []).map((id) => { const c = getCharacter(id) || allCharacters().find((x) => x.id === id)!; return { id: c.id, name: c.name, universe: c.universe, stats: c.stats, abilities: c.abilities }; }));
    const teamA = toFighters(teamAPlayers), teamB = toFighters(teamBPlayers);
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
    // ---------- Auction: §20 Power Scaling result (auction-only path) ----------
    // Never the simulator: the winner is the §20 weighted score, computed
    // here and RECOMPUTED server-side by complete_auction_result (the
    // server rejects a mismatch). Equal scores are a real DRAW. An empty
    // team scores 0 (one player can win all 9 lots).
    if (room.mode === "auction") {
      // Practice Auction: NO battle record, NO XP, NO navigation — the
      // result is shown in-room (practiceResult panel). A bot match must
      // never count as a ranked multiplayer match.
      if (isPracticeAuction) {
        const pricesPaid: Record<string, number> = {};
        for (const h of auction!.history) if (h.winnerId && h.amount !== null && h.amount !== undefined) pricesPaid[h.characterId] = h.amount;
        const auc = computeAuctionResult(teamA, teamB, pricesPaid);
        setPracticeResult({ winner: auc.winner, scoreA: auc.scoreA, scoreB: auc.scoreB });
        return;
      }
      const pricesPaid: Record<string, number> = {};
      for (const h of auction!.history) if (h.winnerId && h.amount !== null && h.amount !== undefined) pricesPaid[h.characterId] = h.amount;
      const auc = computeAuctionResult(teamA, teamB, pricesPaid);
      const mvpChar = [...teamA, ...teamB].find((f) => f.id === auc.mvpId);
      const winnerLabel = auc.winner === "DRAW" ? "DRAW" : `Team ${auc.winner}`;
      const explanation = `Power Scaling result — Team A ${auc.scoreA} vs Team B ${auc.scoreB}. ${auc.winner === "DRAW" ? "Equal scores — the match is a draw." : `${winnerLabel} wins on Power Scaling.`}${mvpChar ? ` MVP: ${mvpChar.name}.` : ""}`;
      const seed = `sdx-auction-${teamA.map((f) => f.id).join("-")}-vs-${teamB.map((f) => f.id).join("-")}`;
      // One summary round — NOT a simulated round: the §20 score record,
      // so the battle has a rounds row (record_battle_rounds requires a
      // non-empty list) and the battle page has something real to show.
      const summaryRounds = [{ round: 1, text: explanation, aScore: auc.scoreA, bScore: auc.scoreB }];
      if (mode === "supabase") {
        setBusy(true);
        const created = await rpcCreateBattle(room.code, room.mode, seed, teamAPlayers.map((p) => p.id), teamBPlayers.map((p) => p.id), teamA.map((f) => f.id), teamB.map((f) => f.id));
        if (!created.ok || !created.data?.battle_id) { setBusy(false); setError(`Could not create the battle in Supabase: ${created.error || "unknown error"}`); return; }
        const createdData = created.data as { battle_id?: string; already_exists?: boolean };
        const battleId = createdData.battle_id!;
        const reusedExistingBattle = createdData.already_exists === true;
        const recorded = await rpcRecordBattleRounds(battleId, summaryRounds.map((r) => ({ round: r.round, text: r.text, aScore: r.aScore, bScore: r.bScore })));
        if (!recorded.ok && recorded.error !== "rounds-already-recorded") { setBusy(false); setError(`Battle created but rounds could not be stored: ${recorded.error}${reusedExistingBattle ? " (reusing the existing battle for this room)" : ""}`); return; }
        const done = await rpcCompleteAuctionResult(battleId, auc.winner === "DRAW" ? "D" : auc.winner, auc.scoreA, auc.scoreB, auc.mvpId, explanation);
        setBusy(false);
        if (!done.ok && done.error !== "already-complete") { setError(`Battle result could not be recorded: ${done.error}`); return; }
        await updateRoomInDb(room.code, { status: "finished" });
        await goToBattle(battleId);
        return;
      }
      const battle = { id: `battle-${Date.now().toString(36)}`, roomCode: room.code, mode: room.mode, createdAt: new Date().toISOString(), teamA: { name: teamAPlayers.map((p) => p.name).join(" & "), playerIds: teamAPlayers.map((p) => p.id), characterIds: teamA.map((f) => f.id) }, teamB: { name: teamBPlayers.map((p) => p.name).join(" & "), playerIds: teamBPlayers.map((p) => p.id), characterIds: teamB.map((f) => f.id) }, winner: auc.winner === "DRAW" ? "D" as const : auc.winner, aPoints: Math.round(auc.scoreA * 10), bPoints: Math.round(auc.scoreB * 10), mvp: mvpChar?.name || "", seed, rounds: summaryRounds.map((r) => ({ round: r.round, text: r.text })), explanation, auctionScores: { a: auc.scoreA, b: auc.scoreB } };
      saveBattles([battle, ...getBattles()]);
      upsertRoom({ ...room, status: "finished" });
      await goToBattle(battle.id);
      return;
    }
    // ---------- Draft / 1v1 / team / budget: the seeded simulator ----------
    if (!teamA.length || !teamB.length) { setError("Both teams need at least one character."); return; }
    const result = simulateBattle(teamA, teamB);
    const mvpId = [...teamA, ...teamB].find((f) => f.name === result.mvp.name)?.id || null;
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

  /** Record an auction result decided by Host Judging or Player Voting
   * (§21). The §20 scores are still computed (and, in Supabase mode,
   * recomputed server-side) — the method only decides the WINNER. Local
   * mode records a battle like the Power Scaling path (XP flows from the
   * record, exactly once per room); Supabase mode goes through
   * complete_auction_result_alternate, which validates the winner against
   * the method's rule (host must be host; votes must match). */
  const runBattleAlternate = async (method: "host-judging" | "player-voting", winner: "A" | "B" | "DRAW") => {
    if (!room || !auction || auction.status !== "done" || !user) return;
    if (method === "host-judging") {
      const err = validateHostJudgement(user.id, room.hostId, true, winner);
      if (err) { setError(err === "not-host" ? "Only the host can judge this match." : "Invalid judgement."); return; }
    }
    const players = room.players;
    const [teamAPlayers, teamBPlayers] = splitIntoTeams(players);
    const picksMap = auction.wins;
    const toFighters = (ps: typeof players): SimFighter[] => ps.flatMap((p) => (picksMap[p.id] || []).map((id) => { const c = getCharacter(id) || allCharacters().find((x) => x.id === id)!; return { id: c.id, name: c.name, universe: c.universe, stats: c.stats, abilities: c.abilities }; }));
    const teamA = toFighters(teamAPlayers), teamB = toFighters(teamBPlayers);
    const pricesPaid: Record<string, number> = {};
    for (const h of auction.history) if (h.winnerId && h.amount !== null && h.amount !== undefined) pricesPaid[h.characterId] = h.amount;
    const auc = computeAuctionResult(teamA, teamB, pricesPaid);
    const mvpChar = [...teamA, ...teamB].find((f) => f.id === auc.mvpId);
    const explanation = method === "host-judging"
      ? hostJudgementExplanation(winner, auc.scoreA, auc.scoreB)
      : (resolvePlayerVoting({ votes: playerVotes }, auc.winner, auc.scoreA, auc.scoreB)?.explanation
        || `Player Voting — Team ${winner} wins (Power Scaling was Team A ${auc.scoreA} vs Team B ${auc.scoreB}).`);
    const seed = `sdx-auction-${method}-${teamA.map((f) => f.id).join("-")}-vs-${teamB.map((f) => f.id).join("-")}`;
    const summaryRounds = [{ round: 1, text: explanation, aScore: auc.scoreA, bScore: auc.scoreB }];
    const beforeXp = !user.isGuest
      ? mode === "supabase" ? (await fetchPlayerXp(user.id)) ?? 0 : statsForUser(user.id).xp
      : null;
    const goToBattleAlt = async (battleId: string) => {
      if (beforeXp === null || !user) { router.push(`/battle/${battleId}`); return; }
      const afterXp = mode === "supabase" ? (await fetchPlayerXp(user.id)) ?? beforeXp : statsForUser(user.id).xp;
      const lvl = detectLevelUp(beforeXp, afterXp);
      if (lvl) setLevelUp({ level: lvl, xp: afterXp, battleId });
      else router.push(`/battle/${battleId}`);
    };
    if (mode === "local") {
      const existing = getBattles().find((b) => b.roomCode === room.code);
      if (existing) { await goToBattleAlt(existing.id); return; }
    }
    if (mode === "supabase") {
      setBusy(true);
      const created = await rpcCreateBattle(room.code, room.mode, seed, teamAPlayers.map((p) => p.id), teamBPlayers.map((p) => p.id), teamA.map((f) => f.id), teamB.map((f) => f.id));
      if (!created.ok || !created.data?.battle_id) { setBusy(false); setError(`Could not create the battle in Supabase: ${created.error || "unknown error"}`); return; }
      const battleId = (created.data as { battle_id?: string }).battle_id!;
      const recorded = await rpcRecordBattleRounds(battleId, summaryRounds.map((r) => ({ round: r.round, text: r.text, aScore: r.aScore, bScore: r.bScore })));
      if (!recorded.ok && recorded.error !== "rounds-already-recorded") { setBusy(false); setError(`Battle created but rounds could not be stored: ${recorded.error}`); return; }
      const done = await rpcCompleteAuctionResultAlternate(battleId, method, winner === "DRAW" ? "D" : winner, explanation);
      setBusy(false);
      if (!done.ok && done.error !== "already-complete") { setError(`Battle result could not be recorded: ${done.error}`); return; }
      await updateRoomInDb(room.code, { status: "finished" });
      await goToBattleAlt(battleId);
      return;
    }
    const battle = { id: `battle-${Date.now().toString(36)}`, roomCode: room.code, mode: room.mode, createdAt: new Date().toISOString(), teamA: { name: teamAPlayers.map((p) => p.name).join(" & "), playerIds: teamAPlayers.map((p) => p.id), characterIds: teamA.map((f) => f.id) }, teamB: { name: teamBPlayers.map((p) => p.name).join(" & "), playerIds: teamBPlayers.map((p) => p.id), characterIds: teamB.map((f) => f.id) }, winner: winner === "DRAW" ? "D" as const : winner, aPoints: Math.round(auc.scoreA * 10), bPoints: Math.round(auc.scoreB * 10), mvp: mvpChar?.name || "", seed, rounds: summaryRounds.map((r) => ({ round: r.round, text: r.text })), explanation, auctionScores: { a: auc.scoreA, b: auc.scoreB } };
    saveBattles([battle, ...getBattles()]);
    upsertRoom({ ...room, status: "finished" });
    await goToBattleAlt(battle.id);
  };

  /** Cast a Player Voting vote (§21). Local mode keeps votes in state;
   * Supabase mode records the vote server-side (one vote per player) and
   * reads the votes back so both players' votes are visible. */
  const castVote = async (choice: "A" | "B") => {
    if (!user || !room || !auction || auction.status !== "done") return;
    if (mode === "supabase") {
      setBusy(true);
      // The battle must exist before votes can be recorded: create it
      // (idempotent — a second caller reuses the first battle).
      const players = room.players;
      const [teamAPlayers, teamBPlayers] = splitIntoTeams(players);
      const toF = (ps: typeof players): SimFighter[] => ps.flatMap((p) => (auction.wins[p.id] || []).map((id) => { const c = getCharacter(id) || allCharacters().find((x) => x.id === id)!; return { id: c.id, name: c.name, universe: c.universe, stats: c.stats, abilities: c.abilities }; }));
      const teamA = toF(teamAPlayers), teamB = toF(teamBPlayers);
      const seed = `sdx-auction-vote-${teamA.map((f) => f.id).join("-")}-vs-${teamB.map((f) => f.id).join("-")}`;
      const created = await rpcCreateBattle(room.code, room.mode, seed, teamAPlayers.map((p) => p.id), teamBPlayers.map((p) => p.id), teamA.map((f) => f.id), teamB.map((f) => f.id));
      if (!created.ok || !created.data?.battle_id) { setBusy(false); setError(`Could not start voting: ${created.error || "unknown error"}`); return; }
      const battleId = (created.data as { battle_id?: string }).battle_id!;
      const voted = await rpcSubmitAuctionVote(battleId, choice);
      if (!voted.ok) { setBusy(false); setError(voted.error === "already-voted" ? "You already voted — one vote per player." : `Vote rejected: ${voted.error}`); return; }
      const votes = await rpcGetAuctionVotes(battleId);
      setBusy(false);
      if (votes.ok && votes.data?.votes) {
        setPlayerVotes(Object.fromEntries(votes.data.votes.filter((v) => v.voter_id && v.choice).map((v) => [v.voter_id!, v.choice as "A" | "B"])));
      } else {
        setPlayerVotes({ ...playerVotes, [user.id]: choice });
      }
      setError("");
      return;
    }
    const next = castPlayerVote({ votes: playerVotes }, user.id, choice, room.players.map((p) => p.id));
    if ("error" in next) { setError(next.error === "already-voted" ? "You already voted — one vote per player." : "Vote rejected."); return; }
    setPlayerVotes(next.votes.votes);
    setError("");
  };

  /** Resolve Player Voting from the votes cast so far and record the
   * result. A split 1–1 falls back to the §20 Power Scaling score; a
   * single vote decides; no votes yet cannot be recorded. */
  const recordVotedResult = async () => {
    if (!room || !auction || auction.status !== "done" || !auctionFinalResult) return;
    let votes = playerVotes;
    if (mode === "supabase") {
      // Re-read the server votes first — the opponent may have voted
      // from their own browser since this page last polled.
      setBusy(true);
      const players = room.players;
      const [teamAPlayers, teamBPlayers] = splitIntoTeams(players);
      const toF = (ps: typeof players): SimFighter[] => ps.flatMap((p) => (auction.wins[p.id] || []).map((id) => { const c = getCharacter(id) || allCharacters().find((x) => x.id === id)!; return { id: c.id, name: c.name, universe: c.universe, stats: c.stats, abilities: c.abilities }; }));
      const seed = `sdx-auction-vote-${toF(teamAPlayers).map((f) => f.id).join("-")}-vs-${toF(teamBPlayers).map((f) => f.id).join("-")}`;
      const created = await rpcCreateBattle(room.code, room.mode, seed, teamAPlayers.map((p) => p.id), teamBPlayers.map((p) => p.id), toF(teamAPlayers).map((f) => f.id), toF(teamBPlayers).map((f) => f.id));
      setBusy(false);
      if (!created.ok || !created.data?.battle_id) { setError(`Could not read the votes: ${created.error || "unknown error"}`); return; }
      const battleId = (created.data as { battle_id?: string }).battle_id!;
      const res = await rpcGetAuctionVotes(battleId);
      if (res.ok && res.data?.votes) {
        votes = Object.fromEntries(res.data.votes.filter((v) => v.voter_id && v.choice).map((v) => [v.voter_id!, v.choice as "A" | "B"]));
        setPlayerVotes(votes);
      }
    }
    const outcome = resolvePlayerVoting({ votes }, auctionFinalResult.winner, auctionFinalResult.scoreA, auctionFinalResult.scoreB);
    if (!outcome) { setError("No votes yet — vote for a team first."); return; }
    setError("");
    await runBattleAlternate("player-voting", outcome.winner);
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
        <div className="absolute bottom-0 right-1/4 h-80 w-80 rounded-full bg-[#DB2777]/10 blur-[100px]" />
      </div>
      <div className="relative z-10">
      {/* Auction rooms: the current lot character's artwork is the page hero
          (dashboard banner art while in the lobby) — title on the left, the
          character large on the right, like the reference design. */}
      {room.mode === "auction" && !inLobby ? (
        <div className="relative rounded-xl overflow-hidden border border-white/10 bg-[#3c4043]">
          {/* Atmospheric sparkles over the hero art. */}
          <div aria-hidden className="pointer-events-none absolute inset-0 z-10">
            <span className="absolute top-6 right-[30%] w-1.5 h-1.5 rounded-full bg-[#f2a0bc] pulse-glow" />
            <span className="absolute bottom-8 right-[22%] w-1 h-1 rounded-full bg-[#f4afc7] pulse-glow" />
            <span className="absolute top-10 right-[38%] w-1 h-1 rounded-full bg-[#edf0f3] pulse-glow" />
          </div>
          <div className="relative flex items-stretch">
            <div className="flex-1 min-w-0 px-5 sm:px-8 py-7 sm:py-9">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <h1 className="gaming-title text-3xl sm:text-4xl">{roomTitle}</h1>
                <button onClick={copyLink} className="glass rounded-lg px-4 py-2.5 text-sm font-bold flex items-center gap-2 shrink-0">{copied ? <Check size={16} className="text-[#86efac]" /> : <Copy size={16} />} {copied ? "Copied!" : "Copy invite link"}</button>
                <button onClick={openInvite} className="glass rounded-lg px-4 py-2.5 text-sm font-bold flex items-center gap-2 shrink-0"><Share2 size={16} /> Invite Friends</button>
              </div>
              <p className="text-muted text-sm mt-2">Room code <span className="font-mono font-bold text-white tracking-widest">{room.code}</span> · Character Auction · {room.universe === "all" ? "Multiverse" : universeName(room.universe)} · Team size {room.teamSize} · {auctionLotSeconds}s per lot</p>
              <p className="text-xs text-gold mt-1 flex items-center gap-1"><Coins size={12} /> Starting balance ${auctionStartBalance} per player</p>
              {mode === "supabase" && <p className="text-xs text-green-300 mt-1">● Live room — picks and turns sync in realtime via Supabase{onlineUsers.length > 0 ? ` · ${onlineUsers.length} online` : ""}</p>}
              {mode === "local" && <p className="text-xs text-amber-300 mt-1">Local demo room — visible only in this browser.{onlineUsers.length > 0 ? ` · ${onlineUsers.length} online` : ""}</p>}
            </div>
            <div className="relative w-44 sm:w-72 shrink-0">
              <Image src={lotChar?.image || "/images/dashboard-heroes.jpg"} alt="" fill priority className="object-cover object-top" sizes="288px" />
              <div className="absolute inset-0 bg-gradient-to-r from-[#3c4043] via-[#3c4043]/20 to-transparent" />
              <div className="absolute inset-0 bg-gradient-to-t from-[#3c4043]/50 via-transparent to-transparent" />
              <div className="absolute inset-0" style={{ boxShadow: `inset 0 0 70px ${auraColor}55` }} />
            </div>
          </div>
        </div>
      ) : inLobby ? (
        /* Battle Room Lobby — pink/green redesign, ported from the
           supplied BattleLobby.jsx / battle-lobby.css and scoped under
           .sdx-lobby-pg (spydex-lobby-pg.css): its own header (the
           global Navbar is hidden on /room/*, so this is the sole
           header), the emerald hero with glowing pink moon, flanking
           roster portraits, sakura + torii art, the Players panel with
           invite slots, and the bottom action row. Every control is
           wired to the real room/backend — no sample data, no demo note.
           The draft board / auction lot / battle sections below are
           untouched. */
        <div className="sdx-lobby-pg">
          <motion.div variants={lobbyContainer} initial={reduce ? false : "hidden"} animate="show">
            {/* Header: green Back (home — the app's behaviour; the
                supplied demo maps back to leave), brand, Share (kept —
                the supplied header has no share button), green Settings,
                pink Leave Room. */}
            <motion.div variants={lobbyItem} className="sd-top">
              <button type="button" className="sd-icon sd-green" onClick={() => { playCue("click"); router.push("/"); }} aria-label="Back to home"><ArrowLeft /></button>
              <div className="sd-brand"><Logo compact /></div>
              <span className="sd-spacer" />
              <button type="button" className="sd-icon sd-green" onClick={() => void copyLink()} aria-label="Share invite link" title="Copy invite link">{copied ? <Check /> : <Share2 />}</button>
              <button type="button" className="sd-icon sd-green" onClick={() => { playCue("click"); setShowSettings(true); }} aria-label="Room settings" title="Room settings"><Settings /></button>
              <button type="button" className="sd-leave sd-pink" onClick={() => { playCue("click"); setShowLeaveConfirm(true); }} disabled={leaving} onMouseEnter={hoverTick}><LogOut /> Leave Room</button>
            </motion.div>
            {/* Hero: emerald cinematic gradient, glowing pink CSS moon,
                flanking roster portraits (SPYDEX originals — the
                supplied warrior crops are NOT copied), hand-drawn sakura
                sprig + torii silhouette, gold crown, bold italic title
                ("Battle" in pink serif), pink neon Room Code pill with
                copy, emerald settings pills, green Live Room pill with
                the real online count. */}
            <div className="sd-hero">
              <motion.div aria-hidden animate={reduce ? undefined : { y: [0, -8, 0] }} transition={{ duration: 6, repeat: Infinity, ease: "easeInOut" }} className="sd-warrior sd-left">
                <Image src="/characters/sasuke-rinnegan.jpg" alt="" fill className="object-cover object-top" sizes="400px" />
              </motion.div>
              <motion.div aria-hidden animate={reduce ? undefined : { y: [0, -8, 0] }} transition={{ duration: 6, repeat: Infinity, ease: "easeInOut", delay: 0.8 }} className="sd-warrior sd-right">
                <Image src="/characters/naruto-kcm.jpg" alt="" fill className="object-cover object-top" sizes="400px" />
              </motion.div>
              <SakuraSprig className="sd-sakura" />
              <ToriiGate className="sd-torii" />
              <div className="sd-moon" aria-hidden="true" />
              <motion.div variants={lobbyItem} className="sd-hero-content">
                <Crown className="sd-crown" aria-hidden="true" fill="currentColor" />
                <h1>{roomTitleSdx}</h1>
                <button type="button" className="sd-code sd-pink" onClick={() => void copyCode()} aria-label="Copy room code" title="Copy room code"><span>Room Code:</span> <strong>{room.code}</strong>{copiedCode ? <Check /> : <Copy />}</button>
                <div className="sd-meta">
                  <span><Zap /> {modeLabel}</span>
                  <span><Layers /> {room.universe === "all" ? "Multiverse" : universeName(room.universe)}</span>
                  <span><Users /> Team Size: {room.teamSize}</span>
                  <span><Timer /> {room.mode === "auction" ? `Lot: ${auctionLotSeconds}s` : `Turn: ${room.timerSec}s`}</span>
                </div>
                {room.mode === "auction" && <p className="sd-note"><Coins size={12} /> Starting balance ${auctionStartBalance} per player</p>}
                <div className="sd-live sd-green" role="status">
                  <b><i className="sd-dot" />{mode === "supabase" ? "Live Room" : "Local demo room"}</b><span>·</span><span>{onlineUsers.length} Online</span>
                </div>
              </motion.div>
            </div>
            {/* Players panel — the supplied pink/green design: head,
                roster of player cards + dashed invite slots, action
                buttons, big pink START. The universe chips of the old
                purple panel are dropped (the reference has no such strip;
                the universe is already in the hero pills above). */}
            <motion.div variants={lobbyItem} className="sd-panel">
              <SakuraSprig className="sd-panel-sakura" />
              <h2><Users /> Players <span>({room.players.length}/{room.playerLimit})</span></h2>
              {isHost && mode === "local" && <button type="button" className="sd-green sd-addbot" onClick={() => { playCue("click"); addBot(); }}><Bot /> Add AI opponent</button>}
              {isHost && mode === "supabase" && <p className="sd-notice"><Info />AI opponents are local-mode only — invite real players with the code above.</p>}
              <div className="sd-line" />
              <div className="sd-players">
                <AnimatePresence>
                  {room.players.map((p, seatIdx) => {
                    const isHostCard = p.id === room.hostId;
                    const isOnline = onlineUsers.some((o) => o.userId === p.id);
                    const avUrl = p.id === user?.id ? user.avatarUrl ?? null : null;
                    return (
                      <motion.article key={p.id} layout initial={reduce ? false : { opacity: 0, scale: 0.92, y: 10 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={reduce ? undefined : { opacity: 0, scale: 0.9 }} transition={{ type: "spring", stiffness: 260, damping: 22 }} whileHover={reduce ? undefined : { y: -2 }} className={`sd-player${isHostCard ? " sd-host" : ""}`}>
                        <UserAvatar name={p.name} color={p.id === user?.id ? user.avatarColor : avatarColorFor(p.id)} avatarUrl={avUrl} size={56} className={avUrl ? "sd-avatar" : "sd-avatar sd-avatar-fallback"} />
                        <div className="sd-player-info">
                          <strong>
                            {isHostCard && <Crown className="sd-mini-crown" />}
                            {p.name}
                            {isHostCard && <span>(Host)</span>}
                            {/* Auction seats are interleaved (Phase 2): odd
                                seats Team A, even seats Team B. */}
                            {room.mode === "auction" && <span> · Team {teamOfSeatIndex(seatIdx)}</span>}
                            {p.isBot && <span> · 🤖 BOT</span>}
                          </strong>
                          <div className={`sd-status ${isOnline ? "" : "sd-off-status"}`}>
                            <i className={`sd-dot ${isOnline ? "" : "sd-off"}`} />
                            {isOnline ? "Online" : p.isBot ? "AI" : "Offline"}
                            {activeId === p.id && " · drafting…"}
                          </div>
                        </div>
                      </motion.article>
                    );
                  })}
                </AnimatePresence>
                {Array.from({ length: Math.max(0, room.playerLimit - room.players.length) }, (_, i) => (
                  <motion.button key={`invite-seat-${i}`} type="button" onClick={openInvite} onMouseEnter={hoverTick} initial={reduce ? false : { opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.4, delay: i * 0.08 }} whileHover={reduce ? undefined : { y: -2 }} className="sd-invite-slot">
                    <span className="sd-plus"><Plus /></span>
                    <span><strong>Invite a Player</strong><small>Share the room code to join{room.mode === "auction" ? ` · Team ${teamOfSeatIndex(room.players.length + i)} seat` : ""}</small></span>
                  </motion.button>
                ))}
              </div>
              <div className="sd-line" />
              <div className="sd-actions">
                <button type="button" className="sd-green" onClick={() => void copyLink()} onMouseEnter={hoverTick}>{copied ? <Check /> : <Copy />} {copied ? "Copied!" : "Copy Invite Link"}</button>
                <button type="button" className="sd-green" onClick={openInvite} onMouseEnter={hoverTick}><Share2 /> Invite Friends</button>
                <button type="button" className="sd-green sd-wide" onClick={openInvite} onMouseEnter={hoverTick}><QrCode /> Show QR Code</button>
              </div>
              {authLoading ? <p className="sd-notice" style={{ justifyContent: "center", marginTop: 17 }}>Loading…</p> : isHost ? (
                /* START is host-only; the ≥2-player rule lives in start()
                   (clicking with 1 player shows the error below). Auction
                   rooms start only at the exact configured count (2/4/6):
                   the button is disabled until the room is full, with the
                   wait explained in its title and the line below. */
                <motion.button onClick={() => { playCue("start-draft"); void start(); }} disabled={busy || (room.mode === "auction" && !auctionPlayersFull)} onMouseEnter={hoverTick} whileHover={reduce ? undefined : { y: -2 }} whileTap={{ scale: 0.97 }} className="sd-start" title={room.mode === "auction" && !auctionPlayersFull ? auctionStartWaitText : room.players.length < 2 ? "Need at least 2 players — add an AI opponent or invite a friend." : undefined}>
                  <Play /> <span>{busy ? "STARTING…" : room.mode === "auction" ? "START AUCTION" : "START DRAFT"}</span> <span aria-hidden>»</span>
                </motion.button>
              ) : !isMember ? (
                user ? (
                  <button type="button" className="sd-start" onClick={() => { playCue("click"); void joinRoom(); }} disabled={busy} onMouseEnter={hoverTick}><Users /> {busy ? "JOINING…" : "JOIN THIS ROOM"}</button>
                ) : (
                  <div style={{ display: "grid", gap: 10, marginTop: 17 }}>
                    <Link href="/login" className="button" style={{ padding: "10px 14px", fontSize: 14, textDecoration: "none" }}>Log in to join this room</Link>
                    <button type="button" className="button" onClick={() => { playCue("click"); void joinAsGuest(); }} disabled={guestJoining} onMouseEnter={hoverTick} style={{ padding: "10px 14px", fontSize: 14 }}><Users /> {guestJoining ? "JOINING AS GUEST…" : "Play as Guest"}</button>
                  </div>
                )
              ) : <p className="sd-notice" style={{ justifyContent: "center", marginTop: 17 }}>Waiting for the host to start the {room.mode === "auction" ? "auction" : "draft"}{room.mode === "auction" && !auctionPlayersFull ? ` — ${auctionStartWaitText}` : ""}…</p>}
              {room.mode === "auction" && !auctionPlayersFull && <p className="sd-notice" style={{ justifyContent: "center", marginTop: 12 }}>{auctionStartWaitText}</p>}
              {error && <p className="text-sm text-[#fecaca] w-full" style={{ marginTop: 12 }}>{error}</p>}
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
                    <div><dt>{room.mode === "auction" ? "Lot timer" : "Turn timer"}</dt><dd>{room.mode === "auction" ? `${auctionLotSeconds}s` : `${room.timerSec}s`}</dd></div>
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
            <p className="text-muted text-sm mt-1">Room code <span className="font-mono font-bold text-white tracking-widest">{room.code}</span> · {modeLabel} · {room.universe === "all" ? "Multiverse" : universeName(room.universe)} · Team size {room.teamSize} · {room.mode === "auction" ? `${auctionLotSeconds}s per lot` : `${room.timerSec}s turns`}</p>
            {mode === "supabase" && <p className="text-xs text-green-300 mt-1">● Live room — picks and turns sync in realtime via Supabase{onlineUsers.length > 0 ? ` · ${onlineUsers.length} online` : ""}</p>}
            {mode === "local" && <p className="text-xs text-amber-300 mt-1">Local demo room — visible only in this browser.{onlineUsers.length > 0 ? ` · ${onlineUsers.length} online` : ""}</p>}
          </div>
          <button onClick={copyLink} className="glass rounded-lg px-4 py-2.5 text-sm font-bold flex items-center gap-2">{copied ? <Check size={16} className="text-[#86efac]" /> : <Copy size={16} />} {copied ? "Copied!" : "Copy invite link"}</button>
          <button onClick={openInvite} className="glass rounded-lg px-4 py-2.5 text-sm font-bold flex items-center gap-2"><Share2 size={16} /> Invite Friends</button>
        </div>
      )}

      {/* Players — glass panel, only once the draft/battle is running.
          In the lobby the supplied .sd-panel above shows the roster
          instead. Same cards as before: real avatar, crown + (Host),
          Online / AI / drafting… states, dashed invite seats. */}
      {!inLobby && (
      <motion.div variants={lobbyContainer} initial={reduce ? false : "hidden"} animate="show" className="glass rounded-2xl p-5 mt-6" style={{ borderColor: "#58765a" }}>
        <div className="flex flex-wrap justify-between gap-3 items-center">
          <h2 className="font-black flex items-center gap-2"><Users size={18} className="text-accent" /> Players ({room.players.length}/{room.playerLimit})</h2>
          {room.status === "lobby" && inLobby && isHost && mode === "local" && <button onClick={() => { playCue("click"); addBot(); }} className="text-sm font-bold bg-white/10 rounded-lg px-3 py-2 flex items-center gap-1.5"><Bot size={16} /> Add AI opponent</button>}
          {room.status === "lobby" && inLobby && isHost && mode === "supabase" && <p className="text-xs text-muted">AI opponents are local-mode only — invite real players with the code above.</p>}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mt-4">
          <AnimatePresence>
            {room.players.map((p, seatIdx) => {
              const isHostCard = p.id === room.hostId;
              const isOnline = onlineUsers.some((o) => o.userId === p.id);
              return (
                <motion.div key={p.id} layout initial={reduce ? false : { opacity: 0, scale: 0.92, y: 10 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={reduce ? undefined : { opacity: 0, scale: 0.9 }} transition={{ type: "spring", stiffness: 260, damping: 22 }} whileHover={reduce ? undefined : { y: -2 }} className={`relative overflow-hidden rounded-2xl border p-4 flex items-center gap-3 ${isHostCard ? "border-[#f2a0bc]/60 bg-[#446048]" : activeId === p.id ? "border-[#edf0f3]/50 bg-white/5" : "border-white/10 bg-white/5"}`}>
                  {isHostCard && <Crown aria-hidden size={64} className="absolute -right-2 top-1/2 -translate-y-1/2 text-gold opacity-10 pointer-events-none" />}
                  <UserAvatar name={p.name} color={p.id === user?.id ? user.avatarColor : avatarColorFor(p.id)} avatarUrl={p.id === user?.id ? user.avatarUrl ?? null : null} size={56} className="ring-2 ring-white/10" />
                  <div className="min-w-0 flex-1 relative">
                    <div className="font-black flex items-center gap-1.5 truncate">
                      {isHostCard && <Crown size={15} className="text-gold shrink-0" />}
                      <span className="truncate">{p.name}</span>
                      {isHostCard && <span className="text-accent shrink-0">(Host)</span>}
                      {room.mode === "auction" && <span className="shrink-0 text-xs font-bold text-muted">Team {teamOfSeatIndex(seatIdx)}</span>}
                      {p.isBot && <span className="shrink-0 text-xs font-bold text-muted">🤖 BOT</span>}
                    </div>
                    <div className="text-sm mt-0.5">
                      {isOnline ? <span className="text-[#86efac] font-bold">● Online</span> : !p.isBot ? <span className="text-muted font-bold">○ Offline</span> : null}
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
            <motion.button key={`invite-seat-${i}`} type="button" onClick={openInvite} onMouseEnter={hoverTick} initial={reduce ? false : { opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.4, delay: i * 0.08 }} whileHover={reduce ? undefined : { y: -2 }} className="relative rounded-2xl border-2 border-dashed border-[#f2a0bc]/50 bg-[#f2a0bc]/[0.06] p-4 flex items-center gap-3 text-left hover:border-[#f2a0bc]/80 hover:bg-[#f2a0bc]/[0.12]">
              <span className="relative flex items-center justify-center w-14 h-14 shrink-0 rounded-full border-2 border-[#f4afc7]/70 bg-[#f2a0bc]/15 text-[#edf0f3]"><Plus size={26} /></span>
              <span className="relative min-w-0">
                <span className="block font-black text-base">Invite a Player</span>
                <span className="block text-sm text-muted mt-0.5">Share the room code to join{room.mode === "auction" ? ` · Team ${teamOfSeatIndex(room.players.length + i)} seat` : ""}</span>
              </span>
            </motion.button>
          ))}
        </div>
        {room.status === "lobby" && inLobby && (
          <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-white/10 pt-5">
            <button onClick={() => void copyLink()} onMouseEnter={hoverTick} className="glass rounded-lg px-4 py-2.5 text-sm font-bold flex items-center gap-2 hover:bg-white/15 transition w-full sm:w-auto justify-center">{copied ? <Check size={16} className="text-[#86efac]" /> : <Copy size={16} />} {copied ? "Copied!" : "Copy Invite Link"}</button>
            <button onClick={openInvite} onMouseEnter={hoverTick} className="glass rounded-lg px-4 py-2.5 text-sm font-bold flex items-center gap-2 hover:bg-white/15 transition w-full sm:w-auto justify-center"><Share2 size={16} /> Invite Friends</button>
            <button onClick={openInvite} onMouseEnter={hoverTick} className="glass rounded-lg px-4 py-2.5 text-sm font-bold flex items-center gap-2 hover:bg-white/15 transition w-full sm:w-auto justify-center"><QrCode size={16} /> Show QR Code</button>
            <div className="flex items-center gap-1.5" title={room.universe === "all" ? "Multiverse" : universeName(room.universe)}>
              {universeChips.map((u) => (
                <span key={u.id} title={u.name} aria-label={u.name} className="flex items-center justify-center w-9 h-9 rounded-full text-[11px] font-black ring-1 ring-white/25" style={{ background: u.color, color: initialsTextColor(u.color) }}>{initials(u.name)}</span>
              ))}
              {room.universe !== "all" && <span className="text-xs font-bold text-muted ml-1">{universeName(room.universe)}</span>}
            </div>
            <div className="flex flex-wrap gap-3 items-center w-full sm:w-auto sm:ms-auto">
              {authLoading ? <p className="text-sm text-muted">Loading…</p> : isHost ? (
                <motion.button onClick={() => { playCue("start-draft"); void start(); }} disabled={busy || (room.mode === "auction" && !auctionPlayersFull)} title={room.mode === "auction" && !auctionPlayersFull ? auctionStartWaitText : undefined} onMouseEnter={hoverTick} whileHover={reduce ? undefined : { y: -2 }} whileTap={{ scale: 0.97 }} className="relative gradient-bg rounded-xl px-6 sm:px-8 py-3.5 font-black flex items-center gap-2 disabled:opacity-50 w-full sm:w-auto justify-center text-base">
                  <Play size={18} className="relative" /> <span className="relative">{busy ? "STARTING…" : room.mode === "auction" ? "START AUCTION" : "START DRAFT"}</span> <span aria-hidden className="relative">»</span>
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
              ) : <p className="text-sm text-muted">Waiting for the host to start the {room.mode === "auction" ? "auction" : "draft"}{room.mode === "auction" && !auctionPlayersFull ? ` — ${auctionStartWaitText}` : ""}…</p>}
            </div>
            {room.mode === "auction" && !auctionPlayersFull && <p className="text-sm text-muted mt-3">{auctionStartWaitText}</p>}
            {error && <p className="text-sm text-[#fecaca] w-full">{error}</p>}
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
          {error && <p className="text-sm text-[#fecaca] mt-3">{error}</p>}
          {room.mode === "budget" && draft && user && (
            <>
              <div className="glass rounded-2xl p-5 mt-4">
                <div className="flex items-baseline justify-between">
                  <h3 className="font-black tracking-wide">YOUR DRAFT BUDGET</h3>
                  <span className="text-3xl font-black text-accent">${BUDGET_AMOUNT}</span>
                </div>
                <div className="grid grid-cols-3 gap-3 mt-4">
                  <div className="bg-white/5 rounded-xl p-3"><div className="text-xl font-black text-[#86efac]">${spentFor(draft, user.id)}</div><div className="text-xs text-muted font-bold mt-1">Spent</div></div>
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
          <div className="glass rounded-2xl p-5 mt-6" style={{ borderColor: "#58765a" }}>
            <h3 className="font-black flex items-center gap-2"><Users size={16} className="text-accent" /> Your team ({myPicks.length}/{room.teamSize}){room.mode === "budget" && draft && user ? <span className="text-sm text-muted font-bold"> · Spent ${spentFor(draft, user.id)} / ${BUDGET_AMOUNT} · ${remainingBudgetFor(draft, user.id)} left</span> : ""}</h3>
            <TeamSlots ids={myPicks} size={room.teamSize} accent="purple" amounts={room.mode === "budget" ? (id) => allCharacters().find((x) => x.id === id)?.price ?? null : undefined} />
          </div>
        </div>
      )}

      {/* Character Auction — live lot (redesign, 2026-12-10): the supplied
          sakura reference layout — season pill, ANIME AUCTION title, lot
          pill + timer, 3-column grid (YOU / lot portrait / OPPONENT) — wired
          to the REAL auction state. Classic mechanics (Sumit-approved
          2026-12-10): $20, $0 start, exactly +$1 per bid, alternating
          turns with a 20 s reset per bid, PASS settles the lot at once,
          $0 rule (every lot awards a character — no unsold lots), no team
          cap. The purchase message shows for ~2.8 s after each settlement
          (§11), then clears; the next lot is already revealed. The
          starting-bid chip is REMOVED (the bid pill already says UP FOR
          AUCTION $0); the portrait is fitted whole (object-fit: contain)
          on an aura backdrop, never cropped. Abilities / items (§12–§17)
          are shown DISABLED in Classic via AuctionAbilities. Demo-only
          elements still NOT here: no chat bar, no coins. Preserved
          strings the E2E suites check: "Lot n/9", "YOUR AUCTION
          BALANCE", "$20"/"$19", "Minimum bid", "LIVE BIDS" feed with name
          + amount, history chips with character + winner + amount,
          "You are winning this lot at $X." */}
      {room.mode === "auction" && auction && auction.status === "running" && lotChar && (
        <div className="sdx-auction mt-6">
          <div className="sdx-auc-head">
            <span className="sdx-auc-season">❀ SAKURA SEASON IN THE MULTIVERSE</span>
            <div className="sdx-auc-title-row">
              <div>
                <h2 className="sdx-auc-title">ANIME <em>AUCTION</em></h2>
                <p className="sdx-auc-sub">— POWER SCALING —</p>
              </div>
              <div className="sdx-auc-lotpill">
                <span>🌸 Lot {auction.index + 1}/{auction.poolSize} • POWER SCALING</span>
                {/* Hydration: the MM:SS text is derived from Date.now() at
                    render, so the server's value and the client's value can
                    differ by a second — suppressHydrationWarning on this
                    span (and the progress bar below) is the targeted fix
                    for the intermittent React #418 hydration pageerror;
                    the 500 ms tick corrects the display right after mount,
                    and no game behaviour changes. */}
                <span suppressHydrationWarning className={`sdx-auc-timer${auctionSecondsLeft <= 5 ? " sdx-auc-timer-urgent" : ""}`}>{String(Math.floor(auctionSecondsLeft / 60)).padStart(2, "0")}:{String(auctionSecondsLeft % 60).padStart(2, "0")}</span>
                <button
                  type="button"
                  onClick={() => { const next = !prefs.sound; setSound(next); if (next) playCue("click"); }}
                  aria-label={prefs.sound ? "Mute sound effects" : "Unmute sound effects"}
                  aria-pressed={prefs.sound}
                  title={prefs.sound ? "Sound on — click to mute" : "Sound off — click to unmute"}
                  className="sdx-auc-sound"
                >
                  {prefs.sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
                </button>
              </div>
            </div>
            {/* Practice Auction: the bot opponent is CLEARLY labelled here
                (and in the lobby player list + the opponent panel + the
                result) — never a fake human opponent. Practice matches
                award no XP and never count as ranked matches. */}
            {isPracticeAuction && (
              <p className="sdx-auc-practice" role="status">🤖 BOT OPPONENT — Practice match · No XP · Never ranked</p>
            )}
            {/* Countdown progress: drains as the lot runs; red pulse under 5s. */}
            <div aria-hidden suppressHydrationWarning className={`sdx-auc-progress${auctionSecondsLeft <= 5 ? " sdx-auc-progress-urgent" : ""}`}>
              <i suppressHydrationWarning style={{ width: `${Math.max(0, Math.min(100, (auctionSecondsLeft / lotSecondsOf(auction)) * 100))}%` }} />
            </div>
            {/* Settlement notice — the video-verified purchase message for
                the lot that just closed ("You bought it for $X!" /
                "{name} bought it for $X"). Transient: it shows for ~2.8 s
                after the lot settles, then clears on its own (the next lot
                is already revealed — see the `settlement` state above). A
                $0 win renders as a win ("You bought it for $0!"). */}
            {settlement && settlement.lotIndex === auction.index && (
              <p className="sdx-auc-settlement" role="status">
                {settlement.winnerId === user?.id ? `You bought it for $${settlement.amount}!` : `${settlement.winnerName} bought it for $${settlement.amount}`}
              </p>
            )}
          </div>
          {/* Defect 6: the lot-change reveal — a "LOT N OF 9" banner that
              cannot be missed, up for exactly the lock window while the
              bid controls are disabled. Keyed by lot so it remounts per
              lot; role="alert" so it is announced, not just seen. The
              lot card below still slides in per lot as before. */}
          {lotReveal && lotTransitioning && lotReveal.lotIndex === auction.index && (
            <div key={`lotreveal-${auction.index}`} role="alert" className="sdx-auc-lotreveal">
              <b>{lotRevealText(auction.index, auction.poolSize)}</b>
              {lotChar && <span>{lotChar.name} — get ready…</span>}
            </div>
          )}
          {/* Lot reveal: the whole lot slides/fades in when a new lot starts
              (keyed on the lot index — a fresh mount per lot). Reduced motion
              collapses it to a still frame via MotionConfig. */}
          <motion.div
            key={`lot-${auction.index}`}
            initial={{ opacity: 0, x: 60 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ type: "spring", stiffness: 200, damping: 24 }}
            className="sdx-auc-grid"
          >
            {/* LEFT — YOU: balance, current bid, drafted list with prices paid. */}
            <div className="glass sdx-auc-panel">
              <h3 className="sdx-auc-panel-head"><Crown size={20} /> YOU — {user?.username || "You"}</h3>
              <p className="sdx-auc-balance-label">YOUR AUCTION BALANCE</p>
              <div className="sdx-auc-stats">
                <div className="sdx-auc-stat"><small>BUDGET</small><b><AnimatedNumber value={myAuctionBalance} prefix="$" /></b></div>
                <div className="sdx-auc-stat"><small>CURRENT BID</small><b>{myLatestBid !== null ? `$${myLatestBid}` : "—"}</b></div>
              </div>
              <p className="sdx-auc-minbid">Minimum bid <b>${auctionMin}</b></p>
              <div className="sdx-auc-drafted">DRAFTED ({myAuctionWins.length})</div>
              <AuctionDraftedList ids={myAuctionWins} amounts={auctionAmountFor} />
            </div>
            {/* CENTER — the lot: large portrait, bid status, bid controls, live feed. */}
            <div className="sdx-auc-center">
              {/* Card border: GOLD at reveal (the reveal animation), RED while
                  the opponent leads the lot (video-verified). */}
              <div className={`sdx-auc-char${auction.highBid && auction.highBid.playerId !== user?.id ? " sdx-auc-char-opp" : ""}`}>
                {/* Gold starburst reveal — plays on each new lot (the lot
                    wrapper remounts per lot, so the animation replays).
                    Presentation only. */}
                <div className="sdx-auc-starburst" aria-hidden><span>✦</span></div>
                <div className="sdx-auc-char-img" style={{ background: `radial-gradient(circle at 50% 42%, ${auraColor}59, transparent 68%), linear-gradient(180deg, ${auraColor}40, var(--color-surface))` }}>
                  {lotChar.image ? (
                    <Image src={lotChar.image} alt={lotChar.name} fill sizes="(max-width: 650px) 100vw, 560px" priority />
                  ) : (
                    <div className="absolute inset-0 flex items-center justify-center font-black text-5xl" style={{ background: `linear-gradient(160deg, ${auraColor}, #3c4043)`, textShadow: "0 1px 6px rgba(0,0,0,.55)" }}>{lotChar.name.split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase()}</div>
                  )}
                </div>
                <div className="sdx-auc-caption">
                  <h3>{lotChar.name}</h3>
                  <p>{universeName(lotChar.universe)}{lotChar.form ? ` · ${lotChar.form}` : ""}</p>
                  <div className="sdx-auc-chips">
                    <span className="sdx-auc-chip"><Star size={13} /> Rating <b>{overallRating(lotChar.stats)}</b></span>
                  </div>
                </div>
              </div>
              <div className="sdx-auc-bidpill">
                {auction.highBid ? (
                  auction.highBid.playerId === user?.id ? <>YOUR BID <strong>${auction.highBid.amount}</strong></> : <>{(auctionLeader?.name || "Opponent").toUpperCase()} LEADS <strong>${auction.highBid.amount}</strong></>
                ) : <>UP FOR AUCTION <strong>${AUCTION_STARTING_BID}</strong></>}
              </div>
              {/* Lot status line — always exactly one video-verified status
                  (the insufficient-cash warning renders here, red). */}
              <div className={lotStatus.warn ? "sdx-auc-notice" : "sdx-auc-status"} role={lotStatus.warn ? "alert" : "status"}>{lotStatus.warn ? "⚠ " : ""}{lotStatus.text}</div>
              <div className={`glass sdx-auc-bidbox${isMyAuctionTurn && !lotTransitioning ? " sdx-auc-bidbox-myturn" : ""}`}>
                {/* Defect 3: the turn banner — a pulsing YOUR TURN call to
                    act (or a quiet "opponent deciding" wait) right above
                    the buttons, so the turn is never just "the buttons
                    look enabled". The mobile copy lives in the sticky
                    bar below; CSS shows exactly one of the two. */}
                {turnBanner && (
                  <div role="status" className={`sdx-auc-turn sdx-auc-turn-${turnBanner.kind}`}>{turnBanner.text}</div>
                )}
                <AuctionBidButtons canBid={canBid} canPass={canPass} auctionMin={auctionMin} onBid={() => void placeAuctionBid(auctionMin)} onPass={() => void passAuctionLot()} />
                {error && <p role="alert" className="sdx-auc-msg sdx-auc-msg-err">{error}</p>}
                {auction.highBid && auction.highBid.playerId === user?.id && <p className="sdx-auc-msg sdx-auc-msg-win">You are winning this lot at ${auction.highBid.amount}.</p>}
                <AnimatePresence>
                  {/* Defect 5: the banner renders only on the lot it was
                      tagged with — even if its state somehow survived a
                      lot change, it can never show on the next lot. */}
                  {outbidNotice && outbidNotice.lotIndex === auction.index && (
                    <motion.p
                      key={`outbid-${auction.index}-${outbidNotice.amount}`}
                      initial={{ opacity: 0, y: -6, scale: 0.95 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0 }}
                      role="alert"
                      className="sdx-auc-outbid"
                    >
                      Outbid! {outbidNotice.by} bid ${outbidNotice.amount} — raise to stay in the lot.
                    </motion.p>
                  )}
                </AnimatePresence>
                <div className="sdx-auc-feed">
                  <h4><Radio size={13} /> LIVE BIDS</h4>
                  {auction.bids.length === 0 ? <p className="text-sm text-muted mt-2">No bids yet — the opening bid is ${AUCTION_FIRST_BID}.</p> : (
                    <div className="sdx-auc-feed-list">
                      {[...auction.bids].reverse().slice(0, 6).map((b) => (
                        <div key={`${b.playerId}-${b.amount}-${b.at}`} className="sdx-auc-feed-row"><span>{room.players.find((p) => p.id === b.playerId)?.name || "Player"}{b.playerId === user?.id ? " (you)" : ""}</span><b>${b.amount}</b></div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              {/* Special abilities + cosmetic items (§12–§17): enabled in
                  Chaos (and custom rooms with abilities on) with real
                  effects via applyAuctionAbility; DISABLED in Classic and
                  Ranked with the reason shown. The bot never uses them. */}
              <AuctionAbilities mode={auctionConfig.mode} usesLeft={abilityUsesLeft} onUse={(id) => void applyAuctionAbility(id)} />
              {stealPicking && (
                <div className="sdx-auc-steal" data-testid="steal-picker" role="dialog" aria-label="Choose a character to steal">
                  <p className="font-bold">Steal one character from an opposing team (1 per match):</p>
                  {stealOpponents.length === 0 ? (
                    <p className="text-sm text-muted mt-1">No opposing player in the room yet — nothing to steal.</p>
                  ) : (
                    stealOpponents.map(({ player: op, team: opTeam }) => {
                      const opWins = winsOf(auction, op.id);
                      return (
                        <div key={op.id} className="mt-2">
                          <p className="text-sm font-bold">Steal one character from {op.name}&apos;s team (Team {opTeam}):</p>
                          {opWins.length === 0 ? (
                            <p className="text-sm text-muted mt-1">{op.name} hasn&apos;t drafted anyone yet — nothing to steal.</p>
                          ) : (
                            <div className="flex flex-wrap gap-2 mt-2">
                              {opWins.map((id) => {
                                const c = allCharacters().find((x) => x.id === id);
                                return (
                                  <button key={id} type="button" onClick={() => setStealConfirm(id)} className={`rounded-lg border px-3 py-2 text-sm font-bold ${stealConfirm === id ? "border-[#f2a0bc] bg-[#f2a0bc]/20" : "border-white/20 bg-white/5"}`}>
                                    {c?.name || id}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                  {stealConfirm && (
                    <p className="text-sm mt-2" role="status">
                      Steal {allCharacters().find((x) => x.id === stealConfirm)?.name}? The original purchase stays recorded.
                      <button type="button" onClick={() => void applyAuctionAbility("steal", stealConfirm)} className="ml-2 rounded-lg bg-[#f2a0bc] text-[#2b1d22] px-3 py-1.5 font-black">Confirm steal</button>
                      <button type="button" onClick={() => setStealConfirm(null)} className="ml-2 rounded-lg bg-white/10 px-3 py-1.5 font-bold">Cancel</button>
                    </p>
                  )}
                  <button type="button" onClick={() => { setStealPicking(false); setStealConfirm(null); }} className="mt-2 text-sm font-bold text-muted">Close</button>
                </div>
              )}
              {/* Cosmetic interaction effects (§14–§17): the active effects
                  on this match, auto-removed after 4 s. The toggle disables
                  their display (the effects are cosmetic only — they never
                  touch the timer, budgets, teams or result). */}
              <div className="sdx-auc-effects mt-2 flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => setEffectsOn(!effectsOn)} aria-pressed={effectsOn} className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-bold">
                  Visual effects: {effectsOn ? "On" : "Off"}
                </button>
                {visibleInteractionEffects.map((e) => (
                  <span key={e.id} data-interaction={e.kind} role="status" className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-bold">
                    {{ flashbang: "✨ Flashbang!", tomato: "🍅 Tomato splat!", "fat-seal": "🦭 Fat Seal!", filter: "🎭 Funny filter!" }[e.kind]} {e.fromPlayerId === user?.id ? "(you)" : `from ${room.players.find((p) => p.id === e.fromPlayerId)?.name || "opponent"}`}
                  </span>
                ))}
              </div>
            </div>
            {/* RIGHT — OTHER PLAYERS (Phase 2): one block per other player,
                each with their team badge, balance, latest bid and drafted
                list with prices paid. With 2 players this is exactly the
                old single-opponent panel (same figures, same order). */}
            <div className="glass sdx-auc-panel">
              {/* "HA" taunt — big red laugh near the opponent panel while the
                  opponent-win (SOLD) celebration is up; it auto-dismisses
                  with it (same condition as the SoldStamp). Cosmetic only. */}
              {celebration?.kind === "sold" && celebration.lotIndex === auction?.index && (
                <div className="sdx-auc-ha" aria-hidden>HA</div>
              )}
              <h3 className="sdx-auc-panel-head"><Users size={20} /> {room.players.filter((p) => p.id !== user?.id).length === 1 ? <>OPPONENT{auctionOpponent ? <small>· {auctionOpponent.name}</small> : null}{auctionOpponent?.isBot ? <small> · 🤖 BOT</small> : null}</> : "OTHER PLAYERS"}</h3>
              {room.players.filter((p) => p.id !== user?.id).map((op) => {
                const opSeat = room.players.findIndex((p) => p.id === op.id);
                const opLatestBid = auction ? [...auction.bids].reverse().find((b) => b.playerId === op.id)?.amount ?? null : null;
                const opWins = winsOf(auction, op.id);
                return (
                  <div key={op.id} className="mt-3 first:mt-0">
                    {room.players.filter((p) => p.id !== user?.id).length > 1 && (
                      <p className="font-black text-sm">{op.name} · Team {teamOfSeatIndex(opSeat)}{op.isBot ? " · 🤖 BOT" : ""}</p>
                    )}
                    <p className="sdx-auc-balance-label">{room.players.filter((p) => p.id !== user?.id).length > 1 ? "BALANCE" : "OPPONENT BALANCE"}</p>
                    <div className="sdx-auc-stats">
                      <div className="sdx-auc-stat"><small>BUDGET</small><b>${balanceOf(auction, op.id)}</b></div>
                      <div className="sdx-auc-stat"><small>LEADING</small><b>{opLatestBid !== null ? `$${opLatestBid}` : "—"}</b></div>
                    </div>
                    <p className="sdx-auc-minbid">Spent <b>${auctionStartBalance - balanceOf(auction, op.id)}</b> of ${auctionStartBalance}</p>
                    <div className="sdx-auc-drafted">DRAFTED ({opWins.length})</div>
                    <AuctionDraftedList ids={opWins} amounts={auctionAmountFor} />
                  </div>
                );
              })}
              {room.players.filter((p) => p.id !== user?.id).length === 0 && (
                <p className="text-sm text-muted mt-2">No opponent in the room yet</p>
              )}
            </div>
          </motion.div>
          {/* Mobile sticky bidding bar (§34): a direct child of
              .sdx-auction (after the grid), so it sticks to the viewport
              bottom while the player scrolls the whole lot section — team
              panels included. Mobile-only (display:none on desktop); the
              in-flow copy in the bid box is hidden on mobile, so the two
              never show at once. */}
          <div className={`sdx-auc-stickybar${isMyAuctionTurn && !lotTransitioning ? " sdx-auc-stickybar-myturn" : ""}`}>
            {/* Defect 3 (mobile): the same turn banner inside the sticky
                bar, so it is visible wherever the player is scrolled —
                the in-flow copy above is hidden on mobile. */}
            {turnBanner && (
              <div role="status" className={`sdx-auc-turn sdx-auc-turn-${turnBanner.kind}`}>{turnBanner.text}</div>
            )}
            <AuctionBidButtons canBid={canBid} canPass={canPass} auctionMin={auctionMin} onBid={() => void placeAuctionBid(auctionMin)} onPass={() => void passAuctionLot()} />
          </div>
          {auction.history.length > 0 && (
            <div className="glass rounded-2xl p-5 sdx-auc-history">
              <h3 className="font-black">Auction history</h3>
              <div className="sdx-auc-history-chips">{auction.history.map((h, i) => { const c = allCharacters().find((x) => x.id === h.characterId); return <span key={`${h.characterId}-${i}`}>{c?.name || h.characterId} → {h.winnerId ? `${room.players.find((p) => p.id === h.winnerId)?.name || "Player"} $${h.amount}` : "unsold"}</span>; })}</div>
            </div>
          )}
        </div>
      )}

      {/* Auction complete → team analysis */}
      {room.mode === "auction" && auction && auction.status === "done" && (
        <div className="mt-6">
          <h2 className="text-2xl font-black">Auction Complete — Team Power Analysis</h2>
          <p className="text-sm text-muted mt-1">{auction.history.filter((h) => h.winnerId).length} of {auction.poolSize} characters awarded · 0 unsold — every lot goes to a player.</p>
          {/* §20 Power Scaling result (auction-only path — never the
              simulator). Real scores from the real drafted teams. */}
          {auctionFinalResult && (
            <p className="text-sm font-bold mt-2" role="status">
              Power Scaling — Team A {auctionFinalResult.scoreA} vs Team B {auctionFinalResult.scoreB} · {auctionFinalResult.winner === "DRAW" ? "DRAW — equal scores" : `Team ${auctionFinalResult.winner} wins`}
            </p>
          )}
          {/* Defect 9 (live-test 2026-12-10): total power 487.7 vs 270.4
              with a loss on Power Scaling 77.4 vs 84.6 confused players.
              Total power is the SUM of every character's rating, so a team
              with more characters totals more — but the winner is decided
              by the Power Scaling score, the AVERAGE per-character score +
              synergy. Numbers and formula unchanged; this copy only
              explains why a higher total can still lose. */}
          {auctionFinalResult && (
            <p className="text-sm text-muted mt-2">
              Why can the team with more total power lose? Total power just adds up every character&apos;s rating, so a team with more characters totals more. The winner is decided by the Power Scaling score above — the <b className="text-white">average</b> per-character score + synergy — so the stronger team <i>on average</i> wins, even with a lower total.
            </p>
          )}
          {room.rematchCode && (
            <p className="text-sm font-bold mt-2">A rematch room was created: <Link href={`/room/${room.rematchCode}`} className="text-accent font-bold">Join room {room.rematchCode}</Link> — a fresh match with new characters.</p>
          )}
          <div className="grid md:grid-cols-2 gap-4 mt-4">
            {splitIntoTeams(room.players).map((group, gi) => {
              const base = teamStats(group.map((p) => p.id), auction.wins);
              // Defect 2 (synergy mismatch): teamStats uses the
              // keyword-boosted teamSynergy (rating.ts), which adds up to
              // +3 for ability keywords like "Regeneration" — that showed
              // 6/10–4/10 here. The §20 result (and the battle page
              // footer) use the universe-only auctionTeamSynergy: 5/10–
              // 3/10 for S5T6NX. Auction display only — the draft/1v1
              // panel below keeps teamSynergy, which is correct there.
              const s = { ...base, synergy: auctionTeamSynergy(base.chars.map((c) => c.universe)) };
              const spent = group.reduce((sum, p) => sum + (auctionStartBalance - balanceOf(auction, p.id)), 0);
              return (
                <div key={gi} className="glass rounded-2xl p-5">
                  <h3 className="font-black">Team {gi === 0 ? "A" : "B"} — {group.map((p) => p.name).join(" & ")}</h3>
                  <div className="flex gap-6 mt-3 text-sm"><span>Total power <b className="text-lg">{s.power}</b></span><span>Avg rating <b className="text-lg">{s.avg}</b></span><span>Synergy <b className="text-lg">{s.synergy}/10</b></span><span>Spent <b className="text-lg">${spent} / ${auctionStartBalance}</b></span></div>
                  <div className="space-y-2 mt-4">
                    <StatBar label="Attack" value={Math.round(s.chars.reduce((a, c) => a + c.stats.attack, 0) / Math.max(1, s.chars.length))} color="#FF4567" />
                    <StatBar label="Speed" value={Math.round(s.chars.reduce((a, c) => a + c.stats.speed, 0) / Math.max(1, s.chars.length))} color="#edf0f3" />
                    <StatBar label="Durability" value={Math.round(s.chars.reduce((a, c) => a + c.stats.durability, 0) / Math.max(1, s.chars.length))} color="#00E89D" />
                    <StatBar label="Abilities" value={Math.round(s.chars.reduce((a, c) => a + c.stats.abilities, 0) / Math.max(1, s.chars.length))} />
                  </div>
                  {/* Drafted list, grouped by team: who won each character
                      and what they paid for it (from the closed-lot history). */}
                  <div className="flex flex-wrap gap-2 mt-4">{s.chars.map((c) => { const h = auction.history.find((x) => x.characterId === c.id); const winnerName = h?.winnerId ? room.players.find((p) => p.id === h.winnerId)?.name : null; return <span key={c.id} className="bg-white/10 rounded-full px-3 py-1 text-xs font-bold">{c.name} · {winnerName || "—"}{h?.amount !== null && h?.amount !== undefined ? ` · $${h.amount}` : ""} · {overallRating(c.stats)}</span>; })}</div>
                </div>
              );
            })}
          </div>
          {error && <p className="text-sm text-[#fecaca] mt-4">{error}</p>}
          {!battleReady && <p className="text-sm text-[#fecaca] mt-4">Both teams need at least one character to battle.</p>}
          {/* Practice result (§27): shown in-room, never a battle record —
              practice matches award no XP and never count as ranked. */}
          {isPracticeAuction && practiceResult && auctionFinalResult && (
            <div className="mt-6 rounded-2xl border border-[#f2a0bc]/50 bg-white/5 p-5" data-testid="practice-result" role="status">
              <h3 className="font-black text-lg">🤖 Practice Result — {practiceResult.winner === "DRAW" ? "DRAW" : practiceResult.winner === "A" ? "Team A wins" : "Team B wins"}</h3>
              <p className="text-sm mt-1">{practiceResultText(practiceResult.winner, practiceResult.scoreA, practiceResult.scoreB, true)}</p>
              <p className="text-sm text-muted mt-1">Power Scaling — Team A {practiceResult.scoreA} vs Team B {practiceResult.scoreB}. The bot opponent is labelled BOT everywhere; no battle was recorded and no XP was awarded.</p>
            </div>
          )}
          {/* Alternative result methods (§21): Host Judging (host picks the
              winner) and Player Voting (both players vote; a split 1–1
              falls back to the §20 Power Scaling score). Power Scaling
              rooms keep the RUN BATTLE button below. */}
          {!isPracticeAuction && auctionConfig.resultMethod === "host-judging" && (
            <div className="mt-6 rounded-2xl border border-white/10 bg-white/5 p-5" data-testid="host-judging">
              <h3 className="font-black">Host Judging — the host picks the winner</h3>
              {isHost ? (
                <div className="flex flex-wrap gap-2 mt-3">
                  <button type="button" onClick={() => void runBattleAlternate("host-judging", "A")} disabled={busy} className="rounded-xl bg-[#f2a0bc] text-[#2b1d22] px-5 py-2.5 font-black disabled:opacity-50">Team A wins</button>
                  <button type="button" onClick={() => void runBattleAlternate("host-judging", "B")} disabled={busy} className="rounded-xl bg-[#f2a0bc] text-[#2b1d22] px-5 py-2.5 font-black disabled:opacity-50">Team B wins</button>
                  <button type="button" onClick={() => void runBattleAlternate("host-judging", "DRAW")} disabled={busy} className="rounded-xl bg-white/10 px-5 py-2.5 font-black disabled:opacity-50">Draw</button>
                </div>
              ) : (
                <p className="text-sm text-muted mt-2">Waiting for the host ({room.hostName}) to judge the match…</p>
              )}
            </div>
          )}
          {!isPracticeAuction && auctionConfig.resultMethod === "player-voting" && (
            <div className="mt-6 rounded-2xl border border-white/10 bg-white/5 p-5" data-testid="player-voting">
              <h3 className="font-black">Player Voting — vote for the stronger team</h3>
              <p className="text-sm text-muted mt-1">One vote each. Both votes for the same team decide it; a split 1–1 falls back to the Power Scaling score; a single vote decides if the other player abstains.</p>
              <div className="flex flex-wrap gap-2 mt-3">
                <button type="button" onClick={() => void castVote("A")} disabled={busy || Boolean(user && playerVotes[user.id])} className="rounded-xl bg-[#f2a0bc] text-[#2b1d22] px-5 py-2.5 font-black disabled:opacity-50">Vote Team A</button>
                <button type="button" onClick={() => void castVote("B")} disabled={busy || Boolean(user && playerVotes[user.id])} className="rounded-xl bg-[#f2a0bc] text-[#2b1d22] px-5 py-2.5 font-black disabled:opacity-50">Vote Team B</button>
                <button type="button" onClick={() => void recordVotedResult()} disabled={busy || Object.keys(playerVotes).length === 0} className="rounded-xl bg-white/10 px-5 py-2.5 font-black disabled:opacity-50">Record result</button>
              </div>
              <p className="text-sm mt-2" role="status">
                Votes cast: {Object.keys(playerVotes).length} of 2
                {user && playerVotes[user.id] ? ` · You voted Team ${playerVotes[user.id]}` : ""}
                {Object.keys(playerVotes).length === 2 ? ` · ${room.players.filter((p) => playerVotes[p.id] === "A").length} for A, ${room.players.filter((p) => playerVotes[p.id] === "B").length} for B` : ""}
              </p>
            </div>
          )}
          {(!isPracticeAuction || !practiceResult) && auctionConfig.resultMethod === "power-scaling" && (
            <button onClick={runBattle} disabled={busy || !battleReady} className="mt-6 gradient-bg glow rounded-xl px-8 py-3.5 font-black flex items-center gap-2 disabled:opacity-50"><Swords size={18} /> {busy ? "RECORDING BATTLE…" : "RUN BATTLE SIMULATION"}</button>
          )}
          <button onClick={() => void rematchAuctionMatch()} disabled={busy} className="mt-6 ml-3 bg-white/10 rounded-xl px-8 py-3.5 font-black flex items-center gap-2 disabled:opacity-50"><Swords size={18} /> {busy ? "STARTING REMATCH…" : "REMATCH"}</button>
          <p className="text-xs text-muted mt-3">{auctionConfig.resultMethod === "power-scaling" ? "The result uses the §20 Power Scaling score (Attack 25 / Abilities 25 / Durability 15 / Speed 15 / Intelligence 10 / Synergy 10) — not the battle simulator. Equal scores are a draw (+50 XP each)." : auctionConfig.resultMethod === "host-judging" ? "The result is decided by Host Judging — the host picks the winner. Power Scaling scores are still shown above for reference." : "The result is decided by Player Voting — both players vote; a split 1–1 falls back to the Power Scaling score. Power Scaling scores are still shown above for reference."}{mode === "supabase" ? " The result is recorded in Supabase and XP is awarded server-side, exactly once." : ""}</p>
        </div>
      )}

      {/* Draft complete → team analysis */}
      {draft && draft.status === "complete" && room.mode !== "auction" && (
        <div className="mt-6">
          <h2 className="text-2xl font-black">Draft Complete — Team Power Analysis</h2>
          <div className="grid md:grid-cols-2 gap-4 mt-4">
            {splitIntoTeams(room.players).map((group, gi) => {
              const s = teamStats(group.map((p) => p.id));
              return (
                <div key={gi} className="glass rounded-2xl p-5">
                  <h3 className="font-black">Team {gi === 0 ? "A" : "B"} — {group.map((p) => p.name).join(" & ")}</h3>
                  <div className="flex gap-6 mt-3 text-sm"><span>Total power <b className="text-lg">{s.power}</b></span><span>Avg rating <b className="text-lg">{s.avg}</b></span><span>Synergy <b className="text-lg">{s.synergy}/10</b></span>{room.mode === "budget" && <span>Cost <b className="text-lg">${s.cost} / ${BUDGET_AMOUNT}</b></span>}</div>
                  <div className="space-y-2 mt-4">
                    <StatBar label="Attack" value={Math.round(s.chars.reduce((a, c) => a + c.stats.attack, 0) / Math.max(1, s.chars.length))} color="#FF4567" />
                    <StatBar label="Speed" value={Math.round(s.chars.reduce((a, c) => a + c.stats.speed, 0) / Math.max(1, s.chars.length))} color="#edf0f3" />
                    <StatBar label="Durability" value={Math.round(s.chars.reduce((a, c) => a + c.stats.durability, 0) / Math.max(1, s.chars.length))} color="#00E89D" />
                    <StatBar label="Abilities" value={Math.round(s.chars.reduce((a, c) => a + c.stats.abilities, 0) / Math.max(1, s.chars.length))} />
                  </div>
                  <div className="flex flex-wrap gap-2 mt-4">{s.chars.map((c) => <span key={c.id} className="bg-white/10 rounded-full px-3 py-1 text-xs font-bold">{c.name} · {overallRating(c.stats)}</span>)}</div>
                </div>
              );
            })}
          </div>
          {error && <p className="text-sm text-[#fecaca] mt-4">{error}</p>}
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
  </>
  );
}
