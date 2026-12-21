// ANTIPHON: The Drowned Organ - Web Audio engine.
//
// Design contract:
// - Constructing `AudioEngine` is side-effect free: no AudioContext, no audio
//   node, no browser API is touched, so the module imports and instantiates
//   safely in Node.
// - `unlock()` is the only entry point that touches Web Audio and is meant to
//   be called from a user gesture. It lazily creates the AudioContext (with a
//   webkit fallback) and the master chain:
//
//     voices -> masterGain -> lowpass BiquadFilter
//            -> dryGain ---------------------- \
//            -> wetGain -> ConvolverNode ------> DynamicsCompressorNode -> destination
//
//   The convolver is fed a generated 2.8 s stereo impulse response, so no
//   external audio asset is needed.
// - `update(frame)` reconciles the live voices against the simulation frame
//   every animation frame, using `computeVoices` from `./voices`.
// - Nothing here throws when Web Audio is unavailable or a context is closed.

import type { EngineFrame, StopName } from '../sim/contracts';
import { STOP_NAMES } from '../sim/contracts';
import {
  A4_HZ,
  A4_MIDI,
  computeVoices,
  isStopName,
  MAX_POLYPHONY,
  midiToFrequency,
  RANK_HARMONICS,
  RANK_MIX,
  RANK_TRANSPOSE,
  type PlannedVoice,
} from './voices';

// Re-export the pure voice data/helpers so consumers can import everything
// audio-related from this one module.
export {
  A4_HZ,
  A4_MIDI,
  computeVoices,
  isStopName,
  MAX_POLYPHONY,
  midiToFrequency,
  RANK_HARMONICS,
  RANK_MIX,
  RANK_TRANSPOSE,
};
export type { PlannedVoice };

/** Linear attack applied to every new voice, in seconds. */
export const ATTACK_SECONDS = 0.04;
/** Linear release applied to every voice leaving the plan, in seconds. */
export const RELEASE_SECONDS = 0.25;
/** Length of the generated convolution reverb impulse response, in seconds. */
export const REVERB_SECONDS = 2.8;
/** The impulse response is stereo. */
export const REVERB_CHANNELS = 2;
/** Vitrum's two oscillators are spread by this many cents around the frame detune. */
export const DETUNE_SPREAD_CENTS = 4;
/** Time constant used when following frame gain / pitch / filter changes. */
export const PARAM_SMOOTHING_SECONDS = 0.02;
/** Fade used when muting / unmuting the master bus. */
export const MASTER_FADE_SECONDS = 0.02;

const DRY_LEVEL = 0.8;
const WET_LEVEL = 0.52;
const LOWPASS_SMOOTHING_SECONDS = 0.03;
const LOWPASS_Q = 0.7071;
const LOWPASS_MIN_HZ = 20;
const LOWPASS_MAX_HZ = 22050;
const DEFAULT_LOWPASS_HZ = 20000;
const DROWNED_LOWPASS_HZ = 700;
const GAIN_EPSILON = 0.0005;
const DETUNE_EPSILON = 0.01;
const LOWPASS_EPSILON_HZ = 0.5;
const RELEASE_TAIL_SECONDS = 0.02;
/** Hard ceiling on fading-out voices so rapid playing can never grow without bound. */
const MAX_RELEASING_VOICES = 48;

/** Relative amplitude of the breath "chiff" noise burst on each note onset. */
const CHIFF_LEVELS: Record<StopName, number> = {
  vox: 0.5,
  unda: 0.34,
  vitrum: 0.3,
  tonitrus: 0.24,
};
const CHIFF_SECONDS = 0.09;
const CHIFF_NOISE_SECONDS = 0.25;

/** Public shape of `AudioEngine.getDebugState()`. */
export interface AudioDebugState {
  unlocked: boolean;
  contextState: string | null;
  muted: boolean;
  activeOscillators: number;
  sampleRate: number | null;
}

type AudioContextConstructor = new (options?: AudioContextOptions) => AudioContext;

