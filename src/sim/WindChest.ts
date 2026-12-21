// Wind chest for ANTIPHON: The Drowned Organ.
// Pure TypeScript. No DOM, WebGL, Web Audio, timers or randomness.
//
// supply = 5.5 * tideYield(L) + (bellows ? 14 : 0)
// demand = 0.35 + 0.45 * notes + 0.25 * max(0, ranks - 1)
// net    = supply - demand
// W is clamped to [0, 100]. Below W = 25 the chest sags (gain, detune, Vitrum out);
// at W <= 2 the organ is silent; the governor throttles the turbine at W >= 96.

import { tideYield } from './TideHydraulics';

export { tideYield } from './TideHydraulics';

export const WIND_DEFAULT = 72;
export const WIND_MIN = 0;
export const WIND_MAX = 100;
export const WIND_CAPACITY = 100;

export const WIND_TIDE_SUPPLY = 5.5;
export const WIND_BELLOWS_SUPPLY = 14;
export const WIND_LEAK = 0.35;
export const WIND_NOTE_DEMAND = 0.45;
export const WIND_RANK_DEMAND = 0.25;

export const WIND_GOVERNOR_THROTTLE = 96;
export const WIND_VITRUM_DROPOUT = 25;
export const WIND_SILENT_AT = 2;

export const WIND_GAIN_MIN = 0.25;
export const WIND_GAIN_RANGE = 0.75;
export const WIND_DETUNE_MAX_CENTS = -50;

export interface WindChestInput {
  tide: number;
  notes: number;
  ranks: number;
  bellows: boolean;
}

export interface WindChestStepResult {
  wind: number;
  gain: number;
  detuneCents: number;
  vitrumDropped: boolean;
  silent: boolean;
  governorThrottled: boolean;
  net: number;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/** Wind supply at a tide level, with +14 while the bellows are held. */
export function windSupply(tide: number, bellows: boolean): number {
  return WIND_TIDE_SUPPLY * tideYield(tide) + (bellows ? WIND_BELLOWS_SUPPLY : 0);
}

/**
 * Air demand for the sounding notes and audible ranks.
 * The base 0.35 is the chest leak, so zero notes and zero ranks demand 0.35.
 * Negative counts are treated as zero.
 */
export function windDemand(notes: number, ranks: number): number {
  const noteCount = Math.max(0, notes);
  const rankCount = Math.max(0, ranks);
  return WIND_LEAK + WIND_NOTE_DEMAND * noteCount + WIND_RANK_DEMAND * Math.max(0, rankCount - 1);
}

/** Instantaneous dW/dt = supply - demand. */
export function windNetDerivative(tide: number, notes: number, ranks: number, bellows: boolean): number {
  return windSupply(tide, bellows) - windDemand(notes, ranks);
}

/** Pressure gain multiplier: 1 at/above W = 25, linear 0.25..1 below it. */
export function windGain(wind: number): number {
  const w = clamp(wind, WIND_MIN, WIND_MAX);
  if (w >= WIND_VITRUM_DROPOUT) return 1;
  return WIND_GAIN_MIN + WIND_GAIN_RANGE * (w / WIND_VITRUM_DROPOUT);
}

/** Pitch offset in cents: 0 at/above W = 25, down to -50 cents at W = 0. */
export function windDetuneCents(wind: number): number {
  const w = clamp(wind, WIND_MIN, WIND_MAX);
  if (w >= WIND_VITRUM_DROPOUT) return 0;
  return WIND_DETUNE_MAX_CENTS * (1 - w / WIND_VITRUM_DROPOUT);
}

export class WindChest {
  wind: number;

  constructor(wind: number = WIND_DEFAULT) {
    this.wind = clamp(wind, WIND_MIN, WIND_MAX);
  }

  reset(): void {
    this.wind = WIND_DEFAULT;
  }

  /**
   * Advance the wind chest by dt seconds (dt clamped to >= 0).
   * Uses explicit Euler at the caller's fixed step: W' = clamp(W + net * dt, 0, 100).
   * All flags are reported for the post-step wind value.
   */
  step(dt: number, input: WindChestInput): WindChestStepResult {
    const stepDt = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    const tide = input?.tide ?? 0;
    const notes = input?.notes ?? 0;
    const ranks = input?.ranks ?? 0;
    const bellows = !!input?.bellows;

    const net = windNetDerivative(tide, notes, ranks, bellows);
    this.wind = clamp(this.wind + net * stepDt, WIND_MIN, WIND_MAX);

    return {
      wind: this.wind,
      gain: windGain(this.wind),
      detuneCents: windDetuneCents(this.wind),
      vitrumDropped: this.wind < WIND_VITRUM_DROPOUT,
      silent: this.wind <= WIND_SILENT_AT,
      governorThrottled: this.wind >= WIND_GOVERNOR_THROTTLE,
      net,
    };
  }
}
