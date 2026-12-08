"use client";
import { levelForXp } from "@/lib/store";

/** Level badge + XP progress bar. Shared by the dashboard, profile page
 * and the LevelUpModal so the level display is identical everywhere. */
export default function XpProgress({ xp, showText = true }: { xp: number; showText?: boolean }) {
  const lvl = levelForXp(xp);
  return (
    <div className="flex items-center gap-2">
      <span className="shrink-0 rounded-full border border-[#F59E0B]/40 bg-[#F59E0B]/20 px-2 py-0.5 text-xs font-black text-[#FCD34D]">Level {lvl.level}</span>
      <span className="h-1.5 w-28 overflow-hidden rounded-full bg-white/10">
        <span className="block h-full rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899]" style={{ width: `${lvl.xpIntoLevel}%` }} />
      </span>
      {showText && <span className="text-xs text-[#9CA3AF]">{lvl.xpIntoLevel}/100 XP to Level {lvl.level + 1}</span>}
    </div>
  );
}
