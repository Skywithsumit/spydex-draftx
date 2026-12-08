"use client";
export const dynamic = "force-dynamic";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowLeft, Lock, X } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { CHARACTERS, UNIVERSES, ratingOf, universeColor, universeName } from "@/lib/data";
import type { Character } from "@/lib/data";
import { rarityOf } from "@/lib/rating";
import {
  collectedCharacterIds, perUniverseCounts, splitMarqueeRows,
  marqueeDurationSec, MARQUEE_SPEED_PX_PER_SEC,
} from "@/lib/collection";
import { getBattles, useBrowserValue, type BattleRecord } from "@/lib/store";
import { fetchBattlesForUser } from "@/lib/supabase";
import SakuraRain from "@/components/SakuraRain";

const FALLBACK_DURATION_SEC = 40;

function UniversePill({ name, color, collected, total, active, tabbable, onToggle }: {
  name: string; color: string; collected: number; total: number;
  active: boolean; tabbable: boolean; onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={active}
      tabIndex={tabbable ? 0 : -1}
      className={`flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-3.5 py-2 text-xs font-black transition ${
        active
          ? "gradient-bg border-transparent text-white shadow-[0_0_20px_rgba(139,92,246,0.45)]"
          : "border-white/15 bg-[#17172A]/90 text-[#F8FAFC] hover:border-[#8B5CF6]/60"
      }`}
    >
      <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />
      {name} {collected}/{total}
    </button>
  );
}

