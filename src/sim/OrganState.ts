// Aggregate organ state machine for ANTIPHON: The Drowned Organ.
// Pure TypeScript. No DOM, WebGL, Web Audio, timers or randomness.
//
// Priority (see contracts.STATE_PRIORITY):
//   error > loading > drowned > greatSwell > antiphon > playing > listening > idle
//
// Fixed-step friendly: every call to step(dt, input) advances the whole simulation by
// the clamped dt (the runtime calls it at 1/120 s). Time only advances by simulated dt.

import {
  DEFAULT_USER_STOPS,
  MIDI_HIGH,
  MIDI_LOW,
  STOP_NAMES,
  type AntiphonFrame,
  type EngineFrame,
  type EngineInput,
  type OrganStateName,
  type StopName,
  type StopSet,
} from './contracts';
import {
  activeNotesAtBeat,
  ANTIPHON_BEATS,
  ANTIPHON_BPM,
  stopsAtBeat,
} from './AntiphonScore';
import {
  WIND_DEFAULT,
  WIND_GOVERNOR_THROTTLE,
  WIND_MAX,
  WIND_MIN,
  WIND_SILENT_AT,
  WIND_VITRUM_DROPOUT,
  WindChest,
  windDetuneCents,
  windGain,
} from './WindChest';
import {
  TIDE_AWASH_LEVEL,
  TIDE_DEFAULT_LEVEL,
  TIDE_LOWPASS_DROWNED_HZ,
  TIDE_LOWPASS_NORMAL_HZ,
  TIDE_UNDA_GAIN_DROWNED,
  TIDE_UNDA_GAIN_NORMAL,
  TideHydraulics,
} from './TideHydraulics';

/** Final chord of the Antiphon / Great Swell: D3 A3 D4 F4. */
export const FINAL_CHORD: readonly number[] = Object.freeze([50, 57, 62, 65]);
export const GREAT_SWELL_CHORD: readonly number[] = FINAL_CHORD;

/** Great Swell length in simulated seconds. */
export const GREAT_SWELL_DURATION_S = 6;
/** Great Swell needs wind >= 50 ... */
export const GREAT_SWELL_MIN_WIND = 50;
/** ... and tide <= 0.85. */
export const GREAT_SWELL_MAX_TIDE = 0.85;

export interface OrganStateOptions {
  wind?: number;
  tide?: number;
  userStops?: Partial<StopSet>;
}

const ALL_STOPS: StopSet = Object.freeze({ vox: true, unda: true, vitrum: true, tonitrus: true });

const EMPTY_INPUT: EngineInput = Object.freeze({
  heldNotes: new Set<number>(),
  userStops: DEFAULT_USER_STOPS,
  bellows: false,
  sluice: 0,
  pumping: false,
});

function isPlayableMidi(midi: number): boolean {
  return Number.isInteger(midi) && midi >= MIDI_LOW && midi <= MIDI_HIGH;
}

function normalizeStops(stops: Partial<StopSet> | undefined): StopSet {
  return {
    vox: Boolean(stops?.vox),
    unda: Boolean(stops?.unda),
    vitrum: Boolean(stops?.vitrum),
    tonitrus: Boolean(stops?.tonitrus),
  };
}

function stopSetsEqual(a: StopSet, b: StopSet): boolean {
  return a.vox === b.vox && a.unda === b.unda && a.vitrum === b.vitrum && a.tonitrus === b.tonitrus;
}

function noteSetsEqual(a: ReadonlySet<number>, b: ReadonlySet<number>): boolean {
  if (a.size !== b.size) return false;
  for (const note of a) {
    if (!b.has(note)) return false;
  }
  return true;
}

function uniqueSorted(values: readonly number[]): number[] {
  return [...new Set(values)].sort((a, b) => a - b);
}

export class OrganState {
  readonly windChest: WindChest;
  readonly hydraulics: TideHydraulics;

  private stateName: OrganStateName = 'loading';
  private simTime = 0;

