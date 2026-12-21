import { describe, expect, it } from 'vitest';
import {
  DEFAULT_USER_STOPS,
  KEY_NODE_BY_MIDI,
  MIDI_HIGH,
  MIDI_LOW,
  STOP_NAMES,
  type EngineFrame,
  type EngineInput,
  type StopSet,
} from '../../src/sim/contracts';
import { activeNotesAtBeat } from '../../src/sim/AntiphonScore';
import {
  FINAL_CHORD,
  GREAT_SWELL_CHORD,
  GREAT_SWELL_DURATION_S,
  GREAT_SWELL_MAX_TIDE,
  GREAT_SWELL_MIN_WIND,
  OrganState,
} from '../../src/sim/OrganState';
import { WindChest, windDetuneCents, windGain, windSupply } from '../../src/sim/WindChest';

const DT = 1 / 120;

const ALL_ON: StopSet = { vox: true, unda: true, vitrum: true, tonitrus: true };
const ALL_OFF: StopSet = { vox: false, unda: false, vitrum: false, tonitrus: false };
const HELD_12 = new Set<number>([48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59]);

function makeInput(overrides: Partial<EngineInput> = {}): EngineInput {
  return {
    heldNotes: new Set<number>(),
    userStops: { ...DEFAULT_USER_STOPS },
    bellows: false,
    sluice: 0,
    pumping: false,
    ...overrides,
  };
}

function stepFor(organ: OrganState, seconds: number, input: EngineInput = makeInput()): EngineFrame {
  let frame = organ.getFrame();
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) frame = organ.step(DT, input);
  return frame;
}

function startAndReachSwell(organ: OrganState, input: EngineInput = makeInput()): EngineFrame {
  organ.startAntiphon();
  for (let i = 0; i < 20000; i++) {
    const frame = organ.step(DT, input);
    if (frame.state === 'greatSwell') return frame;
  }
  throw new Error('Great Swell did not start');
}

describe('OrganState defaults and frame shape', () => {
  it('starts loading with the documented defaults', () => {
    const organ = new OrganState();
    const f = organ.getFrame();
    expect(f.t).toBe(0);
    expect(f.state).toBe('loading');
    expect(f.wind).toBe(72);
    expect(f.tide).toBe(0.45);
    expect(f.sluice).toBe(0);
    expect(f.drowned).toBe(false);
    expect(f.awash).toBe(false);
    expect(f.soundingNotes).toEqual([]);
    expect(f.activeStops).toEqual(['vox', 'unda']);
    expect(f.ranks).toBe(2);
    expect(f.gain).toBe(1);
    expect(f.detuneCents).toBe(0);
    expect(f.lowPassHz).toBe(20000);
    expect(f.governorThrottled).toBe(false);
    expect(f.antiphon).toEqual({
      active: false,
      beat: 0,
      awaitingSwell: false,
      completed: false,
      notes: [],
    });
    expect(f.greatSwellRemaining).toBe(0);
    expect(f.swellsCompleted).toBe(0);
    expect(f.awaitingSwell).toBe(false);

    expect(organ.state).toBe('loading');
    expect(organ.undaGain).toBe(1);
    expect(organ.wind).toBe(72);
    expect(organ.tideLevel).toBe(0.45);
    expect(organ.antiphonActive).toBe(false);
    expect(organ.antiphonBeat).toBe(0);
    expect(organ.awaitingSwell).toBe(false);
    expect(organ.greatSwellRemaining).toBe(0);
    expect(organ.swellsCompleted).toBe(0);
    expect(organ.drowned).toBe(false);
  });

  it('exposes the Great Swell constants', () => {
    expect(FINAL_CHORD).toEqual([50, 57, 62, 65]);
    expect(GREAT_SWELL_CHORD).toEqual([50, 57, 62, 65]);
    expect(GREAT_SWELL_DURATION_S).toBe(6);
    expect(GREAT_SWELL_MIN_WIND).toBe(50);
    expect(GREAT_SWELL_MAX_TIDE).toBe(0.85);
  });

  it('exposes a clamped wind setter that refreshes the frame view (debug hook)', () => {
    const organ = new OrganState();
    organ.step(DT, makeInput());
    organ.wind = 10;
    let f = organ.getFrame();
    expect(f.wind).toBe(10);
    expect(f.gain).toBeCloseTo(windGain(10), 12);
    expect(f.detuneCents).toBeCloseTo(windDetuneCents(10), 12);

    organ.wind = 250;
    expect(organ.getFrame().wind).toBe(100);
    expect(organ.wind).toBe(100);
    organ.wind = -50;
    expect(organ.getFrame().wind).toBe(0);
    expect(organ.getFrame().gain).toBe(0.25);
  });

  it('getFrame returns defensive copies', () => {
    const organ = new OrganState();
    const f = organ.getFrame();
    f.soundingNotes.push(60);
    f.activeStops.push('tonitrus');
    f.antiphon.notes.push(60);
    const g = organ.getFrame();
    expect(g.soundingNotes).toEqual([]);
    expect(g.activeStops).toEqual(['vox', 'unda']);
    expect(g.antiphon.notes).toEqual([]);
  });
});