interface Voice {
  key: string;
  rank: StopName;
  midi: number;
  oscillators: OscillatorNode[];
  gain: GainNode;
  /** Last gain target scheduled for this voice. */
  gainTarget: number;
  /** Last detune (cents, without the Vitrum spread) scheduled for this voice. */
  detuneTarget: number;
}

interface ReleasingVoice {
  oscillators: OscillatorNode[];
  gain: GainNode;
  /** Context time after which the oscillators have been stopped. */
  stopTime: number;
}

function resolveAudioContextCtor(): AudioContextConstructor | null {
  try {
    const scope = globalThis as unknown as {
      AudioContext?: AudioContextConstructor;
      webkitAudioContext?: AudioContextConstructor;
    };
    let ctor: AudioContextConstructor | undefined = scope.AudioContext ?? scope.webkitAudioContext;
    if (!ctor && typeof window !== 'undefined') {
      const win = window as unknown as {
        AudioContext?: AudioContextConstructor;
        webkitAudioContext?: AudioContextConstructor;
      };
      ctor = win.AudioContext ?? win.webkitAudioContext;
    }
    return ctor ?? null;
  } catch {
    return null;
  }
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function safeNow(ctx: BaseAudioContext): number {
  try {
    return typeof ctx.currentTime === 'number' && Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
  } catch {
    return 0;
  }
}

function setParamAtTime(param: AudioParam, value: number, time: number): void {
  try {
    if (typeof param.setValueAtTime === 'function') param.setValueAtTime(value, time);
    else param.value = value;
  } catch {
    /* A closed/detached parameter must never break a frame. */
  }
}

function setTargetAtTime(param: AudioParam, value: number, time: number, timeConstant: number): void {
  try {
    if (typeof param.setTargetAtTime === 'function') param.setTargetAtTime(value, time, timeConstant);
    else param.value = value;
  } catch {
    /* ignore */
  }
}

function linearRampTo(param: AudioParam, value: number, endTime: number): void {
  try {
    if (typeof param.linearRampToValueAtTime === 'function') param.linearRampToValueAtTime(value, endTime);
    else param.value = value;
  } catch {
    /* ignore */
  }
}

function exponentialRampTo(param: AudioParam, value: number, endTime: number): void {
  try {
    if (typeof param.exponentialRampToValueAtTime === 'function') param.exponentialRampToValueAtTime(value, endTime);
    else param.value = value;
  } catch {
    /* ignore */
  }
}

/**
 * Pin an automated parameter to its current value at `now` so a new ramp can
 * start from where the parameter actually is. `fallbackValue` is used when
 * the platform lacks `cancelAndHoldAtTime`.
 */
function holdParamAt(param: AudioParam, now: number, fallbackValue: number): void {
  try {
    if (typeof param.cancelAndHoldAtTime === 'function') {
      param.cancelAndHoldAtTime(now);
      return;
    }
  } catch {
    /* fall through to the manual hold */
  }
  try {
    if (typeof param.cancelScheduledValues === 'function') param.cancelScheduledValues(now);
  } catch {
    /* ignore */
  }
  setParamAtTime(param, fallbackValue, now);
}

function safeDisconnect(node: { disconnect?: () => void } | null | undefined): void {
  if (!node) return;
  try {
    if (typeof node.disconnect === 'function') node.disconnect();
  } catch {
    /* ignore */
  }
}

function voiceKey(rank: StopName, midi: number): string {
  return `${rank}:${midi}`;
}

function createPeriodicWaveFromHarmonics(ctx: BaseAudioContext, harmonics: readonly number[]): PeriodicWave | null {
  if (typeof ctx.createPeriodicWave !== 'function') return null;
  // PeriodicWave index 0 is DC; harmonic 1 lives at index 1.
  const size = harmonics.length + 1;
  const real = new Float32Array(size);
  const imag = new Float32Array(size);
  for (let i = 0; i < harmonics.length; i++) {
    const amplitude = harmonics[i] ?? 0;
    imag[i + 1] = Number.isFinite(amplitude) ? amplitude : 0;
  }
  try {
    return ctx.createPeriodicWave(real, imag, { disableNormalization: false });
  } catch {
    try {
      return ctx.createPeriodicWave(real, imag);
    } catch {
      return null;
    }
  }
}

/**
 * Generate a deterministic 2.8 s stereo impulse response: a short pre-delay,
 * a diffuse exponentially decaying noise tail that darkens over time and a
 * handful of early reflections. No external audio asset is involved.
 */
function createReverbImpulse(ctx: BaseAudioContext, seconds: number, channels: number): AudioBuffer | null {
  if (typeof ctx.createBuffer !== 'function') return null;
  const sampleRate = typeof ctx.sampleRate === 'number' && ctx.sampleRate > 0 ? ctx.sampleRate : 48000;
  const length = Math.max(1, Math.round(sampleRate * seconds));
  const buffer = ctx.createBuffer(channels, length, sampleRate);

  // mulberry32: tiny, deterministic PRNG so every session hears the same chapel.
  let state = 0x9e3779b9;
  const rand = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const preDelay = Math.floor(sampleRate * 0.018);
  // Early reflections (seconds, amplitude) scattered in the first 90 ms.
  const early: Array<[number, number]> = [
    [0.011, 0.55],
    [0.023, 0.42],
    [0.037, 0.34],
    [0.052, 0.28],
    [0.071, 0.22],
    [0.089, 0.18],
  ];

  for (let channel = 0; channel < channels; channel++) {
    const data = buffer.getChannelData(channel);
    let smoothed = 0;
    for (let i = 0; i < length; i++) {
      if (i < preDelay) {
        data[i] = 0;
        continue;
      }
      const t = (i - preDelay) / sampleRate;
      // -60 dB by the end of the 2.8 s tail.
      const decay = Math.pow(10, (-3 * t) / seconds);
      let earlySum = 0;
      for (const [delay, amplitude] of early) {
        if (Math.abs(t - delay) < 0.0008) earlySum += amplitude;
      }
      const noise = rand() * 2 - 1;
      // One-pole low-pass: the tail loses its highs as it decays into the chapel.
      smoothed += 0.38 * (noise - smoothed);
      const tail = smoothed * decay * 0.72;
      data[i] = tail + earlySum * (rand() > 0.5 ? 1 : -1) * (1 - t / seconds);
    }
  }
  return buffer;
}

// ---------------------------------------------------------------------------
// AudioEngine
// ---------------------------------------------------------------------------

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private lowPass: BiquadFilterNode | null = null;
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private convolver: ConvolverNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private waves: Partial<Record<StopName, PeriodicWave>> = {};
  private noiseBuffer: AudioBuffer | null = null;

  /** Active, audible voices (their oscillators are counted as active). */
  private voices = new Map<string, Voice>();
  /** Voices fading out over RELEASE_SECONDS; bounded by MAX_RELEASING_VOICES. */
  private releasing: ReleasingVoice[] = [];
  /** Unique sounding notes, oldest -> newest, capped at MAX_POLYPHONY. */
  private noteOrder: number[] = [];

  private mutedFlag = false;
  private unlockedFlag = false;
  private unlockPromise: Promise<void> | null = null;
  private lastFrame: EngineFrame | null = null;
  private lowPassTarget = DEFAULT_LOWPASS_HZ;
  private masterTarget = 1;
  private lastContextState: string | null = null;

  constructor() {
    // Intentionally empty: no AudioContext and no AudioNode are created here.
    // All Web Audio state is created lazily in unlock().
  }

  /** True once unlock() has created and started an AudioContext. */
  get unlocked(): boolean {
    if (!this.unlockedFlag || !this.ctx) return false;
    try {
      return this.ctx.state !== 'closed';
    } catch {
      return false;
    }
  }

  /** Whether the master bus is muted. */
  get muted(): boolean {
    return this.mutedFlag;
  }

  /**
   * Create the AudioContext and master chain on first call, then resume it.
   * Safe to call repeatedly; call only from a user gesture. Resolves without
   * throwing when Web Audio is unavailable (unlocked stays false).
   */
  async unlock(): Promise<void> {
    if (this.unlockPromise) {
      await this.unlockPromise;
      return;
    }
    if (this.unlocked && this.ctx) {
      if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
        try {
          await this.ctx.resume();
        } catch {
          /* state remains authoritative */
        }
      }
      return;
    }
    this.unlockPromise = this.openContext();
    try {
      await this.unlockPromise;
    } finally {
      this.unlockPromise = null;
    }
  }

  /**
   * Reconcile the sounding voices with one simulation frame.
   * Never creates an AudioContext and never throws, even before unlock or on
   * a closed context.
   */
  update(frame: EngineFrame): void {
    if (!frame || typeof frame !== 'object') return;
    this.lastFrame = frame;

    const rawGain = Number.isFinite(frame.gain) ? frame.gain : 0;
    const frameGain = Math.max(0, rawGain);
    const drowned = frame.drowned === true || frame.state === 'drowned';
    const lowPassHz = Number.isFinite(frame.lowPassHz)
      ? clamp(frame.lowPassHz, LOWPASS_MIN_HZ, LOWPASS_MAX_HZ)
      : drowned
        ? DROWNED_LOWPASS_HZ
        : DEFAULT_LOWPASS_HZ;
    const detuneCents = Number.isFinite(frame.detuneCents) ? frame.detuneCents : 0;

    // Track note age even before audio is unlocked so the first sounding frame
    // already has the right oldest -> newest order.
    this.trackNoteOrder(frame.soundingNotes);

    const ctx = this.ctx;
    if (!ctx || !this.unlockedFlag) return;
    if (this.isContextClosed(ctx)) {
      this.dropVoiceReferences();
      return;
    }
    if (!this.masterGain) return;

    this.applyLowPass(ctx, lowPassHz);

    const stateSilent = frame.state === 'error' || frame.state === 'loading';
    const silent = this.mutedFlag || drowned || stateSilent || frameGain <= 0;
    const activeStops: StopName[] = Array.isArray(frame.activeStops) ? frame.activeStops.filter(isStopName) : [];
    const planned: PlannedVoice[] = silent ? [] : computeVoices(this.noteOrder, activeStops);

    this.reconcileVoices(ctx, planned, frameGain, detuneCents);
    this.pruneReleasing(ctx);
  }

  /** Mute or unmute the master bus. Muting also stops all sounding voices. */
  setMuted(muted: boolean): void {
    const next = Boolean(muted);
    if (this.mutedFlag === next) return;
    this.mutedFlag = next;

    const ctx = this.ctx;
    if (!ctx || !this.unlockedFlag || this.isContextClosed(ctx)) return;

    this.rampMasterGain(ctx);
    if (next) {
      this.releaseAllVoices(ctx);
    } else if (this.lastFrame) {
      // Reconcile immediately so held notes return without waiting for the
      // next animation frame.
      this.update(this.lastFrame);
    }
  }

  /** Snapshot of audio state for QA and the debug overlay. */
  getDebugState(): AudioDebugState {
    let activeOscillators = 0;
    if (this.ctx && !this.isContextClosed(this.ctx)) {
      for (const voice of this.voices.values()) activeOscillators += voice.oscillators.length;
    }
    let sampleRate: number | null = null;
    if (this.ctx) {
      try {
        if (typeof this.ctx.sampleRate === 'number' && Number.isFinite(this.ctx.sampleRate)) {
          sampleRate = this.ctx.sampleRate;
        }
      } catch {
        sampleRate = null;
      }
    }
    return {
      unlocked: this.unlocked,
      contextState: this.ctx ? this.readContextState(this.ctx) : this.lastContextState,
      muted: this.mutedFlag,
      activeOscillators,
      sampleRate,
    };
  }

  /** Stop all voices, tear down the graph and close the context if possible. */
  dispose(): void {
    this.stopAllVoicesImmediately();
    safeDisconnect(this.masterGain);
    safeDisconnect(this.lowPass);
    safeDisconnect(this.dryGain);
    safeDisconnect(this.wetGain);
    safeDisconnect(this.convolver);
    safeDisconnect(this.compressor);
    this.dryGain = null;
    this.wetGain = null;
    this.convolver = null;
    this.compressor = null;
    this.lowPass = null;
    this.masterGain = null;
    this.waves = {};
    this.noiseBuffer = null;
    this.unlockedFlag = false;

    const ctx = this.ctx;
    this.ctx = null;
    if (ctx) {
      this.lastContextState = 'closed';
      try {
        if (typeof ctx.close === 'function' && this.readContextState(ctx) !== 'closed') {
          const closing = ctx.close();
          if (closing && typeof (closing as Promise<void>).catch === 'function') {
            (closing as Promise<void>).catch(() => {
              /* closing an already-closed context is fine */
            });
          }
        }
      } catch {
        /* never throw from dispose */
      }
    }
  }

  // -------------------------------------------------------------------------
  // Context + graph
  // -------------------------------------------------------------------------

  private async openContext(): Promise<void> {
    const Ctor = resolveAudioContextCtor();
    if (!Ctor) {
      this.unlockedFlag = false;
      return;
    }

    let ctx: AudioContext | null = null;
    try {
      ctx = new Ctor({ latencyHint: 'interactive' });
    } catch {
      try {
        ctx = new Ctor();
      } catch {
        ctx = null;
      }
    }
    if (!ctx) {
      this.unlockedFlag = false;
      return;
    }

    if (!this.buildGraph(ctx)) {
      try {
        const closing = ctx.close();
        if (closing && typeof (closing as Promise<void>).catch === 'function') {
          (closing as Promise<void>).catch(() => {
            /* ignore */
          });
        }
      } catch {
        /* ignore */
      }
      this.unlockedFlag = false;
      return;
    }

    this.ctx = ctx;
    this.unlockedFlag = this.readContextState(ctx) !== 'closed';

    try {
      if (typeof ctx.resume === 'function') await ctx.resume();
    } catch {
      /* resume can reject without a gesture; the state stays authoritative */
    }

    // dispose() may have run while resume() was pending.
    if (this.ctx !== ctx) return;

    this.unlockedFlag = this.readContextState(ctx) !== 'closed';
    this.lastContextState = this.readContextState(ctx);
  }

  private buildGraph(ctx: AudioContext): boolean {
    try {
      const masterGain = ctx.createGain();
      masterGain.gain.value = this.mutedFlag ? 0 : 1;
      this.masterTarget = this.mutedFlag ? 0 : 1;

      const lowPass = ctx.createBiquadFilter();
      lowPass.type = 'lowpass';
      lowPass.frequency.value = this.lowPassTarget;
      lowPass.Q.value = LOWPASS_Q;

      const dryGain = ctx.createGain();
      dryGain.gain.value = DRY_LEVEL;

      const wetGain = ctx.createGain();
      wetGain.gain.value = WET_LEVEL;

      const convolver = ctx.createConvolver();
      try {
        convolver.normalize = true;
      } catch {
        /* optional */
      }
      const impulse = createReverbImpulse(ctx, REVERB_SECONDS, REVERB_CHANNELS);
      if (impulse) {
        convolver.buffer = impulse;
      } else {
        // Without a buffer the convolver would be silent; make the wet path
        // explicit instead of hiding a dead branch behind DRY/WET.
        wetGain.gain.value = 0;
      }

      const compressor = ctx.createDynamicsCompressor();
      try {
        compressor.threshold.value = -18;
        compressor.knee.value = 24;
        compressor.ratio.value = 4;
        compressor.attack.value = 0.005;
        compressor.release.value = 0.25;
      } catch {
        /* optional shaping */
      }

      // voices -> masterGain -> lowPass -> { dry, wet -> convolver } -> compressor -> destination
      masterGain.connect(lowPass);
      lowPass.connect(dryGain);
      lowPass.connect(wetGain);
      dryGain.connect(compressor);
      wetGain.connect(convolver);
      convolver.connect(compressor);
      compressor.connect(ctx.destination);

      const waves: Partial<Record<StopName, PeriodicWave>> = {};
      for (const rank of STOP_NAMES) {
        const wave = createPeriodicWaveFromHarmonics(ctx, RANK_HARMONICS[rank]);
        if (wave) waves[rank] = wave;
      }

      const noiseBuffer = this.createNoiseBuffer(ctx);

      this.masterGain = masterGain;
      this.lowPass = lowPass;
      this.dryGain = dryGain;
      this.wetGain = wetGain;
      this.convolver = convolver;
      this.compressor = compressor;
      this.waves = waves;
      this.noiseBuffer = noiseBuffer;
      return true;
    } catch {
      return false;
    }
  }

  private createNoiseBuffer(ctx: BaseAudioContext): AudioBuffer | null {
    if (typeof ctx.createBuffer !== 'function') return null;
    try {
      const sampleRate = typeof ctx.sampleRate === 'number' && ctx.sampleRate > 0 ? ctx.sampleRate : 44100;
      const length = Math.max(1, Math.floor(sampleRate * CHIFF_NOISE_SECONDS));
      const buffer = ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      let state = 0x5eed1234;
      for (let i = 0; i < length; i++) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        data[i] = (state / 0xffffffff) * 2 - 1;
      }
      return buffer;
    } catch {
      return null;
    }
  }

  // -------------------------------------------------------------------------
  // Frame reconciliation
  // -------------------------------------------------------------------------

  private trackNoteOrder(soundingNotes: readonly number[] | undefined | null): void {
    const incoming: number[] = [];
    if (Array.isArray(soundingNotes)) {
      for (const note of soundingNotes) {
        if (typeof note !== 'number' || !Number.isFinite(note)) continue;
        const midi = Math.round(note);
        if (!incoming.includes(midi)) incoming.push(midi);
      }
    }
    const incomingSet = new Set(incoming);
    // Keep notes that are still sounding in their original age order, then
    // append newly appearing notes (oldest -> newest).
    const ordered = this.noteOrder.filter((note) => incomingSet.has(note));
    for (const note of incoming) {
      if (!ordered.includes(note)) ordered.push(note);
    }
    this.noteOrder = ordered.length > MAX_POLYPHONY ? ordered.slice(ordered.length - MAX_POLYPHONY) : ordered;
  }

  private applyLowPass(ctx: AudioContext, hz: number): void {
    const filter = this.lowPass;
    if (!filter) return;
    if (Math.abs(hz - this.lowPassTarget) < LOWPASS_EPSILON_HZ) return;
    this.lowPassTarget = hz;
    setTargetAtTime(filter.frequency, hz, safeNow(ctx), LOWPASS_SMOOTHING_SECONDS);
  }

  private reconcileVoices(ctx: AudioContext, planned: PlannedVoice[], frameGain: number, detuneCents: number): void {
    const now = safeNow(ctx);
    const wanted = new Map<string, PlannedVoice>();
    for (const voice of planned) wanted.set(voiceKey(voice.rank, voice.midi), voice);

    // Release voices that are no longer part of the plan (note lifted, stop
    // turned off, rank dropped, drowned, muted or silent frame).
    for (const [key, voice] of this.voices) {
      if (!wanted.has(key)) {
        this.voices.delete(key);
        this.releaseVoice(voice, now);
      }
    }

    // Create or update every planned voice.
    for (const [key, plan] of wanted) {
      const targetGain = frameGain * RANK_MIX[plan.rank];
      const existing = this.voices.get(key);
      if (existing) {
        this.updateVoice(existing, targetGain, detuneCents, now);
      } else {
        const voice = this.createVoice(ctx, plan, targetGain, detuneCents, now);
        if (voice) this.voices.set(key, voice);
      }
    }
  }

  private createVoice(ctx: AudioContext, plan: PlannedVoice, targetGain: number, detuneCents: number, now: number): Voice | null {
    // Vitrum is a pair of oscillators detuned -4/+4 cents around the frame
    // detune for a glassy beat; the other ranks are single PeriodicWave voices.
    const offsets = plan.rank === 'vitrum' ? [-DETUNE_SPREAD_CENTS, DETUNE_SPREAD_CENTS] : [0];
    const wave = this.waves[plan.rank] ?? null;
    const frequency = midiToFrequency(plan.midi);
    const oscillators: OscillatorNode[] = [];
    let gainNode: GainNode | null = null;

    try {
      if (!this.masterGain) return null;
      gainNode = ctx.createGain();
      gainNode.gain.value = 0;

      for (const offset of offsets) {
        const osc = ctx.createOscillator();
        if (wave && typeof osc.setPeriodicWave === 'function') osc.setPeriodicWave(wave);
        else osc.type = 'sine';
        try {
          osc.frequency.value = frequency;
        } catch {
          /* ignore */
        }
        try {
          osc.detune.value = detuneCents + offset;
        } catch {
          /* ignore */
        }
        osc.connect(gainNode);
        oscillators.push(osc);
      }
      gainNode.connect(this.masterGain);

      // 40 ms linear attack from silence to the voice's target gain.
      setParamAtTime(gainNode.gain, 0, now);
      linearRampTo(gainNode.gain, targetGain, now + ATTACK_SECONDS);

      for (const osc of oscillators) {
        try {
          if (typeof osc.start === 'function') osc.start(now);
        } catch {
          /* ignore */
        }
      }

      this.triggerChiff(ctx, plan, targetGain, frequency, now);

      return {
        key: voiceKey(plan.rank, plan.midi),
        rank: plan.rank,
        midi: plan.midi,
        oscillators,
        gain: gainNode,
        gainTarget: targetGain,
        detuneTarget: detuneCents,
      };
    } catch {
      for (const osc of oscillators) {
        try {
          if (typeof osc.stop === 'function') osc.stop(now);
        } catch {
          /* ignore */
        }
        safeDisconnect(osc);
      }
      safeDisconnect(gainNode);
      return null;
    }
  }

  private updateVoice(voice: Voice, targetGain: number, detuneCents: number, now: number): void {
    if (Math.abs(voice.gainTarget - targetGain) > GAIN_EPSILON) {
      const previousTarget = voice.gainTarget;
      voice.gainTarget = targetGain;
      holdParamAt(voice.gain.gain, now, previousTarget);
      setTargetAtTime(voice.gain.gain, targetGain, now, PARAM_SMOOTHING_SECONDS);
    }
    if (Math.abs(voice.detuneTarget - detuneCents) > DETUNE_EPSILON) {
      voice.detuneTarget = detuneCents;
      const offsets = voice.rank === 'vitrum' ? [-DETUNE_SPREAD_CENTS, DETUNE_SPREAD_CENTS] : [0];
      voice.oscillators.forEach((osc, index) => {
        const offset = offsets[index] ?? 0;
        setTargetAtTime(osc.detune, detuneCents + offset, now, PARAM_SMOOTHING_SECONDS);
      });
    }
  }

  private releaseVoice(voice: Voice, now: number): void {
    holdParamAt(voice.gain.gain, now, voice.gainTarget);
    linearRampTo(voice.gain.gain, 0, now + RELEASE_SECONDS);
    const stopTime = now + RELEASE_SECONDS + RELEASE_TAIL_SECONDS;
    for (const osc of voice.oscillators) {
      try {
        if (typeof osc.stop === 'function') osc.stop(stopTime);
      } catch {
        /* ignore */
      }
    }
    this.releasing.push({ oscillators: voice.oscillators, gain: voice.gain, stopTime });
    while (this.releasing.length > MAX_RELEASING_VOICES) {
      const oldest = this.releasing.shift();
      if (!oldest) break;
      this.stopReleasingVoice(oldest);
    }
  }

  private releaseAllVoices(ctx: AudioContext): void {
    const now = safeNow(ctx);
    for (const voice of this.voices.values()) this.releaseVoice(voice, now);
    this.voices.clear();
  }

  private pruneReleasing(ctx: AudioContext): void {
    if (this.releasing.length === 0) return;
    const now = safeNow(ctx);
    const keep: ReleasingVoice[] = [];
    for (const voice of this.releasing) {
      if (now >= voice.stopTime) this.stopReleasingVoice(voice);
      else keep.push(voice);
    }
    this.releasing = keep;
  }

  private stopReleasingVoice(voice: ReleasingVoice): void {
    for (const osc of voice.oscillators) {
      try {
        if (typeof osc.stop === 'function') osc.stop(0);
      } catch {
        /* ignore */
      }
      safeDisconnect(osc);
    }
    safeDisconnect(voice.gain);
  }

  private stopAllVoicesImmediately(): void {
    const now = this.ctx ? safeNow(this.ctx) : 0;
    for (const voice of this.voices.values()) {
      for (const osc of voice.oscillators) {
        try {
          if (typeof osc.stop === 'function') osc.stop(now);
        } catch {
          /* ignore */
        }
        safeDisconnect(osc);
      }
      safeDisconnect(voice.gain);
    }
    this.voices.clear();
    for (const voice of this.releasing) {
      for (const osc of voice.oscillators) {
        try {
          if (typeof osc.stop === 'function') osc.stop(now);
        } catch {
          /* ignore */
        }
        safeDisconnect(osc);
      }
      safeDisconnect(voice.gain);
    }
    this.releasing = [];
  }

  private dropVoiceReferences(): void {
    for (const voice of this.voices.values()) {
      for (const osc of voice.oscillators) safeDisconnect(osc);
      safeDisconnect(voice.gain);
    }
    this.voices.clear();
    for (const voice of this.releasing) {
      for (const osc of voice.oscillators) safeDisconnect(osc);
      safeDisconnect(voice.gain);
    }
    this.releasing = [];
    this.unlockedFlag = false;
  }

  private rampMasterGain(ctx: AudioContext): void {
    const master = this.masterGain;
    if (!master) return;
    const now = safeNow(ctx);
    const target = this.mutedFlag ? 0 : 1;
    holdParamAt(master.gain, now, this.masterTarget);
    linearRampTo(master.gain, target, now + MASTER_FADE_SECONDS);
    this.masterTarget = target;
  }

  private triggerChiff(ctx: AudioContext, plan: PlannedVoice, targetGain: number, frequency: number, now: number): void {
    if (this.mutedFlag) return;
    const buffer = this.noiseBuffer;
    if (!buffer) return;
    if (typeof ctx.createBufferSource !== 'function' || typeof ctx.createBiquadFilter !== 'function') return;
    const peak = targetGain * (CHIFF_LEVELS[plan.rank] ?? 0);
    if (!(peak > 0.0001)) return;
    try {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      try {
        source.loop = false;
      } catch {
        /* ignore */
      }
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = clamp(frequency * 3, 500, 9000);
      filter.Q.value = 1.4;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      source.connect(filter);
      filter.connect(gain);
      if (!this.masterGain) return;
      gain.connect(this.masterGain);

      setParamAtTime(gain.gain, 0, now);
      linearRampTo(gain.gain, peak, now + 0.005);
      exponentialRampTo(gain.gain, 0.0001, now + CHIFF_SECONDS);

      try {
        if (typeof source.start === 'function') source.start(now);
        if (typeof source.stop === 'function') source.stop(now + CHIFF_SECONDS);
      } catch {
        /* ignore */
      }
      source.onended = () => {
        safeDisconnect(source);
        safeDisconnect(filter);
        safeDisconnect(gain);
      };
    } catch {
      /* The chiff is decorative: never let it break a voice. */
    }
  }

  private isContextClosed(ctx: AudioContext): boolean {
    try {
      return ctx.state === 'closed';
    } catch {
      return true;
    }
  }

  private readContextState(ctx: AudioContext): string | null {
    try {
      return ctx.state ?? null;
    } catch {
      return null;
    }
  }
}

export default AudioEngine;
