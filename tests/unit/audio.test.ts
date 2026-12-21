import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ATTACK_SECONDS,
  AudioEngine,
  computeVoices,
  DETUNE_SPREAD_CENTS,
  midiToFrequency,
  RANK_HARMONICS,
  RANK_MIX,
  RELEASE_SECONDS,
  REVERB_CHANNELS,
  REVERB_SECONDS,
  type AudioDebugState,
} from '../../src/audio/AudioEngine';
import { STOP_NAMES, type EngineFrame, type StopName } from '../../src/sim/contracts';

// ---------------------------------------------------------------------------
// Fake Web Audio implementation (Node has no AudioContext)
// ---------------------------------------------------------------------------

type ParamMethod =
  | 'setValueAtTime'
  | 'linearRampToValueAtTime'
  | 'exponentialRampToValueAtTime'
  | 'setTargetAtTime'
  | 'cancelScheduledValues'
  | 'cancelAndHoldAtTime';

interface ParamCall {
  method: ParamMethod;
  value: number;
  time: number;
  timeConstant?: number;
}

class FakeAudioParam {
  value: number;
  readonly calls: ParamCall[] = [];

  constructor(initial = 0) {
    this.value = initial;
  }

  private record(method: ParamMethod, value: number, time: number, timeConstant?: number): FakeAudioParam {
    this.calls.push({ method, value, time, timeConstant });
    return this;
  }

  setValueAtTime(value: number, time: number): FakeAudioParam {
    this.value = value;
    return this.record('setValueAtTime', value, time);
  }

  linearRampToValueAtTime(value: number, time: number): FakeAudioParam {
    this.value = value;
    return this.record('linearRampToValueAtTime', value, time);
  }

  exponentialRampToValueAtTime(value: number, time: number): FakeAudioParam {
    this.value = value;
    return this.record('exponentialRampToValueAtTime', value, time);
  }

  setTargetAtTime(value: number, time: number, timeConstant: number): FakeAudioParam {
    this.value = value;
    return this.record('setTargetAtTime', value, time, timeConstant);
  }

  cancelScheduledValues(time: number): FakeAudioParam {
    return this.record('cancelScheduledValues', this.value, time);
  }

  cancelAndHoldAtTime(time: number): FakeAudioParam {
    return this.record('cancelAndHoldAtTime', this.value, time);
  }
}

class FakeAudioNode {
  readonly outputs = new Set<FakeAudioNode>();

  connect<T extends FakeAudioNode>(destination: T): T {
    this.outputs.add(destination);
    return destination;
  }

  disconnect(): void {
    this.outputs.clear();
  }
}

class FakeGainNode extends FakeAudioNode {
  readonly gain = new FakeAudioParam(1);
}

class FakeBiquadFilterNode extends FakeAudioNode {
  type = 'lowpass';
  readonly frequency = new FakeAudioParam(350);
  readonly Q = new FakeAudioParam(1);
}

class FakeConvolverNode extends FakeAudioNode {
  buffer: FakeAudioBuffer | null = null;
  normalize = true;
}

class FakeDynamicsCompressorNode extends FakeAudioNode {
  readonly threshold = new FakeAudioParam(-24);
  readonly knee = new FakeAudioParam(30);
  readonly ratio = new FakeAudioParam(12);
  readonly attack = new FakeAudioParam(0.003);
  readonly release = new FakeAudioParam(0.25);
}

class FakePeriodicWave {
  constructor(
    readonly real: Float32Array,
    readonly imag: Float32Array,
    readonly options?: unknown,
  ) {}
}

class FakeAudioBuffer {
  readonly duration: number;
  private readonly channels: Float32Array[];

  constructor(
    readonly numberOfChannels: number,
    readonly length: number,
    readonly sampleRate: number,
  ) {
    this.duration = length / sampleRate;
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }

  getChannelData(channel: number): Float32Array {
    const data = this.channels[channel] ?? this.channels[0];
    if (!data) throw new Error('no channel data');
    return data;
  }
}

class FakeOscillatorNode extends FakeAudioNode {
  type = 'sine';
  readonly frequency = new FakeAudioParam(440);
  readonly detune = new FakeAudioParam(0);
  wave: FakePeriodicWave | null = null;
  startedAt: number | null = null;
  stoppedAt: number | null = null;
  onended: (() => void) | null = null;

  setPeriodicWave(wave: FakePeriodicWave): void {
    this.wave = wave;
    this.type = 'custom';
  }

  start(when = 0): void {
    this.startedAt = when;
  }

  stop(when = 0): void {
    this.stoppedAt = when;
  }
}

class FakeBufferSourceNode extends FakeAudioNode {
  buffer: FakeAudioBuffer | null = null;
  loop = false;
  startedAt: number | null = null;
  stoppedAt: number | null = null;
  onended: (() => void) | null = null;

  start(when = 0): void {
    this.startedAt = when;
  }

  stop(when = 0): void {
    this.stoppedAt = when;
  }
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = [];

  static reset(): void {
    FakeAudioContext.instances = [];
  }

  readonly sampleRate: number;
  state: AudioContextState = 'suspended';
  currentTime = 0;
  readonly destination = new FakeAudioNode();
  readonly options: unknown;
  resumeCalls = 0;
  closeCalls = 0;
  readonly oscillators: FakeOscillatorNode[] = [];
  readonly gains: FakeGainNode[] = [];
  readonly filters: FakeBiquadFilterNode[] = [];
  readonly convolvers: FakeConvolverNode[] = [];
  readonly compressors: FakeDynamicsCompressorNode[] = [];
  readonly periodicWaves: FakePeriodicWave[] = [];
  readonly buffers: FakeAudioBuffer[] = [];
  readonly bufferSources: FakeBufferSourceNode[] = [];