describe('OrganState lifecycle', () => {
  it('stays loading on dt <= 0 and moves loading -> idle on the first step with dt > 0', () => {
    const organ = new OrganState();
    const zero = organ.step(0, makeInput());
    expect(zero.state).toBe('loading');
    expect(zero.t).toBe(0);
    const negative = organ.step(-1, makeInput());
    expect(negative.state).toBe('loading');
    expect(negative.t).toBe(0);

    const first = organ.step(DT, makeInput());
    expect(first.state).toBe('idle');
    expect(first.t).toBeCloseTo(DT, 15);

    // Exact explicit-Euler values for the first step.
    expect(first.tide).toBeCloseTo(0.45 + 0.003 * DT, 12);
    const expectedNet = windSupply(first.tide, false) - 0.6; // 2 default ranks, 0 notes
    expect(first.wind).toBeCloseTo(72 + expectedNet * DT, 10);
    expect(first.gain).toBe(1);
  });

  it('moves idle -> listening on input and listening <-> playing with notes held/released', () => {
    const organ = new OrganState();
    organ.step(DT, makeInput()); // -> idle
    let f = organ.step(DT, makeInput({ bellows: true }));
    expect(f.state).toBe('listening');

    f = organ.step(DT, makeInput({ heldNotes: new Set([60]) }));
    expect(f.state).toBe('playing');
    expect(f.soundingNotes).toEqual([60]);

    f = organ.step(DT, makeInput());
    expect(f.state).toBe('listening');
    expect(f.soundingNotes).toEqual([]);

    // stop change is input activity from idle
    const organ2 = new OrganState();
    organ2.step(DT, makeInput());
    f = organ2.step(DT, makeInput({ userStops: { ...DEFAULT_USER_STOPS, vitrum: true } }));
    expect(f.state).toBe('listening');
    expect(f.activeStops).toEqual(['vox', 'unda', 'vitrum']);

    // pump is input activity from idle
    const organ3 = new OrganState();
    organ3.step(DT, makeInput());
    f = organ3.step(DT, makeInput({ pumping: true }));
    expect(f.state).toBe('listening');

    // sluice change is input activity from idle
    const organ4 = new OrganState();
    organ4.step(DT, makeInput());
    f = organ4.step(DT, makeInput({ sluice: 0.4 }));
    expect(f.state).toBe('listening');

    // a note held on the very first step goes straight to playing
    const organ5 = new OrganState();
    f = organ5.step(DT, makeInput({ heldNotes: new Set([48]) }));
    expect(f.state).toBe('playing');
    expect(f.soundingNotes).toEqual([48]);
  });

  it('clamps negative dt to zero without changing the frame', () => {
    const organ = new OrganState();
    organ.step(DT, makeInput());
    const before = organ.getFrame();
    const f = organ.step(-5, makeInput({ heldNotes: new Set([60]) }));
    expect(f.t).toBe(before.t);
    expect(f.wind).toBe(before.wind);
    expect(f.tide).toBe(before.tide);
    expect(f.state).toBe(before.state);
    expect(f.soundingNotes).toEqual(before.soundingNotes);
  });

  it('a zero-length step does not advance time or apply pending requests', () => {
    const organ = new OrganState();
    organ.step(DT, makeInput());
    organ.startAntiphon();
    const zero = organ.step(0, makeInput());
    expect(zero.state).toBe('idle');
    expect(zero.antiphon.active).toBe(false);
    expect(zero.t).toBeCloseTo(DT, 15);
    const next = organ.step(DT, makeInput());
    expect(next.state).toBe('antiphon');
  });

  it('accumulates t from simulated dt only', () => {
    const organ = new OrganState();
    organ.step(DT, makeInput());
    const f = stepFor(organ, 2, makeInput());
    expect(f.t).toBeCloseTo(2 + DT, 9);
  });
});

describe('OrganState notes, keymap and stops', () => {
  it('sounds distinct sorted held notes within 48..71 and uses them for wind demand', () => {
    const organ = new OrganState();
    organ.step(DT, makeInput());
    const before = organ.getFrame();
    const f = organ.step(
      DT,
      makeInput({ heldNotes: new Set([72, 60, 47, 60, 48, 71, 60.5, Number.NaN, 0, 127]) }),
    );
    expect(f.state).toBe('playing');
    expect(f.soundingNotes).toEqual([48, 60, 71]);
    expect(f.activeStops).toEqual(['vox', 'unda']);
    expect(f.ranks).toBe(2);

    const expectedNet = windSupply(f.tide, false) - (0.35 + 0.45 * 3 + 0.25 * 1);
    expect(f.wind).toBeCloseTo(before.wind + expectedNet * DT, 10);
  });

  it('validates the keymap MIDI range C3..B4 (48..71) against KEY_NODE_BY_MIDI', () => {
    const keyMidis = Object.keys(KEY_NODE_BY_MIDI)
      .map(Number)
      .sort((a, b) => a - b);
    expect(keyMidis).toHaveLength(24);
    expect(keyMidis[0]).toBe(MIDI_LOW);
    expect(keyMidis[23]).toBe(MIDI_HIGH);
    expect(keyMidis).toEqual(Array.from({ length: 24 }, (_, i) => 48 + i));

    const organ = new OrganState();
    const f = organ.step(DT, makeInput({ heldNotes: new Set(keyMidis) }));
    expect(f.soundingNotes).toEqual(keyMidis);

    const organ2 = new OrganState();
    const g = organ2.step(
      DT,
      makeInput({ heldNotes: new Set([47, 72, -1, 128, 60.5, Number.NaN, 50]) }),
    );
    expect(g.soundingNotes).toEqual([50]);
  });

  it('reports activeStops in STOP_NAMES order and ranks = activeStops.length', () => {
    const organ = new OrganState();
    let f = organ.step(DT, makeInput({ userStops: { ...ALL_ON } }));
    expect(f.activeStops).toEqual(['vox', 'unda', 'vitrum', 'tonitrus']);
    expect(f.ranks).toBe(4);

    f = organ.step(DT, makeInput({ userStops: { vox: false, unda: true, vitrum: false, tonitrus: true } }));
    expect(f.activeStops).toEqual(['unda', 'tonitrus']);
    expect(f.ranks).toBe(2);

    f = organ.step(DT, makeInput({ userStops: { ...ALL_OFF } }));
    expect(f.activeStops).toEqual([]);
    expect(f.ranks).toBe(0);

    // activeStops is always a subset of STOP_NAMES in STOP_NAMES order
    for (const name of f.activeStops) expect(STOP_NAMES).toContain(name);
  });

  it('clamps the sluice input to [0, 1]', () => {
    const organ = new OrganState();
    organ.step(DT, makeInput());
    let f = organ.step(DT, makeInput({ sluice: 5 }));
    expect(f.sluice).toBe(1);
    f = organ.step(DT, makeInput({ sluice: -3 }));
    expect(f.sluice).toBe(0);
  });
});

