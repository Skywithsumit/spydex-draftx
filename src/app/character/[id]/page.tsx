"use client";
export const dynamic = "force-dynamic";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Swords } from "lucide-react";
import { universeName, universeColor, ratingOf } from "@/lib/data";
import { allCharacters } from "@/lib/store";
import { ratingBreakdown, ratingTier } from "@/lib/rating";
import { Avatar, StatBar } from "@/components/CharacterCard";

export default function CharacterDetailPage() {
  const params = useParams(); const id = String(params.id || "");
  const c = allCharacters().find((x) => x.id === id);
  if (!c) return <div className="mx-auto max-w-3xl px-4 py-20 text-center"><h1 className="text-2xl font-black">Character not found</h1><Link href="/characters" className="text-[#A78BFA] font-bold">Browse all characters →</Link></div>;
  const rating = ratingOf(c);
  const others = allCharacters().filter((x) => x.universe === c.universe && x.id !== c.id).slice(0, 3);
  const color = universeColor(c.universe);
  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <Link href="/characters" className="text-sm text-[#A78BFA] font-bold">← All characters</Link>
      <div className="glass rounded-2xl p-6 md:p-8 mt-4">
        <div className="flex flex-col sm:flex-row gap-5">
          <Avatar name={c.name} color={color} size={160} image={c.image} />
          <div>
            <h1 className="text-3xl font-black">{c.name}</h1>
            <p className="mt-1" style={{ color }}>{universeName(c.universe)} · {c.form} form</p>
            <span className="inline-block mt-2 text-xs font-black tracking-wider bg-white/10 rounded px-2 py-1">{ratingTier(rating)}</span>
            <p className="text-[#9CA3AF] mt-3 max-w-xl">{c.description}</p>
          </div>
          <div className="sm:ml-auto text-center shrink-0"><div className="text-5xl font-black gradient-text">{rating}</div><div className="text-xs text-[#9CA3AF]">OVERALL RATING / 100</div></div>
        </div>
        <h2 className="font-black mt-8">Attribute Breakdown</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3 mt-3">
          {ratingBreakdown(c.stats).map((b) => <div key={b.label}><StatBar label={`${b.label} (${b.weight})`} value={b.value} /><p className="text-[11px] text-[#9CA3AF] mt-0.5">Contributes {b.contribution} pts to overall</p></div>)}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-8">
          <div className="bg-white/5 rounded-xl p-4"><h3 className="font-bold text-green-400">Strengths</h3><ul className="text-sm text-[#9CA3AF] mt-2 space-y-1 list-disc pl-4">{c.strengths.map((s) => <li key={s}>{s}</li>)}</ul></div>
          <div className="bg-white/5 rounded-xl p-4"><h3 className="font-bold text-red-400">Weaknesses</h3><ul className="text-sm text-[#9CA3AF] mt-2 space-y-1 list-disc pl-4">{c.weaknesses.map((s) => <li key={s}>{s}</li>)}</ul></div>
        </div>
        <h3 className="font-bold mt-6">Special Abilities</h3>
        <div className="flex flex-wrap gap-2 mt-2">{c.abilities.map((a) => <span key={a} className="bg-[#8B5CF6]/20 text-[#A78BFA] rounded-full px-3 py-1.5 text-sm font-bold">{a}</span>)}</div>
        <div className="flex flex-wrap gap-3 mt-8">
          <Link href="/create" className="gradient-bg rounded-lg px-6 py-3 font-black flex items-center gap-2"><Swords size={16} /> Draft this character</Link>
          <Link href="/characters" className="glass rounded-lg px-6 py-3 font-bold">Compare in database</Link>
        </div>
        <p className="text-xs text-[#9CA3AF] mt-4">Game-balancing estimate, not an official canonical power measurement.</p>
      </div>
      {others.length > 0 && (
        <div className="mt-8"><h2 className="font-black text-xl">More from {universeName(c.universe)}</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3">{others.map((o) => <Link key={o.id} href={`/character/${o.id}`} className="glass rounded-xl p-4 card-hover"><div className="font-bold">{o.name}</div><div className="text-xs text-[#9CA3AF]">{o.form} · Rating {ratingOf(o)}</div></Link>)}</div></div>
      )}
    </div>
  );
}
