// The Antiphon score for ANTIPHON: The Drowned Organ.
// Pure TypeScript. No DOM, WebGL, Web Audio, timers or randomness.
//
// 48 beats at 60 BPM = 48 s, four 12-beat phrases:
//   Phrase 1 (beat  0, Vox):                D3(2) F3(1) A3(2) D4(3) A3(2) F3(2)
//   Phrase 2 (beat 12, Vox+Unda):           C4(2) A3(1) F3(2) D3(3) E3(2) G3(2)
//   Phrase 3 (beat 24, +Vitrum):            D3(1) A3(1) D4(1) F4(2) E4(1) C4(2) D4(2) A3(2)
//   Phrase 4 (beat 36, all ranks):          [D3,A3,D4,F4] x4, [A3,D4,F4] x4, [D3,A3,D4,F4] x4

import { nameToMidi, STOP_NAMES, type StopName } from './contracts';

export const ANTIPHON_BPM = 60;
export const ANTIPHON_BEATS = 48;
export const ANTIPHON_DURATION_S = 48;
export const ANTIPHON_PHRASE_BEATS = 12;
export const ANTIPHON_PHRASE_COUNT = 4;

export type AntiphonPhrase = 1 | 2 | 3 | 4;

export interface AntiphonEvent {
  midi: number;
  note: string;
  startBeat: number;
  durationBeats: number;
  phrase: AntiphonPhrase;
}

interface NoteGroup {
  notes: readonly string[];
  durationBeats: number;
}

const PHRASE_GROUPS: readonly {
  phrase: AntiphonPhrase;
  startBeat: number;
  groups: readonly NoteGroup[];
}[] = [
  {
    phrase: 1,
    startBeat: 0,
    groups: [
      { notes: ['D3'], durationBeats: 2 },
      { notes: ['F3'], durationBeats: 1 },
      { notes: ['A3'], durationBeats: 2 },
      { notes: ['D4'], durationBeats: 3 },
      { notes: ['A3'], durationBeats: 2 },
      { notes: ['F3'], durationBeats: 2 },
    ],
  },
  {
    phrase: 2,
    startBeat: 12,
    groups: [
      { notes: ['C4'], durationBeats: 2 },
      { notes: ['A3'], durationBeats: 1 },
      { notes: ['F3'], durationBeats: 2 },
      { notes: ['D3'], durationBeats: 3 },
      { notes: ['E3'], durationBeats: 2 },
      { notes: ['G3'], durationBeats: 2 },
    ],
  },
  {
    phrase: 3,
    startBeat: 24,
    groups: [
      { notes: ['D3'], durationBeats: 1 },
      { notes: ['A3'], durationBeats: 1 },
      { notes: ['D4'], durationBeats: 1 },
      { notes: ['F4'], durationBeats: 2 },
      { notes: ['E4'], durationBeats: 1 },
      { notes: ['C4'], durationBeats: 2 },
      { notes: ['D4'], durationBeats: 2 },
      { notes: ['A3'], durationBeats: 2 },
    ],
  },
  {
    phrase: 4,
    startBeat: 36,
    groups: [
      { notes: ['D3', 'A3', 'D4', 'F4'], durationBeats: 4 },
      { notes: ['A3', 'D4', 'F4'], durationBeats: 4 },
      { notes: ['D3', 'A3', 'D4', 'F4'], durationBeats: 4 },
    ],
  },
];

function buildEvents(): AntiphonEvent[] {
  const events: AntiphonEvent[] = [];
  for (const spec of PHRASE_GROUPS) {
    let cursor = spec.startBeat;
    for (const group of spec.groups) {
      for (const note of group.notes) {
        events.push(
          Object.freeze({
            midi: nameToMidi(note),
            note,
            startBeat: cursor,
            durationBeats: group.durationBeats,
            phrase: spec.phrase,
          }),
        );
      }
      cursor += group.durationBeats;
    }
  }
  return events;
}

