import { describe, expect, it } from 'vitest';
import {
  WIND_DEFAULT,
  WIND_GOVERNOR_THROTTLE,
  WIND_SILENT_AT,
  WIND_VITRUM_DROPOUT,
  WindChest,
  tideYield,
  windDemand,
  windDetuneCents,
  windGain,
  windNetDerivative,
  windSupply,
} from '../../src/sim/WindChest';

const DT = 1 / 120;

describe('WindChest formulas', () => {
  it('tideYield peaks at L = 0.68 and clamps to [0.15, 1]', () => {
    expect(tideYield(0.68)).toBe(1);
    expect(tideYield(0)).toBe(0.15);
    expect(tideYield(-1)).toBe(0.15);
    expect(tideYield(10)).toBe(0.15);
    expect(tideYield(0.45)).toBeCloseTo(1 - ((0.45 - 0.68) / 0.68) ** 2, 12);
    expect(tideYield(1)).toBeCloseTo(1 - (0.32 / 0.68) ** 2, 12);
  });

  it('windSupply = 5.5 * tideYield(L) + 14 while the bellows are held', () => {
    expect(windSupply(0.68, false)).toBeCloseTo(5.5, 12);
    expect(windSupply(0.68, true)).toBeCloseTo(19.5, 12);
    expect(windSupply(0.45, false)).toBeCloseTo(5.5 * tideYield(0.45), 12);
    expect(windSupply(0.45, true)).toBeCloseTo(5.5 * tideYield(0.45) + 14, 12);
    expect(windSupply(0, false)).toBeCloseTo(0.825, 12);
    expect(windSupply(0, true)).toBeCloseTo(14.825, 12);
    expect(windSupply(1, false)).toBeCloseTo(5.5 * (1 - (0.32 / 0.68) ** 2), 12);
  });

  it('windDemand = 0.35 + 0.45*notes + 0.25*max(0, ranks-1)', () => {
    // zero notes / zero ranks still demand exactly the 0.35 leak
    expect(windDemand(0, 0)).toBe(0.35);
    expect(windDemand(0, 1)).toBe(0.35);
    expect(windDemand(0, 2)).toBeCloseTo(0.6, 12);
    expect(windDemand(1, 1)).toBeCloseTo(0.8, 12);
    expect(windDemand(3, 2)).toBeCloseTo(1.95, 12);
    expect(windDemand(4, 4)).toBeCloseTo(2.9, 12);
    expect(windDemand(24, 4)).toBeCloseTo(11.9, 12);
    // negative counts are treated as zero
    expect(windDemand(-5, -1)).toBe(0.35);
  });

  it('windNetDerivative = supply - demand', () => {
    expect(windNetDerivative(0.68, 4, 4, false)).toBeCloseTo(5.5 - 2.9, 12);
    expect(windNetDerivative(0.68, 0, 0, true)).toBeCloseTo(19.5 - 0.35, 12);
    expect(windNetDerivative(0, 24, 4, false)).toBeCloseTo(0.825 - 11.9, 12);
    expect(windNetDerivative(0.45, 0, 2, false)).toBeCloseTo(windSupply(0.45, false) - 0.6, 12);
    expect(windNetDerivative(0.45, 2, 3, true)).toBeCloseTo(
      windSupply(0.45, true) - windDemand(2, 3),
      12,
    );
  });

  it('windGain = 0.25 + 0.75*W/25 below 25, 1 at and above 25', () => {
    expect(windGain(0)).toBe(0.25);
    expect(windGain(2)).toBeCloseTo(0.31, 12);
    expect(windGain(12.5)).toBeCloseTo(0.625, 12);
    expect(windGain(24.999)).toBeLessThan(1);
    expect(windGain(24.999)).toBeGreaterThan(0.99);
    expect(windGain(25)).toBe(1);
    expect(windGain(50)).toBe(1);
    expect(windGain(100)).toBe(1);
    // clamped to the wind range
    expect(windGain(-10)).toBe(0.25);
    expect(windGain(150)).toBe(1);
  });

  it('windDetuneCents = -50*(1-W/25) below 25, 0 at and above 25', () => {
    expect(windDetuneCents(0)).toBe(-50);
    expect(windDetuneCents(2)).toBeCloseTo(-46, 12);
    expect(windDetuneCents(12.5)).toBeCloseTo(-25, 12);
    expect(windDetuneCents(24.999)).toBeLessThan(0);
    expect(windDetuneCents(24.999)).toBeGreaterThan(-0.01);
    expect(windDetuneCents(25)).toBe(0);
    expect(windDetuneCents(50)).toBe(0);
    expect(windDetuneCents(100)).toBe(0);
    expect(windDetuneCents(-10)).toBe(-50);
    expect(windDetuneCents(150)).toBe(0);
  });

  it('exposes the documented thresholds', () => {
    expect(WIND_DEFAULT).toBe(72);
    expect(WIND_VITRUM_DROPOUT).toBe(25);
    expect(WIND_SILENT_AT).toBe(2);
    expect(WIND_GOVERNOR_THROTTLE).toBe(96);
  });
});

