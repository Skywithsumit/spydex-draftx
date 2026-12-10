"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { Swords, Globe, Users, Timer, Eye, Pencil, ArrowRight, Coins, Shuffle, Zap, Layers, ShieldCheck, Crown, Infinity as InfinityIcon, Lock, Sparkles } from "lucide-react";
import { getSession, genRoomCode, upsertRoom, useBrowserValue, type Room, type User } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { createRoomInDb } from "@/lib/supabase";
import { UNIVERSES, CHARACTERS } from "@/lib/data";
import { BUDGET_AMOUNT } from "@/lib/rating";
import { AUCTION_BALANCE, AUCTION_POOL_SIZE } from "@/lib/auction";
import { buildPracticePlayers } from "@/lib/auction-practice";
import { resolveTeamSizeForMode } from "@/lib/mode";
import {
  AUCTION_MODE_LABELS,
  DEFAULT_CUSTOM_CONFIG,
  resolveAuctionConfig,
  validateCustomConfig,
  withPlayerCount,
  type AuctionCustomConfig,
  type AuctionModeId,
} from "@/lib/auction-modes";

// ---------- Quick presets (real: applying one rewrites the form) ----------
// Standard Draft = the reference defaults (3 rounds, 2 players, 60s, public).
// Challenge Mode = the $20 Draft Challenge (budget mode forces Multiverse +
// fixed 5-pick teams; 2 players). Multiverse Draft = Standard Draft with an
// 8-player room. Active preset is derived from the effective form values
// (forced values resolved), so switching modes updates the highlight too.
type PresetValues = { mode: Room["mode"]; universe: string; teamSize: number; playerLimit: number; timerSec: number; isPublic: boolean };
const PRESETS: { id: string; label: string; icon: typeof Swords; values: PresetValues }[] = [
  { id: "standard", label: "Standard Draft", icon: Swords, values: { mode: "draft", universe: "all", teamSize: 3, playerLimit: 2, timerSec: 60, isPublic: true } },
  { id: "challenge", label: "Challenge Mode", icon: Crown, values: { mode: "budget", universe: "all", teamSize: 5, playerLimit: 2, timerSec: 60, isPublic: true } },
  { id: "multiverse", label: "Multiverse Draft", icon: InfinityIcon, values: { mode: "draft", universe: "all", teamSize: 3, playerLimit: 8, timerSec: 60, isPublic: true } },
];

const ROOM_NAME_IDEAS = [
  "Battle Arena", "Draft Night", "Anime Showdown", "Champion Draft",
  "Multiverse Clash", "Sakura Showdown", "Legends Arena", "Power Draft",
];

