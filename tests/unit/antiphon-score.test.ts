import { describe, expect, it } from 'vitest';
import { midiToName, nameToMidi } from '../../src/sim/contracts';
import {
  ANTIPHON_BEATS,
  ANTIPHON_BPM,
  ANTIPHON_CUE_BEATS,
  ANTIPHON_DURATION_S,
  ANTIPHON_EVENTS,
  ANTIPHON_PHRASE_BEATS,
  ANTIPHON_STOP_CUES,
  ANTIPHON_VERIFY,
  activeNotesAtBeat,
  stopsAtBeat,
  type AntiphonPhrase,
} from '../../src/sim/AntiphonScore';

const PHRASE_EXPECTED: Record<
  AntiphonPhrase,
  readonly { note: string; startBeat: number; durationBeats: number }[]
> = {
  1: [
    { note: 'D3', startBeat: 0, durationBeats: 2 },
    { note: 'F3', startBeat: 2, durationBeats: 1 },
    { note: 'A3', startBeat: 3, durationBeats: 2 },
    { note: 'D4', startBeat: 5, durationBeats: 3 },
    { note: 'A3', startBeat: 8, durationBeats: 2 },
    { note: 'F3', startBeat: 10, durationBeats: 2 },
  ],
  2: [
    { note: 'C4', startBeat: 12, durationBeats: 2 },
    { note: 'A3', startBeat: 14, durationBeats: 1 },
    { note: 'F3', startBeat: 15, durationBeats: 2 },
    { note: 'D3', startBeat: 17, durationBeats: 3 },
    { note: 'E3', startBeat: 20, durationBeats: 2 },
    { note: 'G3', startBeat: 22, durationBeats: 2 },
  ],
  3: [
    { note: 'D3', startBeat: 24, durationBeats: 1 },
    { note: 'A3', startBeat: 25, durationBeats: 1 },
    { note: 'D4', startBeat: 26, durationBeats: 1 },
    { note: 'F4', startBeat: 27, durationBeats: 2 },
    { note: 'E4', startBeat: 29, durationBeats: 1 },
    { note: 'C4', startBeat: 30, durationBeats: 2 },
    { note: 'D4', startBeat: 32, durationBeats: 2 },
    { note: 'A3', startBeat: 34, durationBeats: 2 },
  ],
  4: [
    { note: 'D3', startBeat: 36, durationBeats: 4 },
    { note: 'A3', startBeat: 36, durationBeats: 4 },
    { note: 'D4', startBeat: 36, durationBeats: 4 },
    { note: 'F4', startBeat: 36, durationBeats: 4 },
    { note: 'A3', startBeat: 40, durationBeats: 4 },
    { note: 'D4', startBeat: 40, durationBeats: 4 },
    { note: 'F4', startBeat: 40, durationBeats: 4 },
    { note: 'D3', startBeat: 44, durationBeats: 4 },
    { note: 'A3', startBeat: 44, durationBeats: 4 },
    { note: 'D4', startBeat: 44, durationBeats: 4 },
    { note: 'F4', startBeat: 44, durationBeats: 4 },
  ],
};

describe('AntiphonScore constants', () => {
  it('is 48 beats at 60 BPM, four 12-beat phrases, 48 s total', () => {
    expect(ANTIPHON_BPM).toBe(60);
    expect(ANTIPHON_BEATS).toBe(48);
    expect(ANTIPHON_DURATION_S).toBe(48);
    expect(ANTIPHON_PHRASE_BEATS).toBe(12);
    expect((ANTIPHON_BEATS * 60) / ANTIPHON_BPM).toBe(ANTIPHON_DURATION_S);
    expect(ANTIPHON_PHRASE_BEATS * 4).toBe(ANTIPHON_BEATS);
  });

  it('has 31 events across the four phrases (6, 6, 8, 11)', () => {
    expect(ANTIPHON_EVENTS).toHaveLength(31);
    expect(ANTIPHON_EVENTS.filter((e) => e.phrase === 1)).toHaveLength(6);
    expect(ANTIPHON_EVENTS.filter((e) => e.phrase === 2)).toHaveLength(6);
    expect(ANTIPHON_EVENTS.filter((e) => e.phrase === 3)).toHaveLength(8);
    expect(ANTIPHON_EVENTS.filter((e) => e.phrase === 4)).toHaveLength(11);
  });
});