describe('OrganState rank dropouts', () => {
  it('drops Vitrum at W < 25 while notes drain the chest, and restores it at W >= 25', () => {
    const organ = new OrganState();
    const playing = makeInput({ userStops: ALL_ON, heldNotes: HELD_12 });
    let f = organ.step(DT, playing);
    expect(f.activeStops).toEqual(['vox', 'unda', 'vitrum', 'tonitrus']);
    expect(f.ranks).toBe(4);

    let dropped: EngineFrame | null = null;
    for (let i = 0; i < 12000; i++) {
      f = organ.step(DT, playing);
      if (f.wind < 25) {
        dropped = f;
        break;
      }
    }
    expect(dropped).not.toBeNull();
    expect(dropped!.wind).toBeLessThan(25);
    expect(dropped!.activeStops).toEqual(['vox', 'unda', 'tonitrus']);
    expect(dropped!.ranks).toBe(3);
    expect(dropped!.gain).toBeCloseTo(windGain(dropped!.wind), 12);
    expect(dropped!.detuneCents).toBeCloseTo(windDetuneCents(dropped!.wind), 12);
    expect(dropped!.gain).toBeLessThan(1);
    expect(dropped!.detuneCents).toBeLessThan(0);
    expect(dropped!.soundingNotes).toEqual([...HELD_12]);
    expect(dropped!.state).toBe('playing');

    // Release the notes: the chest recovers and Vitrum returns as soon as W >= 25.
    let recovered: EngineFrame | null = null;
    for (let i = 0; i < 12000; i++) {
      f = organ.step(DT, makeInput({ userStops: ALL_ON }));
      if (f.wind >= 25) {
        recovered = f;
        break;
      }
    }
    expect(recovered).not.toBeNull();
    expect(recovered!.wind).toBeGreaterThanOrEqual(25);
    expect(recovered!.activeStops).toEqual(['vox', 'unda', 'vitrum', 'tonitrus']);
    expect(recovered!.ranks).toBe(4);
    expect(recovered!.gain).toBe(1);
    expect(recovered!.detuneCents).toBe(0);
  });

  it('drops Vitrum just below W = 25 and restores it at exactly W = 25', () => {
    const organ = new OrganState();
    organ.step(DT, makeInput());
    organ.windChest.wind = 24.9;
    let f = organ.step(DT, makeInput({ userStops: ALL_ON, heldNotes: HELD_12 }));
    expect(f.wind).toBeLessThan(25);
    expect(f.activeStops).toEqual(['vox', 'unda', 'tonitrus']);
    expect(f.ranks).toBe(3);

    organ.windChest.wind = 25;
    f = organ.step(DT, makeInput({ userStops: ALL_ON }));
    expect(f.wind).toBeGreaterThanOrEqual(25);
    expect(f.activeStops).toEqual(['vox', 'unda', 'vitrum', 'tonitrus']);
    expect(f.ranks).toBe(4);
  });

  it('releases all notes at W <= 2 while keeping ranks listed (Vitrum already out)', () => {
    const organ = new OrganState();
    organ.step(DT, makeInput());
    let f: EngineFrame = organ.getFrame();
    for (let i = 0; i < 20000; i++) {
      f = organ.step(DT, makeInput({ userStops: ALL_ON, heldNotes: HELD_12 }));
      if (f.wind <= 2) break;
    }
    expect(f.wind).toBeLessThanOrEqual(2);
    expect(f.soundingNotes).toEqual([]);
    expect(f.antiphon.notes).toEqual([]);
    expect(f.gain).toBeCloseTo(windGain(f.wind), 12);
    expect(f.detuneCents).toBeCloseTo(windDetuneCents(f.wind), 12);
    expect(f.activeStops).not.toContain('vitrum');
    expect(f.state).toBe('playing');
  });

  it('drops Tonitrus at L >= 0.78 and restores it below 0.78', () => {
    const organ = new OrganState();
    let f = organ.step(DT, makeInput({ userStops: ALL_ON }));
    expect(f.activeStops).toContain('tonitrus');

    let awashFrame: EngineFrame | null = null;
    for (let i = 0; i < 4000; i++) {
      f = organ.step(DT, makeInput({ userStops: ALL_ON, sluice: 1 }));
      if (f.awash) {
        awashFrame = f;
        break;
      }
    }
    expect(awashFrame).not.toBeNull();
    expect(awashFrame!.tide).toBeGreaterThanOrEqual(0.78);
    expect(awashFrame!.drowned).toBe(false);
    expect(awashFrame!.activeStops).toEqual(['vox', 'unda', 'vitrum']);
    expect(awashFrame!.ranks).toBe(3);

    let recovered: EngineFrame | null = null;
    for (let i = 0; i < 4000; i++) {
      f = organ.step(DT, makeInput({ userStops: ALL_ON, pumping: true }));
      if (!f.awash) {
        recovered = f;
        break;
      }
      expect(f.activeStops).not.toContain('tonitrus');
    }
    expect(recovered).not.toBeNull();
    expect(recovered!.tide).toBeLessThan(0.78);
    expect(recovered!.activeStops).toEqual(['vox', 'unda', 'vitrum', 'tonitrus']);
    expect(recovered!.ranks).toBe(4);
  });

  it('drops Tonitrus at exactly L = 0.78 and keeps it just below 0.78', () => {
    const organ = new OrganState();
    organ.step(DT, makeInput());
    organ.hydraulics.level = 0.78;
    let f = organ.step(DT, makeInput({ userStops: ALL_ON }));
    expect(f.tide).toBeGreaterThanOrEqual(0.78);
    expect(f.awash).toBe(true);
    expect(f.activeStops).toEqual(['vox', 'unda', 'vitrum']);
    organ.hydraulics.level = 0.7799;
    f = organ.step(DT, makeInput({ userStops: ALL_ON }));
    expect(f.tide).toBeLessThan(0.78);
    expect(f.awash).toBe(false);
    expect(f.activeStops).toEqual(['vox', 'unda', 'vitrum', 'tonitrus']);
  });
});

