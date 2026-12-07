"use client";
import { useMemo, useState, Suspense } from "react";
import { CHARACTERS } from "@/lib/data";
import { useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import { UNIVERSES } from "@/lib/data";
import { allCharacters, useBrowserValue } from "@/lib/store";
import { ratingOf } from "@/lib/data";
import CharacterCard from "@/components/CharacterCard";

function CharactersInner() {
  const sp = useSearchParams();
  const [q, setQ] = useState("");
  const [universe, setUniverse] = useState(sp.get("universe") || "all");
  const [form, setForm] = useState("all");
  const [minRating, setMinRating] = useState(0);
  const [sort, setSort] = useState("rating");
  const all = useBrowserValue("chars", () => allCharacters(), CHARACTERS);
  const list = useMemo(() => {
    const l = all.filter((c) =>
      (universe === "all" || c.universe === universe) &&
      (form === "all" || c.form === form) &&
      ratingOf(c) >= minRating &&
      (c.name.toLowerCase().includes(q.toLowerCase()) || c.abilities.some((a) => a.toLowerCase().includes(q.toLowerCase())))
    );
    if (sort === "rating") l.sort((a, b) => ratingOf(b) - ratingOf(a));
    if (sort === "attack") l.sort((a, b) => b.stats.attack - a.stats.attack);
    if (sort === "speed") l.sort((a, b) => b.stats.speed - a.stats.speed);
    if (sort === "name") l.sort((a, b) => a.name.localeCompare(b.name));
    return l;
  }, [q, universe, form, minRating, sort, all]);
  const forms = [...new Set(all.map((c) => c.form))];
  const field = "bg-white/5 border border-white/10 rounded-lg px-3 py-2.5 text-sm";
  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <h1 className="text-3xl font-black">Character <span className="gradient-text">Database</span></h1>
      <p className="text-[#9CA3AF] mt-2 text-sm">{all.length} characters across {UNIVERSES.length} universes. Ratings are game-balancing estimates, not canonical measurements.</p>
      <div className="flex flex-wrap gap-3 mt-6">
        <div className="relative flex-1 min-w-56"><Search size={16} className="absolute left-3 top-3 text-[#9CA3AF]" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or ability…" className="w-full bg-white/5 border border-white/10 rounded-lg pl-9 pr-3 py-2.5" /></div>
        <select value={universe} onChange={(e) => setUniverse(e.target.value)} className={field}><option value="all">All universes</option>{UNIVERSES.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
        <select value={form} onChange={(e) => setForm(e.target.value)} className={field}><option value="all">All forms</option>{forms.map((f) => <option key={f} value={f}>{f}</option>)}</select>
        <select value={minRating} onChange={(e) => setMinRating(Number(e.target.value))} className={field}><option value={0}>Any rating</option><option value={80}>80+</option><option value={85}>85+</option><option value={90}>90+</option><option value={95}>95+</option></select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} className={field}><option value="rating">Sort: Rating</option><option value="attack">Sort: Attack</option><option value="speed">Sort: Speed</option><option value="name">Sort: Name</option></select>
      </div>
      <p className="text-sm text-[#9CA3AF] mt-4">{list.length} character{list.length === 1 ? "" : "s"} found</p>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 mt-4">{list.map((c) => <CharacterCard key={c.id} c={c} />)}</div>
      {list.length === 0 && <p className="text-[#9CA3AF] mt-6">No characters match those filters.</p>}
    </div>
  );
}
export default function CharactersPage() { return <Suspense fallback={<p className="text-center py-20 text-[#9CA3AF]">Loading characters…</p>}><CharactersInner /></Suspense>; }
