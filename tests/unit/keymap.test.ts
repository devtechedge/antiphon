import { describe, expect, it } from 'vitest';
import {
  BLACK_KEYS,
  KEY_CODE_TO_MIDI,
  KEY_HINT_BY_MIDI,
  STOP_DEFINITIONS,
  WHITE_MIDIS,
} from '../../src/content/keymap';
import { KEY_NODE_BY_MIDI, MIDI_HIGH, MIDI_LOW, midiToName, nameToMidi } from '../../src/sim/contracts';

describe('keymap', () => {
  it('maps exactly the 24-note manual C3..B4', () => {
    expect(Object.keys(KEY_CODE_TO_MIDI)).toHaveLength(24);
    const midis = Object.values(KEY_CODE_TO_MIDI).sort((a, b) => a - b);
    expect(midis[0]).toBe(MIDI_LOW);
    expect(midis[midis.length - 1]).toBe(MIDI_HIGH);
    expect(new Set(midis).size).toBe(24);
  });

  it('has no duplicate computer key codes and no duplicate MIDIs', () => {
    const codes = Object.keys(KEY_CODE_TO_MIDI);
    expect(new Set(codes).size).toBe(codes.length);
    const values = Object.values(KEY_CODE_TO_MIDI);
    expect(new Set(values).size).toBe(values.length);
  });

  it('uses B for G3 and leaves P free for the Sump pump', () => {
    expect(KEY_CODE_TO_MIDI.KeyB).toBe(55);
    expect(midiToName(55)).toBe('G3');
    expect(KEY_CODE_TO_MIDI.KeyP).toBeUndefined();
    expect(KEY_HINT_BY_MIDI[55]).toBe('B');
  });

  it('covers every manual note with a hint and a key node name', () => {
    for (let midi = MIDI_LOW; midi <= MIDI_HIGH; midi += 1) {
      expect(KEY_HINT_BY_MIDI[midi]).toBeTruthy();
      expect(KEY_NODE_BY_MIDI[midi]).toMatch(/^ORG_Key_[A-G]s?\d$/);
    }
  });

  it('maps white and black keys back to the complete manual', () => {
    const whites = [...WHITE_MIDIS];
    const blacks = BLACK_KEYS.map((key) => key.midi);
    const all = [...whites, ...blacks].sort((a, b) => a - b);
    expect(all).toEqual(Array.from({ length: 24 }, (_, index) => 48 + index));
    expect(whites).toHaveLength(14);
    expect(blacks).toHaveLength(10);
  });

  it('round-trips note names and carries all four stop definitions', () => {
    for (let midi = MIDI_LOW; midi <= MIDI_HIGH; midi += 1) {
      expect(nameToMidi(midiToName(midi))).toBe(midi);
    }
    expect(STOP_DEFINITIONS.map((stop) => stop.id)).toEqual(['vox', 'unda', 'vitrum', 'tonitrus']);
  });
});
