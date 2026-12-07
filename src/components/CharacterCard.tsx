import Link from "next/link";
import Image from "next/image";
import { motion } from "framer-motion";
import { ArrowRight, Gem } from "lucide-react";
import type { Character } from "@/lib/data";
import { ratingOf, universeName, universeColor } from "@/lib/data";
import { ratingTier } from "@/lib/rating";

export function Avatar({ name, color, size = 56, image }: { name: string; color: string; size?: number; image?: string }) {
  const initials = name.split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase();
  if (image) {
    return <Image src={image} alt={name} width={size} height={size} className="rounded-2xl object-cover shrink-0" style={{ width: size, height: size }} />;
  }
  return (
    <div className="rounded-2xl flex items-center justify-center font-black shrink-0" style={{ width: size, height: size, background: `linear-gradient(135deg, ${color}, #8B5CF6)`, fontSize: size * 0.32 }}>{initials}</div>
  );
}

/** Small laurel branch flanking the rating number. */
function Laurel({ flip }: { flip?: boolean }) {
  return (
    <svg width="17" height="27" viewBox="0 0 20 30" fill="none" aria-hidden="true" className={flip ? "-scale-x-100" : ""}>
      <path d="M10 29 C 3 23, 2 13, 8 2" stroke="#A78BFA" strokeWidth="1.3" strokeLinecap="round" />
      <ellipse cx="7.5" cy="24" rx="3.4" ry="1.7" fill="#A78BFA" transform="rotate(-38 7.5 24)" />
      <ellipse cx="5.5" cy="18.5" rx="3.4" ry="1.7" fill="#A78BFA" transform="rotate(-18 5.5 18.5)" />
      <ellipse cx="5.5" cy="12.5" rx="3.4" ry="1.7" fill="#A78BFA" transform="rotate(4 5.5 12.5)" />
      <ellipse cx="7.5" cy="6.5" rx="3.2" ry="1.6" fill="#A78BFA" transform="rotate(28 7.5 6.5)" />
    </svg>
  );
}

const TIER_STYLE: Record<string, { text: string; bg: string; border: string }> = {
  MYTHIC: { text: "#C4B5FD", bg: "rgba(139,92,246,.22)", border: "rgba(167,139,250,.45)" },
  LEGENDARY: { text: "#FCD34D", bg: "rgba(245,158,11,.18)", border: "rgba(251,191,36,.45)" },
  EPIC: { text: "#F9A8D4", bg: "rgba(236,72,153,.18)", border: "rgba(244,114,182,.45)" },
  ELITE: { text: "#7DD3FC", bg: "rgba(56,189,248,.15)", border: "rgba(125,211,252,.4)" },
  STRONG: { text: "#86EFAC", bg: "rgba(34,197,94,.15)", border: "rgba(134,239,172,.4)" },
  RISING: { text: "#9CA3AF", bg: "rgba(255,255,255,.08)", border: "rgba(255,255,255,.18)" },
};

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
  const tier = ratingTier(rating);
  const tierStyle = TIER_STYLE[tier] || TIER_STYLE.RISING;
  return (
    <motion.div
      layout
      whileHover={{ y: -4 }}
      className={`rounded-3xl p-5 transition-shadow duration-300 hover:shadow-[0_0_45px_rgba(139,92,246,0.35)] ${picked ? "opacity-40 grayscale" : ""}`}
      style={{ background: "linear-gradient(#17172A,#17172A) padding-box, linear-gradient(135deg, rgba(139,92,246,.75), rgba(236,72,153,.25) 45%, rgba(56,189,248,.4)) border-box", border: "1px solid transparent" }}
    >
      <div className="flex items-start gap-3">
        <Avatar name={c.name} color={color} size={64} image={c.image} />
        <div className="min-w-0">
          <div className="font-bold text-lg leading-tight truncate">{c.name}</div>
          <div className="text-xs mt-0.5 font-semibold" style={{ color }}>{universeName(c.universe)} · {c.form}</div>
          <span className="inline-flex items-center gap-1 mt-2 text-[10px] font-black tracking-wider rounded-full px-2 py-1 border" style={{ color: tierStyle.text, background: tierStyle.bg, borderColor: tierStyle.border }}>
            <Gem size={11} /> {tier}
          </span>
        </div>
        <div className="ml-auto text-center shrink-0">
          <div className="flex items-center gap-1">
            <Laurel />
            <span className="text-[23px] sm:text-[26px] leading-none font-black gradient-text">{rating}</span>
            <Laurel flip />
          </div>
          <div className="text-[10px] tracking-[0.2em] text-[#9CA3AF] mt-1 font-bold">RATING</div>
        </div>
      </div>
      <p className="text-[13px] text-[#9CA3AF] mt-4 line-clamp-2 min-h-10">{c.description}</p>
      <div className="flex flex-wrap gap-1.5 mt-3">{c.abilities.slice(0, 3).map((a) => <span key={a} className="text-[11px] bg-[#8B5CF6]/20 text-[#C4B5FD] rounded-full px-2.5 py-1">{a}</span>)}</div>
      <div className="flex gap-2 mt-5">
        <Link href={`/character/${c.id}`} className="flex-1 text-center text-sm font-bold rounded-xl py-3 flex items-center justify-center gap-1.5 text-white" style={{ background: "linear-gradient(135deg,#7C3AED,#8B5CF6 55%,#6D28D9)" }}>
          Details <ArrowRight size={15} />
        </Link>
        {onPick && <button disabled={disabled || picked} onClick={onPick} className="flex-1 text-sm font-bold gradient-bg rounded-xl py-3 disabled:opacity-40">{picked ? "Picked" : "Draft"}</button>}
      </div>
    </motion.div>
  );
}
