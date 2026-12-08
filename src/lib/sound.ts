// Sound effects — SPYDEX DRAFTX. Web Audio API, SYNTHESIZED ONLY.
// No audio files, no copyrighted audio, nothing in public/. Every cue is
// an oscillator (or filtered noise) built at runtime, so there is nothing
// to download or license.
//
// Autoplay rule: an AudioContext is created/resumed ONLY on a user gesture
// (first pointerdown/keydown — see unlockAudio). Sounds triggered before
// any gesture are silently skipped, never auto-played on page load.
// When sound is off (Settings → EFFECTS, or the room mute button), NO
// sound plays anywhere. Default: ON. Volumes are kept modest (master 0.2).
//
// The cue -> notes mapping is pure (cueNotes / cueForLotResult /
// shouldTick) so the logic tests can cover it without an AudioContext.

export type SoundCue =
  | "pop" // a new lot character pops in
  | "bid" // your bid landed
  | "outbid" // the opponent just outbid you
  | "win" // YOU GOT! — you won the lot
  | "lost" // the opponent won the lot (SOLD)
  | "tick" // countdown tick, last 5s only
  | "click" // main button press (START AUCTION, quick chips)
  | "clash" // battle VS intro
  | "battle-win"; // battle winner celebration

export const SOUND_CUES: SoundCue[] = ["pop", "bid", "outbid", "win", "lost", "tick", "click", "clash", "battle-win"];

export interface CueNote {
  /** Oscillator frequency in Hz. Ignored when noise is true. */
  freq: number;
  /** Seconds after the cue starts. */
  delay: number;
  /** Note length in seconds. */
  dur: number;
  type: OscillatorType;
  /** 0–1, per-note level (master gain caps the total at 0.2). */
  vol: number;
  /** When true, play filtered white noise instead of a tone. */
  noise?: boolean;
}

const T = (freq: number, delay: number, dur: number, type: OscillatorType = "sine", vol = 0.8): CueNote => ({ freq, delay, dur, type, vol });

/** Pure: the note sequence for a cue. Durations stay short (≤ ~1.1s). */
export function cueNotes(cue: SoundCue): CueNote[] {
  switch (cue) {
    case "pop": // bright two-note pop, character appears
      return [T(660, 0, 0.07, "triangle"), T(880, 0.07, 0.1, "triangle")];
    case "bid": // confident coin blip
      return [T(520, 0, 0.06, "square", 0.35), T(780, 0.06, 0.1, "sine")];
    case "outbid": // descending alert — you lost the lead
      return [T(440, 0, 0.1, "sawtooth", 0.3), T(330, 0.1, 0.14, "sawtooth", 0.3)];
    case "win": // YOU GOT! fanfare arpeggio, C–E–G–C
      return [T(523, 0, 0.12, "triangle"), T(659, 0.1, 0.12, "triangle"), T(784, 0.2, 0.12, "triangle"), T(1047, 0.3, 0.3, "triangle"), T(1319, 0.3, 0.3, "sine", 0.5)];
    case "lost": // low, short, muted — the lot went to the other side
      return [T(220, 0, 0.14, "sine", 0.6), T(165, 0.13, 0.2, "sine", 0.6)];
    case "tick": // single short tick, last 5s only
      return [T(1000, 0, 0.035, "square", 0.25)];
    case "click": // soft UI click
      return [T(800, 0, 0.04, "sine", 0.4)];
    case "clash": // impact: noise burst + low thud
      return [{ freq: 0, delay: 0, dur: 0.18, type: "sine", vol: 0.9, noise: true }, T(110, 0, 0.22, "sine", 0.9), T(55, 0.05, 0.25, "sine", 0.7)];
    case "battle-win": // longer victory fanfare
      return [T(523, 0, 0.14, "triangle"), T(659, 0.12, 0.14, "triangle"), T(784, 0.24, 0.14, "triangle"), T(1047, 0.36, 0.2, "triangle"), T(784, 0.55, 0.14, "triangle"), T(1047, 0.67, 0.35, "triangle"), T(1319, 0.67, 0.35, "sine", 0.5)];
  }
}

/** Pure: which lot-close cue (if any) the local player hears.
 * No bids / unsold => silence (null) — nothing to celebrate or mourn. */
export function cueForLotResult(winnerId: string | null, localPlayerId: string | null): "win" | "lost" | null {
  if (!winnerId || !localPlayerId) return null;
  return winnerId === localPlayerId ? "win" : "lost";
}

/** Pure: the countdown ticks only in the last 5 seconds (and never at 0). */
export function shouldTick(secondsLeft: number): boolean {
  return secondsLeft >= 1 && secondsLeft <= 5;
}

/** Current sound preference, read fresh every call (the mute button and
 * Settings toggle write the same key — src/lib/preferences.ts). */
export function readSoundEnabled(): boolean {
  try {
    if (typeof window === "undefined" || typeof localStorage === "undefined") return true;
    const v = localStorage.getItem("sdx-sound");
    return v === null ? true : v === "true";
  } catch {
    return true;
  }
}

// ---------- Playback (browser only) ----------

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let unlocked = false;
let listenersAttached = false;

function ensureCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    if (!ctx) {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.2; // modest overall level
      master.connect(ctx.destination);
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function playTone(c: AudioContext, n: CueNote) {
  const t0 = c.currentTime + n.delay;
  if (n.noise) {
    // Short filtered-noise burst (clash impact).
    const len = Math.max(1, Math.floor(c.sampleRate * n.dur));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource();
    src.buffer = buf;
    const filter = c.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 900;
    const g = c.createGain();
    g.gain.setValueAtTime(n.vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + n.dur);
    src.connect(filter).connect(g).connect(master!);
    src.start(t0);
    src.stop(t0 + n.dur);
    return;
  }
  const osc = c.createOscillator();
  osc.type = n.type;
  osc.frequency.setValueAtTime(n.freq, t0);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(n.vol, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + n.dur);
  osc.connect(g).connect(master!);
  osc.start(t0);
  osc.stop(t0 + n.dur + 0.05);
}

/** Play a cue. No-ops when sound is off, when no gesture has unlocked
 * audio yet, or when Web Audio is unavailable — never throws. */
export function playCue(cue: SoundCue): void {
  try {
    if (!readSoundEnabled() || !unlocked) return;
    const c = ensureCtx();
    if (!c || !master) return;
    for (const n of cueNotes(cue)) playTone(c, n);
  } catch {
    // Sound must never break the game.
  }
}

/** Attach the one-time gesture listeners that unlock audio. Call from a
 * client component's mount effect (room + battle pages). Safe to call
 * more than once; after the first gesture the context stays unlocked for
 * the session (including client-side navigation). */
export function unlockAudio(): void {
  if (typeof window === "undefined" || listenersAttached) return;
  listenersAttached = true;
  const unlock = () => {
    unlocked = true;
    ensureCtx();
  };
  window.addEventListener("pointerdown", unlock, { once: true });
  window.addEventListener("keydown", unlock, { once: true });
}

/** Test hook: pretend a gesture happened (logic tests run in Node, where
 * playCue is a no-op anyway — this only exists so the flag is explicit). */
export function __setUnlockedForTests(v: boolean): void {
  unlocked = v;
}
