"use client";
import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft, Brain, Check, Crown, GraduationCap, Heart, Moon, RotateCcw,
  Share2, Shield, Skull, Sparkles, Star, Sword, Swords, Trophy, Users,
  type LucideIcon,
} from "lucide-react";
import { CHARACTERS, getCharacter, ratingOf, UNIVERSES, universeColor, universeName } from "@/lib/data";
import {
  bossBattle, bossForPool, buildRoleDraftOffers, poolForSelection, roleDraftScore,
  rolesForSelection, roleDraftXpFor, selectionLabel, themeBySlug, THEMES, type RoleDraftGoal,
  type RoleDraftOffer, type RoleDraftSelection, type RoleDraftStyle,
} from "@/lib/role-draft";
import { recordRoleDraftAttempt, statsForUser, detectLevelUp, uid } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { fetchPlayerXp, rpcAwardRoleDraftXp } from "@/lib/supabase";
import LevelUpModal from "@/components/LevelUpModal";
import type { SimResult } from "@/lib/simulator";
import type { Character } from "@/lib/data";

const THEME_ICONS: Record<string, LucideIcon> = {
  star: Star, skull: Skull, "graduation-cap": GraduationCap, shield: Shield,
  heart: Heart, swords: Swords, sword: Sword, brain: Brain, moon: Moon, users: Users,
};

const TIER_COLORS: Record<string, string> = {
  S: "#E8C46A", A: "#A78BFA", B: "#60A5FA", C: "#9CA3AF",
};

const SETUP_KEY = "sdx_role_draft_setup";

type Phase = "setup" | "ready" | "draft" | "result";
type Tab = "anime" | "theme";

interface SavedSetup {
  selection: RoleDraftSelection;
  style: RoleDraftStyle;
  goal: RoleDraftGoal;
}

interface DraftResult {
  team: Character[];
  score: number;
  battle: SimResult | null;
  boss: Character | null;
}

