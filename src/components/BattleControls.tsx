// BattleControls — the battle page's controls bar. Every control is real:
// Skip Intro / Skip Animation / Replay Battle drive the page phases,
// Sound + Music toggles write the persisted preferences, the volume
// sliders scale the live Web Audio gains, and the quality selector changes
// the actual effect density (see lib/battle-presentation effectDensity).
"use client";
import { FastForward, Music, RotateCcw, SkipForward, Volume2, VolumeX } from "lucide-react";
import type { AnimQuality } from "@/lib/preferences";

const QUALITIES: { id: AnimQuality; label: string }[] = [
  { id: "low", label: "Low" },
  { id: "medium", label: "Medium" },
  { id: "high", label: "High" },
];

export default function BattleControls({ phase, sound, music, quality, sfxVol, musicVol, onToggleSound, onToggleMusic, onQuality, onSfxVol, onMusicVol, onSkipIntro, onSkipAnimation, onReplay }: {
  phase: "intro" | "rounds" | "victory";
  sound: boolean; music: boolean; quality: AnimQuality; sfxVol: number; musicVol: number;
  onToggleSound: () => void; onToggleMusic: () => void; onQuality: (q: AnimQuality) => void;
  onSfxVol: (v: number) => void; onMusicVol: (v: number) => void;
  onSkipIntro: () => void; onSkipAnimation: () => void; onReplay: () => void;
}) {
  return (
    <div data-testid="battle-controls" className="glass rounded-2xl p-3 mt-6 flex flex-wrap items-center gap-2">
      {phase === "intro" && (
        <button type="button" onClick={onSkipIntro} className="rounded-lg px-3.5 py-2 text-sm font-bold bg-white/10 hover:bg-white/15 flex items-center gap-1.5">
          <SkipForward size={15} /> Skip Intro
        </button>
      )}
      {phase === "rounds" && (
        <button type="button" onClick={onSkipAnimation} className="rounded-lg px-3.5 py-2 text-sm font-bold bg-white/10 hover:bg-white/15 flex items-center gap-1.5">
          <FastForward size={15} /> Skip Animation
        </button>
      )}
      <button type="button" onClick={onReplay} className="rounded-lg px-3.5 py-2 text-sm font-bold bg-white/10 hover:bg-white/15 flex items-center gap-1.5">
        <RotateCcw size={15} /> Replay Battle
      </button>

      <span className="w-px h-6 bg-white/10 mx-1 hidden sm:block" aria-hidden />

      <button
        type="button" onClick={onToggleSound} aria-label={sound ? "Mute sound effects" : "Unmute sound effects"}
        className="rounded-lg px-3.5 py-2 text-sm font-bold bg-white/10 hover:bg-white/15 flex items-center gap-1.5"
      >
        {sound ? <Volume2 size={15} /> : <VolumeX size={15} />} Sound Effects {sound ? "ON" : "OFF"}
      </button>
      <button
        type="button" onClick={onToggleMusic} aria-label={music ? "Turn battle music off" : "Turn battle music on"}
        className="rounded-lg px-3.5 py-2 text-sm font-bold bg-white/10 hover:bg-white/15 flex items-center gap-1.5"
      >
        <Music size={15} /> Music {music ? "ON" : "OFF"}
      </button>

      <span className="w-px h-6 bg-white/10 mx-1 hidden sm:block" aria-hidden />

      <div className="flex items-center gap-1.5" role="group" aria-label="Animation quality">
        <span className="text-xs font-bold text-[#9CA3AF] mr-1">Quality</span>
        {QUALITIES.map((q) => (
          <button
            key={q.id} type="button" onClick={() => onQuality(q.id)} aria-pressed={quality === q.id}
            className={`rounded-lg px-3 py-2 text-sm font-bold ${quality === q.id ? "gradient-bg" : "bg-white/10 hover:bg-white/15"}`}
          >
            {q.label}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-2 ml-auto">
        <label className="text-xs font-bold text-[#9CA3AF]" htmlFor="battle-sfx-vol">Effects {sfxVol}%</label>
        <input id="battle-sfx-vol" aria-label="Effects volume" type="range" min={0} max={100} value={sfxVol}
          onChange={(e) => onSfxVol(Number(e.target.value))} className="w-24 accent-[#EC4899]" />
        <label className="text-xs font-bold text-[#9CA3AF]" htmlFor="battle-music-vol">Music {musicVol}%</label>
        <input id="battle-music-vol" aria-label="Music volume" type="range" min={0} max={100} value={musicVol}
          onChange={(e) => onMusicVol(Number(e.target.value))} className="w-24 accent-[#8B5CF6]" />
      </div>
    </div>
  );
}