describe('OrganState DROWNED', () => {
  it('enters DROWNED at L >= 0.94, auto-closes the sluice, releases notes and keeps Vitrum listed', () => {
    const organ = new OrganState();
    const held = new Set([60, 64]);
    let f = organ.step(DT, makeInput({ userStops: ALL_ON, heldNotes: held }));
    let drownedFrame: EngineFrame | null = null;
    for (let i = 0; i < 6000; i++) {
      f = organ.step(DT, makeInput({ userStops: ALL_ON, heldNotes: held, sluice: 1 }));
      if (f.drowned) {
        drownedFrame = f;
        break;
      }
      expect(f.state).not.toBe('drowned');
    }
    expect(drownedFrame).not.toBeNull();
    expect(drownedFrame!.state).toBe('drowned');
    expect(drownedFrame!.tide).toBeGreaterThanOrEqual(0.94);
    expect(drownedFrame!.sluice).toBe(0);
    expect(drownedFrame!.awash).toBe(true);
    expect(drownedFrame!.lowPassHz).toBe(700);
    expect(organ.undaGain).toBe(0.45);
    expect(drownedFrame!.soundingNotes).toEqual([]);
    // Tonitrus dropped (awash); Vitrum stays in activeStops (runtime dims the glass).
    expect(drownedFrame!.activeStops).toEqual(['vox', 'unda', 'vitrum']);
    expect(drownedFrame!.ranks).toBe(3);

    // While drowned: notes are ignored and the sluice stays shut even if requested open.
    f = organ.step(
      DT,
      makeInput({ userStops: ALL_ON, heldNotes: held, sluice: 1, bellows: true }),
    );
    expect(f.state).toBe('drowned');
    expect(f.soundingNotes).toEqual([]);
    expect(f.sluice).toBe(0);
    expect(f.lowPassHz).toBe(700);
    expect(organ.undaGain).toBe(0.45);
    expect(organ.undaGain).toBe(0.45);
  });

  it('keeps DROWNED until L <= 0.86 (hysteresis), then returns to idle', () => {
    const organ = new OrganState();
    organ.step(DT, makeInput({ userStops: ALL_ON }));
    let f: EngineFrame = organ.getFrame();
    for (let i = 0; i < 6000 && !f.drowned; i++) {
      f = organ.step(DT, makeInput({ userStops: ALL_ON, sluice: 1 }));
    }
    expect(f.drowned).toBe(true);
    expect(f.state).toBe('drowned');

    // Pump with the sluice still requested open: the sluice stays 0 until the clear frame.
    let clearFrame: EngineFrame | null = null;
    for (let i = 0; i < 4000; i++) {
      f = organ.step(DT, makeInput({ userStops: ALL_ON, sluice: 1, pumping: true }));
      if (f.drowned) {
        expect(f.state).toBe('drowned');
        expect(f.sluice).toBe(0);
        expect(f.lowPassHz).toBe(700);
        expect(organ.undaGain).toBe(0.45);
      } else {
        clearFrame = f;
        break;
      }
    }
    expect(clearFrame).not.toBeNull();
    expect(clearFrame!.tide).toBeLessThanOrEqual(0.86);
    expect(clearFrame!.drowned).toBe(false);
    expect(clearFrame!.state).toBe('idle');
    expect(clearFrame!.sluice).toBe(1); // caller's sluice applies again
    expect(clearFrame!.lowPassHz).toBe(20000);
    expect(organ.undaGain).toBe(1);
    expect(clearFrame!.soundingNotes).toEqual([]);

    // Next step with the pump still held is normal input activity (listening).
    f = organ.step(DT, makeInput({ userStops: ALL_ON, sluice: 1, pumping: true }));
    expect(f.state).toBe('listening');
    expect(f.drowned).toBe(false);
    expect(f.lowPassHz).toBe(20000);
  });

  it('returns to playing with held notes on the clear frame, and to idle with none', () => {
    const organ = new OrganState();
    let f = organ.step(DT, makeInput({ userStops: ALL_ON, heldNotes: new Set([60]) }));
    for (let i = 0; i < 6000 && !f.drowned; i++) {
      f = organ.step(DT, makeInput({ userStops: ALL_ON, heldNotes: new Set([60]), sluice: 1 }));
    }
    expect(f.drowned).toBe(true);
    expect(f.soundingNotes).toEqual([]);

    let clearFrame: EngineFrame | null = null;
    for (let i = 0; i < 4000; i++) {
      f = organ.step(DT, makeInput({ userStops: ALL_ON, heldNotes: new Set([60]), pumping: true }));
      if (!f.drowned) {
        clearFrame = f;
        break;
      }
    }
    expect(clearFrame).not.toBeNull();
    expect(clearFrame!.state).toBe('playing');
    expect(clearFrame!.soundingNotes).toEqual([60]);
    expect(clearFrame!.awash).toBe(true);
    expect(clearFrame!.activeStops).toEqual(['vox', 'unda', 'vitrum']);
  });

  it('DROWNED aborts a running Antiphon, clears awaitingSwell and does not resume the score', () => {
    const organ = new OrganState();
    organ.step(DT, makeInput());
    organ.startAntiphon();
    let f = organ.step(DT, makeInput());
    expect(f.state).toBe('antiphon');
    expect(f.antiphon.active).toBe(true);

    f = stepFor(organ, 3);
    expect(f.state).toBe('antiphon');
    expect(f.antiphon.active).toBe(true);
    expect(f.antiphon.beat).toBeGreaterThan(3);

    let drownedFrame: EngineFrame | null = null;
    for (let i = 0; i < 6000; i++) {
      f = organ.step(DT, makeInput({ sluice: 1 }));
      if (f.drowned) {
        drownedFrame = f;
        break;
      }
    }
    expect(drownedFrame).not.toBeNull();
    expect(drownedFrame!.state).toBe('drowned');
    expect(drownedFrame!.antiphon.active).toBe(false);
    expect(drownedFrame!.antiphon.completed).toBe(false);
    expect(drownedFrame!.antiphon.awaitingSwell).toBe(false);
    expect(drownedFrame!.antiphon.notes).toEqual([]);
    expect(drownedFrame!.antiphon.beat).toBe(0);
    expect(drownedFrame!.soundingNotes).toEqual([]);
    expect(drownedFrame!.awaitingSwell).toBe(false);
    expect(drownedFrame!.lowPassHz).toBe(700);

    // startAntiphon is ignored while DROWNED.
    organ.startAntiphon();
    f = organ.step(DT, makeInput({ sluice: 1 }));
    expect(f.state).toBe('drowned');
    expect(f.antiphon.active).toBe(false);

    // stopAntiphon is ignored while DROWNED.
    organ.stopAntiphon();
    f = organ.step(DT, makeInput({ sluice: 1 }));
    expect(f.state).toBe('drowned');
    expect(f.drowned).toBe(true);

    // Pump clear: returns to idle, Antiphon stays off, awaitingSwell stays false.
    let clearFrame: EngineFrame | null = null;
    for (let i = 0; i < 4000; i++) {
      f = organ.step(DT, makeInput({ sluice: 1, pumping: true }));
      if (!f.drowned) {
        clearFrame = f;
        break;
      }
    }
    expect(clearFrame).not.toBeNull();
    expect(clearFrame!.state).toBe('idle');
    expect(clearFrame!.antiphon.active).toBe(false);
    expect(clearFrame!.antiphon.completed).toBe(false);
    expect(clearFrame!.awaitingSwell).toBe(false);

    f = stepFor(organ, 5, makeInput({ pumping: true }));
    expect(f.antiphon.active).toBe(false);
    expect(f.awaitingSwell).toBe(false);
    expect(f.swellsCompleted).toBe(0);
    expect(f.drowned).toBe(false);
  });

  it('DROWNED clears awaitingSwell when the tide rises after an incomplete swell', () => {
    const organ = new OrganState();
    organ.step(DT, makeInput());
    organ.startAntiphon();
    let f = organ.step(DT, makeInput());
    expect(f.state).toBe('antiphon');

    // Keep the wind low with many held notes until the Antiphon ends.
    for (let i = 0; i < 10000 && organ.getFrame().state === 'antiphon'; i++) {
      f = organ.step(DT, makeInput({ heldNotes: HELD_12 }));
    }
    expect(f.antiphon.completed).toBe(true);
    expect(f.awaitingSwell).toBe(true);
    expect(f.swellsCompleted).toBe(0);

    // Now flood the crypt before wind recovers.
    let drownedFrame: EngineFrame | null = null;
    for (let i = 0; i < 8000; i++) {
      f = organ.step(DT, makeInput({ heldNotes: HELD_12, sluice: 1 }));
      if (f.drowned) {
        drownedFrame = f;
        break;
      }
    }
    expect(drownedFrame).not.toBeNull();
    expect(drownedFrame!.state).toBe('drowned');
    expect(drownedFrame!.awaitingSwell).toBe(false);
    expect(drownedFrame!.antiphon.awaitingSwell).toBe(false);
    expect(drownedFrame!.swellsCompleted).toBe(0);

    // Release notes and pump clear; wind recovers but the pending swell was cancelled.
    for (let i = 0; i < 4000; i++) {
      f = organ.step(DT, makeInput({ pumping: true }));
      if (!f.drowned) break;
    }
    f = stepFor(organ, 10, makeInput());
    expect(f.wind).toBeGreaterThanOrEqual(50);
    expect(f.state).not.toBe('greatSwell');
    expect(f.swellsCompleted).toBe(0);
  });
});

