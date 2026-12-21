import { describe, expect, it } from 'vitest';
import {
  TIDE_AWASH_LEVEL,
  TIDE_CLEAR_LEVEL,
  TIDE_DEFAULT_LEVEL,
  TIDE_DROWNED_LEVEL,
  TIDE_LOWPASS_DROWNED_HZ,
  TIDE_LOWPASS_NORMAL_HZ,
  TIDE_UNDA_GAIN_DROWNED,
  TIDE_UNDA_GAIN_NORMAL,
  TideHydraulics,
  tideDerivative,
  tideYield,
} from '../../src/sim/TideHydraulics';

const DT = 1 / 120;
const still = { sluice: 0, pumping: false };

describe('TideHydraulics formulas', () => {
  it('tideYield matches the shared peak formula', () => {
    expect(tideYield(0.68)).toBe(1);
    expect(tideYield(0)).toBe(0.15);
    expect(tideYield(0.45)).toBeCloseTo(1 - ((0.45 - 0.68) / 0.68) ** 2, 12);
    expect(tideYield(1)).toBeCloseTo(1 - (0.32 / 0.68) ** 2, 12);
    expect(tideYield(10)).toBe(0.15);
  });

  it('tideDerivative = 0.060*sluice*(1-L) + 0.003 - 0.090*pump*L', () => {
    expect(tideDerivative(0.5, 1, false)).toBeCloseTo(0.06 * 1 * 0.5 + 0.003, 12);
    expect(tideDerivative(0.5, 1, true)).toBeCloseTo(0.06 * 0.5 + 0.003 - 0.09 * 0.5, 12);
    expect(tideDerivative(0.5, 0, true)).toBeCloseTo(0.003 - 0.09 * 0.5, 12);
    expect(tideDerivative(0.5, 0, false)).toBeCloseTo(0.003, 12);
    expect(tideDerivative(0.25, 0.5, false)).toBeCloseTo(0.06 * 0.5 * 0.75 + 0.003, 12);
    // sluice input is clamped to [0, 1]
    expect(tideDerivative(0.5, 2, false)).toBeCloseTo(tideDerivative(0.5, 1, false), 12);
    expect(tideDerivative(0.5, -1, false)).toBeCloseTo(tideDerivative(0.5, 0, false), 12);
  });

  it('exposes the documented thresholds and constants', () => {
    expect(TIDE_DEFAULT_LEVEL).toBe(0.45);
    expect(TIDE_AWASH_LEVEL).toBe(0.78);
    expect(TIDE_CLEAR_LEVEL).toBe(0.86);
    expect(TIDE_DROWNED_LEVEL).toBe(0.94);
    expect(TIDE_LOWPASS_NORMAL_HZ).toBe(20000);
    expect(TIDE_LOWPASS_DROWNED_HZ).toBe(700);
    expect(TIDE_UNDA_GAIN_NORMAL).toBe(1);
    expect(TIDE_UNDA_GAIN_DROWNED).toBe(0.45);
  });
});