describe('WindChest', () => {
  it('defaults to W = 72 and reset() restores it', () => {
    const chest = new WindChest();
    expect(chest.wind).toBe(72);
    expect(chest.wind).toBe(WIND_DEFAULT);
    chest.wind = 10;
    chest.reset();
    expect(chest.wind).toBe(72);
  });

  it('integrates W += net * dt with explicit Euler at a fixed step', () => {
    const chest = new WindChest();
    const input = { tide: 0.68, notes: 0, ranks: 0, bellows: false };
    const net = windNetDerivative(0.68, 0, 0, false);
    expect(net).toBeCloseTo(5.15, 12);

    const result = chest.step(0.5, input);
    expect(result.net).toBeCloseTo(net, 12);
    expect(result.wind).toBeCloseTo(72 + net * 0.5, 12);
    expect(result.gain).toBe(1);
    expect(result.detuneCents).toBe(0);
    expect(result.vitrumDropped).toBe(false);
    expect(result.silent).toBe(false);
    expect(result.governorThrottled).toBe(false);

    const before = chest.wind;
    const next = chest.step(DT, input);
    expect(next.net).toBeCloseTo(net, 12);
    expect(next.wind).toBeCloseTo(before + net * DT, 12);
  });

  it('clamps wind to [0, 100]', () => {
    const chest = new WindChest(99);
    const high = chest.step(1, { tide: 0.68, notes: 0, ranks: 0, bellows: true });
    expect(high.wind).toBe(100);
    expect(high.governorThrottled).toBe(true);

    chest.wind = 3;
    const low = chest.step(1, { tide: 0, notes: 24, ranks: 4, bellows: false });
    expect(low.wind).toBe(0);
    expect(low.silent).toBe(true);
    expect(low.vitrumDropped).toBe(true);
    expect(low.gain).toBe(0.25);
    expect(low.detuneCents).toBe(-50);
    expect(low.governorThrottled).toBe(false);

    // stays in range across a long varying run
    for (let i = 0; i < 500; i++) {
      const r = chest.step(DT, {
        tide: i % 2 ? 0 : 0.68,
        notes: i % 7,
        ranks: i % 5,
        bellows: i % 3 === 0,
      });
      expect(r.wind).toBeGreaterThanOrEqual(0);
      expect(r.wind).toBeLessThanOrEqual(100);
    }
  });

  it('reports gain, detune, Vitrum dropout, silence and governor at representative winds', () => {
    const chest = new WindChest();
    const at = (wind: number) => {
      chest.wind = wind;
      return chest.step(0, { tide: 0.68, notes: 0, ranks: 0, bellows: false });
    };

    const w0 = at(0);
    expect(w0.gain).toBe(0.25);
    expect(w0.detuneCents).toBe(-50);
    expect(w0.vitrumDropped).toBe(true);
    expect(w0.silent).toBe(true);
    expect(w0.governorThrottled).toBe(false);

    const w2 = at(2);
    expect(w2.gain).toBeCloseTo(0.31, 12);
    expect(w2.detuneCents).toBeCloseTo(-46, 12);
    expect(w2.vitrumDropped).toBe(true);
    expect(w2.silent).toBe(true);

    const wJustAboveSilent = at(2.0001);
    expect(wJustAboveSilent.silent).toBe(false);
    expect(wJustAboveSilent.vitrumDropped).toBe(true);

    const w125 = at(12.5);
    expect(w125.gain).toBeCloseTo(0.625, 12);
    expect(w125.detuneCents).toBeCloseTo(-25, 12);
    expect(w125.vitrumDropped).toBe(true);
    expect(w125.silent).toBe(false);

    const wBelow25 = at(24.999);
    expect(wBelow25.vitrumDropped).toBe(true);
    expect(wBelow25.gain).toBeLessThan(1);
    expect(wBelow25.detuneCents).toBeLessThan(0);
    expect(wBelow25.silent).toBe(false);

    const w25 = at(25);
    expect(w25.vitrumDropped).toBe(false);
    expect(w25.gain).toBe(1);
    expect(w25.detuneCents).toBe(0);
    expect(w25.silent).toBe(false);

    const w95999 = at(95.999);
    expect(w95999.governorThrottled).toBe(false);
    const w96 = at(96);
    expect(w96.governorThrottled).toBe(true);
    const w100 = at(100);
    expect(w100.governorThrottled).toBe(true);
    expect(w100.gain).toBe(1);
    expect(w100.detuneCents).toBe(0);
    expect(w100.vitrumDropped).toBe(false);
  });

  it('clamps negative dt to zero', () => {
    const chest = new WindChest(50);
    const r = chest.step(-1, { tide: 0.68, notes: 0, ranks: 0, bellows: true });
    expect(r.wind).toBe(50);
    expect(r.net).toBeCloseTo(19.5 - 0.35, 12);
  });

  it('is deterministic across repeated runs', () => {
    const run = (): number[] => {
      const chest = new WindChest();
      const out: number[] = [];
      for (let i = 0; i < 600; i++) {
        const r = chest.step(DT, {
          tide: 0.2 + (i % 60) / 100,
          notes: i % 6,
          ranks: i % 5,
          bellows: i % 11 === 0,
        });
        out.push(
          r.wind,
          r.gain,
          r.detuneCents,
          r.net,
          r.vitrumDropped ? 1 : 0,
          r.silent ? 1 : 0,
          r.governorThrottled ? 1 : 0,
        );
      }
      return out;
    };
    expect(run()).toEqual(run());
  });
});