describe('OrganState Antiphon', () => {
  it('startAntiphon is a request applied on the next step and locks the stop knobs', () => {
    const organ = new OrganState();
    organ.step(DT, makeInput());
    organ.startAntiphon();
    expect(organ.getFrame().state).toBe('idle');
    expect(organ.getFrame().antiphon.active).toBe(false);

    const lockedStops: StopSet = { vox: false, unda: false, vitrum: true, tonitrus: true };
    let f = organ.step(DT, makeInput({ userStops: lockedStops }));
    expect(f.state).toBe('antiphon');
    expect(f.antiphon.active).toBe(true);
    expect(f.antiphon.beat).toBeCloseTo(DT, 12);
    expect(f.antiphon.completed).toBe(false);
    expect(f.antiphon.awaitingSwell).toBe(false);
    expect(f.antiphon.notes).toEqual([50]);
    expect(f.soundingNotes).toEqual([50]); // D3
    expect(f.activeStops).toEqual(['vox']); // cue for phrase 1; user knobs locked out

    // phrase 1 through beat 12
    f = stepFor(organ, 0.5, makeInput({ userStops: lockedStops }));
    expect(f.antiphon.beat).toBeCloseTo(0.5 + DT, 12);
    expect(f.activeStops).toEqual(['vox']);
    expect(f.soundingNotes).toEqual([50]);

    // phrase 2 (beat 12): vox + unda
    f = stepFor(organ, 11.5, makeInput({ userStops: lockedStops }));
    expect(f.antiphon.beat).toBeGreaterThanOrEqual(12);
    expect(f.antiphon.beat).toBeLessThan(12.1);
    expect(f.activeStops).toEqual(['vox', 'unda']);
    expect(f.antiphon.notes).toEqual([60]); // C4

    // phrase 3 (beat 24): + vitrum
    f = stepFor(organ, 12, makeInput({ userStops: lockedStops }));
    expect(f.antiphon.beat).toBeGreaterThanOrEqual(24);
    expect(f.antiphon.beat).toBeLessThan(24.1);
    expect(f.activeStops).toEqual(['vox', 'unda', 'vitrum']);
    expect(f.antiphon.notes).toEqual([50]); // D3

    // phrase 4 (beat 36): all four ranks, final chord
    f = stepFor(organ, 12, makeInput({ userStops: lockedStops }));
    expect(f.antiphon.beat).toBeGreaterThanOrEqual(36);
    expect(f.antiphon.beat).toBeLessThan(36.1);
    expect(f.activeStops).toEqual(['vox', 'unda', 'vitrum', 'tonitrus']);
    expect(f.antiphon.notes).toEqual([50, 57, 62, 65]);
    expect(f.soundingNotes).toEqual([50, 57, 62, 65]);
  });

  it('runs for 48 s and enters the Great Swell when W >= 50 and L <= 0.85', () => {
    const organ = new OrganState();
    organ.step(DT, makeInput());
    organ.startAntiphon();
    let f = organ.step(DT, makeInput());
    expect(f.state).toBe('antiphon');
    expect(f.antiphon.active).toBe(true);

    // 47.5 s later (5701 antiphon steps) it is still running
    f = stepFor(organ, 47.5);
    expect(f.state).toBe('antiphon');
    expect(f.antiphon.active).toBe(true);
    expect(f.antiphon.completed).toBe(false);
    expect(f.swellsCompleted).toBe(0);

    let remainingSteps = 0;
    while (organ.getFrame().state === 'antiphon' && remainingSteps < 1000) {
      f = organ.step(DT, makeInput());
      remainingSteps++;
    }
    expect(remainingSteps).toBe(59);
    expect((5701 + remainingSteps) * DT).toBeCloseTo(48, 9);

    expect(f.wind).toBeGreaterThanOrEqual(50);
    expect(f.tide).toBeLessThanOrEqual(0.85);
    expect(f.state).toBe('greatSwell');
    expect(f.swellsCompleted).toBe(1);
    expect(f.greatSwellRemaining).toBe(6);
    expect(f.awaitingSwell).toBe(false);
    expect(f.antiphon.active).toBe(false);
    expect(f.antiphon.completed).toBe(true);
    expect(f.antiphon.awaitingSwell).toBe(false);
    expect(f.antiphon.notes).toEqual([]);
    expect(f.antiphon.beat).toBe(48);
    expect(f.soundingNotes).toEqual([50, 57, 62, 65]);
    expect(f.activeStops).toEqual(['vox', 'unda', 'vitrum', 'tonitrus']);
    expect(f.ranks).toBe(4);

    // 5.9 s later still in the swell, no duplicate increment
    f = stepFor(organ, 5.9);
    expect(f.state).toBe('greatSwell');
    expect(f.greatSwellRemaining).toBeCloseTo(0.1, 9);
    expect(f.swellsCompleted).toBe(1);
    expect(f.soundingNotes).toEqual([50, 57, 62, 65]);

    // after 6 s total the chord releases, stops restore to the visitor's stops
    f = stepFor(organ, 0.1);
    expect(f.state).toBe('idle');
    expect(f.greatSwellRemaining).toBe(0);
    expect(f.swellsCompleted).toBe(1);
    expect(f.soundingNotes).toEqual([]);
    expect(f.activeStops).toEqual(['vox', 'unda']);
    expect(f.ranks).toBe(2);
    expect(f.antiphon.active).toBe(false);
    expect(f.antiphon.completed).toBe(true);

    // no duplicate swell increment afterwards
    f = stepFor(organ, 5);
    expect(f.swellsCompleted).toBe(1);
    expect(f.state).toBe('idle');
  });

  it('sustains the final chord during the Great Swell and merges held notes', () => {
    const organ = new OrganState();
    organ.step(DT, makeInput());
    let f = startAndReachSwell(organ);
    expect(f.state).toBe('greatSwell');
    expect(f.soundingNotes).toEqual([50, 57, 62, 65]);

    f = organ.step(DT, makeInput({ heldNotes: new Set([50, 60, 62]) }));
    expect(f.state).toBe('greatSwell');
    expect(f.soundingNotes).toEqual([50, 57, 60, 62, 65]);
    expect(f.antiphon.notes).toEqual([]);

    // releasing the manual notes keeps the final chord sounding
    f = organ.step(DT, makeInput());
    expect(f.soundingNotes).toEqual([50, 57, 62, 65]);
  });

  it('sustains held notes at the end of the Great Swell as listening, then playing', () => {
    const organ = new OrganState();
    organ.step(DT, makeInput());
    startAndReachSwell(organ);
    const held = new Set([60]);
    // hold a note for the final 6 s
    let f = stepFor(organ, 6, makeInput({ heldNotes: held }));
    expect(f.state).toBe('listening');
    expect(f.soundingNotes).toEqual([60]);
    expect(f.greatSwellRemaining).toBe(0);
    f = organ.step(DT, makeInput({ heldNotes: held }));
    expect(f.state).toBe('playing');
    expect(f.soundingNotes).toEqual([60]);
  });

  it('sets awaitingSwell when the Antiphon ends with W < 50 and enters the Great Swell on wind recovery', () => {
    const organ = new OrganState();
    let f = organ.step(DT, makeInput({ heldNotes: HELD_12 }));
    organ.startAntiphon();
    f = organ.step(DT, makeInput({ heldNotes: HELD_12 }));
    expect(f.state).toBe('antiphon');
    let steps = 0;
    while (organ.getFrame().state === 'antiphon' && steps < 10000) {
      f = organ.step(DT, makeInput({ heldNotes: HELD_12 }));
      steps++;
    }
    expect(f.state).not.toBe('greatSwell');
    expect(f.state).toBe('listening'); // manual notes still held
    expect(f.wind).toBeLessThan(50);
    expect(f.swellsCompleted).toBe(0);
    expect(f.antiphon.active).toBe(false);
    expect(f.antiphon.completed).toBe(true);
    expect(f.antiphon.awaitingSwell).toBe(true);
    expect(f.awaitingSwell).toBe(true);
    expect(f.greatSwellRemaining).toBe(0);
    expect(f.soundingNotes).toEqual([...HELD_12]);

    // Release the notes: W recovers and the Great Swell starts as soon as W >= 50, L <= 0.85.
    let triggered: EngineFrame | null = null;
    for (let i = 0; i < 4000; i++) {
      f = organ.step(DT, makeInput());
      if (f.state === 'greatSwell') {
        triggered = f;
        break;
      }
    }
    expect(triggered).not.toBeNull();
    expect(triggered!.wind).toBeGreaterThanOrEqual(50);
    expect(triggered!.tide).toBeLessThanOrEqual(0.85);
    expect(triggered!.swellsCompleted).toBe(1);
    expect(triggered!.awaitingSwell).toBe(false);
    expect(triggered!.antiphon.awaitingSwell).toBe(false);
    expect(triggered!.greatSwellRemaining).toBe(6);
    expect(triggered!.soundingNotes).toEqual([50, 57, 62, 65]);
    expect(triggered!.antiphon.completed).toBe(true);
  });

  it('waits for L <= 0.85 before entering the Great Swell', () => {
    const organ = new OrganState();
    organ.step(DT, makeInput());
    organ.startAntiphon();
    let f = organ.step(DT, makeInput());
    expect(f.state).toBe('antiphon');

    // Run to just before the beat-48 release with plenty of wind.
    f = stepFor(organ, 47.9);
    expect(f.state).toBe('antiphon');

    // Force a high-but-not-drowned tide and ample wind right before release.
    organ.hydraulics.level = 0.9;
    organ.hydraulics.drowned = false;
    organ.windChest.wind = 80;

    f = stepFor(organ, 0.1);
    expect(f.wind).toBeGreaterThanOrEqual(50);
    expect(f.tide).toBeGreaterThan(0.85);
    expect(f.drowned).toBe(false);
    expect(f.state).not.toBe('greatSwell');
    expect(f.antiphon.completed).toBe(true);
    expect(f.awaitingSwell).toBe(true);
    expect(f.swellsCompleted).toBe(0);

    // Pumping the crypt down to <= 0.85 triggers the swell.
    let triggered: EngineFrame | null = null;
    for (let i = 0; i < 2000; i++) {
      f = organ.step(DT, makeInput({ pumping: true }));
      if (f.state === 'greatSwell') {
        triggered = f;
        break;
      }
    }
    expect(triggered).not.toBeNull();
    expect(triggered!.tide).toBeLessThanOrEqual(0.85);
    expect(triggered!.swellsCompleted).toBe(1);
    expect(triggered!.awaitingSwell).toBe(false);
    expect(triggered!.greatSwellRemaining).toBe(6);
  });

  it('stopAntiphon clears awaitingSwell and prevents a delayed Great Swell', () => {
    const organ = new OrganState();
    let f = organ.step(DT, makeInput({ heldNotes: HELD_12 }));
    organ.startAntiphon();
    f = organ.step(DT, makeInput({ heldNotes: HELD_12 }));
    expect(f.state).toBe('antiphon');
    for (let i = 0; i < 10000 && organ.getFrame().state === 'antiphon'; i++) {
      f = organ.step(DT, makeInput({ heldNotes: HELD_12 }));
    }
    expect(f.awaitingSwell).toBe(true);

    organ.stopAntiphon();
    const immediate = organ.getFrame();
    expect(immediate.awaitingSwell).toBe(false);
    expect(immediate.antiphon.awaitingSwell).toBe(false);
    expect(immediate.swellsCompleted).toBe(0);

    // Release notes: wind recovers above 50, but no swell is pending any more.
    f = stepFor(organ, 15);
    expect(f.wind).toBeGreaterThanOrEqual(50);
    expect(f.state).not.toBe('greatSwell');
    expect(f.swellsCompleted).toBe(0);
    expect(f.awaitingSwell).toBe(false);
  });

  it('stopAntiphon mid-score restores the visitor stops and releases the score notes', () => {
    const organ = new OrganState();
    organ.step(DT, makeInput());
    const userStops: StopSet = { vox: false, unda: true, vitrum: true, tonitrus: false };
    organ.startAntiphon();
    let f = organ.step(DT, makeInput({ userStops }));
    expect(f.state).toBe('antiphon');
    expect(f.activeStops).toEqual(['vox']); // locked cue, not userStops
    expect(f.soundingNotes).toEqual([50]);

    f = stepFor(organ, 1, makeInput({ userStops }));
    expect(f.activeStops).toEqual(['vox']);
    expect(f.soundingNotes).toEqual([50]);
    expect(f.antiphon.active).toBe(true);

    organ.stopAntiphon();
    const immediate = organ.getFrame();
    expect(immediate.state).toBe('idle');
    expect(immediate.antiphon.active).toBe(false);
    expect(immediate.antiphon.completed).toBe(false);
    expect(immediate.antiphon.notes).toEqual([]);
    expect(immediate.soundingNotes).toEqual([]);
    expect(immediate.activeStops).toEqual(['unda', 'vitrum']);

    f = organ.step(DT, makeInput({ userStops }));
    expect(f.state).toBe('idle');
    expect(f.activeStops).toEqual(['unda', 'vitrum']);
    expect(f.ranks).toBe(2);
    expect(f.soundingNotes).toEqual([]);
    expect(f.antiphon.active).toBe(false);
    expect(f.swellsCompleted).toBe(0);
  });

  it('stopAntiphon cancels a pending start request', () => {
    const organ = new OrganState();
    organ.step(DT, makeInput());
    organ.startAntiphon();
    organ.stopAntiphon();
    const f = organ.step(DT, makeInput());
    expect(f.state).toBe('idle');
    expect(f.antiphon.active).toBe(false);
  });

  it('stopAntiphon is ignored during the Great Swell', () => {
    const organ = new OrganState();
    organ.step(DT, makeInput());
    let f = startAndReachSwell(organ);
    expect(f.state).toBe('greatSwell');

    organ.stopAntiphon();
    f = organ.step(DT, makeInput());
    expect(f.state).toBe('greatSwell');
    expect(f.greatSwellRemaining).toBeCloseTo(6 - DT, 9);
    expect(f.swellsCompleted).toBe(1);
    expect(f.soundingNotes).toEqual([50, 57, 62, 65]);
  });

  it('startAntiphon is ignored while loading, in error, during the Great Swell and while already running', () => {
    // loading
    const loading = new OrganState();
    loading.startAntiphon();
    let f = loading.step(DT, makeInput());
    expect(f.state).toBe('idle');
    expect(f.antiphon.active).toBe(false);

    // already running: a second request does not restart the beat
    const organ = new OrganState();
    organ.step(DT, makeInput());
    organ.startAntiphon();
    f = organ.step(DT, makeInput());
    expect(f.state).toBe('antiphon');
    f = stepFor(organ, 2);
    const beatBefore = organ.getFrame().antiphon.beat;
    organ.startAntiphon();
    f = organ.step(DT, makeInput());
    expect(f.state).toBe('antiphon');
    expect(f.antiphon.beat).toBeGreaterThan(beatBefore);
    expect(f.antiphon.active).toBe(true);
    expect(f.swellsCompleted).toBe(0);

    // great swell
    const swell = new OrganState();
    swell.step(DT, makeInput());
    startAndReachSwell(swell);
    swell.startAntiphon();
    f = swell.step(DT, makeInput());
    expect(f.state).toBe('greatSwell');
    expect(f.antiphon.active).toBe(false);

    // error
    const errored = new OrganState();
    errored.step(DT, makeInput());
    errored.triggerError('no webgl2');
    errored.startAntiphon();
    f = errored.step(DT, makeInput());
    expect(f.state).toBe('error');
    expect(f.antiphon.active).toBe(false);
  });
});