  constructor(options?: AudioContextOptions, sampleRate = 48000) {
    this.options = options;
    this.sampleRate = sampleRate;
    FakeAudioContext.instances.push(this);
  }

  resume(): Promise<void> {
    this.resumeCalls++;
    this.state = 'running';
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.closeCalls++;
    this.state = 'closed';
    return Promise.resolve();
  }

  createGain(): FakeGainNode {
    const node = new FakeGainNode();
    this.gains.push(node);
    return node;
  }

  createBiquadFilter(): FakeBiquadFilterNode {
    const node = new FakeBiquadFilterNode();
    this.filters.push(node);
    return node;
  }

  createConvolver(): FakeConvolverNode {
    const node = new FakeConvolverNode();
    this.convolvers.push(node);
    return node;
  }

  createDynamicsCompressor(): FakeDynamicsCompressorNode {
    const node = new FakeDynamicsCompressorNode();
    this.compressors.push(node);
    return node;
  }

  createOscillator(): FakeOscillatorNode {
    const node = new FakeOscillatorNode();
    this.oscillators.push(node);
    return node;
  }

  createPeriodicWave(real: Float32Array, imag: Float32Array, options?: unknown): FakePeriodicWave {
    const wave = new FakePeriodicWave(real, imag, options);
    this.periodicWaves.push(wave);
    return wave;
  }

  createBuffer(channels: number, length: number, sampleRate: number): FakeAudioBuffer {
    const buffer = new FakeAudioBuffer(channels, length, sampleRate);
    this.buffers.push(buffer);
    return buffer;
  }

  createBufferSource(): FakeBufferSourceNode {
    const node = new FakeBufferSourceNode();
    this.bufferSources.push(node);
    return node;
  }
}

// ---------------------------------------------------------------------------
// Global AudioContext install / restore
// ---------------------------------------------------------------------------

interface AudioGlobals {
  AudioContext?: unknown;
  webkitAudioContext?: unknown;
}

const audioGlobals = globalThis as unknown as AudioGlobals;
const originalAudioContext = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext');
const originalWebkitAudioContext = Object.getOwnPropertyDescriptor(globalThis, 'webkitAudioContext');

function restoreAudioGlobals(): void {
  if (originalAudioContext) Object.defineProperty(globalThis, 'AudioContext', originalAudioContext);
  else delete audioGlobals.AudioContext;
  if (originalWebkitAudioContext) Object.defineProperty(globalThis, 'webkitAudioContext', originalWebkitAudioContext);
  else delete audioGlobals.webkitAudioContext;
}

function installFakeAudioContext(): void {
  FakeAudioContext.reset();
  audioGlobals.AudioContext = FakeAudioContext;
  delete audioGlobals.webkitAudioContext;
}

async function createUnlockedEngine(): Promise<{ engine: AudioEngine; fake: FakeAudioContext }> {
  installFakeAudioContext();
  const engine = new AudioEngine();
  await engine.unlock();
  const fake = FakeAudioContext.instances[0];
  if (!fake) throw new Error('AudioEngine did not construct the fake AudioContext');
  return { engine, fake };
}

function voiceGainOf(osc: FakeOscillatorNode): FakeGainNode {
  const target = osc.outputs.values().next().value;
  if (!(target instanceof FakeGainNode)) throw new Error('oscillator is not routed through a gain node');
  return target;
}

function activeOscillators(fake: FakeAudioContext): FakeOscillatorNode[] {
  return fake.oscillators.filter((osc) => osc.stoppedAt === null);
}

function lastCall(param: FakeAudioParam, method: ParamMethod): ParamCall | undefined {
  for (let i = param.calls.length - 1; i >= 0; i--) {
    const call = param.calls[i];
    if (call && call.method === method) return call;
  }
  return undefined;
}

function makeFrame(overrides: Partial<EngineFrame> = {}): EngineFrame {
  return {
    t: 0,
    state: 'playing',
    wind: 72,
    tide: 0.45,
    sluice: 0,
    drowned: false,
    awash: false,
    soundingNotes: [],
    activeStops: [],
    ranks: 0,
    gain: 1,
    detuneCents: 0,
    lowPassHz: 20000,
    governorThrottled: false,
    antiphon: { active: false, beat: 0, awaitingSwell: false, completed: false, notes: [] },
    greatSwellRemaining: 0,
    swellsCompleted: 0,
    awaitingSwell: false,
    ...overrides,
  };
}

function spectralCentroid(harmonics: number[]): number {
  let weighted = 0;
  let total = 0;
  harmonics.forEach((amplitude, index) => {
    weighted += (index + 1) * amplitude;
    total += amplitude;
  });
  return total === 0 ? 0 : weighted / total;
}

// ---------------------------------------------------------------------------
// RANK_HARMONICS
// ---------------------------------------------------------------------------