  // Visitor stop knobs (remembered even while the Antiphon locks them).
  private userStops: StopSet;
  private heldSnapshot: Set<number> = new Set();
  private lastSluice = 0;

  // Antiphon.
  private antiphonRunning = false;
  private beatPosition = 0;
  private antiphonWaiting = false;
  private antiphonDone = false;
  private pendingAntiphonStart = false;
  private autoNotes: number[] = [];

  // Great Swell.
  private remainingSwellSeconds = 0;
  private completedSwells = 0;

  // Last computed frame fields.
  private soundingNotes: number[] = [];
  private activeStopsList: StopName[] = [];
  private ranksCount = 0;
  private gainValue = 1;
  private detuneValue = 0;
  private lowPassValue: number = TIDE_LOWPASS_NORMAL_HZ;
  private governorFlag = false;
  private sluiceOpening = 0;
  private drownedFlag = false;
  private awashFlag = false;
  private errorDetail: string | null = null;

  constructor(options: OrganStateOptions = {}) {
    this.windChest = new WindChest(options.wind ?? WIND_DEFAULT);
    this.hydraulics = new TideHydraulics(options.tide ?? TIDE_DEFAULT_LEVEL);
    this.userStops = normalizeStops({
      vox: options.userStops?.vox ?? DEFAULT_USER_STOPS.vox,
      unda: options.userStops?.unda ?? DEFAULT_USER_STOPS.unda,
      vitrum: options.userStops?.vitrum ?? DEFAULT_USER_STOPS.vitrum,
      tonitrus: options.userStops?.tonitrus ?? DEFAULT_USER_STOPS.tonitrus,
    });
    this.refreshDerived();
  }

  // ---- Read-only conveniences -------------------------------------------------

  get state(): OrganStateName {
    return this.stateName;
  }

  get wind(): number {
    return this.windChest.wind;
  }

  /** Debug / test hook: force the wind level (clamped to [0, 100]) and refresh the frame view. */
  set wind(value: number) {
    if (!Number.isFinite(value)) return;
    this.windChest.wind = Math.min(WIND_MAX, Math.max(WIND_MIN, value));
    this.refreshDerived();
  }

  get tideLevel(): number {
    return this.hydraulics.level;
  }

  get antiphonActive(): boolean {
    return this.antiphonRunning;
  }

  get antiphonBeat(): number {
    return this.beatPosition;
  }

  get awaitingSwell(): boolean {
    return this.antiphonWaiting;
  }

  get greatSwellRemaining(): number {
    return this.remainingSwellSeconds;
  }

  get swellsCompleted(): number {
    return this.completedSwells;
  }

  get drowned(): boolean {
    return this.drownedFlag;
  }

  get errorMessage(): string | null {
    return this.errorDetail;
  }

  /** Unda mix multiplier for the audio engine: 1 normally, 0.45 while DROWNED. */
  get undaGain(): number {
    return this.drownedFlag ? TIDE_UNDA_GAIN_DROWNED : TIDE_UNDA_GAIN_NORMAL;
  }

  // ---- Public controls -------------------------------------------------------

  /**
   * Request the Antiphon. Ignored while loading, in error, DROWNED, in the Great
   * Swell, or while it is already running. Applied on the next step: state becomes
   * 'antiphon' at beat 0, awaitingSwell/completed are cleared and the stop knobs lock.
   */
  startAntiphon(): void {
    if (
      this.stateName === 'loading' ||
      this.stateName === 'error' ||
      this.stateName === 'drowned' ||
      this.stateName === 'greatSwell' ||
      this.stateName === 'antiphon' ||
      this.antiphonRunning
    ) {
      return;
    }
    this.pendingAntiphonStart = true;
  }