describe('AntiphonScore phrase timing', () => {
  it('every phrase spans exactly 12 beats and the score ends at beat 48', () => {
    for (const phrase of [1, 2, 3, 4] as const) {
      const events = ANTIPHON_EVENTS.filter((e) => e.phrase === phrase);
      const start = Math.min(...events.map((e) => e.startBeat));
      const end = Math.max(...events.map((e) => e.startBeat + e.durationBeats));
      expect(start).toBe((phrase - 1) * ANTIPHON_PHRASE_BEATS);
      expect(end).toBe(phrase * ANTIPHON_PHRASE_BEATS);
      expect(end - start).toBe(12);
      // no gap, no overlap within a phrase: every beat is covered
      const covered = new Set<number>();
      for (const e of events) {
        for (let b = e.startBeat; b < e.startBeat + e.durationBeats; b += 0.5) covered.add(b);
      }
      for (let b = start; b < end; b += 0.5) expect(covered.has(b)).toBe(true);
    }

    expect(Math.max(...ANTIPHON_EVENTS.map((e) => e.startBeat + e.durationBeats))).toBe(48);
  });

  it('each phrase matches the score exactly (notes, starts, durations)', () => {
    for (const phrase of [1, 2, 3, 4] as const) {
      const actual = ANTIPHON_EVENTS.filter((e) => e.phrase === phrase).map((e) => ({
        note: e.note,
        startBeat: e.startBeat,
        durationBeats: e.durationBeats,
      }));
      expect(actual).toEqual(PHRASE_EXPECTED[phrase]);
    }
  });

  it('resolves every MIDI number and name consistently and inside the manual range', () => {
    for (const event of ANTIPHON_EVENTS) {
      expect(event.midi).toBe(nameToMidi(event.note));
      expect(midiToName(event.midi)).toBe(event.note);
      expect(event.midi).toBeGreaterThanOrEqual(48);
      expect(event.midi).toBeLessThanOrEqual(71);
      expect(Number.isInteger(event.startBeat)).toBe(true);
      expect(Number.isInteger(event.durationBeats)).toBe(true);
      expect(event.durationBeats).toBeGreaterThan(0);
      expect([1, 2, 3, 4]).toContain(event.phrase);
    }
    // exact key pitches named in the brief
    expect(nameToMidi('D3')).toBe(50);
    expect(nameToMidi('F3')).toBe(53);
    expect(nameToMidi('A3')).toBe(57);
    expect(nameToMidi('C4')).toBe(60);
    expect(nameToMidi('D4')).toBe(62);
    expect(nameToMidi('E4')).toBe(64);
    expect(nameToMidi('F4')).toBe(65);
  });

  it('is ordered by start beat', () => {
    for (let i = 1; i < ANTIPHON_EVENTS.length; i++) {
      expect(ANTIPHON_EVENTS[i].startBeat).toBeGreaterThanOrEqual(ANTIPHON_EVENTS[i - 1].startBeat);
    }
  });
});

describe('AntiphonScore stop cues', () => {
  it('defines the four cumulative cues at beats 0, 12, 24 and 36', () => {
    expect(ANTIPHON_CUE_BEATS).toEqual([0, 12, 24, 36]);
    expect(Object.keys(ANTIPHON_STOP_CUES).map(Number).sort((a, b) => a - b)).toEqual([0, 12, 24, 36]);
    expect([...ANTIPHON_STOP_CUES[0]]).toEqual(['vox']);
    expect([...ANTIPHON_STOP_CUES[12]]).toEqual(['vox', 'unda']);
    expect([...ANTIPHON_STOP_CUES[24]]).toEqual(['vox', 'unda', 'vitrum']);
    expect([...ANTIPHON_STOP_CUES[36]]).toEqual(['vox', 'unda', 'vitrum', 'tonitrus']);
  });

  it('stopsAtBeat returns the cumulative cue list', () => {
    expect(stopsAtBeat(-0.001)).toEqual([]);
    expect(stopsAtBeat(-10)).toEqual([]);
    expect(stopsAtBeat(0)).toEqual(['vox']);
    expect(stopsAtBeat(11.999)).toEqual(['vox']);
    expect(stopsAtBeat(12)).toEqual(['vox', 'unda']);
    expect(stopsAtBeat(23.999)).toEqual(['vox', 'unda']);
    expect(stopsAtBeat(24)).toEqual(['vox', 'unda', 'vitrum']);
    expect(stopsAtBeat(35.999)).toEqual(['vox', 'unda', 'vitrum']);
    expect(stopsAtBeat(36)).toEqual(['vox', 'unda', 'vitrum', 'tonitrus']);
    expect(stopsAtBeat(47.999)).toEqual(['vox', 'unda', 'vitrum', 'tonitrus']);
    // at/after the final beat all stops stay on for the Great Swell finale
    expect(stopsAtBeat(48)).toEqual(['vox', 'unda', 'vitrum', 'tonitrus']);
    expect(stopsAtBeat(100)).toEqual(['vox', 'unda', 'vitrum', 'tonitrus']);
    expect(stopsAtBeat(Number.NaN)).toEqual([]);
  });

  it('returns fresh arrays that cannot corrupt the constants', () => {
    const stops = stopsAtBeat(36);
    stops.pop();
    stops.push('vox');
    expect(stopsAtBeat(36)).toEqual(['vox', 'unda', 'vitrum', 'tonitrus']);
    expect([...ANTIPHON_STOP_CUES[36]]).toEqual(['vox', 'unda', 'vitrum', 'tonitrus']);
  });
});