describe('OrganState error state', () => {
  it('triggerError enters a terminal error state and stops all sound', () => {
    const organ = new OrganState();
    let f = organ.step(DT, makeInput({ heldNotes: new Set([60]) }));
    expect(f.state).toBe('playing');
    expect(f.soundingNotes).toEqual([60]);

    organ.startAntiphon();
    f = organ.step(DT, makeInput({ heldNotes: new Set([60]) }));
    expect(f.state).toBe('antiphon');
    expect(f.soundingNotes).toEqual([50, 60]); // score D3 + held C4
    expect(f.antiphon.active).toBe(true);

    organ.triggerError('no webgl2');
    const err = organ.getFrame();
    expect(err.state).toBe('error');
    expect(err.soundingNotes).toEqual([]);
    expect(err.antiphon.active).toBe(false);
    expect(err.antiphon.notes).toEqual([]);
    expect(organ.state).toBe('error');
    expect(organ.errorMessage).toBe('no webgl2');

    // stays in error for every later step, with sound released
    f = stepFor(organ, 1, makeInput({ heldNotes: new Set([60]), bellows: true }));
    expect(f.state).toBe('error');
    expect(f.soundingNotes).toEqual([]);
    expect(f.antiphon.active).toBe(false);
    expect(f.t).toBeGreaterThan(err.t);

    organ.startAntiphon();
    f = organ.step(DT, makeInput());
    expect(f.state).toBe('error');
    expect(f.antiphon.active).toBe(false);
  });
});