  /**
   * Stop the Antiphon and/or a pending Great Swell wait. Releases the score's notes,
   * restores the visitor's stops and returns to idle if the score was running.
   * Ignored while DROWNED, in the Great Swell, loading or in error.
   */
  stopAntiphon(): void {
    if (
      this.stateName === 'greatSwell' ||
      this.stateName === 'drowned' ||
      this.stateName === 'error' ||
      this.stateName === 'loading'
    ) {
      return;
    }
    this.pendingAntiphonStart = false;
    this.antiphonWaiting = false;
    this.autoNotes = [];
    if (this.stateName === 'antiphon' || this.antiphonRunning) {
      this.stateName = 'idle';
      this.antiphonRunning = false;
      this.antiphonDone = false;
      this.beatPosition = 0;
    }
    this.refreshDerived();
  }

  /**
   * Terminal failure state (WebGL2/asset failure). Stops all sound and stays in
   * 'error' for every later step.
   */
  triggerError(message?: string): void {
    this.stateName = 'error';
    this.errorDetail = message ?? null;
    this.antiphonRunning = false;
    this.antiphonWaiting = false;
    this.pendingAntiphonStart = false;
    this.autoNotes = [];
    this.remainingSwellSeconds = 0;
    this.refreshDerived();
    this.soundingNotes = [];
  }

  // ---- Simulation -------------------------------------------------------------

