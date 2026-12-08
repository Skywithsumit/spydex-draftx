"use client";
import { useMemo, useState, Suspense } from "react";
import Image from "next/image";
import { CHARACTERS } from "@/lib/data";
import { useSearchParams } from "next/navigation";
import { Search, Layers, Zap, Star, ArrowUpDown, ChevronDown, LayoutGrid, List, Image as ImageIcon, Users } from "lucide-react";
import { UNIVERSES } from "@/lib/data";
import { allCharacters, useBrowserValue } from "@/lib/store";
import { ratingOf, universeName } from "@/lib/data";
import CharacterCard from "@/components/CharacterCard";

function FilterSelect({ icon, value, onChange, children, label }: { icon: React.ReactNode; value: string; onChange: (v: string) => void; children: React.ReactNode; label: string }) {
  return (
    <div className="relative">
      <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#A78BFA] pointer-events-none">{icon}</span>
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="appearance-none w-full bg-[#17172A]/90 border border-white/15 rounded-xl pl-10 pr-9 py-3 text-sm font-semibold text-white cursor-pointer hover:border-[#8B5CF6]/60 focus:border-[#8B5CF6] focus:outline-none transition">
        {children}
      </select>
      <ChevronDown size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#9CA3AF] pointer-events-none" />
    </div>
  );
}