describe('RANK_HARMONICS', () => {
  it('defines a recipe for all four ranks', () => {
    expect(Object.keys(RANK_HARMONICS).sort()).toEqual([...STOP_NAMES].sort());
    for (const rank of STOP_NAMES) {
      expect(Array.isArray(RANK_HARMONICS[rank])).toBe(true);
      expect(RANK_HARMONICS[rank].length).toBeGreaterThanOrEqual(2);
      expect(RANK_HARMONICS[rank].length).toBeLessThanOrEqual(64);
    }
  });

  it('contains only finite, non-negative, PeriodicWave-friendly amplitudes with a real fundamental', () => {
    for (const rank of STOP_NAMES) {
      const harmonics = RANK_HARMONICS[rank];
      expect(harmonics.length).toBeGreaterThan(0);
      expect(harmonics[0]).toBeGreaterThan(0);
      for (const amplitude of harmonics) {
        expect(Number.isFinite(amplitude)).toBe(true);
        expect(amplitude).toBeGreaterThanOrEqual(0);
        expect(amplitude).toBeLessThanOrEqual(1);
      }
    }
  });

  it('gives each rank a distinct array', () => {
    const serialized = STOP_NAMES.map((rank) => JSON.stringify(RANK_HARMONICS[rank]));
    expect(new Set(serialized).size).toBe(STOP_NAMES.length);
    expect(new Set(STOP_NAMES.map((rank) => RANK_HARMONICS[rank].length)).size).toBeGreaterThan(1);
  });

  it('matches the brief timbres: flute is darker than principal, glass is highest, reed is rich', () => {
    const vox = spectralCentroid(RANK_HARMONICS.vox);
    const unda = spectralCentroid(RANK_HARMONICS.unda);
    const vitrum = spectralCentroid(RANK_HARMONICS.vitrum);
    const tonitrus = spectralCentroid(RANK_HARMONICS.tonitrus);
    expect(vox).toBeLessThan(unda);
    expect(unda).toBeLessThan(vitrum);
    expect(vitrum).toBeGreaterThan(tonitrus);
    expect(tonitrus).toBeGreaterThan(vox);
    // Glass leans on its upper partials; the flute lives near the fundamental.
    expect(vox).toBeLessThan(2.5);
    expect(vitrum).toBeGreaterThan(7);
  });

  it('uses A4 = 440 Hz equal temperament', () => {
    expect(midiToFrequency(69)).toBe(440);
    expect(midiToFrequency(81)).toBeCloseTo(880, 9);
    expect(midiToFrequency(57)).toBeCloseTo(220, 9);
    expect(midiToFrequency(60)).toBeCloseTo(261.6255653005986, 9);
  });
});

// ---------------------------------------------------------------------------
// computeVoices
// ---------------------------------------------------------------------------

describe('computeVoices', () => {
  it('returns no voices for empty notes regardless of stops', () => {
    expect(computeVoices([], ['vox', 'unda', 'vitrum', 'tonitrus'])).toEqual([]);
    expect(computeVoices([], ['tonitrus'])).toEqual([]);
  });

  it('returns no voices when no stop is active', () => {
    expect(computeVoices([60, 64, 67], [])).toEqual([]);
  });

  it('plans one written-pitch voice for a single note on Vox', () => {
    expect(computeVoices([60], ['vox'])).toEqual([{ rank: 'vox', midi: 60 }]);
  });

  it('plans written-pitch Vox and Unda voices for a chord in deterministic order', () => {
    const planned = computeVoices([67, 60, 64], ['unda', 'vox']);
    expect(planned).toEqual([
      { rank: 'vox', midi: 60 },
      { rank: 'vox', midi: 64 },
      { rank: 'vox', midi: 67 },
      { rank: 'unda', midi: 60 },
      { rank: 'unda', midi: 64 },
      { rank: 'unda', midi: 67 },
    ]);
    expect(computeVoices([67, 60, 64], ['unda', 'vox'])).toEqual(planned);
  });

  it('handles each stop on its own', () => {
    expect(computeVoices([60], ['vox'])).toEqual([{ rank: 'vox', midi: 60 }]);
    expect(computeVoices([60], ['unda'])).toEqual([{ rank: 'unda', midi: 60 }]);
    expect(computeVoices([60], ['vitrum'])).toEqual([{ rank: 'vitrum', midi: 72 }]);
    expect(computeVoices([60], ['tonitrus'])).toEqual([{ rank: 'tonitrus', midi: 48 }]);
  });

  it('only plans voices for active stops', () => {
    const planned = computeVoices([60], ['vox', 'vitrum']);
    expect(planned.map((v) => v.rank)).toEqual(['vox', 'vitrum']);
    expect(planned.some((v) => v.rank === 'unda')).toBe(false);
    expect(planned.some((v) => v.rank === 'tonitrus')).toBe(false);
  });

  it('transposes Vitrum up 12 semitones (4 foot)', () => {
    expect(computeVoices([48, 60], ['vitrum'])).toEqual([
      { rank: 'vitrum', midi: 60 },
      { rank: 'vitrum', midi: 72 },
    ]);
  });

  it('makes Tonitrus a single 16 foot voice at the lowest note minus 12 semitones', () => {
    expect(computeVoices([67, 60, 64], ['tonitrus'])).toEqual([{ rank: 'tonitrus', midi: 48 }]);
    expect(computeVoices([55, 50, 60], ['tonitrus'])).toEqual([{ rank: 'tonitrus', midi: 38 }]);
    // Antiphon finale: D3 + A3 + D4 + F4 with pedal D2.
    expect(computeVoices([50, 57, 62, 65], ['tonitrus'])).toEqual([{ rank: 'tonitrus', midi: 38 }]);
    expect(computeVoices([38], ['tonitrus'])).toEqual([{ rank: 'tonitrus', midi: 26 }]);
  });

  it('plans the full four-rank registration with Tonitrus lowest-12 and Vitrum +12', () => {
    const planned = computeVoices([60, 64, 67], ['vox', 'unda', 'vitrum', 'tonitrus']);
    expect(planned).toEqual([
      { rank: 'vox', midi: 60 },
      { rank: 'vox', midi: 64 },
      { rank: 'vox', midi: 67 },
      { rank: 'unda', midi: 60 },
      { rank: 'unda', midi: 64 },
      { rank: 'unda', midi: 67 },
      { rank: 'vitrum', midi: 72 },
      { rank: 'vitrum', midi: 76 },
      { rank: 'vitrum', midi: 79 },
      { rank: 'tonitrus', midi: 48 },
    ]);
  });

  it('deduplicates repeated notes and repeated stops', () => {
    expect(computeVoices([60, 60, 64, 60], ['vox'])).toEqual([
      { rank: 'vox', midi: 60 },
      { rank: 'vox', midi: 64 },
    ]);
    expect(computeVoices([60], ['vox', 'vox', 'vox'])).toEqual([{ rank: 'vox', midi: 60 }]);
  });

  it('caps polyphony at 8 and drops the oldest sounding note', () => {
    const nineNotes = [48, 49, 50, 51, 52, 53, 54, 55, 56];
    const vox = computeVoices(nineNotes, ['vox']);
    expect(vox).toHaveLength(8);
    expect(vox.map((v) => v.midi)).toEqual([49, 50, 51, 52, 53, 54, 55, 56]);
    expect(vox.some((v) => v.midi === 48)).toBe(false);

    const withPedal = computeVoices(nineNotes, ['vox', 'tonitrus']);
    expect(withPedal.filter((v) => v.rank === 'tonitrus')).toEqual([{ rank: 'tonitrus', midi: 37 }]);
    expect(withPedal.filter((v) => v.rank === 'vox')).toHaveLength(8);
  });

  it('ignores unknown stops and non-finite note values', () => {
    const planned = computeVoices([60, Number.NaN, 64], ['bogus' as StopName, 'vox']);
    expect(planned).toEqual([
      { rank: 'vox', midi: 60 },
      { rank: 'vox', midi: 64 },
    ]);
  });
});

