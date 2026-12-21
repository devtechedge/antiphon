import type { StopName } from '../sim/contracts';

// Computer-keyboard mapping for the 24-note manual (C3..B4).
// Lower octave: Z X C V B N M / S D G H J. Upper octave: Q W E R T Y U / 2 3 5 6 7.
export const KEY_CODE_TO_MIDI: Readonly<Record<string, number>> = Object.freeze({
  KeyZ: 48,
  KeyS: 49,
  KeyX: 50,
  KeyD: 51,
  KeyC: 52,
  KeyV: 53,
  KeyG: 54,
  KeyB: 55,
  KeyH: 56,
  KeyN: 57,
  KeyJ: 58,
  KeyM: 59,
  KeyQ: 60,
  Digit2: 61,
  KeyW: 62,
  Digit3: 63,
  KeyE: 64,
  KeyR: 65,
  Digit5: 66,
  KeyT: 67,
  Digit6: 68,
  KeyY: 69,
  Digit7: 70,
  KeyU: 71,
});

export const KEY_HINT_BY_MIDI: Readonly<Record<number, string>> = Object.freeze({
  48: 'Z',
  49: 'S',
  50: 'X',
  51: 'D',
  52: 'C',
  53: 'V',
  54: 'G',
  55: 'B',
  56: 'H',
  57: 'N',
  58: 'J',
  59: 'M',
  60: 'Q',
  61: '2',
  62: 'W',
  63: '3',
  64: 'E',
  65: 'R',
  66: '5',
  67: 'T',
  68: '6',
  69: 'Y',
  70: '7',
  71: 'U',
});

export const WHITE_MIDIS: readonly number[] = [48, 50, 52, 53, 55, 57, 59, 60, 62, 64, 65, 67, 69, 71];

// Each black key sits after the white key with this index.
export const BLACK_KEYS: readonly { midi: number; afterWhiteIndex: number }[] = [
  { midi: 49, afterWhiteIndex: 0 },
  { midi: 51, afterWhiteIndex: 1 },
  { midi: 54, afterWhiteIndex: 3 },
  { midi: 56, afterWhiteIndex: 4 },
  { midi: 58, afterWhiteIndex: 5 },
  { midi: 61, afterWhiteIndex: 7 },
  { midi: 63, afterWhiteIndex: 8 },
  { midi: 66, afterWhiteIndex: 10 },
  { midi: 68, afterWhiteIndex: 11 },
  { midi: 70, afterWhiteIndex: 12 },
];

export interface StopDefinition {
  id: StopName;
  name: string;
  footage: string;
  type: string;
  summary: string;
}

export const STOP_DEFINITIONS: readonly StopDefinition[] = [
  { id: 'vox', name: 'Vox Maris', footage: "8'", type: 'Stopped Flute', summary: 'Warm, hooded flute. The voice of the chapel breathing.' },
  { id: 'unda', name: 'Unda', footage: "8'", type: 'Principal', summary: 'Bright tin principal. The organ’s speaking spine.' },
  { id: 'vitrum', name: 'Vitrum', footage: "4'", type: 'Glass', summary: 'An octave above. Sea-glass shimmer that falls silent below 25 wind.' },
  { id: 'tonitrus', name: 'Tonitrus', footage: "16'", type: 'Pedal Reed', summary: 'Low pedal reed an octave below the lowest held note. Drops when the crypt is awash.' },
];