/** Every sounding note of the Antiphon, in score order (chord notes low to high). */
export const ANTIPHON_EVENTS: readonly AntiphonEvent[] = Object.freeze(buildEvents());

const ALL_STOPS: readonly StopName[] = STOP_NAMES;

/** Cumulative stops for each phrase downbeat: beat -> stops in STOP_NAMES order. */
export const ANTIPHON_STOP_CUES: Readonly<Record<number, readonly StopName[]>> = Object.freeze({
  0: Object.freeze(['vox'] as StopName[]),
  12: Object.freeze(['vox', 'unda'] as StopName[]),
  24: Object.freeze(['vox', 'unda', 'vitrum'] as StopName[]),
  36: Object.freeze(['vox', 'unda', 'vitrum', 'tonitrus'] as StopName[]),
});

/** Cue beats in ascending order. */
export const ANTIPHON_CUE_BEATS: readonly number[] = Object.freeze([0, 12, 24, 36]);

/**
 * Notes sounding at a beat: startBeat <= beat < startBeat + durationBeats.
 * Sorted ascending, deduplicated. Empty before beat 0 and at/after beat 48.
 */
export function activeNotesAtBeat(beat: number): number[] {
  if (!Number.isFinite(beat) || beat < 0 || beat >= ANTIPHON_BEATS) return [];
  const notes = new Set<number>();
  for (const event of ANTIPHON_EVENTS) {
    if (event.startBeat <= beat && beat < event.startBeat + event.durationBeats) {
      notes.add(event.midi);
    }
  }
  return [...notes].sort((a, b) => a - b);
}

/**
 * Cumulative stop list at a beat. Empty before beat 0.
 * From beat 0 the active phrase's cue applies; at/after beat 48 all four stops
 * are returned so the Great Swell finale holds every rank.
 */
export function stopsAtBeat(beat: number): StopName[] {
  if (!Number.isFinite(beat) || beat < 0) return [];
  if (beat >= ANTIPHON_BEATS) return [...ALL_STOPS];
  let stops: readonly StopName[] = ANTIPHON_STOP_CUES[0];
  for (const cueBeat of ANTIPHON_CUE_BEATS) {
    if (beat >= cueBeat) stops = ANTIPHON_STOP_CUES[cueBeat];
  }
  return [...stops];
}

export interface AntiphonVerification {
  bpm: number;
  beats: number;
  durationSeconds: number;
  phraseBeats: number;
  phraseCount: number;
  eventCount: number;
  phraseEventCounts: Readonly<Record<AntiphonPhrase, number>>;
  phraseStartBeats: readonly number[];
  phraseEndBeats: readonly number[];
  finalEndBeat: number;
  cueBeats: readonly number[];
}

/** Handy summary of the score invariants for tests and debugging. */
export const ANTIPHON_VERIFY: AntiphonVerification = Object.freeze({
  bpm: ANTIPHON_BPM,
  beats: ANTIPHON_BEATS,
  durationSeconds: ANTIPHON_DURATION_S,
  phraseBeats: ANTIPHON_PHRASE_BEATS,
  phraseCount: ANTIPHON_PHRASE_COUNT,
  eventCount: ANTIPHON_EVENTS.length,
  phraseEventCounts: Object.freeze({
    1: ANTIPHON_EVENTS.filter((e) => e.phrase === 1).length,
    2: ANTIPHON_EVENTS.filter((e) => e.phrase === 2).length,
    3: ANTIPHON_EVENTS.filter((e) => e.phrase === 3).length,
    4: ANTIPHON_EVENTS.filter((e) => e.phrase === 4).length,
  }),
  phraseStartBeats: Object.freeze([0, 12, 24, 36]),
  phraseEndBeats: Object.freeze([12, 24, 36, 48]),
  finalEndBeat: Math.max(...ANTIPHON_EVENTS.map((e) => e.startBeat + e.durationBeats)),
  cueBeats: ANTIPHON_CUE_BEATS,
});
