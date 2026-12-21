import { getCurrentStage } from '../engine/stageAccess';
import { useAppStore } from '../state/store';
import { STOP_DEFINITIONS } from '../content/keymap';

export function StopBank(): React.JSX.Element {
  const frame = useAppStore((state) => state.frame);
  const active = new Set(frame?.activeStops ?? []);
  const locked = frame?.state === 'antiphon' || frame?.state === 'greatSwell';
  const stage = getCurrentStage();

  return (
    <section className="stop-bank" aria-label="Organ stops">
      <header className="panel-heading">
        <span>Stops</span>
        <span className="panel-sub">the speaking ranks</span>
      </header>
      <div className="stop-list">
        {STOP_DEFINITIONS.map((stop) => {
          const on = active.has(stop.id);
          return (
            <button
              key={stop.id}
              type="button"
              className={`stop-button ${on ? 'is-on' : ''}`}
              data-testid={`stop-${stop.id}`}
              aria-pressed={on}
              aria-label={`${stop.name} ${stop.footage} ${stop.type}`}
              disabled={locked}
              title={stop.summary}
              onClick={() => stage?.toggleStop(stop.id)}
            >
              <span className="stop-knob" aria-hidden="true" />
              <span className="stop-text">
                <span className="stop-name">
                  {stop.name} <span className="stop-footage">{stop.footage}</span>
                </span>
                <span className="stop-type">{stop.type}</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
