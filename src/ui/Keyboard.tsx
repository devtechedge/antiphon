import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { getCurrentStage } from '../engine/stageAccess';
import { useAppStore } from '../state/store';
import { BLACK_KEYS, KEY_HINT_BY_MIDI, WHITE_MIDIS } from '../content/keymap';
import { midiToName } from '../sim/contracts';

const WHITE_COUNT = WHITE_MIDIS.length;
const WHITE_WIDTH_PCT = 100 / WHITE_COUNT;
const BLACK_WIDTH_PCT = WHITE_WIDTH_PCT * 0.62;

export function Keyboard({ compact = false }: { compact?: boolean }): React.JSX.Element {
  const frame = useAppStore((state) => state.frame);
  const sounding = new Set(frame?.soundingNotes ?? []);
  const stage = getCurrentStage();

  const press = (event: ReactPointerEvent<HTMLButtonElement>, midi: number): void => {
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      /* synthetic pointers have no capture target */
    }
    void stage?.unlockAudio();
    stage?.pressNote(midi);
  };

  const release = (midi: number): void => {
    stage?.releaseNote(midi);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, midi: number): void => {
    if (event.repeat) return;
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      void stage?.unlockAudio();
      stage?.pressNote(midi);
    }
  };

  const onKeyUp = (event: ReactKeyboardEvent<HTMLButtonElement>, midi: number): void => {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      stage?.releaseNote(midi);
    }
  };

  return (
    <div className={`manual ${compact ? 'manual--compact' : ''}`} role="group" aria-label="Organ manual, C3 to B4">
      <div className="manual-track">
        <div className="manual-whites">
          {WHITE_MIDIS.map((midi) => {
            const name = midiToName(midi);
            return (
              <button
                key={midi}
                type="button"
                className={`key key--white ${sounding.has(midi) ? 'is-sounding' : ''}`}
                data-testid={`key-${midi}`}
                data-midi={midi}
                data-note={name}
                aria-label={`Play ${name}`}
                onPointerDown={(event) => press(event, midi)}
                onPointerUp={() => release(midi)}
                onPointerCancel={() => release(midi)}
                onLostPointerCapture={() => release(midi)}
                onKeyDown={(event) => onKeyDown(event, midi)}
                onKeyUp={(event) => onKeyUp(event, midi)}
              >
                <span className="key-hint" aria-hidden="true">
                  {KEY_HINT_BY_MIDI[midi]}
                </span>
              </button>
            );
          })}
        </div>
        <div className="manual-blacks">
          {BLACK_KEYS.map((entry) => {
            const midi = entry.midi;
            const name = midiToName(midi);
            const left = (entry.afterWhiteIndex + 1) * WHITE_WIDTH_PCT;
            return (
              <button
                key={midi}
                type="button"
                className={`key key--black ${sounding.has(midi) ? 'is-sounding' : ''}`}
                data-testid={`key-${midi}`}
                data-midi={midi}
                data-note={name}
                aria-label={`Play ${name}`}
                style={{ left: `${left}%`, width: `${BLACK_WIDTH_PCT}%` }}
                onPointerDown={(event) => press(event, midi)}
                onPointerUp={() => release(midi)}
                onPointerCancel={() => release(midi)}
                onLostPointerCapture={() => release(midi)}
              >
                <span className="key-hint">{KEY_HINT_BY_MIDI[midi]}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