function CharactersInner() {
  const sp = useSearchParams();
  const [q, setQ] = useState("");
  const [universe, setUniverse] = useState(sp.get("universe") || "all");
  const [form, setForm] = useState("all");
  const [minRating, setMinRating] = useState(0);
  const [sort, setSort] = useState("rating");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [portraitsOnly, setPortraitsOnly] = useState(false);
  const all = useBrowserValue("chars", () => allCharacters(), CHARACTERS);
  const list = useMemo(() => {
    const l = all.filter((c) =>
      (universe === "all" || c.universe === universe) &&
      (form === "all" || c.form === form) &&
      ratingOf(c) >= minRating &&
      (!portraitsOnly || c.image) &&
      (c.name.toLowerCase().includes(q.toLowerCase()) || c.abilities.some((a) => a.toLowerCase().includes(q.toLowerCase())) || universeName(c.universe).toLowerCase().includes(q.toLowerCase()))
    );
    if (sort === "rating") l.sort((a, b) => ratingOf(b) - ratingOf(a));
    if (sort === "attack") l.sort((a, b) => b.stats.attack - a.stats.attack);
    if (sort === "speed") l.sort((a, b) => b.stats.speed - a.stats.speed);
    if (sort === "price-asc") l.sort((a, b) => a.price - b.price || ratingOf(b) - ratingOf(a));
    if (sort === "price-desc") l.sort((a, b) => b.price - a.price || ratingOf(b) - ratingOf(a));
    if (sort === "name") l.sort((a, b) => a.name.localeCompare(b.name));
    return l;
  }, [q, universe, form, minRating, sort, portraitsOnly, all]);
  const forms = [...new Set(all.map((c) => c.form))];
  return (
    <div>
      {/* Banner header — original anime art: blindfolded swordsman, full moon, sakura, pagoda */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0">
          <Image src="/images/characters-banner2.jpg" alt="" fill priority className="object-cover object-center" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#09090F] via-[#09090F]/55 to-[#09090F]/15" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#09090F]/85 via-transparent to-transparent" />
        </div>
        <div className="relative mx-auto max-w-7xl px-4 pt-16 pb-24 md:pt-20 md:pb-28">
          <div className="flex items-center gap-3 text-[11px] md:text-xs font-black tracking-[0.35em] text-[#C4B5FD]">
            <span className="h-px w-10 bg-gradient-to-r from-transparent to-[#A78BFA]" />
            ANIME UNIVERSE DATABASE
            <span className="h-px w-10 bg-gradient-to-l from-transparent to-[#38BDF8]" />
          </div>
          <h1 className="mt-4 text-5xl md:text-6xl font-black tracking-tight leading-none">
            Character <span className="gradient-text">Database</span>
          </h1>
          <p className="text-[#C9C9D6] mt-3 text-sm md:text-base max-w-xl">Explore, compare, and discover characters from across anime universes.</p>
          <div className="flex flex-wrap gap-3 mt-6">
            <span className="inline-flex items-center gap-2 bg-white/5 border border-white/15 rounded-xl px-4 py-2.5 backdrop-blur"><Users size={16} className="text-[#A78BFA]" /><span><b className="text-white block leading-none">{all.length}</b><span className="text-[11px] text-[#9CA3AF]">Characters</span></span></span>
            <span className="inline-flex items-center gap-2 bg-white/5 border border-white/15 rounded-xl px-4 py-2.5 backdrop-blur"><Layers size={16} className="text-[#38BDF8]" /><span><b className="text-white block leading-none">{UNIVERSES.length}</b><span className="text-[11px] text-[#9CA3AF]">Universes</span></span></span>
            <span className="inline-flex items-center gap-2 bg-white/5 border border-white/15 rounded-xl px-4 py-2.5 backdrop-blur"><Star size={16} className="text-[#F59E0B]" /><span><b className="text-white block leading-none">Ratings</b><span className="text-[11px] text-[#9CA3AF]">Balanced &amp; Non-Canonical</span></span></span>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-7xl px-4 -mt-14 relative z-10 pb-12">
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1">
            <Search size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-[#A78BFA]" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search character, ability, or universe…"
              className="w-full bg-[#17172A]/95 border border-[#8B5CF6]/60 rounded-xl pl-11 pr-4 py-3 text-sm text-white placeholder:text-[#9CA3AF] shadow-[0_0_28px_rgba(139,92,246,0.35)] focus:border-[#A78BFA] focus:shadow-[0_0_36px_rgba(139,92,246,0.55)] focus:outline-none transition"
            />
          </div>
          <button
            onClick={() => setPortraitsOnly((v) => !v)}
            aria-pressed={portraitsOnly}
            title="Show only characters with portraits"
            className={`shrink-0 rounded-xl border px-3 py-3 flex items-center gap-2 text-sm font-semibold transition ${portraitsOnly ? "border-[#A78BFA] bg-[#8B5CF6]/30 text-white" : "border-white/15 bg-[#17172A]/90 text-[#9CA3AF] hover:text-white hover:border-[#8B5CF6]/60"}`}
          >
            <ImageIcon size={16} /> Portraits
          </button>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 lg:w-[58%]">
            <FilterSelect icon={<Layers size={15} />} value={universe} onChange={setUniverse} label="Universe filter">
              <option value="all">All universes</option>{UNIVERSES.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </FilterSelect>
            <FilterSelect icon={<Zap size={15} />} value={form} onChange={setForm} label="Form filter">
              <option value="all">All forms</option>{forms.map((f) => <option key={f} value={f}>{f}</option>)}
            </FilterSelect>
            <FilterSelect icon={<Star size={15} />} value={String(minRating)} onChange={(v) => setMinRating(Number(v))} label="Rating filter">
              <option value={0}>Any rating</option><option value={80}>80+</option><option value={85}>85+</option><option value={90}>90+</option><option value={95}>95+</option>
            </FilterSelect>
            <FilterSelect icon={<ArrowUpDown size={15} />} value={sort} onChange={setSort} label="Sort order">
              <option value="rating">Sort: Rating</option><option value="attack">Sort: Attack</option><option value="speed">Sort: Speed</option><option value="price-asc">Sort: Price ↑</option><option value="price-desc">Sort: Price ↓</option><option value="name">Sort: Name</option>
            </FilterSelect>
          </div>
        </div>

        <div className="flex items-center gap-3 mt-7">
          <p className="text-sm shrink-0"><b className="text-[#EC4899] text-base">{list.length}</b> <span className="text-[#9CA3AF]">characters found</span></p>
          <span className="h-px flex-1 bg-gradient-to-r from-white/20 to-transparent" />
          <div className="flex gap-1.5 shrink-0">
            <button onClick={() => setView("grid")} aria-label="Grid view" aria-pressed={view === "grid"} className={`w-9 h-9 rounded-lg border flex items-center justify-center transition ${view === "grid" ? "border-[#A78BFA] bg-[#8B5CF6]/30 text-white" : "border-white/15 bg-white/5 text-[#9CA3AF] hover:text-white"}`}>
              <LayoutGrid size={16} />
            </button>
            <button onClick={() => setView("list")} aria-label="List view" aria-pressed={view === "list"} className={`w-9 h-9 rounded-lg border flex items-center justify-center transition ${view === "list" ? "border-[#A78BFA] bg-[#8B5CF6]/30 text-white" : "border-white/15 bg-white/5 text-[#9CA3AF] hover:text-white"}`}>
              <List size={16} />
            </button>
          </div>
        </div>

        <div className={view === "grid" ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 mt-5" : "grid grid-cols-1 gap-4 mt-5"}>{list.map((c) => <CharacterCard key={c.id} c={c} />)}</div>
        {list.length === 0 && <p className="text-[#9CA3AF] mt-6">No characters match those filters.</p>}
      </div>
    </div>
  );
}
export default function CharactersPage() { return <Suspense fallback={<p className="text-center py-20 text-[#9CA3AF]">Loading characters…</p>}><CharactersInner /></Suspense>; }