describe('OrganState determinism and invariants', () => {
  it('is deterministic across repeated fixed-step runs', () => {
    const run = (): EngineFrame[] => {
      const organ = new OrganState();
      const frames: EngineFrame[] = [];
      for (let i = 0; i < 1800; i++) {
        const held = new Set<number>();
        if (i % 5 === 0) held.add(48 + (i % 24));
        if (i % 7 === 0) held.add(60);
        if (i === 60) organ.startAntiphon();
        if (i === 1500) organ.stopAntiphon();
        frames.push(
          organ.step(
            DT,
            makeInput({
              heldNotes: held,
              userStops: i % 400 < 200 ? { ...DEFAULT_USER_STOPS } : ALL_ON,
              bellows: i % 11 < 4,
              sluice: i % 300 < 120 ? 1 : 0,
              pumping: i % 300 >= 200 && i % 300 < 260,
            }),
          ),
        );
      }
      return frames;
    };
    const a = run();
    const b = run();
    expect(a).toHaveLength(1800);
    expect(a).toEqual(b);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('keeps the frame invariants across a varied fixed-step run', () => {
    const organ = new OrganState();
    for (let i = 0; i < 2400; i++) {
      const held = new Set<number>([48, 50 + (i % 12)]);
      const f = organ.step(
        DT,
        makeInput({
          heldNotes: held,
          userStops: i % 200 < 100 ? ALL_ON : DEFAULT_USER_STOPS,
          bellows: i % 17 === 0,
          sluice: i % 500 < 250 ? 1 : 0,
          pumping: i % 500 >= 350 && i % 500 < 420,
        }),
      );

      expect(f.wind).toBeGreaterThanOrEqual(0);
      expect(f.wind).toBeLessThanOrEqual(100);
      expect(f.tide).toBeGreaterThanOrEqual(0);
      expect(f.tide).toBeLessThanOrEqual(1);
      expect(f.gain).toBeCloseTo(windGain(f.wind), 12);
      expect(f.detuneCents).toBeCloseTo(windDetuneCents(f.wind), 12);
      expect(f.governorThrottled).toBe(f.wind >= 96);
      expect(f.lowPassHz).toBe(f.drowned ? 700 : 20000);
      expect(organ.undaGain).toBe(f.drowned ? 0.45 : 1);
      expect(f.ranks).toBe(f.activeStops.length);
      expect(f.awaitingSwell).toBe(f.antiphon.awaitingSwell);

      if (f.drowned) {
        expect(f.state).toBe('drowned');
        expect(f.soundingNotes).toEqual([]);
        expect(f.sluice).toBe(0);
        expect(f.antiphon.active).toBe(false);
        expect(f.antiphon.notes).toEqual([]);
      }
      if (f.antiphon.active) {
        expect(f.antiphon.beat).toBeLessThanOrEqual(48);
        expect(f.antiphon.notes).toEqual(activeNotesAtBeat(f.antiphon.beat));
        if (f.wind > 2) {
          for (const midi of f.antiphon.notes) expect(f.soundingNotes).toContain(midi);
        }
      } else {
        expect(f.antiphon.notes).toEqual([]);
      }
      if (f.wind <= 2) expect(f.soundingNotes).toEqual([]);
      if (f.wind < 25) expect(f.activeStops).not.toContain('vitrum');
      if (f.tide >= 0.78) {
        expect(f.awash).toBe(true);
        expect(f.activeStops).not.toContain('tonitrus');
      } else {
        expect(f.awash).toBe(false);
      }

      // activeStops in STOP_NAMES order, no duplicates
      const order = f.activeStops.map((name) => STOP_NAMES.indexOf(name));
      expect(order).toEqual([...order].sort((a, b) => a - b));
      expect(new Set(f.activeStops).size).toBe(f.activeStops.length);

      // soundingNotes sorted, unique, within the manual range
      expect(f.soundingNotes).toEqual([...new Set(f.soundingNotes)].sort((a, b) => a - b));
      for (const midi of f.soundingNotes) {
        expect(midi).toBeGreaterThanOrEqual(48);
        expect(midi).toBeLessThanOrEqual(71);
      }
    }
  });

  it('can be constructed with initial overrides', () => {
    const organ = new OrganState({
      wind: 30,
      tide: 0.5,
      userStops: { vitrum: true },
    });
    const f = organ.getFrame();
    expect(f.wind).toBe(30);
    expect(f.tide).toBe(0.5);
    expect(f.activeStops).toEqual(['vox', 'unda', 'vitrum']);
    expect(organ.windChest).toBeInstanceOf(WindChest);
  });
});
