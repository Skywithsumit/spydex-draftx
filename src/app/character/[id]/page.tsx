"use client";
export const dynamic = "force-dynamic";
import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { Swords, Zap, Shield, Star, Brain, Crown, Bookmark, ChevronLeft, ChevronRight, Scale, BookOpen, History, Layers, Check, AlertTriangle, Sparkles } from "lucide-react";
import { universeName, universeColor, ratingOf } from "@/lib/data";
import { allCharacters, getBattles, useBrowserValue, type BattleRecord } from "@/lib/store";
import { ratingBreakdown, ratingTier } from "@/lib/rating";
import { simulateBattle } from "@/lib/simulator";
import { useAuth } from "@/lib/auth";
import { fetchAllBattles } from "@/lib/supabase";

const BOOKMARK_KEY = "sdx_bookmarks";
function readBookmarks(): string[] {
  try { return JSON.parse(localStorage.getItem(BOOKMARK_KEY) || "[]") as string[]; } catch { return []; }
}

const ATTR_ICONS: Record<string, typeof Swords> = {
  "Attack Power": Swords, Speed: Zap, Durability: Shield,
  "Special Abilities": Star, Intelligence: Brain, "Battle Experience": Crown,
};

type Tab = "overview" | "abilities" | "history" | "matchups";
const TABS: { id: Tab; label: string; icon: typeof Layers }[] = [
  { id: "overview", label: "Overview", icon: Layers },
  { id: "abilities", label: "Abilities", icon: Zap },
  { id: "history", label: "History", icon: History },
  { id: "matchups", label: "Matchups", icon: Swords },
];