function SoloRoleDraftInner() {
  const sp = useSearchParams();
  const { user, mode } = useAuth();
  // ?theme=<slug> preselects that theme and lands on Step 4 — derived
  // during render (lazy state init), not in an effect. An invalid theme
  // param falls back to Step 3 normally.
  const initialTheme = themeBySlug(sp.get("theme") ?? "");
  const [phase, setPhase] = useState<Phase>(initialTheme ? "ready" : "setup");
  const [tab, setTab] = useState<Tab>("anime");
  const [mixOn, setMixOn] = useState(false);
  const [mixPicked, setMixPicked] = useState<string[]>([]);
  const [selection, setSelection] = useState<RoleDraftSelection | null>(
    initialTheme ? { kind: "theme", themeId: initialTheme.id } : null,
  );
  const [style, setStyle] = useState<RoleDraftStyle>("fair");
  const [goal, setGoal] = useState<RoleDraftGoal>("high-score");
  const [offers, setOffers] = useState<RoleDraftOffer[]>([]);
  const [picks, setPicks] = useState<string[]>([]);
  const [boss, setBoss] = useState<Character | null>(null);
  const [result, setResult] = useState<DraftResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [shareText, setShareText] = useState<string | null>(null);
  // Solo Role Draft XP: one award per draft (see lib/role-draft.ts).
  const [draftId, setDraftId] = useState("");
  const [awardedXp, setAwardedXp] = useState<number | null>(null);
  const [awardError, setAwardError] = useState("");
  const [levelUp, setLevelUp] = useState<number | null>(null);
  const [levelUpXp, setLevelUpXp] = useState(0);

  const roles = useMemo(
    () => (selection ? rolesForSelection(selection) : []),
    [selection],
  );
  const pool = useMemo(
    () => (selection ? poolForSelection(selection) : []),
    [selection],
  );
  const bossPreview = useMemo(
    () => (selection && goal === "beat-boss" ? bossForPool(pool) ?? null : null),
    [selection, goal, pool],
  );

  // Restore a saved in-progress setup (solo only — localStorage is fine
  // here) when no ?theme param preselected one. Runs inside an async
  // callback, mirroring the daily page's load effect.
  useEffect(() => {
    if (initialTheme) return;
    let cancelled = false;
    (async () => {
      let saved: SavedSetup | null = null;
      try {
        const raw = window.localStorage.getItem(SETUP_KEY);
        if (raw) saved = JSON.parse(raw) as SavedSetup;
      } catch { /* corrupt save — start fresh at Step 3 */ }
      if (cancelled || !saved?.selection) return;
      const savedSel = saved.selection;
      if (savedSel.kind === "theme") {
        if (!THEMES.some((t) => t.id === savedSel.themeId)) return;
      } else if (savedSel.universeIds.some((id) => !UNIVERSES.some((u) => u.id === id))) {
        return;
      }
      setSelection(savedSel);
      if (saved.style === "fair" || saved.style === "chaos") setStyle(saved.style);
      if (saved.goal === "high-score" || saved.goal === "beat-boss") setGoal(saved.goal);
      setPhase("ready");
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist the setup so a reload returns to Step 4 (solo draft only).
  useEffect(() => {
    if (phase !== "ready" || !selection) return;
    try {
      window.localStorage.setItem(SETUP_KEY, JSON.stringify({ selection, style, goal } satisfies SavedSetup));
    } catch { /* storage unavailable — the setup just isn't remembered */ }
  }, [phase, selection, style, goal]);

  const goToSetup = () => { setResult(null); setOffers([]); setPicks([]); setBoss(null); setPhase("setup"); };

  const chooseTheme = (themeId: string) => {
    setSelection({ kind: "theme", themeId });
    setPhase("ready");
  };
  const chooseAnime = (universeId: string) => {
    setSelection({ kind: "anime", universeIds: [universeId] });
    setPhase("ready");
  };
  const chooseAllAnime = () => {
    setSelection({ kind: "anime", universeIds: [] });
    setPhase("ready");
  };
  const confirmMix = () => {
    if (mixPicked.length === 0) return;
    setSelection({ kind: "anime", universeIds: [...mixPicked] });
    setPhase("ready");
  };

  const startGame = () => {
    if (!selection) return;
    const seed = `role-draft-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const theBoss = goal === "beat-boss" ? bossForPool(pool) ?? null : null;
    setBoss(theBoss);
    setOffers(buildRoleDraftOffers({
      pool, style, seed, roles,
      excludeIds: theBoss ? [theBoss.id] : [],
    }));
    setPicks([]);
    setResult(null);
    // Client-generated draft id — the idempotency key for the XP award
    // (localStorage in local mode, role_draft_attempts PK in Supabase mode).
    setDraftId(`rd-${uid()}`);
    setAwardedXp(null);
    setAwardError("");
    setLevelUp(null);
    setPhase("draft");
  };

  /** Award the Solo Role Draft XP for a finished draft (logged-in users
   * only — guests earn no saved XP). Captures the level BEFORE and AFTER
   * the award and shows the level-up celebration on a crossing. */
  const awardSoloXp = async (id: string, xp: number, won: boolean, score: number) => {
    if (!user || user.isGuest || !id) return;
    if (mode === "supabase") {
      const before = (await fetchPlayerXp(user.id)) ?? 0;
      const res = await rpcAwardRoleDraftXp(id, xp, won, score);
      if (!res.ok) {
        setAwardError(`Your +${xp} XP could not be saved yet (${res.error || "unknown error"}) — it will be recorded once the Solo Role Draft update is live.`);
        return;
      }
      if (res.data?.already_awarded) { setAwardedXp(0); return; }
      // DEFECT 4 (live Test 2, 2026-12-08): XP landed (50 -> 125, Level 1
      // -> Level 2) but no modal appeared. The award itself is the
      // authority — migration 0016 adds exactly p_xp to
      // player_statistics.xp, and only for a newly inserted attempt (the
      // already_awarded case returned above). So the new total is
      // before + xp by construction; a second read can only confirm it.
      // Trusting that re-fetch alone is what swallowed the modal: when
      // it comes back stale (pre-award value) or null, `?? before` made
      // after === before and detectLevelUp returned null even though the
      // XP had landed. Take the max so a fresh read still wins, but a
      // stale/null read can no longer hide a crossing.
      const afterFetch = await fetchPlayerXp(user.id);
      const after = Math.max(afterFetch ?? before, before + xp);
      setAwardedXp(xp);
      const lvl = detectLevelUp(before, after);
      if (lvl) { setLevelUpXp(after); setLevelUp(lvl); }
      return;
    }
    const before = statsForUser(user.id).xp;
    const granted = recordRoleDraftAttempt({ draftId: id, userId: user.id, xp, won, score, at: new Date().toISOString() });
    setAwardedXp(granted);
    const after = statsForUser(user.id).xp;
    const lvl = detectLevelUp(before, after);
    if (lvl) { setLevelUpXp(after); setLevelUp(lvl); }
  };

  const pickOption = (characterId: string) => {
    const nextPicks = [...picks, characterId];
    setPicks(nextPicks);
    if (nextPicks.length < offers.length) return;
    const team = nextPicks.map((id) => getCharacter(id)!).filter(Boolean);
    const score = roleDraftScore(team);
    const battle = goal === "beat-boss" && boss
      ? bossBattle(team, boss, `role-draft-battle-${team.map((c) => c.id).join("-")}-vs-${boss.id}`)
      : null;
    setResult({ team, score, battle, boss: goal === "beat-boss" ? boss : null });
    setPhase("result");
    // Solo Role Draft XP: +25 for completing, +50 extra for beating the
    // Boss (total +75) — see lib/role-draft.ts. One award per draft.
    const bossWon = battle ? battle.winner === "A" : false;
    void awardSoloXp(draftId, roleDraftXpFor(goal, bossWon), bossWon, score);
  };

  const shareSetup = async () => {
    const lines = [
      "SPYDEX DRAFTX — Solo Role Draft",
      `Characters: ${selection ? selectionLabel(selection) : "not picked yet"}`,
      `Style: ${style === "fair" ? "Fair fight" : "Chaos"}`,
      `Goal: ${goal === "high-score" ? "High score" : "Beat the Boss"}`,
      `${window.location.origin}/solo-role-draft`,
    ];
    const text = lines.join("\n");
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); ok = true; }
    } catch { ok = false; }
    if (!ok) {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch { ok = false; }
    }
    if (ok) {
      setCopied(true);
      setShareText(null);
      window.setTimeout(() => setCopied(false), 2000);
    } else {
      // Headless/permission-denied browsers reject both programmatic copy
      // paths — show the text itself so the user can copy it manually
      // instead of pretending the copy worked.
      setShareText(text);
    }
  };

  const roleIdx = picks.length;
  const currentOffer = phase === "draft" ? offers[roleIdx] : undefined;
  const pickedChars = picks.map((id) => getCharacter(id)!).filter(Boolean);
  const stepsDone = phase === "setup" ? 2 : phase === "ready" ? 3 : 4;
  const backLabel = phase === "setup" ? "Back home" : phase === "ready" ? "Back to characters" : phase === "draft" ? "Back to setup" : "Back to setup";
  const onBack = () => {
    if (phase === "setup") return; // the Link below handles home
    goToSetup();
  };

  return (
    <div style={{ background: "linear-gradient(180deg,#16382A 0%, #1C4A38 35%, #1B2A44 65%, #1A1430 100%)" }} className="min-h-screen">
      <div className="mx-auto max-w-3xl px-4 py-8">
        {phase === "setup" ? (
          <Link href="/" className="inline-flex items-center gap-1 text-sm font-bold text-[#F9A8D4] hover:text-white"><ArrowLeft size={16} /> Back home</Link>
        ) : (
          <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-sm font-bold text-[#F9A8D4] hover:text-white"><ArrowLeft size={16} /> {backLabel}</button>
        )}

        <div className="mt-4 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-black text-[#FFF3D6] md:text-4xl">Solo Role Draft</h1>
            <p className="mt-1 text-sm text-[#BFD6C6]">Draft a 6-role team, solo — pick a theme or an anime, then play.</p>
          </div>
          <button type="button" onClick={shareSetup} className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/20 px-3 py-1.5 text-xs font-black text-[#FFF3D6] hover:bg-white/10">
            {copied ? <><Check size={14} className="text-[#00E89D]" /> Copied!</> : <><Share2 size={14} /> Share</>}
          </button>
        </div>

        {shareText !== null && (
          <div className="mt-4 rounded-2xl border border-white/15 bg-[#10101E]/80 p-4">
            <p className="text-sm font-bold text-[#FFF3D6]">Automatic copy isn&apos;t available in this browser — select the text below to copy it.</p>
            <textarea readOnly value={shareText} rows={5} aria-label="Setup summary to copy" className="mt-2 w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-[#FFF3D6]" onFocus={(e) => e.target.select()} />
          </div>
        )}

        {/* 4-segment progress: Steps 1–2 are implicit (Role Draft, solo). */}
        <div className="mt-6" aria-label={`Step ${phase === "setup" ? 3 : 4} of 4`}>
          <div className="flex gap-1.5">
            {["Game", "Players", "Characters", "Ready"].map((label, i) => {
              const done = i < stepsDone;
              const active = i === stepsDone;
              return (
                <div key={label} className="flex-1">
                  <div className={`h-2 rounded-full ${done ? "gradient-bg" : active ? "bg-[#F9A8D4]" : "bg-white/15"}`} />
                  <div className={`mt-1.5 text-center text-[10px] font-black tracking-wider ${done || active ? "text-[#FFF3D6]" : "text-[#BFD6C6]"}`}>
                    {i + 1}. {label}{i === 0 ? " · Role Draft" : i === 1 ? " · Solo" : ""}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {phase === "setup" && (
          <>
            <h2 className="mt-8 text-xl font-black text-[#FFF3D6]">Step 3 — Pick the characters</h2>
            <p className="mt-1 text-sm text-[#BFD6C6]">Game: Role Draft · Players: 1 solo — already set. Now choose what to draft from.</p>

            <div className="mt-5 flex rounded-2xl border border-white/15 bg-[#10101E]/80 p-1" role="tablist" aria-label="Pick by anime or by theme">
              {(["anime", "theme"] as Tab[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => setTab(t)}
                  className={`flex-1 rounded-xl px-4 py-2.5 text-sm font-black transition ${tab === t ? "gradient-bg text-white" : "text-[#BFD6C6] hover:text-white"}`}
                >
                  {t === "anime" ? "By anime" : "By theme"}
                </button>
              ))}
            </div>

            {tab === "anime" ? (
              <>
                <div className="mt-6 flex items-start justify-between gap-3">
                  <h3 className="text-lg font-black text-[#FFF3D6]">{mixOn ? "Pick as many anime as you like" : "Tap one anime for its own edition."}</h3>
                  <button
                    type="button"
                    onClick={() => { setMixOn(!mixOn); setMixPicked([]); }}
                    aria-pressed={mixOn}
                    className={`flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-black ${mixOn ? "border-[#F9A8D4] bg-[#F9A8D4] text-[#231A1E]" : "border-white/20 text-[#FFF3D6] hover:bg-white/10"}`}
                  >
                    Mix {mixOn ? "ON" : "OFF"}
                  </button>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-3">
                  {!mixOn && (
                    <button type="button" onClick={chooseAllAnime} aria-label="All anime — every universe, one draft" className="group relative aspect-[3/4] overflow-hidden rounded-2xl border border-white/15 text-left transition hover:border-[#F9A8D4]/60" style={{ background: "linear-gradient(160deg,#8B5CF6,#E040FB 55%,#38BDF8)" }}>
                      <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-2 text-white"><Sparkles size={28} /><span className="text-sm font-black">All anime</span><span className="text-center text-[11px] font-bold opacity-90">Every universe, one draft</span></span>
                    </button>
                  )}
                  {UNIVERSES.map((u) => {
                    const first = CHARACTERS.find((c) => c.universe === u.id && c.image);
                    const count = CHARACTERS.filter((c) => c.universe === u.id).length;
                    const selected = mixOn && mixPicked.includes(u.id);
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => {
                          if (mixOn) {
                            setMixPicked(selected ? mixPicked.filter((id) => id !== u.id) : [...mixPicked, u.id]);
                          } else {
                            chooseAnime(u.id);
                          }
                        }}
                        aria-label={`${u.name} — ${count} characters${selected ? ", selected" : ""}`}
                        aria-pressed={mixOn ? selected : undefined}
                        className={`relative aspect-[3/4] overflow-hidden rounded-2xl border-2 text-left transition ${selected ? "border-[#F9A8D4] shadow-[0_0_20px_rgba(249,168,212,0.4)]" : "border-white/15 hover:border-[#F9A8D4]/60"}`}
                        style={{ background: `linear-gradient(160deg, ${u.color}, #1A1A2E)` }}
                      >
                        {first?.image && <Image src={first.image} alt="" fill className="object-cover object-top" sizes="300px" />}
                        <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/50 to-transparent px-2 pb-2 pt-8">
                          <span className="block text-sm font-black leading-tight text-white">{u.name}</span>
                          <span className="block text-[11px] font-bold text-white/80">{count} characters</span>
                        </span>
                        {selected && <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-[#F9A8D4] text-[#231A1E]"><Check size={14} /></span>}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-8">
                  <div className="flex items-end justify-between gap-3">
                    <h3 className="text-lg font-black text-[#FFF3D6]">Or draft a theme</h3>
                    <button type="button" onClick={() => setTab("theme")} className="shrink-0 text-sm font-black text-[#F9A8D4] hover:text-white">All themes &gt;</button>
                  </div>
                  <div className="mt-3 flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2" aria-label="Theme carousel">
                    {THEMES.map((t) => <ThemeCard key={t.id} themeId={t.id} layout="carousel" onPick={chooseTheme} />)}
                  </div>
                  <p className="mt-1 text-xs text-[#BFD6C6]">Swipe through the themes — or tap “All themes” for the full grid.</p>
                </div>
              </>
            ) : (
              <>
                <h3 className="mt-6 text-lg font-black text-[#FFF3D6]">Pick a theme</h3>
                <p className="mt-1 text-sm text-[#BFD6C6]">Every character in a theme comes from the real roster — thin themes fill from the multiverse, honestly labelled.</p>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  {THEMES.map((t) => <ThemeCard key={t.id} themeId={t.id} layout="grid" onPick={chooseTheme} />)}
                </div>
              </>
            )}
            {mixOn && (
              <div className="sticky bottom-4 mt-6">
                <button type="button" onClick={confirmMix} disabled={mixPicked.length === 0} className="w-full rounded-2xl bg-[#F9A8D4] px-6 py-4 text-lg font-black text-[#231A1E] shadow-xl transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-40">
                  {mixPicked.length === 0 ? "Pick some anime" : `Pick some anime (${mixPicked.length})`}
                </button>
              </div>
            )}
          </>
        )}

        {phase === "ready" && selection && (
          <>
            <h2 className="mt-8 text-xl font-black text-[#FFF3D6]">Step 4 — Ready?</h2>
            <p className="mt-1 text-sm text-[#BFD6C6]">Check the setup, pick a style and a goal, then start your draft.</p>

            <div className="mt-5 space-y-3">
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/15 bg-[#10101E]/80 p-4">
                <div>
                  <div className="text-[11px] font-black tracking-[0.2em] text-[#BFD6C6]">GAME</div>
                  <div className="mt-0.5 text-lg font-black text-[#FFF3D6]">Role Draft</div>
                </div>
                <button type="button" onClick={goToSetup} className="rounded-full border border-white/20 px-3 py-1.5 text-xs font-black text-[#F9A8D4] hover:bg-white/10">Change</button>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/15 bg-[#10101E]/80 p-4">
                <div className="min-w-0">
                  <div className="text-[11px] font-black tracking-[0.2em] text-[#BFD6C6]">CHARACTERS</div>
                  <div className="mt-0.5 truncate text-lg font-black text-[#FFF3D6]" title={selectionLabel(selection)}>{selectionLabel(selection)}</div>
                  <div className="text-xs text-[#BFD6C6]">{pool.length} characters in the pool{selection.kind === "theme" && pool.length < 6 ? " — multiverse fill completes your offers" : ""}</div>
                </div>
                <button type="button" onClick={goToSetup} className="shrink-0 rounded-full border border-white/20 px-3 py-1.5 text-xs font-black text-[#F9A8D4] hover:bg-white/10">Change</button>
              </div>
            </div>

            <h3 className="mt-8 text-sm font-black tracking-[0.2em] text-[#F9A8D4]">DRAFT STYLE</h3>
            <div className="mt-3 grid grid-cols-2 gap-3">
              {([
                { id: "fair" as RoleDraftStyle, title: "Fair fight", text: "Same tier each round for everyone (weighted mid-tiers)" },
                { id: "chaos" as RoleDraftStyle, title: "Chaos", text: "Any unused character left in the pool, any tier" },
              ]).map((o) => (
                <button key={o.id} type="button" onClick={() => setStyle(o.id)} aria-pressed={style === o.id} className={`rounded-2xl border-2 p-4 text-left transition ${style === o.id ? "border-[#F9A8D4] bg-[#F9A8D4]/10 shadow-[0_0_20px_rgba(249,168,212,0.25)]" : "border-white/15 bg-[#10101E]/80 hover:border-white/30"}`}>
                  <span className="block text-base font-black text-[#FFF3D6]">{o.title}</span>
                  <span className="mt-1 block text-xs leading-relaxed text-[#BFD6C6]">{o.text}</span>
                </button>
              ))}
            </div>

            <h3 className="mt-8 text-sm font-black tracking-[0.2em] text-[#F9A8D4]">GOAL</h3>
            <div className="mt-3 grid grid-cols-2 gap-3">
              {([
                { id: "high-score" as RoleDraftGoal, title: "High score", text: "Power + role: the first role counts ×3, the second ×2" },
                { id: "beat-boss" as RoleDraftGoal, title: "Beat the Boss", text: "The anime's biggest villain sits out. Out-power them" },
              ]).map((o) => (
                <button key={o.id} type="button" onClick={() => setGoal(o.id)} aria-pressed={goal === o.id} className={`rounded-2xl border-2 p-4 text-left transition ${goal === o.id ? "border-[#F9A8D4] bg-[#F9A8D4]/10 shadow-[0_0_20px_rgba(249,168,212,0.25)]" : "border-white/15 bg-[#10101E]/80 hover:border-white/30"}`}>
                  <span className="block text-base font-black text-[#FFF3D6]">{o.title}</span>
                  <span className="mt-1 block text-xs leading-relaxed text-[#BFD6C6]">{o.text}</span>
                </button>
              ))}
            </div>
            {goal === "beat-boss" && bossPreview && (
              <p className="mt-3 rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-4 py-3 text-sm font-bold text-[#FDE68A]">
                Boss: {bossPreview.name} ({bossPreview.form}) — {ratingOf(bossPreview).toFixed(1)} · sits out of the draft. Beat them with your 6 picks.
              </p>
            )}

            <h3 className="mt-8 text-sm font-black tracking-[0.2em] text-[#F9A8D4]">YOUR 6 ROLES</h3>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {roles.map((r, i) => (
                <div key={r.name} className="flex items-start gap-3 rounded-2xl border border-white/15 bg-[#10101E]/80 p-4">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 font-num text-sm font-black text-[#FFF3D6]">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-black text-[#FFF3D6]">{r.name}</span>
                      {i === 0 && <span className="rounded-full bg-[#F59E0B] px-2 py-0.5 text-[10px] font-black text-[#231A1E]">×3</span>}
                      {i === 1 && <span className="rounded-full bg-[#38BDF8] px-2 py-0.5 text-[10px] font-black text-[#06281C]">×2</span>}
                    </div>
                    <p className="mt-0.5 text-xs text-[#BFD6C6]">{r.description}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="sticky bottom-4 mt-8">
              <button type="button" onClick={startGame} className="gradient-bg glow w-full rounded-2xl px-6 py-4 text-lg font-black text-white shadow-xl transition hover:-translate-y-0.5">
                Start game
              </button>
            </div>
          </>
        )}

        {phase === "draft" && currentOffer && (
          <>
            <div className="mt-8 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-xl font-black text-[#FFF3D6]">Role {roleIdx + 1} of {offers.length} — {currentOffer.role.name}</h2>
                <p className="text-sm text-[#BFD6C6]">{currentOffer.role.description}</p>
              </div>
              <div className="flex gap-2">
                {currentOffer.multiplier > 1 && <span className={`rounded-full px-3 py-1 text-xs font-black ${currentOffer.multiplier === 3 ? "bg-[#F59E0B] text-[#231A1E]" : "bg-[#38BDF8] text-[#06281C]"}`}>Counts ×{currentOffer.multiplier}</span>}
                {style === "fair" && currentOffer.tier && <span className="rounded-full px-3 py-1 text-xs font-black text-[#231A1E]" style={{ background: TIER_COLORS[currentOffer.tier] }}>{currentOffer.tier}-tier round</span>}
              </div>
            </div>
            {boss && <p className="mt-3 rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-4 py-2.5 text-sm font-bold text-[#FDE68A]">Boss {boss.name} sits out this draft — out-power them with your team.</p>}

            <div className="mt-4 grid grid-cols-3 gap-2 sm:gap-3">
              {currentOffer.options.map((opt) => {
                const c = opt.character;
                const r = ratingOf(c);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => pickOption(c.id)}
                    aria-label={`Pick ${c.name} for ${currentOffer.role.name}`}
                    className="group overflow-hidden rounded-2xl border-2 border-white/15 bg-[#10101E] text-left transition hover:border-[#F9A8D4]/70 hover:shadow-[0_0_20px_rgba(249,168,212,0.25)]"
                  >
                    <span className="relative block aspect-square">
                      {c.image ? <Image src={c.image} alt={`${c.name} — ${c.form}`} fill className="object-cover object-top" sizes="300px" /> : (
                        <span className="absolute inset-0 flex items-center justify-center font-black text-2xl text-white" style={{ background: `linear-gradient(160deg, ${universeColor(c.universe)}, #1A1A2E)` }}>{c.name.split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase()}</span>
                      )}
                      <span className="absolute left-2 top-2 rounded-md px-2 py-0.5 text-sm font-black text-[#231A1E]" style={{ background: TIER_COLORS[opt.tier] }}>{opt.tier}</span>
                    </span>
                    <span className="block px-2 pb-1 pt-2 text-xs font-bold leading-tight text-[#FFF3D6] sm:px-3 sm:text-sm">{c.name}</span>
                    <span className="block px-2 text-[11px] text-[#BFD6C6] sm:px-3 sm:text-xs">{c.form} · {r.toFixed(1)}</span>
                    <span className="block px-2 pb-2 pt-1 sm:px-3 sm:pb-3">
                      {opt.isFill
                        ? <span className="rounded-full bg-[#F59E0B]/20 px-2 py-0.5 text-[10px] font-bold text-[#FBBF24]">Multiverse fill</span>
                        : <span className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ background: `${universeColor(c.universe)}33`, color: universeColor(c.universe) }}>{universeName(c.universe)}</span>}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-6 rounded-2xl border border-white/15 bg-[#10101E]/80 p-4">
              <h3 className="text-sm font-black text-[#FFF3D6]">Your team ({pickedChars.length}/6)</h3>
              {pickedChars.length === 0 ? (
                <p className="mt-2 text-sm text-[#BFD6C6]">No picks yet — choose one of the 3 options above for {currentOffer.role.name}.</p>
              ) : (
                <div className="mt-3 space-y-2">
                  {pickedChars.map((c, i) => (
                    <div key={`${c.id}-${i}`} className="flex items-center gap-3">
                      <span className="w-36 shrink-0 truncate text-xs font-bold text-[#BFD6C6]">{roles[i]?.name ?? `Role ${i + 1}`}{i === 0 ? " ×3" : i === 1 ? " ×2" : ""}</span>
                      <span className="relative h-9 w-9 shrink-0 overflow-hidden rounded-lg">
                        {c.image ? <Image src={c.image} alt="" fill className="object-cover object-top" sizes="72px" /> : <span className="absolute inset-0 flex items-center justify-center text-[10px] font-black text-white" style={{ background: universeColor(c.universe) }}>{c.name.slice(0, 2).toUpperCase()}</span>}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm font-bold text-[#FFF3D6]">{c.name}</span>
                      <span className="font-num text-sm font-black text-[#F9A8D4]">{ratingOf(c).toFixed(1)}</span>
                    </div>
                  ))}
                </div>
              )}
              <button type="button" onClick={goToSetup} className="mt-4 inline-flex items-center gap-1 text-sm font-bold text-[#F9A8D4] hover:text-white"><RotateCcw size={14} /> Back to setup</button>
            </div>
          </>
        )}

        {phase === "result" && result && (
          <>
            <div className="mt-8 rounded-3xl border border-white/15 bg-[#10101E]/80 p-6 text-center">
              {result.battle ? (
                <>
                  <span className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-black ${result.battle.winner === "A" ? "bg-[#00E89D]/15 text-[#00E89D]" : "bg-[#FF4567]/15 text-[#FF7EB6]"}`}>
                    <Trophy size={16} /> {result.battle.winner === "A" ? "YOU BEAT THE BOSS" : "THE BOSS WON"}
                  </span>
                  <div className="font-num mt-4 text-5xl font-black text-[#FFF3D6]">{result.battle.aPoints}–{result.battle.bPoints}</div>
                  <p className="mt-1 text-sm text-[#BFD6C6]">Your team vs {result.boss?.name} · MVP: {result.battle.mvp.name}</p>
                  <p className="mx-auto mt-3 max-w-lg text-sm leading-relaxed text-[#E4EFE4]">{result.battle.explanation}</p>
                  <div className="mx-auto mt-5 max-w-lg space-y-2 text-left">
                    {result.battle.rounds.map((r) => (
                      <p key={r.round} className="rounded-xl bg-white/5 px-3 py-2 text-xs leading-relaxed text-[#BFD6C6]">{r.text}</p>
                    ))}
                  </div>
                  <p className="mt-4 text-sm font-bold text-[#F9A8D4]">Team score: {result.score}</p>
                </>
              ) : (
                <>
                  <span className="inline-flex items-center gap-2 rounded-full bg-[#F59E0B]/15 px-4 py-1.5 text-sm font-black text-[#FDE68A]"><Crown size={16} /> DRAFT COMPLETE</span>
                  <div className="mt-4 text-sm font-bold tracking-widest text-[#BFD6C6]">YOUR SCORE</div>
                  <div className="font-num text-6xl font-black text-[#FFF3D6]">{result.score}</div>
                  <p className="mt-1 text-sm text-[#BFD6C6]">Role 1 ×3 · Role 2 ×2 · the rest ×1</p>
                </>
              )}

              <div className="mx-auto mt-6 max-w-lg space-y-2 text-left">
                {result.team.map((c, i) => {
                  const mult = i === 0 ? 3 : i === 1 ? 2 : 1;
                  return (
                    <div key={`${c.id}-${i}`} className="flex items-center gap-3 rounded-xl border border-white/10 bg-[#151522] px-3 py-2">
                      <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg">
                        {c.image ? <Image src={c.image} alt={c.name} fill className="object-cover object-top" sizes="80px" /> : <span className="absolute inset-0 flex items-center justify-center text-[10px] font-black text-white" style={{ background: universeColor(c.universe) }}>{c.name.slice(0, 2).toUpperCase()}</span>}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold text-[#FFF3D6]">{c.name}</span>
                        <span className="block truncate text-xs text-[#BFD6C6]">{roles[i]?.name ?? `Role ${i + 1}`} · {c.form}</span>
                      </span>
                      <span className="shrink-0 text-xs font-black text-[#F9A8D4]">{ratingOf(c).toFixed(1)} ×{mult} = {(ratingOf(c) * mult).toFixed(1)}</span>
                    </div>
                  );
                })}
              </div>

              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <button type="button" onClick={startGame} className="gradient-bg rounded-xl px-6 py-3 font-black text-white transition hover:-translate-y-0.5">Draft again</button>
                <button type="button" onClick={goToSetup} className="rounded-xl border border-white/20 px-6 py-3 font-bold text-[#FFF3D6] hover:bg-white/10">Back to setup</button>
              </div>
              {user && !user.isGuest && awardedXp !== null && awardedXp > 0 && (
                <p className="mt-4 text-sm font-black text-[#00E89D]">+{awardedXp} XP earned — saved to your account.</p>
              )}
              {user && !user.isGuest && awardedXp === 0 && (
                <p className="mt-4 text-sm font-bold text-[#BFD6C6]">XP for this draft was already recorded — one award per draft.</p>
              )}
              {awardError && <p className="mt-4 text-sm text-amber-300" role="alert">{awardError}</p>}
            </div>
            <p className="mt-4 text-center text-xs text-[#BFD6C6]">{user && !user.isGuest ? "Solo Role Draft XP is saved to your account — +25 per draft, +50 extra for beating the Boss." : "Solo draft — guests play for fun only, no saved XP. Log in to earn XP."} Fictional simulation for fun; ratings are game-balancing estimates.</p>
            {levelUp !== null && <LevelUpModal level={levelUp} xp={levelUpXp} onClose={() => setLevelUp(null)} />}
          </>
        )}
      </div>
    </div>
  );
}

function ThemeCard({ themeId, layout, onPick }: { themeId: string; layout: "carousel" | "grid"; onPick: (id: string) => void }) {
  const theme = THEMES.find((t) => t.id === themeId)!;
  const Icon = THEME_ICONS[theme.icon] ?? Star;
  // Dual-character collage: the first two members' real portraits.
  const collage = theme.memberIds
    .map((id) => getCharacter(id))
    .filter((c): c is Character => !!c?.image)
    .slice(0, 2);
  return (
    <button
      type="button"
      onClick={() => onPick(theme.id)}
      aria-label={`${theme.title} — ${theme.subtitle}`}
      className={`group relative min-h-[104px] overflow-hidden rounded-2xl border border-white/15 bg-[#10101E]/80 p-4 text-left transition hover:border-[#F9A8D4]/60 hover:shadow-[0_0_20px_rgba(249,168,212,0.2)] ${layout === "carousel" ? "w-60 shrink-0 snap-start" : "w-full"}`}
    >
      <span className="absolute right-3 top-3 flex">
        {collage.map((c, i) => (
          <span key={c.id} className={`relative h-10 w-10 overflow-hidden rounded-xl border-2 border-[#10101E] ${i > 0 ? "-ml-3" : ""}`} title={c.name}>
            <Image src={c.image!} alt={c.name} fill className="object-cover object-top" sizes="80px" />
          </span>
        ))}
      </span>
      {theme.badge && <span className="absolute left-3 top-3 rounded-full bg-[#F59E0B] px-2 py-0.5 text-[10px] font-black text-[#231A1E]">{theme.badge}</span>}
      <span className={`flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-[#F9A8D4] ${theme.badge ? "mt-6" : ""}`}><Icon size={18} /></span>
      <span className="mt-2 block pr-16 text-sm font-black leading-tight text-[#FFF3D6]">{theme.title}</span>
      <span className="mt-0.5 block pr-8 text-xs text-[#BFD6C6]">{theme.subtitle}</span>
    </button>
  );
}

export default function SoloRoleDraftPage() {
  return (
    <Suspense fallback={<p className="py-20 text-center text-[#BFD6C6]">Loading Solo Role Draft…</p>}>
      <SoloRoleDraftInner />
    </Suspense>
  );
}
