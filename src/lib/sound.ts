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
  | "clash" // battle VS intro (kept for compat — battle page now uses vs-impact)
  | "battle-win" // battle winner celebration
  | "whoosh" // teams slide in (battle intro entrance)
  | "vs-impact" // the massive VS slam — bigger than clash
  | "punch" // power-category attack impact
  | "slash" // speed-category sword slash
  | "charge" // energy-category charge-up
  | "explosion" // energy-category detonation (plays after charge)
  | "critical" // layered on special (delta >= 8) rounds
  | "damage" // damage-number impact thud
  | "round" // round-transition sting
  | "defeat" // your team lost the battle
  | "welcome" // room lobby opens — soft welcome chime
  | "join" // a player joined the room — bright join chime
  | "leave" // a player left / Leave Room — soft down-tone
  | "copied" // copy invite link / room code — click-pop + ping
  | "invite" // Invite Friends / Show QR opens — soft whoosh-pop
  | "start-draft" // START DRAFT — dramatic drum/whoosh build
  | "error" // gentle error tone
  | "hover"; // subtle hover tick (very quiet)

export const SOUND_CUES: SoundCue[] = ["pop", "bid", "outbid", "win", "lost", "tick", "click", "clash", "battle-win", "whoosh", "vs-impact", "punch", "slash", "charge", "explosion", "critical", "damage", "round", "defeat", "welcome", "join", "leave", "copied", "invite", "start-draft", "error", "hover"];

/** Long cues (victory/defeat fanfares) may run up to 2s; every other cue
 * stays ≤ 1.1s total — see the logic tests. */
export const LONG_CUES: SoundCue[] = ["battle-win", "defeat"];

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

/** Pure: the note sequence for a cue. Durations stay short (≤ ~1.1s,
 * except battle-win / defeat which may run ≤ 2s). */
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
    case "whoosh": // entrance sweep: airy noise + rising tone
      return [{ freq: 0, delay: 0, dur: 0.32, type: "sine", vol: 0.45, noise: true }, T(300, 0, 0.3, "sine", 0.25), T(520, 0.16, 0.18, "sine", 0.25)];
    case "vs-impact": // bigger than clash: crack + deep thud + sub drop
      return [{ freq: 0, delay: 0, dur: 0.22, type: "sine", vol: 1, noise: true }, T(1400, 0, 0.06, "square", 0.3), T(90, 0, 0.3, "sine", 1), T(50, 0.08, 0.35, "sine", 0.9)];
    case "punch": // power impact: noise snap + low thump
      return [{ freq: 0, delay: 0, dur: 0.1, type: "sine", vol: 0.8, noise: true }, T(150, 0, 0.16, "sine", 0.9), T(75, 0.02, 0.18, "sine", 0.7)];
    case "slash": // speed slice: high noise + falling bright tone
      return [{ freq: 0, delay: 0, dur: 0.12, type: "sine", vol: 0.6, noise: true }, T(1500, 0, 0.08, "sine", 0.3), T(950, 0.07, 0.1, "sine", 0.3)];
    case "charge": // energy building: rising tones
      return [T(220, 0, 0.16, "sawtooth", 0.25), T(330, 0.14, 0.16, "sawtooth", 0.25), T(440, 0.28, 0.16, "sawtooth", 0.3), T(660, 0.42, 0.2, "sine", 0.35)];
    case "explosion": // energy detonation: long noise wash + sub boom
      return [{ freq: 0, delay: 0, dur: 0.55, type: "sine", vol: 0.9, noise: true }, T(60, 0, 0.5, "sine", 0.9), T(120, 0.05, 0.3, "sine", 0.5)];
    case "critical": // special-round sting: bright ping over a thud
      return [T(1568, 0, 0.1, "sine", 0.5), T(1900, 0.09, 0.16, "sine", 0.45), T(130, 0, 0.2, "sine", 0.8)];
    case "damage": // damage-number thud
      return [T(180, 0, 0.12, "sine", 0.8), T(90, 0.04, 0.14, "sine", 0.6)];
    case "round": // round-transition sting: two-note horn
      return [T(392, 0, 0.12, "triangle", 0.6), T(523, 0.11, 0.18, "triangle", 0.6)];
    case "defeat": // sombre descent — your team lost (≤ 2s)
      return [T(330, 0, 0.3, "triangle", 0.6), T(262, 0.3, 0.3, "triangle", 0.6), T(196, 0.6, 0.45, "triangle", 0.6), T(131, 1.05, 0.6, "sine", 0.5)];
    case "welcome": // soft lobby welcome chime — gentle C–E–G rise
      return [T(523, 0, 0.16, "sine", 0.5), T(659, 0.12, 0.16, "sine", 0.5), T(784, 0.24, 0.28, "sine", 0.5)];
    case "join": // bright join chime — a player just arrived
      return [T(880, 0, 0.09, "triangle", 0.6), T(1175, 0.08, 0.16, "triangle", 0.6), T(1568, 0.16, 0.14, "sine", 0.4)];
    case "leave": // soft down-tone — a player left
      return [T(392, 0, 0.14, "sine", 0.5), T(311, 0.13, 0.22, "sine", 0.5)];
    case "copied": // click-pop + confirmation ping
      return [T(1200, 0, 0.04, "square", 0.3), T(1600, 0.05, 0.1, "sine", 0.45)];
    case "invite": // soft whoosh-pop — the invite modal opens
      return [{ freq: 0, delay: 0, dur: 0.18, type: "sine", vol: 0.35, noise: true }, T(660, 0.05, 0.12, "sine", 0.4), T(880, 0.14, 0.14, "sine", 0.4)];
    case "start-draft": // dramatic build: rising tones + noise swell + drum thud
      return [T(220, 0, 0.18, "sawtooth", 0.25), T(330, 0.16, 0.18, "sawtooth", 0.25), T(440, 0.32, 0.18, "sawtooth", 0.3), { freq: 0, delay: 0.45, dur: 0.3, type: "sine", vol: 0.5, noise: true }, T(110, 0.5, 0.3, "sine", 0.9), T(55, 0.55, 0.35, "sine", 0.7)];
    case "error": // gentle error tone — soft, never harsh
      return [T(220, 0, 0.14, "sine", 0.45), T(185, 0.13, 0.2, "sine", 0.45)];
    case "hover": // barely-there hover tick — very quiet on purpose
      return [T(1500, 0, 0.025, "sine", 0.15)];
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