export default function CreatePage() {
  const router = useRouter();
  const { user: authUser, loading, mode } = useAuth();
  const localUser: User | null = useBrowserValue("session", () => getSession(), null);
  const user = useMemo(
    () => (mode === "supabase" ? authUser : localUser ? { id: localUser.id, username: localUser.username } : null),
    [mode, authUser, localUser],
  );
  const [form, setForm] = useState({ name: "", mode: "draft" as Room["mode"], universe: "all", teamSize: 3, playerLimit: 2, timerSec: 60, isPublic: true });
  // Anime Auction variant (§27) + host Custom settings (§28). Default is
  // Classic ($20 / 9 lots / 20 s, no abilities) — see resolveAuctionConfig.
  const [auctionVariant, setAuctionVariant] = useState<AuctionModeId>("classic");
  const [customConfig, setCustomConfig] = useState<AuctionCustomConfig>({ ...DEFAULT_CUSTOM_CONFIG });
  const resolvedAuction = useMemo(() => {
    try {
      return resolveAuctionConfig(
        auctionVariant,
        auctionVariant === "custom" ? customConfig : null,
        auctionVariant === "single" ? customConfig.singleUniverse ?? null : null,
      );
    } catch {
      return null;
    }
  }, [auctionVariant, customConfig]);
  const customProblems = auctionVariant === "custom" ? validateCustomConfig(customConfig) : [];
  // Single Anime: most series hold fewer than 9 characters (Dragon Ball:
  // 7, Bleach: 6) — the match auctions every character in the series, so
  // the displayed lot count is the series size, not 9. (displayLots itself
  // is computed below, after effectivePlayerLimit — lots scale 9/12/18
  // with the player count.)
  const singleUniverseCount = customConfig.singleUniverse ? CHARACTERS.filter((c) => c.universe === customConfig.singleUniverse).length : 0;
  // Auction starting balance: fixed $20 per player — no picker, no choice
  // (Sumit confirmed 2026-12-08; migration 0017 enforces it server-side).
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  // Redirect when definitely logged out. Local mode: getSession() reads
  // localStorage directly, so this is correct on mount (useBrowserValue is
  // still null pre-hydration — do NOT redirect on `!user` alone here, or
  // a logged-in local user would be bounced to /login before hydration).
  useEffect(() => {
    // Guard redirects use replace, not push (defect #11): a pushed
    // /login entry leaves the guarded page in the stack, so browser
    // Back from /login lands on it again and is bounced straight back
    // to /login — Back appears to do nothing. With replace, Back from
    // /login goes to the page before the guarded one.
    if (mode === "supabase") { if (!loading && !authUser) router.replace("/login"); }
    else if (typeof window !== "undefined" && !getSession()) router.replace("/login");
  }, [router, mode, loading, authUser]);
  // While the session is still restoring, show Loading — NOT
  // "Redirecting to login…". A signed-in user whose session is a beat
  // late must never see a login redirect flash on open.
  if (loading) return <p className="text-center py-20 text-muted">Loading…</p>;
  if (!user) return <p className="text-center py-20 text-muted">Redirecting to login…</p>;
  const isBudget = form.mode === "budget";
  const isAuction = form.mode === "auction";
  const is1v1 = form.mode === "1v1";
  // Effective team size for the selected mode (1v1 is always 1 character
  // each; budget/auction are fixed 5 — see resolveTeamSizeForMode).
  const effectiveTeamSize = resolveTeamSizeForMode(form.mode, form.teamSize);
  const effectiveUniverse = isBudget || isAuction ? "all" : form.universe;
  const effectivePlayerLimit = isAuction ? ([2, 4, 6].includes(form.playerLimit) ? form.playerLimit : 2) : isBudget ? Math.min(form.playerLimit, 5) : form.playerLimit;
  // Lots scale with the player count (9/12/18 — effectiveAuctionLots):
  // the balance line, the variant blurbs and the explainer show the count
  // this room will actually play. Mega keeps 15 and Custom keeps the
  // host's choice (both handled inside withPlayerCount). Single caps at
  // the series size.
  const effectiveAuction = resolvedAuction ? withPlayerCount(resolvedAuction, effectivePlayerLimit) : null;
  const displayLots = auctionVariant === "single" && singleUniverseCount > 0 ? Math.min(effectiveAuction?.lots ?? 9, singleUniverseCount) : effectiveAuction?.lots ?? AUCTION_POOL_SIZE;
  const activePreset = PRESETS.find((p) =>
    p.values.mode === form.mode &&
    p.values.universe === effectiveUniverse &&
    p.values.teamSize === effectiveTeamSize &&
    p.values.playerLimit === effectivePlayerLimit &&
    p.values.timerSec === form.timerSec &&
    p.values.isPublic === form.isPublic,
  )?.id ?? null;
  const randomizeName = () => {
    const ideas = ROOM_NAME_IDEAS.filter((idea) => `${user.username}'s ${idea}` !== form.name);
    const pick = ideas[Math.floor(Math.random() * ideas.length)];
    setForm({ ...form, name: `${user.username}'s ${pick}` });
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(""); setBusy(true);
    const code = genRoomCode();
    const name = form.name.trim() || `${user.username}'s Battle`;
    // $20 Draft Challenge: fixed 5-pick teams, $20 per-player budget, Multiverse only
    // (the budget completion guarantee is computed over the whole roster),
    // and at most 5 players — the cap is a playability limit (see draft.ts);
    // the old round-5 stall justification is gone since the low-tier
    // expansion made the $2 pool 26 deep (was 16).
    // Character Auction: fixed 5-win teams, fixed $20 starting balance,
    // Multiverse only, 2 / 4 / 6 players (Phase 2 — Team A vs Team B,
    // interleaved seats). The room starts only when exactly that many
    // players have joined.
    // 1v1 Character Battle: exactly 1 character each (resolveTeamSizeForMode).
    const teamSize = resolveTeamSizeForMode(form.mode, form.teamSize);
    const universe = isBudget || isAuction ? "all" : form.universe;
    const budget = isBudget ? BUDGET_AMOUNT : null;
    const auctionBalanceValue = isAuction ? AUCTION_BALANCE : null;
    const playerLimit = isAuction ? ([2, 4, 6].includes(form.playerLimit) ? form.playerLimit : 2) : isBudget ? Math.min(form.playerLimit, 5) : form.playerLimit;
    // Anime Auction variant (§27–§28): resolve the mode config now so an
    // invalid Custom setup (or a Single Anime match with no series) fails
    // here with a plain message instead of creating a broken room.
    const isPractice = isAuction && auctionVariant === "practice";
    let auctionCfg: AuctionCustomConfig | null = null;
    if (isAuction) {
      try {
        resolveAuctionConfig(
          auctionVariant,
          auctionVariant === "custom" ? customConfig : null,
          auctionVariant === "single" ? customConfig.singleUniverse ?? null : null,
        );
        auctionCfg = auctionVariant === "custom" ? customConfig : auctionVariant === "single" ? { ...DEFAULT_CUSTOM_CONFIG, animePool: "single", singleUniverse: customConfig.singleUniverse ?? null } : null;
      } catch (err) {
        setBusy(false);
        setErr(err instanceof Error ? err.message : "Invalid auction settings.");
        return;
      }
      if (auctionVariant === "custom") {
        const problems = validateCustomConfig(customConfig).filter(
          (p) => !p.startsWith("Custom anime selection") && !p.startsWith("Custom character pool"),
        );
        if (problems.length > 0) { setBusy(false); setErr(problems.join(" ")); return; }
      }
    }
    // Practice Auction is LOCAL-MODE ONLY (the bot opponents live in this
    // browser; Supabase rooms have no bot players and no fake opponents
    // are ever created server-side). A Practice room is therefore always
    // a local room with the bots already added — even when the app is in
    // Supabase mode — and the room page labels the bots everywhere.
    // Phase 2: the room fills to the selected count — solo 2 = human +
    // 1 bot, solo 4 = human + 3 bots, solo 6 = human + 5 bots. The human
    // takes seat 1 (Team A); bot teammates sit on seats 3 and 5, bot
    // opponents on seats 2, 4 and 6 (buildPracticePlayers).
    if (isPractice) {
      const room: Room = {
        code, name, hostId: user.id, hostName: user.username, mode: "auction", universe: "all",
        teamSize, rounds: teamSize, timerSec: form.timerSec, playerLimit, isPublic: form.isPublic,
        budget: null, auctionBalance: AUCTION_BALANCE, status: "lobby",
        players: buildPracticePlayers(user.id, user.username, playerLimit),
        draft: null, auctionMode: "practice", auctionConfig: null, isPractice: true,
        createdAt: new Date().toISOString(),
      };
      upsertRoom(room); setBusy(false); router.push(`/room/${code}`);
      return;
    }
    if (mode === "supabase") {
      const res = await createRoomInDb({ code, name, hostId: user.id, mode: form.mode, universe, teamSize, playerLimit, timerSec: form.timerSec, isPublic: form.isPublic, budget, auctionBalance: auctionBalanceValue, auctionMode: isAuction ? auctionVariant : undefined, auctionConfig: auctionCfg ? (auctionCfg as unknown as Record<string, unknown>) : undefined, isPractice: false });
      setBusy(false);
      if (!res.ok) { setErr(res.error || "Could not create the room in Supabase."); return; }
      router.push(`/room/${code}`);
      return;
    }
    const room: Room = { code, name, hostId: user.id, hostName: user.username, mode: form.mode, universe, teamSize, rounds: teamSize, timerSec: form.timerSec, playerLimit, isPublic: form.isPublic, budget, auctionBalance: auctionBalanceValue, status: "lobby", players: [{ id: user.id, name: user.username }], draft: null, auctionMode: isAuction ? auctionVariant : undefined, auctionConfig: auctionCfg, isPractice: false, createdAt: new Date().toISOString() };
    upsertRoom(room); setBusy(false); router.push(`/room/${code}`);
  };
  const field = "w-full mt-1 bg-[#506e53] border border-[#58765a] rounded-lg px-3 py-2.5 text-white placeholder:text-white/40 focus:border-[#e49ab2] focus:ring-2 focus:ring-[#e49ab2]/40 focus:outline-none";
  const label = "text-sm font-bold flex items-center gap-1.5 text-white/90";
  const pill = "flex items-center gap-1.5 rounded-full border border-[#f2a0bc]/50 bg-[#3c4043]/70 px-3.5 py-1.5 text-xs font-bold text-white/90";
  // Side panels use a pennant cut (pointed bottom) like the reference banners.
  const sidePanel = "relative px-5 pt-5 pb-8 bg-[#3c4043]/95 [clip-path:polygon(0_0,100%_0,100%_calc(100%-16px),50%_100%,0_calc(100%-16px))]";
  const featureRow = "flex items-center gap-2.5 py-2.5 border-b border-white/10 last:border-0 text-sm font-semibold text-white/90";
  return (
    <div className="relative overflow-hidden">
      {/* Original cinematic night-scene backdrop (generated for SPYDEX) */}
      <div className="absolute inset-0 -z-10">
        <Image src="/images/create-battle-room-bg.jpg" alt="" fill priority className="object-cover object-center" />
        <div className="absolute inset-0 bg-gradient-to-b from-[#3f5a44]/75 via-[#3f5a44]/35 to-[#3f5a44]/90" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_35%,rgba(8,6,18,0.55)_100%)]" />
      </div>
      {/* Flanking warriors — SPYDEX's own original roster portraits.
          Left: dark/purple Sasuke (Rinnegan). Right: golden Naruto (KCM).
          Hidden below lg; glow + masks fade them toward the centre/bottom. */}
      <div aria-hidden className="pointer-events-none absolute inset-y-0 left-0 z-0 hidden w-[300px] xl:w-[380px] lg:block">
        <div className="absolute inset-0 [mask-image:linear-gradient(to_right,black_45%,transparent_96%)]">
          <Image src="/characters/sasuke-rinnegan.jpg" alt="" fill className="object-cover object-top [filter:drop-shadow(0_0_45px_rgba(242,168,188,0.6))]" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#3f5a44] via-transparent to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-b from-[#3f5a44]/50 via-transparent to-transparent" />
        </div>
      </div>
      <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 z-0 hidden w-[300px] xl:w-[380px] lg:block">
        <div className="absolute inset-0 [mask-image:linear-gradient(to_left,black_45%,transparent_96%)]">
          <Image src="/characters/naruto-kcm.jpg" alt="" fill className="object-cover object-top [filter:drop-shadow(0_0_45px_rgba(251,191,36,0.55))]" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#3f5a44] via-transparent to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-b from-[#3f5a44]/50 via-transparent to-transparent" />
        </div>
      </div>

      <div className="relative z-10 mx-auto max-w-6xl px-4 pt-10 pb-16 md:pt-14">
        {/* Title */}
        <p className="text-center text-sm md:text-base font-black tracking-[0.55em] text-white/90">CREATE</p>
        <h1 className="text-center text-5xl md:text-7xl font-black leading-none text-[#f5f0e3]">BATTLE ROOM</h1>
        <p className="text-center text-silver mt-3 text-sm md:text-base">Set up your draft, share the room code, and battle with your friends.</p>
        {/* Pills */}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          <span className={pill}><Zap size={13} className="text-[#FACC15]" /> Live Room</span>
          <span className={pill}><Users size={13} className="text-[#f4afc7]" /> 2–8 Players</span>
          <span className={pill}><Layers size={13} className="text-[#edf0f3]" /> Multiple Universes</span>
          <span className={pill}><ShieldCheck size={13} className="text-[#34D399]" /> Real-time Draft</span>
        </div>
        {mode === "supabase" && <p className="mx-auto max-w-3xl text-xs text-green-300 bg-green-400/10 border border-green-400/30 rounded-lg px-3 py-2 mt-5 text-center">Supabase mode — this room is created in the database and visible to other players in realtime.</p>}
        {mode === "local" && <p className="mx-auto max-w-3xl text-xs text-amber-300 bg-amber-400/10 border border-amber-400/30 rounded-lg px-3 py-2 mt-5 text-center">Local demo mode — rooms live only in this browser. Connect Supabase for cross-device rooms.</p>}

        <div className="mt-8 grid gap-5 items-start lg:grid-cols-[250px_minmax(0,1fr)_250px]">
          {/* Room Features — left on desktop, last on mobile */}
          <aside className={`${sidePanel} order-3 lg:order-1`}>
            <h2 className="flex items-center gap-2 text-base font-black text-[#E8C477]"><Sparkles size={16} /> Room Features</h2>
            <div className="mt-3">
              <p className={featureRow}><Zap size={15} className="text-[#FACC15] shrink-0" /> Real-time Sync</p>
              <p className={featureRow}><Layers size={15} className="text-[#f4afc7] shrink-0" /> Custom Drafts</p>
              <p className={featureRow}><InfinityIcon size={15} className="text-[#edf0f3] shrink-0" /> Multiple Universes</p>
              <p className={featureRow}><Lock size={15} className="text-[#f2a0bc] shrink-0" /> Private / Public</p>
            </div>
          </aside>

          {/* Form card — first on mobile, centre on desktop */}
          <form onSubmit={submit} className="order-1 lg:order-2 rounded-2xl p-5 md:p-6 space-y-4 border border-[#f2a0bc]/60 bg-[#3c4043]">
            <div>
              <label className={label} htmlFor="room-name"><Pencil size={14} className="text-accent" /> Room Name</label>
              <div className="relative mt-1">
                <input id="room-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={`${field} mt-0 pr-11`} placeholder={`${user.username}'s Battle`} />
                <button type="button" onClick={randomizeName} title="Randomize room name" aria-label="Randomize room name" className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-2 text-white/70 hover:text-white hover:bg-white/10 transition-colors">
                  <Shuffle size={16} />
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div><label className={label} htmlFor="game-mode"><Swords size={14} className="text-accent" /> Game Mode</label><select id="game-mode" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value as Room["mode"], teamSize: resolveTeamSizeForMode(e.target.value, form.teamSize), universe: e.target.value === "budget" || e.target.value === "auction" ? "all" : form.universe, playerLimit: e.target.value === "auction" ? ([2, 4, 6].includes(form.playerLimit) ? form.playerLimit : 2) : form.playerLimit })} className={field}><option value="draft">Anime Power Draft</option><option value="budget">$20 Draft Challenge</option><option value="auction">Character Auction</option><option value="1v1">1v1 Character Battle</option><option value="team">Team vs Team</option></select></div>
              <div><label className={label} htmlFor="universe"><Globe size={14} className="text-secondary" /> Anime Universe</label><select id="universe" value={isBudget || isAuction ? "all" : form.universe} disabled={isBudget || isAuction} onChange={(e) => setForm({ ...form, universe: e.target.value })} className={`${field} disabled:opacity-50`}><option value="all">All Universes (Multiverse)</option>{UNIVERSES.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
              <div>
                <label className={label} htmlFor="team-size"><Users size={14} className="text-accent" /> Team size (draft rounds): {effectiveTeamSize}{is1v1 ? " (1 character each in 1v1 mode)" : ""}</label>
                <div className="flex items-center gap-3 mt-2">
                  <input id="team-size" type="range" min={1} max={5} value={effectiveTeamSize} disabled={isBudget || isAuction || is1v1} onChange={(e) => setForm({ ...form, teamSize: Number(e.target.value) })} className="w-full accent-[#f2a0bc] disabled:opacity-50" />
                  <span className="w-20 shrink-0 text-right text-sm font-bold text-white/90">{effectiveTeamSize} {effectiveTeamSize === 1 ? "Round" : "Rounds"}</span>
                </div>
              </div>
              <div>
                <label className={label} htmlFor="player-limit"><Users size={14} className="text-accent" /> Player limit: {effectivePlayerLimit}{isAuction ? " (2, 4 or 6 players in auction mode — Team A vs Team B)" : isBudget ? " (max 5 in budget mode)" : ""}</label>
                {isAuction ? (
                  <div className="flex items-center gap-2 mt-2" role="group" aria-label="Auction player count">
                    {[2, 4, 6].map((n) => (
                      <button key={n} type="button" onClick={() => setForm({ ...form, playerLimit: n })} aria-pressed={effectivePlayerLimit === n} className={`flex-1 rounded-lg border px-3 py-2.5 text-sm font-black transition-colors ${effectivePlayerLimit === n ? "border-[#f2a0bc] bg-[#f2a0bc] text-[#2b1d22]" : "border-white/20 bg-white/5 text-white/85 hover:bg-white/10"}`}>
                        {n} players{n === 2 ? " (1v1)" : n === 4 ? " (2v2)" : " (3v3)"}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="flex items-center gap-3 mt-2">
                    <input id="player-limit" type="range" min={2} max={isBudget ? 5 : 8} value={effectivePlayerLimit} onChange={(e) => setForm({ ...form, playerLimit: Number(e.target.value) })} className="w-full accent-[#f2a0bc]" />
                    <span className="w-20 shrink-0 text-right text-sm font-bold text-white/90">{effectivePlayerLimit} {effectivePlayerLimit === 1 ? "Player" : "Players"}</span>
                  </div>
                )}
              </div>
              <div><label className={label} htmlFor="timer"><Timer size={14} className="text-accent" /> Turn Timer (Seconds)</label><select id="timer" value={form.timerSec} onChange={(e) => setForm({ ...form, timerSec: Number(e.target.value) })} className={field}><option value={30}>30s</option><option value={60}>60s</option><option value={90}>90s</option><option value={120}>120s</option></select></div>
              <div><label className={label} htmlFor="visibility"><Eye size={14} className="text-accent" /> Visibility</label><select id="visibility" value={form.isPublic ? "public" : "private"} onChange={(e) => setForm({ ...form, isPublic: e.target.value === "public" })} className={field}><option value="public">Public — Listed on Join</option><option value="private">Private — code only</option></select></div>
            </div>
            {is1v1 && <p className="text-xs text-accent bg-[#f2a0bc]/10 border border-[#f2a0bc]/30 rounded-lg px-3 py-2">1v1 Character Battle — one character each, head to head. The winner of the single round takes the battle.</p>}
            {isBudget && <p className="text-xs text-gold bg-amber-400/10 border border-amber-400/30 rounded-lg px-3 py-2">$20 Draft Challenge — each player builds a 5-character team within a ${BUDGET_AMOUNT} budget (2–5 players). Character prices ($2–$9) come from their ratings; picks that break the budget are blocked, and the draft can never deadlock.</p>}
            {isAuction && <div>
              <label className={label} htmlFor="auction-variant"><Sparkles size={14} className="text-accent" /> Auction Variant</label>
              <select id="auction-variant" value={auctionVariant} onChange={(e) => setAuctionVariant(e.target.value as AuctionModeId)} className={field}>
                {(Object.keys(AUCTION_MODE_LABELS) as AuctionModeId[]).map((m) => (
                  <option key={m} value={m}>{AUCTION_MODE_LABELS[m]}</option>
                ))}
              </select>
              <p className="text-sm font-bold flex items-center gap-1.5 mt-3"><Coins size={14} className="text-accent" /> Starting balance per player: ${resolvedAuction?.budget ?? AUCTION_BALANCE} · {displayLots} lots · {resolvedAuction?.lotSeconds ?? 20}s per lot</p>
              <p className="text-xs text-muted mt-1.5">
                {auctionVariant === "classic" && `Classic Auction — 2, 4 or 6 players, $20 each, ${displayLots} lots, 20s per lot, starting price $0, bids rise by exactly +$1, turns rotate in seat order. No special abilities. After the auction the winner is decided by Power Scaling.`}
                {auctionVariant === "chaos" && "Chaos Auction — Classic rules plus Steal (1 per match), +5 Draft Cash (1 per match, max $25 total) and the funny interactions (Flashbang, Tomato, Fat Seal, Filter — cosmetic only, they never affect the timer, budgets or result)."}
                {auctionVariant === "speed" && `Speed Auction — Classic rules with a 5-second decision timer. Same $20, ${displayLots} lots, +$1 bids and turns — just much faster.`}
                {auctionVariant === "mega" && "Mega Auction — $50 starting budget and 15 auction lots for bigger teams. Same +$1 bids, turns and Power Scaling result."}
                {auctionVariant === "legendary" && `Legendary Auction — the pool is high power-tier characters only (overall rating 90+). Same $20, ${displayLots} lots and 20s timer.`}
                {auctionVariant === "single" && `Single Anime Auction — every character comes from one selected anime series. Same $20, ${displayLots} lots and 20s timer.`}
                {auctionVariant === "custom" && "Custom Auction — you set the budget, lots, timer, pools, abilities and result method below. Defaults are Classic ($20, 9 lots, 20s)."}
                {auctionVariant === "ranked" && `Ranked Auction — standardized competitive rules: $20, ${displayLots} lots, 20s, no abilities, server-validated Power Scaling result. Counts toward the leaderboard.`}
                {auctionVariant === "practice" && `Practice Auction — play against ${effectivePlayerLimit - 1} bot opponent${effectivePlayerLimit - 1 === 1 ? "" : "s"} (clearly labelled BOT everywhere). Practice matches award no XP and never count as ranked matches. Local-mode only: the room is created in this browser.`}
              </p>
            </div>}
            {isAuction && auctionVariant === "single" && (
              <div>
                <label className={label} htmlFor="single-universe"><Globe size={14} className="text-secondary" /> Anime series</label>
                <select id="single-universe" value={customConfig.singleUniverse ?? ""} onChange={(e) => setCustomConfig({ ...customConfig, singleUniverse: e.target.value || null })} className={field}>
                  <option value="">Select a series…</option>
                  {UNIVERSES.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </div>
            )}
            {isAuction && auctionVariant === "custom" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-white/10 bg-white/5 p-4">
                <div><label className={label} htmlFor="custom-budget">Starting budget ($)</label><select id="custom-budget" value={customConfig.budget} onChange={(e) => setCustomConfig({ ...customConfig, budget: Number(e.target.value) })} className={field}>{[10, 20, 30, 50, 100].map((b) => <option key={b} value={b}>${b}</option>)}</select></div>
                <div><label className={label} htmlFor="custom-lots">Auction lots</label><select id="custom-lots" value={customConfig.lots} onChange={(e) => setCustomConfig({ ...customConfig, lots: Number(e.target.value) })} className={field}>{[5, 9, 12, 15, 20].map((n) => <option key={n} value={n}>{n} lots</option>)}</select></div>
                <div><label className={label} htmlFor="custom-timer">Decision timer (s)</label><select id="custom-timer" value={customConfig.lotSeconds} onChange={(e) => setCustomConfig({ ...customConfig, lotSeconds: Number(e.target.value) })} className={field}>{[5, 10, 15, 20, 30, 60].map((s) => <option key={s} value={s}>{s}s</option>)}</select></div>
                <div><label className={label} htmlFor="custom-result">Result method</label><select id="custom-result" value={customConfig.resultMethod} onChange={(e) => setCustomConfig({ ...customConfig, resultMethod: e.target.value as AuctionCustomConfig["resultMethod"] })} className={field}><option value="power-scaling">Power Scaling</option><option value="player-voting">Player Voting</option><option value="host-judging">Host Judging</option></select></div>
                <div><label className={label} htmlFor="custom-anime-pool">Anime pool</label><select id="custom-anime-pool" value={customConfig.animePool} onChange={(e) => setCustomConfig({ ...customConfig, animePool: e.target.value as AuctionCustomConfig["animePool"] })} className={field}><option value="all">All Anime</option><option value="single">Single Anime</option></select></div>
                {customConfig.animePool === "single" && (
                  <div><label className={label} htmlFor="custom-single-universe">Series</label><select id="custom-single-universe" value={customConfig.singleUniverse ?? ""} onChange={(e) => setCustomConfig({ ...customConfig, singleUniverse: e.target.value || null })} className={field}><option value="">Select a series…</option>{UNIVERSES.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
                )}
                <div><label className={label} htmlFor="custom-char-pool">Character pool</label><select id="custom-char-pool" value={customConfig.characterPool} onChange={(e) => setCustomConfig({ ...customConfig, characterPool: e.target.value as AuctionCustomConfig["characterPool"] })} className={field}><option value="random">Random</option><option value="balanced">Balanced</option><option value="legendary">Legendary</option></select></div>
                <div className="flex items-center gap-2 pt-6">
                  <input id="custom-abilities" type="checkbox" checked={customConfig.abilitiesEnabled} onChange={(e) => setCustomConfig({ ...customConfig, abilitiesEnabled: e.target.checked })} className="accent-[#f2a0bc] w-4 h-4" />
                  <label htmlFor="custom-abilities" className="text-sm font-bold text-white/90">Special abilities (Steal, +5 Cash)</label>
                </div>
                <div className="flex items-center gap-2 pt-6">
                  <input id="custom-interactions" type="checkbox" checked={customConfig.interactionsEnabled} onChange={(e) => setCustomConfig({ ...customConfig, interactionsEnabled: e.target.checked })} className="accent-[#f2a0bc] w-4 h-4" />
                  <label htmlFor="custom-interactions" className="text-sm font-bold text-white/90">Cosmetic interactions (cosmetic only)</label>
                </div>
                {customProblems.filter((p) => !p.startsWith("Custom anime selection") && !p.startsWith("Custom character pool")).map((p) => (
                  <p key={p} className="text-xs text-[#fecaca] sm:col-span-2">{p}</p>
                ))}
              </div>
            )}
            {isAuction && <p className="text-xs text-gold bg-amber-400/10 border border-amber-400/30 rounded-lg px-3 py-2">Character Auction — {effectivePlayerLimit} players ({effectivePlayerLimit === 2 ? "1v1" : effectivePlayerLimit === 4 ? "2v2" : "3v3"} — Team A vs Team B, odd seats vs even seats), ${resolvedAuction?.budget ?? AUCTION_BALANCE} each. {displayLots} characters are auctioned one by one ({resolvedAuction?.lotSeconds ?? 20}s per lot, starting price $0, bids rise by exactly +$1, turns rotate in seat order). Highest bidder wins the character; no team cap — every lot goes to a player. The auction starts only when all {effectivePlayerLimit} players have joined. After the auction the winner is decided by {resolvedAuction?.resultMethod === "host-judging" ? "Host Judging" : resolvedAuction?.resultMethod === "player-voting" ? "Player Voting" : "Power Scaling"}.</p>}
            {err && <p className="text-sm text-[#fecaca]" role="alert">{err}</p>}
            {/* aria-label keeps the accessible name "CREATE ROOM" so the
                existing budget/auction E2E suites keep finding it, and the
                visually-hidden span keeps :has-text("CREATE ROOM") matching
                for the 1v1 suite — the visible label stays the reference's
                "CREATE BATTLE ROOM". */}
            <button disabled={busy} aria-label="CREATE ROOM" className="w-full rounded-xl py-4 font-black text-base md:text-lg tracking-wide disabled:opacity-50 flex items-center justify-center gap-2 gradient-bg hover:scale-[1.01] transition-all">
              <span className="sr-only">CREATE ROOM</span>
              <Swords size={20} /> {busy ? "CREATING…" : "CREATE BATTLE ROOM"} <ArrowRight size={20} />
            </button>
            <p className="text-xs text-muted text-center">{mode === "local" ? "Local mode: rooms live in this browser. With Supabase, rooms sync in realtime across devices. " : ""}<Link href="/join" className="text-accent font-bold">Browse Public Rooms →</Link></p>
          </form>

          {/* Quick Presets — right on desktop, below the form on mobile */}
          <aside className={`${sidePanel} order-2 lg:order-3`}>
            <h2 className="flex items-center gap-2 text-base font-black text-[#E8C477]"><Crown size={16} /> Quick Presets</h2>
            <div className="mt-3 space-y-2.5">
              {PRESETS.map((p) => {
                const Icon = p.icon;
                const active = activePreset === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setForm({ ...form, ...p.values })}
                    aria-pressed={active}
                    className={`w-full flex items-center gap-2.5 rounded-lg border px-3.5 py-3 text-sm font-bold text-left transition-all ${
                      active
                        ? "border-[#f4afc7] bg-[#f2a0bc] text-[#2b1d22]"
                        : "border-white/15 bg-white/5 text-white/85 hover:bg-white/10 hover:border-white/25"
                    }`}
                  >
                    <Icon size={16} className={active ? "text-white" : "text-[#E8C477]"} /> {p.label}
                  </button>
                );
              })}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