describe('TideHydraulics', () => {
  it('starts at L = 0.45, not drowned, and reset() restores it', () => {
    const tide = new TideHydraulics();
    expect(tide.level).toBe(0.45);
    expect(tide.drowned).toBe(false);
    tide.level = 0.99;
    tide.drowned = true;
    tide.reset();
    expect(tide.level).toBe(0.45);
    expect(tide.drowned).toBe(false);
  });

  it('integrates one fixed step with explicit Euler', () => {
    const tide = new TideHydraulics();
    const r = tide.step(DT, { sluice: 1, pumping: false });
    const expectedLevel = 0.45 + (0.06 * 1 * (1 - 0.45) + 0.003) * DT;
    expect(r.level).toBeCloseTo(expectedLevel, 12);
    expect(tide.level).toBeCloseTo(expectedLevel, 12);
    expect(r.drowned).toBe(false);
    expect(r.awash).toBe(false);
    expect(r.tonitrusDropped).toBe(false);
    expect(r.lowPassHz).toBe(20000);
    expect(r.undaGain).toBe(1);
    expect(r.sluice).toBe(1);
  });

  it('clamps L to [0, 1]', () => {
    const tide = new TideHydraulics();
    tide.level = -0.5;
    let r = tide.step(0.001, { sluice: 0, pumping: false });
    expect(r.level).toBe(0);
    expect(r.drowned).toBe(false);
    expect(r.awash).toBe(false);

    // The 0.003 base inflow dominates the pump near empty, so the level rises from 0.
    tide.level = 0;
    r = tide.step(1, { sluice: 0, pumping: true });
    expect(r.level).toBeGreaterThanOrEqual(0);
    expect(r.level).toBeLessThan(0.01);

    tide.level = 0.5;
    r = tide.step(100, { sluice: 1, pumping: false });
    expect(r.level).toBe(1);
    expect(r.level).toBeLessThanOrEqual(1);
    expect(r.drowned).toBe(true);
    expect(r.sluice).toBe(0);
  });

  it('clamps the sluice slider to [0, 1]', () => {
    const tide = new TideHydraulics();
    const high = tide.step(0, { sluice: 5, pumping: false });
    expect(high.sluice).toBe(1);
    expect(high.level).toBe(0.45);
    const low = tide.step(0, { sluice: -3, pumping: false });
    expect(low.sluice).toBe(0);
    expect(low.level).toBe(0.45);
  });

  it('marks the pipes awash and drops Tonitrus at L >= 0.78 (inclusive)', () => {
    const tide = new TideHydraulics();
    tide.level = 0.77999;
    let r = tide.step(0, still);
    expect(r.awash).toBe(false);
    expect(r.tonitrusDropped).toBe(false);
    expect(r.drowned).toBe(false);

    tide.level = 0.78;
    r = tide.step(0, still);
    expect(r.awash).toBe(true);
    expect(r.tonitrusDropped).toBe(true);
    expect(r.drowned).toBe(false);
    expect(r.lowPassHz).toBe(20000);
    expect(r.undaGain).toBe(1);

    // crossing 0.78 through integration
    tide.level = 0.7799;
    r = tide.step(0.1, still); // +0.003 * 0.1 = +0.0003 -> 0.7802
    expect(r.level).toBeGreaterThanOrEqual(0.78);
    expect(r.awash).toBe(true);
    expect(r.tonitrusDropped).toBe(true);
    expect(r.drowned).toBe(false);
  });

  it('floods with an open sluice: awash at >= 0.78, drowned at >= 0.94', () => {
    const tide = new TideHydraulics();
    let r = tide.step(DT, still);
    let awashAt = -1;
    let drownedAt = -1;
    let steps = 0;
    while (!r.drowned && steps < 20000) {
      r = tide.step(DT, { sluice: 1, pumping: false });
      steps++;
      if (awashAt < 0 && r.awash) awashAt = steps;
      if (r.drowned) drownedAt = steps;
    }
    expect(awashAt).toBeGreaterThan(0);
    expect(drownedAt).toBeGreaterThan(awashAt);
    expect(r.drowned).toBe(true);
    expect(r.level).toBeGreaterThanOrEqual(0.94);
    expect(r.level).toBeLessThanOrEqual(1);
    expect(r.awash).toBe(true);
    expect(r.tonitrusDropped).toBe(true);
    expect(r.lowPassHz).toBe(700);
    expect(r.undaGain).toBe(0.45);
    expect(r.sluice).toBe(0); // auto-closed
    // ~28.3 s of simulated time to drown from 0.45
    expect(drownedAt * DT).toBeGreaterThan(25);
    expect(drownedAt * DT).toBeLessThan(32);
  });

  it('auto-closes the sluice while drowned: the requested sluice stops feeding the level', () => {
    const tide = new TideHydraulics();
    tide.level = 0.95;
    tide.drowned = true;
    const before = tide.level;
    const r = tide.step(DT, { sluice: 1, pumping: false });
    expect(r.sluice).toBe(0);
    expect(r.drowned).toBe(true);
    // Only the base inflow applies while DROWNED, not the open sluice term.
    expect(r.level).toBeCloseTo(before + (0.003 - 0) * DT, 12);
    expect(tide.level).toBeLessThan(before + (0.06 * 1 * (1 - before) + 0.003) * DT);
  });

  it('keeps DROWNED at 0.861 and clears only at L <= 0.86 (hysteresis)', () => {
    const tide = new TideHydraulics();

    tide.level = 0.861;
    tide.drowned = true;
    let r = tide.step(0, { sluice: 0.8, pumping: false });
    expect(r.level).toBe(0.861);
    expect(r.drowned).toBe(true);
    expect(r.sluice).toBe(0);
    expect(r.lowPassHz).toBe(700);
    expect(r.undaGain).toBe(0.45);
    expect(r.awash).toBe(true);

    // pumping from 0.870 for one 1/120 s step stays above 0.86
    tide.level = 0.87;
    tide.drowned = true;
    r = tide.step(DT, { sluice: 1, pumping: true });
    expect(r.level).toBeGreaterThan(0.86);
    expect(r.drowned).toBe(true);
    expect(r.sluice).toBe(0);

    // exactly 0.86 clears, returns lowPass/unda and re-applies the caller's sluice
    tide.level = 0.86;
    tide.drowned = true;
    r = tide.step(0, { sluice: 0.8, pumping: false });
    expect(r.drowned).toBe(false);
    expect(r.lowPassHz).toBe(20000);
    expect(r.undaGain).toBe(1);
    expect(r.sluice).toBe(0.8);
    expect(r.awash).toBe(true);
    expect(r.tonitrusDropped).toBe(true);

    // crossing 0.86 from above while pumping clears on the crossing step
    tide.level = 0.8605;
    tide.drowned = true;
    r = tide.step(DT, { sluice: 0.8, pumping: true });
    expect(r.level).toBeLessThanOrEqual(0.86);
    expect(r.drowned).toBe(false);
    expect(r.lowPassHz).toBe(20000);
    expect(r.undaGain).toBe(1);
    expect(r.sluice).toBe(0.8);
  });

  it('recovers from DROWNED by pumping: clears at <= 0.86, then awash clears below 0.78', () => {
    const tide = new TideHydraulics();
    // Flood first.
    let r = tide.step(DT, still);
    let steps = 0;
    while (!r.drowned && steps < 20000) {
      r = tide.step(DT, { sluice: 1, pumping: false });
      steps++;
    }
    expect(r.drowned).toBe(true);

    // Pump with the sluice still requested open: sluice stays 0 while drowned.
    let clearResult: typeof r | null = null;
    steps = 0;
    while (!clearResult && steps < 20000) {
      r = tide.step(DT, { sluice: 1, pumping: true });
      steps++;
      if (r.drowned) {
        expect(r.sluice).toBe(0);
        expect(r.lowPassHz).toBe(700);
        expect(r.undaGain).toBe(0.45);
      } else {
        clearResult = r;
      }
    }
    expect(clearResult).not.toBeNull();
    expect(clearResult!.level).toBeLessThanOrEqual(0.86);
    expect(clearResult!.drowned).toBe(false);
    expect(clearResult!.lowPassHz).toBe(20000);
    expect(clearResult!.undaGain).toBe(1);
    expect(clearResult!.sluice).toBe(1); // caller's sluice applies again
    expect(clearResult!.awash).toBe(true); // still above 0.78
    expect(clearResult!.tonitrusDropped).toBe(true);

    // The next step now feeds the caller's sluice again.
    const before = tide.level;
    const after = tide.step(DT, { sluice: 1, pumping: true });
    expect(after.sluice).toBe(1);
    expect(after.level).toBeCloseTo(
      before + tideDerivative(before, 1, true) * DT,
      12,
    );

    // Keep pumping until below 0.78: awash and Tonitrus dropout clear.
    let below = false;
    steps = 0;
    while (!below && steps < 20000) {
      r = tide.step(DT, { sluice: 0, pumping: true });
      steps++;
      if (!r.awash) below = true;
    }
    expect(below).toBe(true);
    expect(r.level).toBeLessThan(0.78);
    expect(r.awash).toBe(false);
    expect(r.tonitrusDropped).toBe(false);
    expect(r.drowned).toBe(false);
  });

  it('clamps negative dt to zero', () => {
    const tide = new TideHydraulics();
    const r = tide.step(-1, { sluice: 1, pumping: false });
    expect(r.level).toBe(0.45);
  });
});