  /**
   * Advance the whole organ by dt seconds (dt clamped to >= 0).
   * The first step with dt > 0 moves 'loading' -> 'idle'.
   */
  step(dt: number, input: EngineInput = EMPTY_INPUT): EngineFrame {
    const stepDt = Number.isFinite(dt) ? Math.max(0, dt) : 0;

    if (this.stateName === 'error') {
      this.simTime += stepDt;
      this.soundingNotes = [];
      return this.getFrame();
    }

    // No simulated time: refresh the derived view of the current state, no transitions.
    if (stepDt <= 0) {
      this.refreshDerived();
      return this.getFrame();
    }

    if (this.stateName === 'loading') {
      this.stateName = 'idle';
    }

    this.simTime += stepDt;

    const source = input ?? EMPTY_INPUT;
    const heldNotes: ReadonlySet<number> = source.heldNotes ?? EMPTY_INPUT.heldNotes;
    const userStops = normalizeStops(source.userStops ?? DEFAULT_USER_STOPS);
    const bellows = Boolean(source.bellows);
    const pumping = Boolean(source.pumping);
    const requestedSluice = Number.isFinite(source.sluice) ? source.sluice : 0;

    const stopChanged = !stopSetsEqual(userStops, this.userStops);
    const sluiceChanged = Math.abs(requestedSluice - this.lastSluice) > 1e-9;
    const heldChanged = !noteSetsEqual(heldNotes, this.heldSnapshot);

    const manualHeld = [...heldNotes].filter(isPlayableMidi).sort((a, b) => a - b);

    this.userStops = userStops;
    this.heldSnapshot = new Set(heldNotes);
    this.lastSluice = requestedSluice;

    // 1. Tide hydraulics. The gate auto-closes inside TideHydraulics while DROWNED.
    const tideStep = this.hydraulics.step(stepDt, { sluice: requestedSluice, pumping });
    this.sluiceOpening = tideStep.sluice;
    this.drownedFlag = tideStep.drowned;
    this.awashFlag = tideStep.awash;
    const level = tideStep.level;

    // 2. DROWNED outranks every playable state. It releases all notes, aborts the
    //    Antiphon (never resumed) and cancels any pending Great Swell wait.
    let returnedFromDrowned = false;
    if (this.drownedFlag) {
      if (!this.antiphonDone) this.beatPosition = 0;
      this.antiphonRunning = false;
      this.antiphonWaiting = false;
      this.pendingAntiphonStart = false;
      this.autoNotes = [];
      this.remainingSwellSeconds = 0;
      this.stateName = 'drowned';
    } else if (this.stateName === 'drowned') {
      // Hysteresis cleared at L <= 0.86: return to idle (normal transitions resume next step).
      this.stateName = 'idle';
      returnedFromDrowned = true;
    }

    // 3. Apply a pending Antiphon start request (never while DROWNED / Great Swell).
    if (this.pendingAntiphonStart) {
      this.pendingAntiphonStart = false;
      if (
        !this.drownedFlag &&
        this.stateName !== 'greatSwell' &&
        this.stateName !== 'antiphon'
      ) {
        this.stateName = 'antiphon';
        this.antiphonRunning = true;
        this.beatPosition = 0;
        this.antiphonDone = false;
        this.antiphonWaiting = false;
      }
    }

    // 4. Wind demand for this step from the music sounding at its start.
    const preWind = this.windChest.wind;
    const preNotes = preWind <= WIND_SILENT_AT ? [] : this.intendedNotes(manualHeld);
    const preStops = this.dropoutStops(this.intendedStops(), preWind, level);
    const preRanks = STOP_NAMES.filter((name) => preStops[name]).length;

    const windStep = this.windChest.step(stepDt, {
      tide: level,
      notes: preNotes.length,
      ranks: preRanks,
      bellows,
    });
    const wind = windStep.wind;

    // 5. Antiphon timing: 60 BPM, so one beat per simulated second.
    let antiphonJustCompleted = false;
    if (this.stateName === 'antiphon' && this.antiphonRunning) {
      // Snap only to integer beats (within 1e-9) so fixed 1/120 s steps do not
      // accumulate drift across phrase boundaries or the beat-48 release.
      const rawBeat = this.beatPosition + stepDt * (ANTIPHON_BPM / 60);
      const nearestBeat = Math.round(rawBeat);
      const snappedBeat = Math.abs(rawBeat - nearestBeat) < 1e-9 ? nearestBeat : rawBeat;
      this.beatPosition = Math.min(ANTIPHON_BEATS, snappedBeat);
      if (this.beatPosition >= ANTIPHON_BEATS) {
        this.beatPosition = ANTIPHON_BEATS;
        this.antiphonRunning = false;
        this.antiphonDone = true;
        antiphonJustCompleted = true;
      }
    }

    // 6. Great Swell countdown for a swell that was already running.
    let greatSwellJustEnded = false;
    if (this.stateName === 'greatSwell') {
      const nextRemaining = this.remainingSwellSeconds - stepDt;
      this.remainingSwellSeconds = nextRemaining <= 1e-9 ? 0 : nextRemaining;
      if (this.remainingSwellSeconds <= 0) {
        this.remainingSwellSeconds = 0;
        this.stateName = manualHeld.length > 0 ? 'listening' : 'idle';
        greatSwellJustEnded = true;
      }
    }

    // 7. Enter the Great Swell after the Antiphon (or from awaitingSwell) when
    //    W >= 50 and L <= 0.85 hold.
    if (antiphonJustCompleted || this.antiphonWaiting) {
      if (!this.drownedFlag && this.stateName !== 'greatSwell') {
        if (wind >= GREAT_SWELL_MIN_WIND && level <= GREAT_SWELL_MAX_TIDE) {
          this.enterGreatSwell();
        } else if (antiphonJustCompleted) {
          this.stateName = manualHeld.length > 0 ? 'listening' : 'idle';
          this.antiphonWaiting = true;
        }
      }
    }

    // 8. Ordinary FSM transitions.
    const inputActivity =
      manualHeld.length > 0 || bellows || pumping || sluiceChanged || stopChanged || heldChanged;
    if (returnedFromDrowned) {
      // The clear frame itself is idle; only playable held notes pull it to playing.
      if (manualHeld.length > 0) this.stateName = 'playing';
    } else if (
      !antiphonJustCompleted &&
      !greatSwellJustEnded &&
      (this.stateName === 'idle' || this.stateName === 'listening' || this.stateName === 'playing')
    ) {
      if (this.stateName === 'idle' && inputActivity) this.stateName = 'listening';
      if (this.stateName === 'listening' && manualHeld.length > 0) this.stateName = 'playing';
      else if (this.stateName === 'playing' && manualHeld.length === 0) this.stateName = 'listening';
    }

    // 9. Recompute the frame-derived fields for the new state.
    this.refreshDerived();
    return this.getFrame();
  }