function CollectionInner() {
  const { user, mode, loading: authLoading } = useAuth();
  const isGuest = !user || user.isGuest;
  // Logged-in, non-guest users in Supabase mode read battle_teams from the
  // DB; everyone else in local mode reads this browser's battles. Guests
  // have no saved teams, so their collection is always empty (see below).
  const useDb = mode === "supabase" && !!user && !user.isGuest;
  const localBattles = useBrowserValue<BattleRecord[]>("collection-battles", () => getBattles(), []);
  // The fetched rows are tagged with the user they belong to, so a stale
  // result from a previous user is ignored instead of shown (and no
  // setState-in-effect reset is needed when the user changes).
  const [dbResult, setDbResult] = useState<{ userId: string; battles: BattleRecord[] } | null>(null);
  useEffect(() => {
    if (!useDb || !user) return;
    let cancelled = false;
    fetchBattlesForUser(user.id).then((b) => { if (!cancelled) setDbResult({ userId: user.id, battles: b }); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useDb, user?.id]);

  const dbBattles = useDb && user && dbResult?.userId === user.id ? dbResult.battles : null;
  const battles = useMemo(() => (useDb ? (dbBattles ?? []) : localBattles), [useDb, dbBattles, localBattles]);
  const collected = useMemo(
    () => (user && !isGuest ? collectedCharacterIds(battles, user.id) : new Set<string>()),
    [battles, user, isGuest],
  );
  const counts = useMemo(() => perUniverseCounts(collected), [collected]);
  const [filter, setFilter] = useState<string | null>(null);
  const [selected, setSelected] = useState<Character | null>(null);
  const [topRow, bottomRow] = useMemo(() => splitMarqueeRows(counts), [counts]);

  // Marquee speed: measure each track's own width and set its duration to
  // width / MARQUEE_SPEED_PX_PER_SEC, so both rows scroll at the same px/s.
  const topTrackRef = useRef<HTMLDivElement>(null);
  const bottomTrackRef = useRef<HTMLDivElement>(null);
  const [durations, setDurations] = useState({ top: FALLBACK_DURATION_SEC, bottom: FALLBACK_DURATION_SEC });
  useEffect(() => {
    const measure = () => {
      const halfWidth = (ref: React.RefObject<HTMLDivElement | null>) => {
        const el = ref.current;
        if (!el) return 0;
        return el.scrollWidth / 2; // the track holds two copies of its pills
      };
      setDurations({
        top: marqueeDurationSec(halfWidth(topTrackRef), MARQUEE_SPEED_PX_PER_SEC) || FALLBACK_DURATION_SEC,
        bottom: marqueeDurationSec(halfWidth(bottomTrackRef), MARQUEE_SPEED_PX_PER_SEC) || FALLBACK_DURATION_SEC,
      });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  // Modal: close on Escape.
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setSelected(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected]);

  const visible = filter ? CHARACTERS.filter((c) => c.universe === filter) : CHARACTERS;
  const pct = CHARACTERS.length ? Math.round((collected.size / CHARACTERS.length) * 100) : 0;
  const loading = authLoading || (useDb && dbBattles === null);
  const selectedCollected = selected ? collected.has(selected.id) : false;
  const selectedRarity = selected ? rarityOf(ratingOf(selected)) : null;

  const renderPills = (row: typeof counts, tabbable: boolean) => row.map(({ universe: u, collected: n, total }) => (
    <UniversePill
      key={u.id}
      name={u.name}
      color={u.color}
      collected={n}
      total={total}
      active={filter === u.id}
      tabbable={tabbable}
      onToggle={() => setFilter(filter === u.id ? null : u.id)}
    />
  ));

  if (loading) return <p className="py-20 text-center text-[#BFD6C6]">Loading your collection…</p>;

  return (
    <div className="relative">
      <SakuraRain />
      <div className="relative z-[2] mx-auto max-w-7xl px-4 pb-12 pt-8">
        <Link href="/" className="inline-flex items-center gap-1 text-sm font-bold text-[#F9A8D4] hover:text-white"><ArrowLeft size={16} /> Back home</Link>

        <div className="mt-4">
          <h1 className="text-3xl font-black text-[#FFF3D6] md:text-4xl">Collection</h1>
          <p className="mt-1 text-sm text-[#BFD6C6]">Everyone you&rsquo;ve had on a finished team</p>
        </div>

        {/* Real-roster count + progress (never draftparty's counts). */}
        <div className="glass mt-6 rounded-3xl p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-lg font-black text-white">
              <span className="font-num text-3xl text-[#F9A8D4]">{collected.size}</span>
              <span className="text-[#BFD6C6]"> of {CHARACTERS.length} characters</span>
            </p>
            <p className="text-sm font-bold text-[#BFD6C6]">{pct}% collected</p>
          </div>
          <div className="mt-3 h-3 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={collected.size} aria-valuemin={0} aria-valuemax={CHARACTERS.length} aria-label={`${collected.size} of ${CHARACTERS.length} characters collected`}>
            <div className="gradient-bg h-full rounded-full transition-all" style={{ width: `${pct}%` }} />
          </div>
        </div>

        {/* Universe filter pills: dual-row infinite marquee, 11 + 11. */}
        <div className="mt-6 space-y-2" aria-label="Filter by universe">
          <div className="pill-marquee overflow-hidden">
            <div ref={topTrackRef} className="pill-marquee-track pill-marquee-left" style={{ animationDuration: `${durations.top}s` }}>
              <div className="pill-marquee-copy">{renderPills(topRow, true)}</div>
              <div className="pill-marquee-copy pill-marquee-dup" aria-hidden="true">{renderPills(topRow, false)}</div>
            </div>
          </div>
          <div className="pill-marquee overflow-hidden">
            <div ref={bottomTrackRef} className="pill-marquee-track pill-marquee-right" style={{ animationDuration: `${durations.bottom}s` }}>
              <div className="pill-marquee-copy">{renderPills(bottomRow, true)}</div>
              <div className="pill-marquee-copy pill-marquee-dup" aria-hidden="true">{renderPills(bottomRow, false)}</div>
            </div>
          </div>
          <p className="pt-1 text-center text-xs text-[#BFD6C6]">
            {filter ? <>Showing {universeName(filter)} — <button type="button" onClick={() => setFilter(null)} className="font-bold text-[#F9A8D4] hover:text-white">show all {UNIVERSES.length} universes</button></> : "Tap a universe pill to filter — tap it again to clear."}
          </p>
        </div>

        {/* Empty state: honest, and different for guests vs logged-in players. */}
        {collected.size === 0 && (
          <div className="glass mt-6 rounded-3xl p-6 text-center">
            <p className="text-base font-bold text-white">Your collection is empty yet — finish a battle with characters on your team to collect them.{isGuest ? " Guests don't save progress: log in to keep your collection." : ""}</p>
            <div className="mt-4 flex flex-wrap justify-center gap-3">
              <Link href="/create" className="rounded-xl bg-[#F9A8D4] px-5 py-2.5 font-black text-[#231A1E] transition hover:-translate-y-0.5">Start a draft</Link>
              {isGuest && <Link href="/login" className="rounded-xl border border-white/20 px-5 py-2.5 font-bold text-white hover:bg-white/10">Log in</Link>}
            </div>
          </div>
        )}

        {/* Character grid: collected = portrait + name + rarity badge;
            locked = same portrait blurred + "???" + lock icon. */}
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {visible.map((c) => {
            const isCollected = collected.has(c.id);
            const r = rarityOf(ratingOf(c));
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelected(c)}
                aria-label={isCollected ? `${c.name} — ${r.label} rarity` : `${c.name} — locked`}
                className="card-hover group overflow-hidden rounded-2xl border border-white/15 bg-[#10101E] text-left"
              >
                <span className="relative block aspect-square">
                  {c.image ? (
                    <Image src={c.image} alt={isCollected ? `${c.name} — ${c.form}` : "Locked character"} fill className={`object-cover object-top ${isCollected ? "" : "scale-110 blur-md grayscale"}`} sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 20vw" />
                  ) : (
                    <span className="absolute inset-0 flex items-center justify-center font-black text-2xl" style={{ background: `linear-gradient(160deg, ${universeColor(c.universe)}, #1A1A2E)` }}>{c.name.split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase()}</span>
                  )}
                  {isCollected ? (
                    <span className="absolute left-2 top-2 rounded-md px-2 py-0.5 text-xs font-black text-[#231A1E]" style={{ background: r.color }}>{r.letter} · {r.label}</span>
                  ) : (
                    <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/45 text-white">
                      <Lock size={22} />
                      <span className="text-lg font-black tracking-widest">???</span>
                    </span>
                  )}
                </span>
                <span className="block truncate px-3 pb-1 pt-2 text-sm font-bold text-[#FFF3D6]">{isCollected ? c.name : "???"}</span>
                <span className="block px-3 pb-3 text-xs text-[#BFD6C6]">{isCollected ? `${c.form} · ${universeName(c.universe)}` : universeName(c.universe)}</span>
              </button>
            );
          })}
        </div>
        {visible.length === 0 && <p className="mt-6 text-[#9CA3AF]">No characters in this universe yet.</p>}
      </div>

      {/* Character modal: fade+scale entry, dimmed/blurred backdrop. */}
      {selected && (
        <div role="dialog" aria-modal="true" aria-label={selectedCollected ? selected.name : "Locked character"} className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={() => setSelected(null)}>
          <div aria-hidden="true" className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
          <div className="slot-pop glass-strong relative w-full max-w-sm overflow-hidden rounded-3xl" onClick={(e) => e.stopPropagation()}>
            <button type="button" onClick={() => setSelected(null)} aria-label="Close" autoFocus className="absolute right-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white transition hover:bg-black/80">
              <X size={18} />
            </button>
            <span className="relative block aspect-square">
              {selected.image ? (
                <Image src={selected.image} alt={selectedCollected ? `${selected.name} — ${selected.form}` : "Locked character"} fill className={`object-cover object-top ${selectedCollected ? "" : "scale-110 blur-md grayscale"}`} sizes="400px" />
              ) : (
                <span className="absolute inset-0 flex items-center justify-center font-black text-3xl" style={{ background: "#1A1A2E" }}>{selected.name.slice(0, 2).toUpperCase()}</span>
              )}
              {selectedRarity && (
                <span className="absolute left-3 top-3 rounded-md px-2.5 py-1 text-sm font-black text-[#231A1E]" style={{ background: selectedRarity.color }}>{selectedRarity.letter} · {selectedRarity.label}</span>
              )}
              {!selectedCollected && (
                <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/45 text-white">
                  <Lock size={28} />
                  <span className="text-2xl font-black tracking-widest">???</span>
                </span>
              )}
            </span>
            <div className="p-5">
              <h2 className="text-2xl font-black text-white">{selectedCollected ? selected.name : "???"}</h2>
              <p className="mt-0.5 text-sm font-bold text-[#BFD6C6]">{selectedCollected ? `${selected.form} · ${universeName(selected.universe)} · ${ratingOf(selected).toFixed(1)} rating` : universeName(selected.universe)}</p>
              <p className="mt-3 rounded-xl border border-white/10 bg-white/5 p-3 text-sm text-[#E4EFE4]">
                {selectedCollected
                  ? "Unlocked — played on your finished team."
                  : "Win a game with them on your team to unlock."}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CollectionPage() {
  return (
    <Suspense fallback={<p className="py-20 text-center text-[#BFD6C6]">Loading your collection…</p>}>
      <CollectionInner />
    </Suspense>
  );
}