describe('activeNotesAtBeat', () => {
  const cases: readonly [number, number[]][] = [
    [-0.01, []],
    [0, [50]],
    [1.999, [50]],
    [2, [53]],
    [3, [57]],
    [4.9, [57]],
    [5, [62]],
    [7.999, [62]],
    [8, [57]],
    [10, [53]],
    [11.999, [53]],
    [12, [60]],
    [14, [57]],
    [15, [53]],
    [17, [50]],
    [20, [52]],
    [22, [55]],
    [23.999, [55]],
    [24, [50]],
    [25, [57]],
    [26, [62]],
    [27, [65]],
    [29, [64]],
    [30, [60]],
    [32, [62]],
    [34, [57]],
    [35.999, [57]],
    [36, [50, 57, 62, 65]],
    [40, [57, 62, 65]],
    [44, [50, 57, 62, 65]],
    [47.999, [50, 57, 62, 65]],
    [48, []],
    [100, []],
  ];

  it('returns the notes where startBeat <= beat < startBeat + durationBeats', () => {
    for (const [beat, expected] of cases) {
      expect(activeNotesAtBeat(beat)).toEqual(expected);
    }
  });

  it('returns sorted, deduplicated, fresh arrays', () => {
    const chord = activeNotesAtBeat(36);
    expect(chord).toEqual([50, 57, 62, 65]);
    chord.reverse();
    chord.push(99);
    expect(activeNotesAtBeat(36)).toEqual([50, 57, 62, 65]);
    expect(activeNotesAtBeat(Number.NaN)).toEqual([]);
  });

  it('agrees with the event list at every eighth-beat sample', () => {
    for (let beat = 0; beat < 48; beat += 0.125) {
      const notes = activeNotesAtBeat(beat);
      // sorted unique
      expect(notes).toEqual([...new Set(notes)].sort((a, b) => a - b));
      // every active note is covered by at least one event
      for (const midi of notes) {
        expect(
          ANTIPHON_EVENTS.some(
            (e) => e.midi === midi && e.startBeat <= beat && beat < e.startBeat + e.durationBeats,
          ),
        ).toBe(true);
      }
      // phrase 1-3 are monophonic, phrase 4 has 3 or 4 notes
      if (beat < 36) expect(notes).toHaveLength(1);
      else expect(notes.length).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('ANTIPHON_VERIFY', () => {
  it('summarises the score invariants', () => {
    expect(ANTIPHON_VERIFY.bpm).toBe(60);
    expect(ANTIPHON_VERIFY.beats).toBe(48);
    expect(ANTIPHON_VERIFY.durationSeconds).toBe(48);
    expect(ANTIPHON_VERIFY.phraseBeats).toBe(12);
    expect(ANTIPHON_VERIFY.phraseCount).toBe(4);
    expect(ANTIPHON_VERIFY.eventCount).toBe(31);
    expect(ANTIPHON_VERIFY.phraseEventCounts).toEqual({ 1: 6, 2: 6, 3: 8, 4: 11 });
    expect(ANTIPHON_VERIFY.phraseStartBeats).toEqual([0, 12, 24, 36]);
    expect(ANTIPHON_VERIFY.phraseEndBeats).toEqual([12, 24, 36, 48]);
    expect(ANTIPHON_VERIFY.finalEndBeat).toBe(48);
    expect(ANTIPHON_VERIFY.cueBeats).toEqual([0, 12, 24, 36]);
  });
});