  /** Snapshot of the last simulated frame (defensive copies). */
  getFrame(): EngineFrame {
    const antiphon: AntiphonFrame = {
      active: this.antiphonRunning,
      beat: this.beatPosition,
      awaitingSwell: this.antiphonWaiting,
      completed: this.antiphonDone,
      notes: [...this.autoNotes],
    };
    return {
      t: this.simTime,
      state: this.stateName,
      wind: this.windChest.wind,
      tide: this.hydraulics.level,
      sluice: this.sluiceOpening,
      drowned: this.drownedFlag,
      awash: this.awashFlag,
      soundingNotes: [...this.soundingNotes],
      activeStops: [...this.activeStopsList],
      ranks: this.ranksCount,
      gain: this.gainValue,
      detuneCents: this.detuneValue,
      lowPassHz: this.lowPassValue,
      governorThrottled: this.governorFlag,
      antiphon,
      greatSwellRemaining: this.remainingSwellSeconds,
      swellsCompleted: this.completedSwells,
      awaitingSwell: this.antiphonWaiting,
    };
  }

  // ---- Internals ---------------------------------------------------------------

  private enterGreatSwell(): void {
    this.stateName = 'greatSwell';
    this.remainingSwellSeconds = GREAT_SWELL_DURATION_S;
    this.completedSwells += 1;
    this.antiphonWaiting = false;
    this.antiphonRunning = false;
    this.antiphonDone = true;
    this.autoNotes = [];
  }

  /** Stops wanted by the score cues / Great Swell / visitor knobs, before dropouts. */
  private intendedStops(): StopSet {
    if (this.stateName === 'greatSwell') return ALL_STOPS;
    if (this.stateName === 'antiphon' && this.antiphonRunning) {
      const stops = normalizeStops(undefined);
      for (const name of stopsAtBeat(this.beatPosition)) stops[name] = true;
      return stops;
    }
    return this.userStops;
  }

  /** Rank dropouts: Vitrum silent below W = 25, Tonitrus silent at/above L = 0.78. */
  private dropoutStops(stops: StopSet, wind: number, level: number): StopSet {
    return {
      vox: stops.vox,
      unda: stops.unda,
      vitrum: stops.vitrum && wind >= WIND_VITRUM_DROPOUT,
      tonitrus: stops.tonitrus && level < TIDE_AWASH_LEVEL,
    };
  }

  /** Notes that should sound given the current state (before silent/wind release). */
  private intendedNotes(manualHeld: readonly number[]): number[] {
    if (this.stateName === 'loading' || this.stateName === 'error' || this.stateName === 'drowned') {
      return [];
    }
    let scoreNotes: readonly number[] = [];
    if (this.stateName === 'greatSwell') {
      scoreNotes = FINAL_CHORD;
    } else if (this.stateName === 'antiphon' && this.antiphonRunning) {
      scoreNotes = activeNotesAtBeat(this.beatPosition);
    }
    return uniqueSorted([...scoreNotes, ...manualHeld]);
  }

  private refreshDerived(): void {
    const wind = this.windChest.wind;
    const level = this.hydraulics.level;
    const manualHeld = [...this.heldSnapshot].filter(isPlayableMidi).sort((a, b) => a - b);

    this.drownedFlag = this.hydraulics.drowned;
    this.awashFlag = level >= TIDE_AWASH_LEVEL;

    const audible = this.dropoutStops(this.intendedStops(), wind, level);
    this.activeStopsList = STOP_NAMES.filter((name) => audible[name]);
    this.ranksCount = this.activeStopsList.length;

    this.soundingNotes = wind <= WIND_SILENT_AT ? [] : this.intendedNotes(manualHeld);
    this.autoNotes =
      this.stateName === 'antiphon' && this.antiphonRunning
        ? activeNotesAtBeat(this.beatPosition)
        : [];

    this.gainValue = windGain(wind);
    this.detuneValue = windDetuneCents(wind);
    this.lowPassValue = this.drownedFlag ? TIDE_LOWPASS_DROWNED_HZ : TIDE_LOWPASS_NORMAL_HZ;
    this.governorFlag = wind >= WIND_GOVERNOR_THROTTLE;
  }
}