// ---------------------------------------------------------------------------
// AudioEngine in Node (no Web Audio)
// ---------------------------------------------------------------------------

describe('AudioEngine in Node without Web Audio', () => {
  afterEach(() => {
    restoreAudioGlobals();
  });

  it('imports and constructs without throwing and does not touch AudioContext', () => {
    let audioContextAccesses = 0;
    Object.defineProperty(globalThis, 'AudioContext', {
      configurable: true,
      get() {
        audioContextAccesses++;
        throw new Error('AudioContext must not be accessed when constructing AudioEngine');
      },
    });
    delete audioGlobals.webkitAudioContext;

    const engine = new AudioEngine();
    expect(audioContextAccesses).toBe(0);
    expect(engine.unlocked).toBe(false);
    expect(engine.muted).toBe(false);
    const debug: AudioDebugState = engine.getDebugState();
    expect(debug).toEqual({
      unlocked: false,
      contextState: null,
      muted: false,
      activeOscillators: 0,
      sampleRate: null,
    });
    expect(Object.keys(debug).sort()).toEqual([
      'activeOscillators',
      'contextState',
      'muted',
      'sampleRate',
      'unlocked',
    ]);
    engine.dispose();
  });

  it('can be imported dynamically in Node', async () => {
    const mod = await import('../../src/audio/AudioEngine');
    expect(typeof mod.AudioEngine).toBe('function');
    expect(typeof mod.computeVoices).toBe('function');
    expect(mod.RANK_HARMONICS).toBe(RANK_HARMONICS);
  });

  it('tracks mute and debug state before unlock without creating a context', () => {
    delete audioGlobals.AudioContext;
    delete audioGlobals.webkitAudioContext;

    const engine = new AudioEngine();
    expect(engine.getDebugState()).toEqual({
      unlocked: false,
      contextState: null,
      muted: false,
      activeOscillators: 0,
      sampleRate: null,
    });

    engine.setMuted(true);
    expect(engine.muted).toBe(true);
    expect(engine.getDebugState()).toEqual({
      unlocked: false,
      contextState: null,
      muted: true,
      activeOscillators: 0,
      sampleRate: null,
    });

    engine.setMuted(false);
    expect(engine.muted).toBe(false);
    expect(engine.getDebugState().muted).toBe(false);

    // update() before unlock is a safe no-op apart from remembering the frame.
    expect(() => engine.update(makeFrame({ soundingNotes: [60], activeStops: ['vox', 'unda'] }))).not.toThrow();
    expect(engine.unlocked).toBe(false);
    expect(engine.getDebugState().activeOscillators).toBe(0);
    expect(engine.getDebugState().contextState).toBeNull();
    expect(() => engine.dispose()).not.toThrow();
  });

  it('unlock() resolves without throwing and stays locked when AudioContext is absent', async () => {
    delete audioGlobals.AudioContext;
    delete audioGlobals.webkitAudioContext;

    const engine = new AudioEngine();
    await expect(engine.unlock()).resolves.toBeUndefined();
    expect(engine.unlocked).toBe(false);
    expect(engine.getDebugState()).toEqual({
      unlocked: false,
      contextState: null,
      muted: false,
      activeOscillators: 0,
      sampleRate: null,
    });
    // Idempotent: a second call is also safe.
    await expect(engine.unlock()).resolves.toBeUndefined();
    expect(engine.unlocked).toBe(false);
    engine.dispose();
  });

  it('unlock() resolves without throwing when the AudioContext constructor throws', async () => {
    class ThrowingAudioContext {
      constructor() {
        throw new Error('audio hardware unavailable');
      }
    }
    audioGlobals.AudioContext = ThrowingAudioContext;
    delete audioGlobals.webkitAudioContext;

    const engine = new AudioEngine();
    await expect(engine.unlock()).resolves.toBeUndefined();
    expect(engine.unlocked).toBe(false);
    expect(engine.getDebugState().contextState).toBeNull();
    engine.dispose();
  });
});

// ---------------------------------------------------------------------------
// AudioEngine with a fake AudioContext
// ---------------------------------------------------------------------------

