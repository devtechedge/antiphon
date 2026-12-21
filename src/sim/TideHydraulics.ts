// Tide hydraulics for ANTIPHON: The Drowned Organ.
// Pure TypeScript. No DOM, WebGL, Web Audio, timers or randomness.
//
// dL/dt = 0.060 * sluice * (1 - L) + 0.003 - 0.090 * pump * L, L clamped to [0, 1].
// L >= 0.78 : bass pipes awash, Tonitrus drops out.
// L >= 0.94 : DROWNED (sluice auto-closes, master low-pass 700 Hz, Unda 45% gain).
// L <= 0.86 : DROWNED clears (hysteresis); the caller's sluice input applies again.

export const TIDE_DEFAULT_LEVEL = 0.45;

export const TIDE_AWASH_LEVEL = 0.78;
export const TIDE_CLEAR_LEVEL = 0.86;
export const TIDE_DROWNED_LEVEL = 0.94;

export const TIDE_SLUICE_INFLOW = 0.06;
export const TIDE_BASE_INFLOW = 0.003;
export const TIDE_PUMP_OUTFLOW = 0.09;

export const TIDE_LOWPASS_NORMAL_HZ = 20000;
export const TIDE_LOWPASS_DROWNED_HZ = 700;
export const TIDE_UNDA_GAIN_NORMAL = 1;
export const TIDE_UNDA_GAIN_DROWNED = 0.45;

export interface TideStepInput {
  /** Desired sluice opening, 0..1. Clamped; forced to 0 while DROWNED. */
  sluice: number;
  /** Hold the sump pump. */
  pumping: boolean;
}

export interface TideStepResult {
  level: number;
  drowned: boolean;
  awash: boolean;
  tonitrusDropped: boolean;
  lowPassHz: number;
  undaGain: number;
  /** Effective sluice opening after the DROWNED auto-close. */
  sluice: number;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

/**
 * Tide-to-wind yield curve: peaks at L = 0.68 and is clamped to [0.15, 1].
 * Shared by WindChest (supply) and TideHydraulics (re-exported convenience).
 */
export function tideYield(level: number): number {
  const peak = 1 - ((level - 0.68) / 0.68) ** 2;
  return clamp(peak, 0.15, 1);
}

/** Instantaneous dL/dt for a given level, sluice opening and pump state. */
export function tideDerivative(level: number, sluice: number, pumping: boolean): number {
  const s = clamp01(sluice);
  const p = pumping ? 1 : 0;
  return TIDE_SLUICE_INFLOW * s * (1 - level) + TIDE_BASE_INFLOW - TIDE_PUMP_OUTFLOW * p * level;
}

export class TideHydraulics {
  level: number;
  drowned: boolean;

  constructor(level: number = TIDE_DEFAULT_LEVEL, drowned: boolean = false) {
    this.level = clamp01(level);
    this.drowned = !!drowned;
  }

  reset(): void {
    this.level = TIDE_DEFAULT_LEVEL;
    this.drowned = false;
  }

  /**
   * Advance the crypt water by dt seconds (dt clamped to >= 0).
   * Returns the effective sluice (0 while DROWNED) and all tide-derived flags.
   */
  step(dt: number, input: TideStepInput): TideStepResult {
    const stepDt = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    const requestedSluice = clamp01(input?.sluice ?? 0);
    const pumping = !!input?.pumping;

    // While DROWNED the sluice gate auto-closes and stays shut.
    let effectiveSluice = this.drowned ? 0 : requestedSluice;

    if (stepDt > 0) {
      const rate = tideDerivative(this.level, effectiveSluice, pumping);
      this.level = clamp01(this.level + rate * stepDt);
    }

    // Hysteresis: enter at L >= 0.94, clear only at L <= 0.86.
    if (this.level >= TIDE_DROWNED_LEVEL) {
      this.drowned = true;
    } else if (this.drowned && this.level <= TIDE_CLEAR_LEVEL) {
      this.drowned = false;
    }

    if (this.drowned) effectiveSluice = 0;
    // On the step that clears DROWNED the caller's sluice applies again immediately.
    const reportedSluice = this.drowned ? 0 : requestedSluice;
    const awash = this.level >= TIDE_AWASH_LEVEL;

    return {
      level: this.level,
      drowned: this.drowned,
      awash,
      tonitrusDropped: awash,
      lowPassHz: this.drowned ? TIDE_LOWPASS_DROWNED_HZ : TIDE_LOWPASS_NORMAL_HZ,
      undaGain: this.drowned ? TIDE_UNDA_GAIN_DROWNED : TIDE_UNDA_GAIN_NORMAL,
      sluice: reportedSluice,
    };
  }
}
