// Pure voice-planning and rank-voicing data for ANTIPHON: The Drowned Organ.
//
// Nothing here touches the DOM, Web Audio or Three.js, so the whole plan can
// be imported and unit-tested in Node. `AudioEngine` consumes exactly what
// `computeVoices` returns, so tests and the live engine share one source of
// truth for which voices should sound.

import { STOP_NAMES, type StopName } from '../sim/contracts';

/**
 * Harmonic recipe for each rank: the amplitude of harmonic 1, 2, 3, ...
 * (index 0 is the fundamental; there is no DC term). Values are finite and
 * non-negative so each recipe can be fed straight into `PeriodicWave`.
 *
 * The recipes are deliberately very different so the four stops are audible
 * as four instruments rather than four volumes:
 * - Vox Maris 8' Flute: stoppered, warm, fundamental-heavy with a soft,
 *   quickly decaying overtone series.
 * - Unda 8' Principal: bright open tin, strong octave and quint, long
 *   harmonic tail.
 * - Vitrum 4' Glass: thin fundamental with ringing, dominant upper partials.
 * - Tonitrus 16' Pedal Reed: buzzy low reed, full odd + even series with a
 *   broad formant around the 4th-6th harmonics.
 */
export const RANK_HARMONICS: Record<StopName, number[]> = {
  vox: [1.0, 0.28, 0.16, 0.07, 0.04, 0.022, 0.012, 0.006],
  unda: [1.0, 0.64, 0.44, 0.32, 0.24, 0.18, 0.135, 0.1, 0.072, 0.05, 0.034, 0.022],
  vitrum: [0.38, 0.05, 0.12, 0.32, 0.06, 0.24, 0.08, 0.46, 0.05, 0.22, 0.1, 0.52, 0.07, 0.3, 0.12, 0.38],
  tonitrus: [1.0, 0.8, 0.68, 0.54, 0.6, 0.38, 0.42, 0.28, 0.32, 0.22, 0.24, 0.16, 0.17, 0.11, 0.11, 0.07],
};

/**
 * Per-rank gain trim applied on top of `frame.gain`.
 * Vox and Unda are the 8' chorus, Vitrum a quiet glass sparkle and Tonitrus
 * the heavy pedal foundation.
 */
export const RANK_MIX: Record<StopName, number> = {
  vox: 0.22,
  unda: 0.2,
  vitrum: 0.13,
  tonitrus: 0.26,
};

/** Semitone transposition each rank sounds relative to written pitch. */
export const RANK_TRANSPOSE: Record<StopName, number> = {
  vox: 0,
  unda: 0,
  vitrum: 12,
  tonitrus: -12,
};

/** Manual polyphony cap: beyond this the oldest sounding note is dropped. */
export const MAX_POLYPHONY = 8;

/** A4 = 440 Hz, equal temperament. */
export const A4_MIDI = 69;
export const A4_HZ = 440;

/** One planned voice: a rank sounding a MIDI pitch (already transposed). */
export interface PlannedVoice {
  rank: StopName;
  midi: number;
}

/** Equal-tempered frequency for a MIDI note, A4 = 440 Hz. */
export function midiToFrequency(midi: number): number {
  return A4_HZ * Math.pow(2, (midi - A4_MIDI) / 12);
}

/** Runtime guard for stop names arriving from untrusted / partial frames. */
export function isStopName(value: unknown): value is StopName {
  return typeof value === 'string' && (STOP_NAMES as readonly string[]).includes(value);
}

function sanitizeNotes(soundingNotes: readonly number[]): number[] {
  const seen = new Set<number>();
  const unique: number[] = [];
  for (const note of soundingNotes) {
    if (typeof note !== 'number' || !Number.isFinite(note)) continue;
    const midi = Math.round(note);
    if (seen.has(midi)) continue;
    seen.add(midi);
    unique.push(midi);
  }
  return unique;
}

/**
 * Resolve a list of sounding notes and active stops into the exact voices
 * that should sound.
 *
 * - `soundingNotes` are at written pitch, ordered oldest -> newest.
 * - Duplicate notes are collapsed; only the newest `MAX_POLYPHONY` (8) notes
 *   survive, so the oldest sounding note is dropped when more are held.
 * - Vox Maris and Unda sound at written pitch, Vitrum at +12 semitones and
 *   Tonitrus at the lowest surviving note minus 12 semitones (one voice).
 * - Stops that are not active produce no voices.
 * - Output is deterministic: ranks in `STOP_NAMES` order, notes ascending.
 */
export function computeVoices(soundingNotes: number[], activeStops: StopName[]): PlannedVoice[] {
  const unique = sanitizeNotes(Array.isArray(soundingNotes) ? soundingNotes : []);
  const kept = unique.length > MAX_POLYPHONY ? unique.slice(unique.length - MAX_POLYPHONY) : unique;
  if (kept.length === 0) return [];

  const stopSet = new Set<StopName>();
  if (Array.isArray(activeStops)) {
    for (const stop of activeStops) if (isStopName(stop)) stopSet.add(stop);
  }

  const sorted = [...kept].sort((a, b) => a - b);
  const lowest = sorted[0] ?? 0;
  const voices: PlannedVoice[] = [];

  for (const rank of STOP_NAMES) {
    if (!stopSet.has(rank)) continue;
    if (rank === 'tonitrus') {
      // Pedal reed: one voice only, an octave below the lowest sounding note.
      voices.push({ rank, midi: lowest + RANK_TRANSPOSE.tonitrus });
      continue;
    }
    const transpose = RANK_TRANSPOSE[rank];
    for (const midi of sorted) voices.push({ rank, midi: midi + transpose });
  }

  return voices;
}
