import Link from "next/link";
import { motion } from "framer-motion";
import type { Character } from "@/lib/data";
import { ratingOf, universeName, universeColor } from "@/lib/data";
import { ratingTier } from "@/lib/rating";

import Image from "next/image";

export function Avatar({ name, color, size = 56, image }: { name: string; color: string; size?: number; image?: string }) {
  const initials = name.split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase();
  if (image) {
    return <Image src={image} alt={name} width={size} height={size} className="rounded-2xl object-cover shrink-0" style={{ width: size, height: size }} />;
  }
  return (
    <div className="rounded-2xl flex items-center justify-center font-black shrink-0" style={{ width: size, height: size, background: `linear-gradient(135deg, ${color}, #8B5CF6)`, fontSize: size * 0.32 }}>{initials}</div>
  );
}

export function StatBar({ label, value, color = "#8B5CF6" }: { label: string; value: number; color?: string }) {
  return (
    <div>
      <div className="flex justify-between text-xs text-[#9CA3AF]"><span>{label}</span><span className="text-white font-bold">{value}</span></div>
      <div className="h-2 rounded-full bg-white/10 mt-1 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${value}%`, background: color }} /></div>
    </div>
  );
}

export default function CharacterCard({ c, onPick, disabled, picked }: { c: Character; onPick?: () => void; disabled?: boolean; picked?: boolean }) {
  const rating = ratingOf(c);
  const color = universeColor(c.universe);
  return (
    <motion.div layout whileHover={{ y: -4 }} className={`glass rounded-2xl p-4 card-hover ${picked ? "opacity-40 grayscale" : ""}`}>
      <div className="flex items-start gap-3">
        <Avatar name={c.name} color={color} image={c.image} />
        <div className="min-w-0">
          <div className="font-bold leading-tight truncate">{c.name}</div>
          <div className="text-xs mt-0.5" style={{ color }}>{universeName(c.universe)} · {c.form}</div>
          <span className="inline-block mt-1.5 text-[10px] font-black tracking-wider bg-white/10 rounded px-1.5 py-0.5">{ratingTier(rating)}</span>
        </div>
        <div className="ml-auto text-right shrink-0"><div className="text-2xl font-black gradient-text">{rating}</div><div className="text-[10px] text-[#9CA3AF]">RATING</div></div>
      </div>
      <p className="text-xs text-[#9CA3AF] mt-3 line-clamp-2">{c.description}</p>
      <div className="flex flex-wrap gap-1 mt-3">{c.abilities.slice(0, 3).map((a) => <span key={a} className="text-[10px] bg-[#8B5CF6]/20 text-[#A78BFA] rounded-full px-2 py-0.5">{a}</span>)}</div>
      <div className="flex gap-2 mt-4">
        <Link href={`/character/${c.id}`} className="flex-1 text-center text-xs font-bold bg-white/10 hover:bg-white/15 rounded-lg py-2">Details</Link>
        {onPick && <button disabled={disabled || picked} onClick={onPick} className="flex-1 text-xs font-bold gradient-bg rounded-lg py-2 disabled:opacity-40">{picked ? "Picked" : "Draft"}</button>}
      </div>
    </motion.div>
  );
}
