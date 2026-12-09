import Link from "next/link";
import Image from "next/image";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { ArrowRight, Crown, Bookmark, Swords } from "lucide-react";
import type { Character } from "@/lib/data";
import { ratingOf, universeName, universeColor } from "@/lib/data";
import { ratingTier } from "@/lib/rating";

/* Initials on a solid universe-colour tile: pick dark or white text by
   luminance so light colours (amber, sky) stay readable. */
export function initialsTextColor(hex: string): string {
  const m = hex.replace("#", "");
  const r = parseInt(m.slice(0, 2), 16) / 255;
  const g = parseInt(m.slice(2, 4), 16) / 255;
  const b = parseInt(m.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.55 ? "#2b1d22" : "#ffffff";
}

export function Avatar({ name, color, size = 56, image }: { name: string; color: string; size?: number; image?: string }) {
  const initials = name.split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase();
  if (image) {
    return <Image src={image} alt={name} width={size} height={size} className="rounded-2xl object-cover shrink-0" style={{ width: size, height: size }} />;
  }
  return (
    <div className="rounded-xl flex items-center justify-center font-black shrink-0" style={{ width: size, height: size, background: color, color: initialsTextColor(color), fontSize: size * 0.32 }}>{initials}</div>
  );
}

/* Rarity tier colours (draftparty.me retheme): tiers stay distinguishable
   inside the single-accent family — Pale Red for the top tiers, ink for
   the middle, functional green for STRONG, muted for RISING. */
const TIER_STYLE: Record<string, { text: string; bg: string; border: string }> = {
  MYTHIC: { text: "#f4afc7", bg: "rgba(244,175,199,.15)", border: "rgba(244,175,199,.45)" },
  LEGENDARY: { text: "#f2a0bc", bg: "rgba(242,168,188,.15)", border: "rgba(242,168,188,.45)" },
  EPIC: { text: "#edf0f3", bg: "rgba(255,255,255,.08)", border: "rgba(255,255,255,.18)" },
  ELITE: { text: "#d6ddce", bg: "rgba(255,255,255,.05)", border: "rgba(255,255,255,.15)" },
  STRONG: { text: "#22c55e", bg: "rgba(34,197,94,.15)", border: "rgba(34,197,94,.4)" },
  RISING: { text: "var(--color-muted)", bg: "rgba(255,255,255,.08)", border: "rgba(255,255,255,.18)" },
};

export function StatBar({ label, value, color = "#f2a0bc", icon }: { label: string; value: number; color?: string; icon?: React.ReactNode }) {
  return (
    <div>
      <div className="flex justify-between text-xs text-muted"><span className="flex items-center gap-1.5">{icon}{label}</span><span className="text-white font-bold">{value}</span></div>
      <div className="h-2 rounded-full bg-white/10 mt-1 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${value}%`, background: color }} /></div>
    </div>
  );
}

const BOOKMARK_KEY = "sdx_bookmarks";
function readBookmarks(): string[] {
  try { return JSON.parse(localStorage.getItem(BOOKMARK_KEY) || "[]") as string[]; } catch { return []; }
}

export default function CharacterCard({ c, onPick, disabled, picked }: { c: Character; onPick?: () => void; disabled?: boolean; picked?: boolean }) {
  const rating = ratingOf(c);
  const color = universeColor(c.universe);
  const tier = ratingTier(rating);
  const tierStyle = TIER_STYLE[tier] || TIER_STYLE.RISING;
  const [bookmarked, setBookmarked] = useState(false);
  useEffect(() => {
    const raf = requestAnimationFrame(() => setBookmarked(readBookmarks().includes(c.id)));
    return () => cancelAnimationFrame(raf);
  }, [c.id]);
  const toggleBookmark = () => {
    const list = readBookmarks();
    const next = list.includes(c.id) ? list.filter((x) => x !== c.id) : [...list, c.id];
    try { localStorage.setItem(BOOKMARK_KEY, JSON.stringify(next)); } catch { /* storage blocked */ }
    setBookmarked(next.includes(c.id));
  };
  const initials = c.name.split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase();
  return (
    <motion.div
      layout
      whileHover={{ y: -4 }}
      className={`rounded-xl overflow-hidden flex bg-[#3c4043] border border-[#58765a] ${picked ? "opacity-40 grayscale" : ""}`}
    >
      {/* Left artwork panel — full-height portrait */}
      <div className="relative w-32 sm:w-36 shrink-0">
        {c.image ? (
          <Image src={c.image} alt={c.name} fill className="object-cover object-top" sizes="160px" />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center font-black text-4xl" style={{ background: color }}>{initials}</div>
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-transparent via-transparent to-[#3c4043]/60" />
      </div>

      {/* Right content */}
      <div className="flex-1 min-w-0 p-4 sm:p-5 flex flex-col">
        <div className="flex items-start gap-2">
          <div className="min-w-0">
            <div className="font-bold text-base sm:text-lg leading-tight truncate">{c.name}</div>
            <div className="text-xs mt-0.5 font-semibold" style={{ color }}>{universeName(c.universe)} · {c.form}</div>
            <span className="inline-flex items-center gap-1 mt-2 text-caption font-black tracking-wider rounded-full px-2 py-1 border" style={{ color: tierStyle.text, background: tierStyle.bg, borderColor: tierStyle.border }}>
              <Crown size={11} /> {tier}
            </span>
            <span className="inline-flex items-center mt-2 ml-1.5 text-xs font-black rounded-full px-2 py-1 bg-green-400/15 text-green-300 border border-green-400/30" title="Draft price in the $20 Draft Challenge">${c.price}</span>
          </div>
          <div className="ml-auto text-center shrink-0">
            <span className="text-2xl leading-none font-black gradient-text">{rating}</span>
            <div className="text-caption tracking-[0.2em] text-muted mt-1 font-bold">RATING</div>
          </div>
        </div>
        {/* Fixed two-line reserve so every card's content block is the same
            height (usability audit: card heights 306px vs 290px). */}
        <p className="text-sm text-muted mt-3 line-clamp-2 min-h-[2.6em]">{c.description}</p>
        <div className="flex flex-wrap gap-1.5 mt-3 min-h-[28px]">{c.abilities.slice(0, 3).map((a) => <span key={a} className="text-xs bg-[#f2a0bc]/15 text-[#f2a0bc] rounded-full px-2.5 py-1">{a}</span>)}</div>
        {/* Action row pinned to the card bottom (mt-auto) so Details /
            Bookmark / Draft align across the grid regardless of the
            content height above. Draft is the primary action: gradient +
            larger + shadow + icon. Details is a quiet ghost button. */}
        <div className="flex gap-2 mt-auto pt-4">
          <Link href={`/character/${c.id}`} className="flex-1 text-center text-sm font-bold rounded-lg py-2.5 flex items-center justify-center gap-1.5 border border-white/15 bg-white/5 text-white hover:border-[#f2a0bc]/60">
            Details <ArrowRight size={15} />
          </Link>
          <button
            onClick={toggleBookmark}
            aria-label={bookmarked ? `Remove ${c.name} from bookmarks` : `Bookmark ${c.name}`}
            className={`w-10 shrink-0 rounded-lg border flex items-center justify-center transition ${bookmarked ? "border-[#f2a0bc] bg-[#f2a0bc]/20 text-[#f2a0bc]" : "border-white/15 bg-white/5 text-muted hover:text-white hover:border-[#f2a0bc]/60"}`}
          >
            <Bookmark size={16} fill={bookmarked ? "currentColor" : "none"} />
          </button>
          {onPick && <button disabled={disabled || picked} onClick={onPick} className="flex-1 text-sm font-bold gradient-bg rounded-lg py-3 disabled:opacity-40 flex items-center justify-center gap-1.5"><Swords size={15} />{picked ? "Picked" : "Draft"}</button>}
        </div>
      </div>
    </motion.div>
  );
}