export default function CharacterDetailPage() {
  const params = useParams(); const id = String(params.id || "");
  const c = allCharacters().find((x) => x.id === id);
  const charId = c?.id;
  const { mode } = useAuth();
  const [tab, setTab] = useState<Tab>("overview");
  const [bookmarked, setBookmarked] = useState(false);
  const [sbBattles, setSbBattles] = useState<BattleRecord[]>([]);
  const stripRef = useRef<HTMLDivElement>(null);
  const localBattles: BattleRecord[] = useBrowserValue("battles", () => getBattles(), []);
  useEffect(() => {
    if (charId) {
      const raf = requestAnimationFrame(() => setBookmarked(readBookmarks().includes(charId)));
      return () => cancelAnimationFrame(raf);
    }
  }, [charId]);
  useEffect(() => {
    if (mode !== "supabase" || !charId) return;
    let cancelled = false;
    (async () => { const b = await fetchAllBattles(); if (!cancelled) setSbBattles(b); })();
    return () => { cancelled = true; };
  }, [mode, charId]);
  // Plain derivations (no manual useMemo — React Compiler memoizes them).
  const battles = !charId ? [] : (mode === "supabase" ? sbBattles : localBattles)
    .filter((b) => [...b.teamA.characterIds, ...b.teamB.characterIds].includes(charId));
  const matchups = (() => {
    const ch = allCharacters().find((x) => x.id === charId);
    if (!ch) return [];
    const myRating = ratingOf(ch);
    return allCharacters()
      .filter((x) => x.id !== ch.id)
      .map((x) => ({ c: x, diff: Math.abs(ratingOf(x) - myRating) }))
      .sort((a, b) => a.diff - b.diff)
      .slice(0, 5)
      .map(({ c: opp }) => {
        const sim = simulateBattle(
          [{ id: ch.id, name: ch.name, universe: ch.universe, stats: ch.stats, abilities: ch.abilities }],
          [{ id: opp.id, name: opp.name, universe: opp.universe, stats: opp.stats, abilities: opp.abilities }],
          `sdx-matchup-${ch.id}-vs-${opp.id}`,
        );
        return { opp, sim };
      });
  })();
  if (!c) return <div className="mx-auto max-w-3xl px-4 py-20 text-center"><h1 className="text-2xl font-black">Character not found</h1><Link href="/characters" className="text-accent font-bold">Browse all characters →</Link></div>;
  const rating = ratingOf(c);
  const tier = ratingTier(rating);
  const color = universeColor(c.universe);
  const others = allCharacters().filter((x) => x.universe === c.universe && x.id !== c.id).slice(0, 8);
  const parts = c.name.split(" ");
  const firstName = parts.length > 1 ? parts.slice(0, -1).join(" ") : c.name;
  const lastName = parts.length > 1 ? parts[parts.length - 1] : "";
  const toggleBookmark = () => {
    const list = readBookmarks();
    const next = list.includes(c.id) ? list.filter((x) => x !== c.id) : [...list, c.id];
    try { localStorage.setItem(BOOKMARK_KEY, JSON.stringify(next)); } catch { /* storage blocked */ }
    setBookmarked(next.includes(c.id));
  };
  const initials = c.name.split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase();
  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <Link href="/characters" className="inline-flex items-center gap-1.5 text-sm font-bold text-accent glass rounded-full px-4 py-2">← Back to Characters</Link>

      {/* Hero — big portrait left, identity + rating right */}
      <div className="rounded-xl overflow-hidden border border-[#f2a0bc]/25 mt-4 grid md:grid-cols-[380px_1fr]" style={{ background: "linear-gradient(160deg, #3c4043, #3f5a44)" }}>
        <div className="relative h-72 md:h-full min-h-72" style={{ background: `radial-gradient(420px 300px at 50% 20%, ${color}55, transparent)` }}>
          {c.image
            ? <Image src={c.image} alt={c.name} fill priority className="object-cover object-top" sizes="380px" />
            : <div className="absolute inset-0 flex items-center justify-center text-8xl font-black" style={{ background: `linear-gradient(160deg, ${color}, #3c4043)` }}>{initials}</div>}
          <div className="absolute inset-0 bg-gradient-to-r from-transparent via-transparent to-[#3c4043]/40 md:bg-gradient-to-r md:from-transparent md:to-[#3c4043]" />
          <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#3f5a44] to-transparent md:hidden" />
        </div>
        <div className="p-6 md:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-black tracking-[0.25em]" style={{ color }}>{universeName(c.universe).toUpperCase()} UNIVERSE</p>
              <h1 className="text-4xl md:text-6xl font-black leading-none mt-2">
                {firstName}{" "}
                {lastName && <span className="text-transparent bg-clip-text" style={{ backgroundImage: `linear-gradient(90deg, ${color}, #f2a0bc)` }}>{lastName}</span>}
              </h1>
              <p className="mt-2 font-bold" style={{ color }}>{universeName(c.universe)} · {c.form} Form</p>
              <span className="inline-flex items-center gap-1.5 mt-3 text-xs font-black tracking-wider bg-[#f2a0bc]/20 text-lavender border border-[#f2a0bc]/40 rounded-full px-3 py-1"><Crown size={13} /> {tier}</span>
              <span className="inline-flex items-center mt-3 ml-2 text-xs font-black bg-green-400/15 text-green-300 border border-green-400/30 rounded-full px-3 py-1" title="Draft price in the $20 Draft Challenge">${c.price} draft price</span>
            </div>
            <div className="text-center shrink-0">
              <div className="text-6xl md:text-7xl font-black" style={{ textShadow: `0 0 30px ${color}66` }}>{rating}</div>
              <div className="text-xs tracking-wider text-muted mt-1">OVERALL RATING / 100</div>
            </div>
          </div>
          <p className="text-silver mt-4 max-w-2xl leading-relaxed">{c.description}</p>
          <div className="flex flex-wrap gap-2 mt-6">
            {TABS.map((t) => (
              <button key={t.id} onClick={() => setTab(t.id)} className={`rounded-lg px-4 py-2.5 text-sm font-bold flex items-center gap-1.5 ${tab === t.id ? "gradient-bg" : "bg-white/5 border border-white/10 hover:bg-white/10"}`}>
                <t.icon size={15} /> {t.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-3 mt-5">
            <Link href="/create" className="gradient-bg rounded-xl px-6 py-3 font-black flex items-center gap-2"><Swords size={16} /> Draft this character</Link>
            <Link href="/characters" className="glass rounded-xl px-6 py-3 font-bold flex items-center gap-2"><Scale size={16} /> Compare in database</Link>
            <button onClick={toggleBookmark} aria-label={bookmarked ? "Remove bookmark" : "Bookmark character"} className={`rounded-xl px-4 py-3 border font-bold ${bookmarked ? "bg-[#F59E0B]/20 border-[#F59E0B]/50 text-gold" : "glass"}`}>
              <Bookmark size={18} fill={bookmarked ? "currentColor" : "none"} />
            </button>
          </div>
        </div>
      </div>

      {/* Tab content */}
      {tab === "overview" && (
        <div className="mt-6">
          <div className="glass rounded-2xl p-5 md:p-6">
            <div className="flex items-center justify-between">
              <h2 className="font-black flex items-center gap-2"><Sparkles size={18} className="text-accent" /> Attribute Breakdown</h2>
              <span className="text-xs font-bold bg-[#f2a0bc]/20 text-lavender rounded-full px-3 py-1">Total: {rating} / 100</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-10 gap-y-4 mt-5">
              {ratingBreakdown(c.stats).map((b) => { const Icon = ATTR_ICONS[b.label] || Swords; return (
                <div key={b.label}>
                  <div className="flex items-center gap-2 text-sm"><Icon size={15} style={{ color }} /><span className="font-semibold">{b.label} ({b.weight})</span><span className="ml-auto font-black">{b.value}</span></div>
                  <div className="h-2.5 rounded-full bg-white/10 mt-1.5 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${b.value}%`, background: `linear-gradient(90deg, ${color}, #f2a0bc)` }} /></div>
                  <p className="text-xs text-muted mt-1">Contributes {b.contribution} pts to overall</p>
                </div>); })}
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
            <div className="rounded-2xl p-5 border border-green-400/25 bg-green-400/5">
              <h3 className="font-black text-[#86efac] flex items-center gap-2"><Check size={17} /> Strengths</h3>
              <ul className="mt-3 space-y-2 text-sm text-silver">{c.strengths.map((s) => <li key={s} className="flex gap-2"><Check size={15} className="text-[#86efac] shrink-0 mt-0.5" />{s}</li>)}</ul>
            </div>
            <div className="rounded-2xl p-5 border border-red-400/25 bg-red-400/5">
              <h3 className="font-black text-[#fecaca] flex items-center gap-2"><AlertTriangle size={17} /> Weaknesses</h3>
              <ul className="mt-3 space-y-2 text-sm text-silver">{c.weaknesses.map((s) => <li key={s} className="flex gap-2"><AlertTriangle size={15} className="text-[#fecaca] shrink-0 mt-0.5" />{s}</li>)}</ul>
            </div>
          </div>
          <div className="glass rounded-2xl p-5 md:p-6 mt-4">
            <h3 className="font-black flex items-center gap-2"><Zap size={17} className="text-accent" /> Special Abilities</h3>
            <div className="flex flex-wrap gap-2 mt-3">{c.abilities.map((a) => <span key={a} className="bg-[#f2a0bc]/20 text-lavender border border-[#f2a0bc]/30 rounded-full px-4 py-2 text-sm font-bold">{a}</span>)}</div>
            <p className="text-xs text-muted mt-4">Game-balancing estimate, not an official canonical power measurement. Cross-universe battles are fictional simulations.</p>
          </div>
        </div>
      )}

      {tab === "abilities" && (
        <div className="glass rounded-2xl p-5 md:p-6 mt-6">
          <h2 className="font-black flex items-center gap-2"><Zap size={18} className="text-accent" /> Special Abilities</h2>
          <p className="text-sm text-muted mt-1">{c.name} fights with {c.abilities.length} signature {c.abilities.length === 1 ? "ability" : "abilities"} (Special Abilities score {c.stats.abilities}/100). Abilities feed the battle simulator&apos;s counter system — a countered ability loses ground in a round.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mt-5">
            {c.abilities.map((a, i) => (
              <div key={a} className="rounded-xl border border-[#f2a0bc]/30 bg-[#f2a0bc]/10 p-4">
                <div className="flex items-center gap-3"><span className="w-10 h-10 rounded-xl gradient-bg flex items-center justify-center font-black">{i + 1}</span><span className="font-black">{a}</span></div>
                <p className="text-xs text-muted mt-3">Signature technique of {c.name} ({c.form} form).</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "history" && (
        <div className="glass rounded-2xl p-5 md:p-6 mt-6">
          <h2 className="font-black flex items-center gap-2"><History size={18} className="text-secondary" /> Battle History</h2>
          <p className="text-sm text-muted mt-1">Recorded battles featuring {c.name}{mode === "supabase" ? " (latest 200 from Supabase)." : " (this browser)."}</p>
          {battles.length === 0 ? (
            <p className="text-sm text-muted mt-4">No battles yet — <Link href="/create" className="text-accent font-bold">draft {c.name} and fight the first one →</Link></p>
          ) : (
            <div className="space-y-2 mt-4">{battles.map((b) => {
              const myTeam = b.teamA.characterIds.includes(c.id) ? "A" : "B";
              // A draw (winner "D") is neither a win nor a loss for the
              // character's team.
              const isDraw = b.winner === "D";
              const won = !isDraw && b.winner === myTeam;
              const opp = myTeam === "A" ? b.teamB : b.teamA;
              return (
                <Link key={b.id} href={`/results/${b.id}`} className="flex items-center gap-3 bg-white/5 rounded-xl px-4 py-3 hover:bg-white/10 text-sm">
                  <span className={`font-black ${isDraw ? "text-[#fcd34d]" : won ? "text-[#86efac]" : "text-[#fecaca]"}`}>{isDraw ? "DRAW" : won ? "WIN" : "LOSS"}</span>
                  <span className="font-bold">vs {opp.name}</span>
                  <span className="text-muted">{b.aPoints}–{b.bPoints}</span>
                  <span className="ml-auto text-xs text-muted">{new Date(b.createdAt).toLocaleDateString()}</span>
                </Link>); })}
            </div>
          )}
        </div>
      )}

      {tab === "matchups" && (
        <div className="glass rounded-2xl p-5 md:p-6 mt-6">
          <h2 className="font-black flex items-center gap-2"><Swords size={18} className="text-amber" /> Matchups</h2>
          <p className="text-sm text-muted mt-1">1v1 predictions from the real battle simulator (fixed seed, so the same matchup always gives the same result) against the 5 closest-rated rivals.</p>
          <div className="space-y-2 mt-4">{matchups.map(({ opp, sim }) => {
            const iWin = sim.winner === "A";
            return (
              <Link key={opp.id} href={`/character/${opp.id}`} className="flex items-center gap-3 bg-white/5 rounded-xl px-4 py-3 hover:bg-white/10">
                {opp.image
                  ? <Image src={opp.image} alt={opp.name} width={44} height={44} className="w-11 h-11 rounded-xl object-cover object-top" />
                  : <span className="w-11 h-11 rounded-xl flex items-center justify-center font-black" style={{ background: `linear-gradient(135deg, ${universeColor(opp.universe)}, #f2a0bc)` }}>{opp.name.split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase()}</span>}
                <span className="font-bold text-sm">{opp.name}</span>
                <span className="text-xs text-muted">Rating {ratingOf(opp)}</span>
                <span className={`ml-auto text-sm font-black ${iWin ? "text-[#86efac]" : "text-[#fecaca]"}`}>{iWin ? `${c.name.split(" ")[0]} wins` : `${opp.name.split(" ")[0]} wins`} {sim.aPoints}–{sim.bPoints}</span>
              </Link>); })}
          </div>
          <p className="text-xs text-muted mt-4">Simulated, not canonical — speed edges, ability counters and seeded variance can flip a matchup the ratings alone would call.</p>
        </div>
      )}

      {others.length > 0 && (
        <div className="mt-8">
          <div className="flex items-center justify-between">
            <h2 className="font-black text-xl flex items-center gap-2"><BookOpen size={18} className="text-accent" /> More from {universeName(c.universe)}</h2>
            <div className="flex gap-2">
              <button onClick={() => stripRef.current?.scrollBy({ left: -320, behavior: "smooth" })} aria-label="Scroll left" className="w-9 h-9 rounded-full glass flex items-center justify-center"><ChevronLeft size={18} /></button>
              <button onClick={() => stripRef.current?.scrollBy({ left: 320, behavior: "smooth" })} aria-label="Scroll right" className="w-9 h-9 rounded-full glass flex items-center justify-center"><ChevronRight size={18} /></button>
            </div>
          </div>
          <div ref={stripRef} className="flex gap-3 mt-3 overflow-x-auto pb-2" style={{ scrollbarWidth: "thin" }}>
            {others.map((o) => (
              <Link key={o.id} href={`/character/${o.id}`} className="shrink-0 w-44 rounded-2xl overflow-hidden border border-white/10 card-hover bg-white/5">
                {o.image
                  ? <Image src={o.image} alt={o.name} width={176} height={120} className="w-full h-28 object-cover object-top" />
                  : <div className="w-full h-28 flex items-center justify-center text-3xl font-black" style={{ background: `linear-gradient(160deg, ${universeColor(o.universe)}, #3c4043)` }}>{o.name.split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase()}</div>}
                <div className="p-3"><div className="text-sm font-bold truncate">{o.name}</div><div className="text-xs text-muted mt-0.5">{o.form} · Rating {ratingOf(o)}</div></div>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
