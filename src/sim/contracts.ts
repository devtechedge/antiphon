// Shared simulation contracts for ANTIPHON: The Drowned Organ.
// Pure TypeScript. No DOM, WebGL or Web Audio imports are allowed here.

export type StopName = 'vox' | 'unda' | 'vitrum' | 'tonitrus';

export const STOP_NAMES: readonly StopName[] = ['vox', 'unda', 'vitrum', 'tonitrus'] as const;

export interface StopSet {
  vox: boolean;
  unda: boolean;
  vitrum: boolean;
  tonitrus: boolean;
}

export const DEFAULT_USER_STOPS: StopSet = {
  vox: true,
  unda: true,
  vitrum: false,
  tonitrus: false,
};

export type OrganStateName =
  | 'loading'
  | 'idle'
  | 'listening'
  | 'playing'
  | 'antiphon'
  | 'drowned'
  | 'greatSwell'
  | 'error';

export const STATE_PRIORITY: readonly OrganStateName[] = [
  'error',
  'loading',
  'drowned',
  'greatSwell',
  'antiphon',
  'playing',
  'listening',
  'idle',
] as const;

export const MIDI_LOW = 48; // C3
export const MIDI_HIGH = 71; // B4
export const MANUAL_NOTE_COUNT = 24;

export const NOTE_NAMES: readonly string[] = [
  'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B',
];

export function midiToName(midi: number): string {
  const octave = Math.floor(midi / 12) - 1;
  return `${NOTE_NAMES[((midi % 12) + 12) % 12]}${octave}`;
}

export function nameToMidi(name: string): number {
  const match = /^([A-G])(#?)(-?\d+)$/.exec(name);
  if (!match) throw new Error(`Invalid note name: ${name}`);
  const index = NOTE_NAMES.indexOf(`${match[1]}${match[2]}`);
  if (index < 0) throw new Error(`Invalid note name: ${name}`);
  return (Number(match[3]) + 1) * 12 + index;
}

// Blender/glTF node names for the 24 manual keys. Sharps use "s" so the names
// survive every exporter and URL tool without escaping.
export const KEY_NODE_BY_MIDI: Readonly<Record<number, string>> = Object.freeze({
  48: 'ORG_Key_C3',
  49: 'ORG_Key_Cs3',
  50: 'ORG_Key_D3',
  51: 'ORG_Key_Ds3',
  52: 'ORG_Key_E3',
  53: 'ORG_Key_F3',
  54: 'ORG_Key_Fs3',
  55: 'ORG_Key_G3',
  56: 'ORG_Key_Gs3',
  57: 'ORG_Key_A3',
  58: 'ORG_Key_As3',
  59: 'ORG_Key_B3',
  60: 'ORG_Key_C4',
  61: 'ORG_Key_Cs4',
  62: 'ORG_Key_D4',
  63: 'ORG_Key_Ds4',
  64: 'ORG_Key_E4',
  65: 'ORG_Key_F4',
  66: 'ORG_Key_Fs4',
  67: 'ORG_Key_G4',
  68: 'ORG_Key_Gs4',
  69: 'ORG_Key_A4',
  70: 'ORG_Key_As4',
  71: 'ORG_Key_B4',
});

export interface EngineInput {
  /** MIDI notes currently held by the visitor (manual C3..B4). */
  heldNotes: ReadonlySet<number>;
  /** Visitor stop knob positions. Ignored for audible mix while Antiphon runs. */
  userStops: StopSet;
  /** Hold the bellows lever. */
  bellows: boolean;
  /** Desired sluice opening, 0..1. Forced to 0 while DROWNED. */
  sluice: number;
  /** Hold the sump pump. */
  pumping: boolean;
}

export interface AntiphonFrame {
  active: boolean;
  beat: number;
  awaitingSwell: boolean;
  completed: boolean;
  /** Manual notes currently sounding from the score. */
  notes: number[];
}

export interface EngineFrame {
  /** Seconds simulated since the engine was created. */
  t: number;
  state: OrganStateName;
  wind: number;
  tide: number;
  /** Effective sluice opening after the DROWNED auto-close. */
  sluice: number;
  drowned: boolean;
  awash: boolean;
  /** Union of held manual notes and Antiphon notes, MIDI. */
  soundingNotes: number[];
  /** Audible stops after score cues and rank dropouts. */
  activeStops: StopName[];
  /** Number of audible ranks (used by the wind demand formula). */
  ranks: number;
  /** Wind-pressure gain multiplier, 1 above W=25. */
  gain: number;
  /** Pitch offset in cents, 0 above W=25, down to -50 below. */
  detuneCents: number;
  /** 20000 normally, 700 while DROWNED. */
  lowPassHz: number;
  governorThrottled: boolean;
  antiphon: AntiphonFrame;
  greatSwellRemaining: number;
  swellsCompleted: number;
  awaitingSwell: boolean;
}

export const INITIAL_STATE: Readonly<{
  wind: number;
  tide: number;
  sluice: number;
  pumping: boolean;
  bellows: boolean;
}> = Object.freeze({
  wind: 72,
  tide: 0.45,
  sluice: 0,
  pumping: false,
  bellows: false,
});