/** Clamp a 0–100 volume to range; non-numbers fall back to `fallback`. */
export function clampVolume(v: unknown, fallback = 100): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}

/** Effects volume 0–100 (default 100) — scales the cue master gain. */
export function readSfxVolume(): number {
  try {
    if (typeof window === "undefined" || typeof localStorage === "undefined") return 100;
    const v = localStorage.getItem("sdx-sfx-vol");
    return v === null ? 100 : clampVolume(v);
  } catch {
    return 100;
  }
}

/** Music volume 0–100 (default 60) — scales the music gain node only. */
export function readMusicVolume(): number {
  try {
    if (typeof window === "undefined" || typeof localStorage === "undefined") return 60;
    const v = localStorage.getItem("sdx-music-vol");
    return v === null ? 60 : clampVolume(v, 60);
  } catch {
    return 60;
  }
}

/** Battle music on/off (default OFF — the pad only plays when asked). */
export function readMusicEnabled(): boolean {
  try {
    if (typeof window === "undefined" || typeof localStorage === "undefined") return false;
    return localStorage.getItem("sdx-music") === "true";
  } catch {
    return false;
  }
}

// ---------- Playback (browser only) ----------

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let unlocked = false;
let listenersAttached = false;
/** Per-cue last-play timestamp — a 60ms dedupe guard so rapid replays
 * can't stack the same loud cue on top of itself. */
const lastPlayedAt = new Map<SoundCue, number>();

function ensureCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    if (!ctx) {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.2 * (readSfxVolume() / 100); // modest overall level
      master.connect(ctx.destination);
      // Test hook for the E2E suite: muted mode must never create audio.
      (window as unknown as { __sdxAudioCreated?: boolean }).__sdxAudioCreated = true;
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** Re-read the volumes and apply them to the live gain nodes (called
 * whenever a volume slider moves, so the change is audible at once). */
export function applySoundVolumes(): void {
  try {
    if (master && ctx) master.gain.setTargetAtTime(0.2 * (readSfxVolume() / 100), ctx.currentTime, 0.02);
    if (musicGain && ctx) musicGain.gain.setTargetAtTime(0.12 * (readMusicVolume() / 100), ctx.currentTime, 0.05);
  } catch { /* sound must never break the game */ }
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
 * audio yet, or when Web Audio is unavailable — never throws. A per-cue
 * 60ms dedupe guard stops rapid replays stacking the same loud cue. */
export function playCue(cue: SoundCue): void {
  try {
    if (!readSoundEnabled() || !unlocked) return;
    const now = Date.now();
    const last = lastPlayedAt.get(cue) || 0;
    if (now - last < 60) return;
    lastPlayedAt.set(cue, now);
    const c = ensureCtx();
    if (!c || !master) return;
    // Test hook for the E2E suite: counts cues that actually played (past
    // the sound + unlock gates), so mute compliance is observable headless.
    (window as unknown as { __sdxCuesPlayed?: number }).__sdxCuesPlayed =
      (((window as unknown as { __sdxCuesPlayed?: number }).__sdxCuesPlayed) || 0) + 1;
    applySoundVolumes();
    for (const n of cueNotes(cue)) playTone(c, n);
  } catch {
    // Sound must never break the game.
  }
}

// ---------- Battle music (real, synthesized — no audio files) ----------
// A quiet ambient battle pad: detuned triangle oscillators through a
// slow-breathing lowpass filter, cycling a chord progression every ~8s.
// Own gain node, scaled by the Music volume. Plays ONLY on the battle
// page, ONLY after a user gesture, ONLY while music is on; mute
// (sdx-sound=false) silences it too. Never auto-plays on page load.

let musicGain: GainNode | null = null;
let musicOscs: OscillatorNode[] = [];
let musicTimer: ReturnType<typeof setInterval> | null = null;
let musicLfo: OscillatorNode | null = null;
let musicPlaying = false;

// Am – F – C – G, as Hz (A2/C3/E3 …). Quiet pad voicings.
const MUSIC_CHORDS: number[][] = [
  [110, 130.81, 164.81, 220],
  [87.31, 130.81, 174.61, 220],
  [130.81, 164.81, 196, 261.63],
  [98, 146.83, 196, 246.94],
];

function startMusicOscs(c: AudioContext, chord: number[]) {
  stopMusicOscs();
  const filter = c.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 620;
  filter.Q.value = 0.8;
  filter.connect(musicGain!);
  // Slow LFO breathing on the filter cutoff (0.08 Hz, ±260 Hz).
  musicLfo = c.createOscillator();
  musicLfo.type = "sine";
  musicLfo.frequency.value = 0.08;
  const lfoGain = c.createGain();
  lfoGain.gain.value = 260;
  musicLfo.connect(lfoGain).connect(filter.frequency);
  musicLfo.start();
  for (const f of chord) {
    // Two detuned triangles per chord tone — the pad's warmth.
    for (const det of [-5, 5]) {
      const o = c.createOscillator();
      o.type = "triangle";
      o.frequency.value = f;
      o.detune.value = det;
      const g = c.createGain();
      g.gain.value = 0.16;
      o.connect(g).connect(filter);
      o.start();
      musicOscs.push(o);
    }
  }
}

function stopMusicOscs() {
  for (const o of musicOscs) { try { o.stop(); } catch { /* already stopped */ } }
  musicOscs = [];
  if (musicLfo) { try { musicLfo.stop(); } catch { /* already stopped */ } musicLfo = null; }
}

export function isBattleMusicPlaying(): boolean {
  return musicPlaying;
}

/** Start the battle pad. No-op unless music is on, sound is on, and a
 * user gesture has unlocked audio. Safe to call repeatedly. */
export function startBattleMusic(): void {
  try {
    if (musicPlaying || !readMusicEnabled() || !readSoundEnabled() || !unlocked) return;
    const c = ensureCtx();
    if (!c) return;
    if (!musicGain) {
      musicGain = c.createGain();
      musicGain.gain.value = 0.12 * (readMusicVolume() / 100);
      musicGain.connect(c.destination);
    }
    applySoundVolumes();
    let chordIdx = 0;
    startMusicOscs(c, MUSIC_CHORDS[0]);
    musicTimer = setInterval(() => {
      if (!musicPlaying) return;
      chordIdx = (chordIdx + 1) % MUSIC_CHORDS.length;
      const cc = ensureCtx();
      if (cc) startMusicOscs(cc, MUSIC_CHORDS[chordIdx]);
    }, 8000);
    musicPlaying = true;
  } catch { /* sound must never break the game */ }
}

/** Stop the battle pad and release its oscillators. Safe to call anytime. */
export function stopBattleMusic(): void {
  try {
    if (musicTimer) { clearInterval(musicTimer); musicTimer = null; }
    stopMusicOscs();
    musicPlaying = false;
  } catch { /* sound must never break the game */ }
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
