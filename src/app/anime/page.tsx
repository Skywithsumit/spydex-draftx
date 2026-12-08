import Link from "next/link";
import { UNIVERSES, CHARACTERS } from "@/lib/data";

export default function AnimePage() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <h1 className="text-3xl font-black">Anime <span className="gradient-text">Universes</span></h1>
      <p className="text-[#9CA3AF] mt-2">{UNIVERSES.length} universes in the draft pool. Pick one for a focused draft, or mix them all in a multiverse battle.</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mt-8">
        {UNIVERSES.map((u) => {
          const chars = CHARACTERS.filter((c) => c.universe === u.id);
          return (
            <Link key={u.id} href={`/characters?universe=${u.id}`} className="glass rounded-2xl p-6 card-hover">
              <div className="flex items-center gap-3"><div className="w-10 h-10 rounded-xl flex items-center justify-center font-black text-lg" style={{ background: u.color }}>{u.name[0]}</div><div><div className="font-black text-lg">{u.name}</div><div className="text-xs text-[#9CA3AF]">{chars.length} characters</div></div></div>
              <p className="text-sm text-[#9CA3AF] mt-3">{u.tagline}</p>
              <p className="text-sm mt-3 text-[#A78BFA] font-bold">{chars.slice(0, 3).map((c) => c.name).join(" · ")}</p>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