describe('AudioEngine with a fake AudioContext', () => {
  beforeEach(() => {
    installFakeAudioContext();
  });

  afterEach(() => {
    restoreAudioGlobals();
  });

  it('unlock() lazily builds the master chain and the 2.8 s stereo convolver impulse', async () => {
    const engine = new AudioEngine();
    expect(FakeAudioContext.instances).toHaveLength(0);
    await engine.unlock();

    expect(FakeAudioContext.instances).toHaveLength(1);
    const fake = FakeAudioContext.instances[0]!;
    expect(engine.unlocked).toBe(true);
    expect(fake.resumeCalls).toBe(1);
    expect(engine.getDebugState()).toEqual({
      unlocked: true,
      contextState: 'running',
      muted: false,
      activeOscillators: 0,
      sampleRate: 48000,
    });

    const [masterGain, dryGain, wetGain] = fake.gains;
    const lowPass = fake.filters[0]!;
    const convolver = fake.convolvers[0]!;
    const compressor = fake.compressors[0]!;
    expect(masterGain).toBeDefined();
    expect(dryGain).toBeDefined();
    expect(wetGain).toBeDefined();

    // voices -> masterGain -> lowPass -> { dry, wet -> convolver } -> compressor -> destination
    expect(masterGain!.outputs.has(lowPass)).toBe(true);
    expect(lowPass.outputs.has(dryGain!)).toBe(true);
    expect(lowPass.outputs.has(wetGain!)).toBe(true);
    expect(dryGain!.outputs.has(compressor)).toBe(true);
    expect(wetGain!.outputs.has(convolver)).toBe(true);
    expect(convolver.outputs.has(compressor)).toBe(true);
    expect(compressor.outputs.has(fake.destination)).toBe(true);

    expect(lowPass.type).toBe('lowpass');
    expect(masterGain!.gain.value).toBe(1);

    // Generated 2.8 s stereo impulse response.
    const impulse = convolver.buffer;
    expect(impulse).not.toBeNull();
    expect(impulse!.sampleRate).toBe(48000);
    expect(impulse!.numberOfChannels).toBe(REVERB_CHANNELS);
    expect(impulse!.numberOfChannels).toBe(2);
    expect(impulse!.length).toBe(Math.round(48000 * REVERB_SECONDS));
    expect(impulse!.duration).toBeCloseTo(2.8, 5);

    const left = impulse!.getChannelData(0);
    const right = impulse!.getChannelData(1);
    let leftEnergy = 0;
    let rightEnergy = 0;
    let diff = 0;
    for (let i = 0; i < left.length; i++) {
      leftEnergy += left[i]! * left[i]!;
      rightEnergy += right[i]! * right[i]!;
      diff += Math.abs(left[i]! - right[i]!);
    }
    expect(leftEnergy).toBeGreaterThan(0);
    expect(rightEnergy).toBeGreaterThan(0);
    expect(diff).toBeGreaterThan(0); // stereo channels are decorrelated
    // Pre-delay: the first 5 ms are silent.
    let firstFiveMs = 0;
    for (let i = 0; i < 240; i++) firstFiveMs += Math.abs(left[i]!);
    expect(firstFiveMs).toBe(0);
    // The tail decays: early window is louder than the final window.
    const windowRms = (data: Float32Array, start: number, end: number): number => {
      let sum = 0;
      for (let i = start; i < end; i++) sum += data[i]! * data[i]!;
      return Math.sqrt(sum / Math.max(1, end - start));
    };
    expect(windowRms(left, 4800, 9600)).toBeGreaterThan(windowRms(left, left.length - 4800, left.length));

    // All four PeriodicWave recipes are built: DC 0, harmonics at index 1..n.
    expect(fake.periodicWaves).toHaveLength(4);
    STOP_NAMES.forEach((rank, index) => {
      const wave = fake.periodicWaves[index]!;
      expect(wave.real.every((v) => v === 0)).toBe(true);
      expect(wave.imag[0]).toBe(0);
      expect(wave.imag.length).toBe(RANK_HARMONICS[rank].length + 1);
      RANK_HARMONICS[rank].forEach((amplitude, harmonicIndex) => {
        expect(wave.imag[harmonicIndex + 1]).toBeCloseTo(amplitude, 6);
      });
    });

    // Idempotent: a second unlock reuses the same context.
    await engine.unlock();
    expect(FakeAudioContext.instances).toHaveLength(1);
    expect(fake.resumeCalls).toBe(1);
    engine.dispose();
  });

  it('unlock() falls back to webkitAudioContext', async () => {
    delete audioGlobals.AudioContext;
    audioGlobals.webkitAudioContext = FakeAudioContext;
    const engine = new AudioEngine();
    await engine.unlock();
    expect(engine.unlocked).toBe(true);
    expect(FakeAudioContext.instances).toHaveLength(1);
    engine.dispose();
  });

  it('update() does not create anything before unlock', () => {
    const engine = new AudioEngine();
    engine.update(makeFrame({ soundingNotes: [60], activeStops: ['vox', 'unda'] }));
    expect(FakeAudioContext.instances).toHaveLength(0);
    expect(engine.unlocked).toBe(false);
    expect(engine.getDebugState().activeOscillators).toBe(0);
  });

  it('update() creates one PeriodicWave voice per planned Vox/Unda voice with the right frequency, detune and gain', async () => {
    const { engine, fake } = await createUnlockedEngine();
    engine.update(
      makeFrame({
        soundingNotes: [60],
        activeStops: ['vox', 'unda'],
        gain: 0.8,
        detuneCents: -12,
      }),
    );

    expect(fake.oscillators).toHaveLength(2);
    expect(engine.getDebugState().activeOscillators).toBe(2);

    const [voxOsc, undaOsc] = fake.oscillators;
    expect(voxOsc!.startedAt).toBe(0);
    expect(undaOsc!.startedAt).toBe(0);
    expect(voxOsc!.wave).toBe(fake.periodicWaves[0]);
    expect(undaOsc!.wave).toBe(fake.periodicWaves[1]);
    expect(voxOsc!.wave).not.toBe(undaOsc!.wave);
    expect(voxOsc!.frequency.value).toBeCloseTo(midiToFrequency(60), 9);
    expect(undaOsc!.frequency.value).toBeCloseTo(midiToFrequency(60), 9);
    expect(voxOsc!.detune.value).toBe(-12);
    expect(undaOsc!.detune.value).toBe(-12);

    const voxGain = voiceGainOf(voxOsc!);
    const undaGain = voiceGainOf(undaOsc!);
    expect(voxGain.outputs.has(fake.gains[0]!)).toBe(true);
    expect(undaGain.outputs.has(fake.gains[0]!)).toBe(true);

    // 40 ms attack ramp to frame.gain * per-rank mix.
    const voxAttack = lastCall(voxGain.gain, 'linearRampToValueAtTime');
    expect(voxAttack).toMatchObject({
      value: 0.8 * RANK_MIX.vox,
      time: ATTACK_SECONDS,
    });
    expect(voxAttack!.value).toBeCloseTo(0.176, 9);
    const undaAttack = lastCall(undaGain.gain, 'linearRampToValueAtTime');
    expect(undaAttack!.value).toBeCloseTo(0.16, 9);
    expect(undaAttack!.time).toBe(ATTACK_SECONDS);

    // Re-sending the same frame does not spawn anything new.
    const gainCount = fake.gains.length;
    engine.update(
      makeFrame({
        soundingNotes: [60],
        activeStops: ['vox', 'unda'],
        gain: 0.8,
        detuneCents: -12,
      }),
    );
    expect(fake.oscillators).toHaveLength(2);
    expect(fake.gains).toHaveLength(gainCount);

    // Changing the frame gain retargets the existing voices smoothly.
    engine.update(
      makeFrame({
        soundingNotes: [60],
        activeStops: ['vox', 'unda'],
        gain: 0.5,
        detuneCents: -12,
      }),
    );
    expect(fake.oscillators).toHaveLength(2);
    const retarget = lastCall(voxGain.gain, 'setTargetAtTime');
    expect(retarget).toMatchObject({ value: 0.5 * RANK_MIX.vox, time: 0, timeConstant: 0.02 });

    // Changing detune retargets every oscillator.
    engine.update(
      makeFrame({
        soundingNotes: [60],
        activeStops: ['vox', 'unda'],
        gain: 0.5,
        detuneCents: -50,
      }),
    );
    expect(voxOsc!.detune.value).toBe(-50);
    expect(undaOsc!.detune.value).toBe(-50);
    expect(fake.oscillators).toHaveLength(2);
    engine.dispose();
  });

  it('update() tracks lowPassHz (700 while drowned, 20000 otherwise)', async () => {
    const { engine, fake } = await createUnlockedEngine();
    const lowPass = fake.filters[0]!;
    expect(lowPass.frequency.value).toBe(20000);

    engine.update(makeFrame({ soundingNotes: [], activeStops: ['vox'], drowned: true, lowPassHz: 700 }));
    expect(lowPass.frequency.value).toBe(700);
    expect(lastCall(lowPass.frequency, 'setTargetAtTime')).toMatchObject({ value: 700, time: 0 });

    engine.update(makeFrame({ soundingNotes: [], activeStops: ['vox'], drowned: false, lowPassHz: 20000 }));
    expect(lowPass.frequency.value).toBe(20000);

    // Same target -> no redundant automation.
    const callsBefore = lowPass.frequency.calls.length;
    engine.update(makeFrame({ soundingNotes: [], activeStops: ['vox'], drowned: false, lowPassHz: 20000 }));
    expect(lowPass.frequency.calls.length).toBe(callsBefore);
    engine.dispose();
  });

  it('plans all four ranks: Vox/Unda written, Vitrum +12 with two detuned oscillators, Tonitrus lowest-12', async () => {
    const { engine, fake } = await createUnlockedEngine();
    engine.update(
      makeFrame({
        soundingNotes: [60, 64, 67],
        activeStops: ['vox', 'unda', 'vitrum', 'tonitrus'],
        gain: 0.9,
        detuneCents: -25,
      }),
    );

    // 3 Vox + 3 Unda + 3 Vitrum * 2 oscillators + 1 Tonitrus = 13 oscillators.
    expect(fake.oscillators).toHaveLength(13);
    expect(engine.getDebugState().activeOscillators).toBe(13);

    const byWave = new Map<number, FakeOscillatorNode[]>();
    for (const osc of fake.oscillators) {
      const waveIndex = fake.periodicWaves.indexOf(osc.wave as FakePeriodicWave);
      expect(waveIndex).toBeGreaterThanOrEqual(0);
      const list = byWave.get(waveIndex) ?? [];
      list.push(osc);
      byWave.set(waveIndex, list);
    }
    expect(byWave.get(0)).toHaveLength(3); // vox
    expect(byWave.get(1)).toHaveLength(3); // unda
    expect(byWave.get(2)).toHaveLength(6); // vitrum (2 per note)
    expect(byWave.get(3)).toHaveLength(1); // tonitrus

    const vitrumOscs = byWave.get(2)!;
    const expectedVitrumFreqs = [72, 72, 76, 76, 79, 79].map((m) => midiToFrequency(m));
    vitrumOscs.forEach((osc, index) => {
      expect(osc.frequency.value).toBeCloseTo(expectedVitrumFreqs[index]!, 9);
      expect(osc.detune.value).toBe(index % 2 === 0 ? -25 - DETUNE_SPREAD_CENTS : -25 + DETUNE_SPREAD_CENTS);
      // Voice-level detune target follows the frame.
      expect(lastCall(osc.detune, 'setValueAtTime')).toBeUndefined();
      const gain = voiceGainOf(osc);
      expect(lastCall(gain.gain, 'linearRampToValueAtTime')!.value).toBeCloseTo(0.9 * RANK_MIX.vitrum, 9);
    });
    expect(vitrumOscs[0]!.detune.value).toBe(-29);
    expect(vitrumOscs[1]!.detune.value).toBe(-21);

    const tonitrusOsc = byWave.get(3)![0]!;
    expect(tonitrusOsc.frequency.value).toBeCloseTo(midiToFrequency(48), 9);
    expect(tonitrusOsc.detune.value).toBe(-25);
    expect(lastCall(voiceGainOf(tonitrusOsc).gain, 'linearRampToValueAtTime')!.value).toBeCloseTo(
      0.9 * RANK_MIX.tonitrus,
      9,
    );
    engine.dispose();
  });

  it('releases voices with a 250 ms ramp when notes disappear', async () => {
    const { engine, fake } = await createUnlockedEngine();
    engine.update(makeFrame({ soundingNotes: [60], activeStops: ['vox', 'unda'], gain: 1 }));
    expect(engine.getDebugState().activeOscillators).toBe(2);
    const [voxOsc, undaOsc] = fake.oscillators;
    const voxGain = voiceGainOf(voxOsc!);

    engine.update(makeFrame({ soundingNotes: [], activeStops: ['vox', 'unda'], gain: 1 }));

    expect(engine.getDebugState().activeOscillators).toBe(0);
    expect(voxOsc!.stoppedAt).toBe(RELEASE_SECONDS + 0.02);
    expect(undaOsc!.stoppedAt).toBe(RELEASE_SECONDS + 0.02);
    const releaseRamp = lastCall(voxGain.gain, 'linearRampToValueAtTime');
    expect(releaseRamp).toMatchObject({ value: 0, time: RELEASE_SECONDS });
    expect(releaseRamp!.time).toBe(0.25);

    // The old voices are stopped and disconnected once their release has elapsed.
    fake.currentTime = 1;
    engine.update(makeFrame({ soundingNotes: [], activeStops: ['vox', 'unda'], gain: 1 }));
    expect(voxGain.outputs.size).toBe(0);

    // No growth: an empty frame creates no oscillators.
    expect(fake.oscillators).toHaveLength(2);
    engine.dispose();
  });

  it('releases only the voices of stops that turn off', async () => {
    const { engine, fake } = await createUnlockedEngine();
    engine.update(makeFrame({ soundingNotes: [60], activeStops: ['vox', 'unda'], gain: 1 }));
    expect(fake.oscillators).toHaveLength(2);
    const [voxOsc, undaOsc] = fake.oscillators;

    engine.update(makeFrame({ soundingNotes: [60], activeStops: ['vox'], gain: 1 }));

    expect(engine.getDebugState().activeOscillators).toBe(1);
    expect(voxOsc!.stoppedAt).toBeNull();
    expect(undaOsc!.stoppedAt).toBe(RELEASE_SECONDS + 0.02);
    expect(fake.oscillators).toHaveLength(2);
    engine.dispose();
  });

  it('stops every voice on drowned frames, error frames and zero-gain frames', async () => {
    const { engine, fake } = await createUnlockedEngine();

    // Drowned frame with notes still attached: no new voices, everything released.
    engine.update(
      makeFrame({ soundingNotes: [60], activeStops: ['vox', 'unda'], drowned: true, state: 'drowned', lowPassHz: 700 }),
    );
    expect(fake.oscillators).toHaveLength(0);
    expect(engine.getDebugState().activeOscillators).toBe(0);
    expect(fake.filters[0]!.frequency.value).toBe(700);

    // Normal frame sounds.
    engine.update(makeFrame({ soundingNotes: [60], activeStops: ['vox', 'unda'], gain: 1 }));
    expect(engine.getDebugState().activeOscillators).toBe(2);

    // Drowned frame releases them.
    engine.update(
      makeFrame({ soundingNotes: [60], activeStops: ['vox', 'unda'], drowned: true, state: 'drowned', lowPassHz: 700 }),
    );
    expect(engine.getDebugState().activeOscillators).toBe(0);
    expect(activeOscillators(fake)).toHaveLength(0);

    // Error frame is silent.
    engine.update(makeFrame({ soundingNotes: [60], activeStops: ['vox'], state: 'error' }));
    expect(engine.getDebugState().activeOscillators).toBe(0);

    // Zero gain is silent.
    engine.update(makeFrame({ soundingNotes: [60], activeStops: ['vox'], gain: 0 }));
    expect(engine.getDebugState().activeOscillators).toBe(0);
    expect(fake.oscillators).toHaveLength(2);
    engine.dispose();
  });

  it('caps polyphony at 8 across frames, dropping the oldest sounding note', async () => {
    const { engine, fake } = await createUnlockedEngine();
    engine.update(
      makeFrame({
        soundingNotes: [48, 49, 50, 51, 52, 53, 54, 55, 56],
        activeStops: ['vox'],
        gain: 1,
      }),
    );
    expect(engine.getDebugState().activeOscillators).toBe(8);
    const active = activeOscillators(fake);
    expect(active).toHaveLength(8);
    // 48 (the oldest) is dropped; 49..56 sound.
    expect(active.some((osc) => Math.abs(osc.frequency.value - midiToFrequency(48)) < 1e-6)).toBe(false);
    expect(active[0]!.frequency.value).toBeCloseTo(midiToFrequency(49), 9);
    expect(active[7]!.frequency.value).toBeCloseTo(midiToFrequency(56), 9);

    // Age order is tracked across frames too: 60 arrives, then 8 more notes
    // push it out even though the latest frame lists it first.
    const second = await createUnlockedEngine();
    const engine2 = second.engine;
    const fake2 = second.fake;
    engine2.update(makeFrame({ soundingNotes: [60], activeStops: ['vox'] }));
    engine2.update(makeFrame({ soundingNotes: [60, 62], activeStops: ['vox'] }));
    engine2.update(makeFrame({ soundingNotes: [60, 62, 64], activeStops: ['vox'] }));
    engine2.update(makeFrame({ soundingNotes: [60, 62, 64, 65, 67, 69, 71, 72], activeStops: ['vox'] }));
    expect(engine2.getDebugState().activeOscillators).toBe(8);
    engine2.update(makeFrame({ soundingNotes: [60, 62, 64, 65, 67, 69, 71, 72, 74], activeStops: ['vox'] }));
    expect(engine2.getDebugState().activeOscillators).toBe(8);
    const active2 = activeOscillators(fake2);
    expect(active2.some((osc) => Math.abs(osc.frequency.value - midiToFrequency(60)) < 1e-6)).toBe(false);
    expect(active2.some((osc) => Math.abs(osc.frequency.value - midiToFrequency(62)) < 1e-6)).toBe(true);
    expect(active2.some((osc) => Math.abs(osc.frequency.value - midiToFrequency(74)) < 1e-6)).toBe(true);

    engine.dispose();
    engine2.dispose();
  });

  it('setMuted(true) ramps master gain to 0 and stops voices; unmuting restores held notes', async () => {
    const { engine, fake } = await createUnlockedEngine();
    const masterGain = fake.gains[0]!;
    const frame = makeFrame({ soundingNotes: [60], activeStops: ['vox', 'unda'], gain: 1 });

    engine.update(frame);
    expect(engine.getDebugState().activeOscillators).toBe(2);
    expect(fake.oscillators).toHaveLength(2);

    engine.setMuted(true);
    expect(engine.muted).toBe(true);
    expect(engine.getDebugState().muted).toBe(true);
    expect(engine.getDebugState().activeOscillators).toBe(0);
    expect(lastCall(masterGain.gain, 'linearRampToValueAtTime')).toMatchObject({ value: 0, time: 0.02 });
    expect(fake.oscillators[0]!.stoppedAt).toBe(RELEASE_SECONDS + 0.02);

    // While muted, frames never create voices.
    engine.update(frame);
    expect(engine.getDebugState().activeOscillators).toBe(0);
    expect(fake.oscillators).toHaveLength(2);

    engine.setMuted(false);
    expect(engine.muted).toBe(false);
    expect(lastCall(masterGain.gain, 'linearRampToValueAtTime')).toMatchObject({ value: 1, time: 0.02 });
    expect(engine.getDebugState().activeOscillators).toBe(2);
    expect(fake.oscillators).toHaveLength(4);
    engine.dispose();
  });

  it('starts muted when setMuted(true) happens before unlock', async () => {
    installFakeAudioContext();
    const engine = new AudioEngine();
    engine.setMuted(true);
    await engine.unlock();
    const fake = FakeAudioContext.instances[0]!;
    expect(fake.gains[0]!.gain.value).toBe(0);

    engine.update(makeFrame({ soundingNotes: [60], activeStops: ['vox'], gain: 1 }));
    expect(engine.getDebugState().activeOscillators).toBe(0);
    expect(fake.oscillators).toHaveLength(0);

    engine.setMuted(false);
    expect(engine.getDebugState().activeOscillators).toBe(1);
    engine.dispose();
  });

  it('applies a frame received before unlock only once update() runs after unlock', async () => {
    installFakeAudioContext();
    const engine = new AudioEngine();
    const frame = makeFrame({ soundingNotes: [60], activeStops: ['vox'], gain: 1 });
    engine.update(frame);
    expect(engine.getDebugState().activeOscillators).toBe(0);

    await engine.unlock();
    const fake = FakeAudioContext.instances[0]!;
    expect(engine.unlocked).toBe(true);
    expect(fake.oscillators).toHaveLength(0);

    engine.update(frame);
    expect(engine.getDebugState().activeOscillators).toBe(1);
    engine.dispose();
  });

  it('never throws on a closed context and reports it honestly', async () => {
    const { engine, fake } = await createUnlockedEngine();
    const frame = makeFrame({ soundingNotes: [60], activeStops: ['vox', 'unda'], gain: 1 });
    engine.update(frame);
    expect(engine.getDebugState().activeOscillators).toBe(2);

    fake.state = 'closed';
    expect(engine.unlocked).toBe(false);
    expect(engine.getDebugState().contextState).toBe('closed');

    expect(() => engine.update(frame)).not.toThrow();
    expect(engine.getDebugState().activeOscillators).toBe(0);
    expect(() => engine.setMuted(true)).not.toThrow();
    expect(() => engine.dispose()).not.toThrow();
    expect(engine.getDebugState()).toMatchObject({ unlocked: false, contextState: 'closed', muted: true });
    expect(() => engine.update(frame)).not.toThrow();
  });

  it('dispose() stops voices, closes the context, is idempotent and allows a fresh unlock', async () => {
    const { engine, fake } = await createUnlockedEngine();
    engine.update(makeFrame({ soundingNotes: [60, 64], activeStops: ['vox', 'vitrum'], gain: 1 }));
    // 2 Vox oscillators + 2 Vitrum notes x 2 detuned oscillators = 6.
    expect(engine.getDebugState().activeOscillators).toBe(6);

    engine.dispose();
    expect(fake.closeCalls).toBe(1);
    expect(fake.state).toBe('closed');
    expect(engine.unlocked).toBe(false);
    expect(engine.getDebugState()).toEqual({
      unlocked: false,
      contextState: 'closed',
      muted: false,
      activeOscillators: 0,
      sampleRate: null,
    });
    expect(fake.oscillators.every((osc) => osc.stoppedAt !== null)).toBe(true);

    expect(() => engine.dispose()).not.toThrow();
    expect(fake.closeCalls).toBe(1);
    expect(() => engine.update(makeFrame({ soundingNotes: [60], activeStops: ['vox'] }))).not.toThrow();

    // The engine can be unlocked again; a brand new context is constructed.
    await engine.unlock();
    expect(FakeAudioContext.instances).toHaveLength(2);
    expect(engine.unlocked).toBe(true);
    engine.update(makeFrame({ soundingNotes: [60], activeStops: ['vox'], gain: 1 }));
    expect(engine.getDebugState().activeOscillators).toBe(1);
    engine.dispose();
  });
});
