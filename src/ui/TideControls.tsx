import { useEffect, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { getCurrentStage } from '../engine/stageAccess';
import { useAppStore } from '../state/store';

function HoldButton({
  label,
  hint,
  testId,
  onHold,
}: {
  label: string;
  hint: string;
  testId: string;
  onHold: (held: boolean) => void;
}): React.JSX.Element {
  const [held, setHeld] = useState(false);

  const start = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      /* synthetic pointers have no capture target */
    }
    setHeld(true);
    onHold(true);
  };
  const end = (): void => {
    setHeld(false);
    onHold(false);
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>): void => {
    if (event.repeat) return;
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      setHeld(true);
      onHold(true);
    }
  };
  const onKeyUp = (event: ReactKeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      setHeld(false);
      onHold(false);
    }
  };

  return (
    <button
      type="button"
      className={`hold-button ${held ? 'is-held' : ''}`}
      data-testid={testId}
      aria-pressed={held}
      aria-label={`${label} (hold)`}
      onPointerDown={start}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
    >
      <span className="hold-label">{label}</span>
      <span className="hold-hint">{hint}</span>
    </button>
  );
}

export function TideControls(): React.JSX.Element {
  const frame = useAppStore((state) => state.frame);
  const stage = getCurrentStage();
  const wind = Math.round(frame?.wind ?? 72);
  const tidePct = Math.round((frame?.tide ?? 0.45) * 100);
  const drowned = !!frame?.drowned;
  const sluicePct = Math.round((frame?.sluice ?? 0) * 100);
  const [sluiceLocal, setSluiceLocal] = useState(sluicePct);

  useEffect(() => {
    if (drowned) setSluiceLocal(0);
  }, [drowned]);

  const onSluice = (value: number): void => {
    setSluiceLocal(value);
    stage?.setSluice(value / 100);
  };

  const needleAngle = -120 + (240 * Math.max(0, Math.min(100, wind))) / 100;

  return (
    <section className="tide-controls" aria-label="Wind and tide controls">
      <header className="panel-heading">
        <span>Wind &amp; tide</span>
        <span className="panel-sub">{drowned ? 'the crypt is drowned' : 'the ocean winds it'}</span>
      </header>

      <div className="gauge-row">
        <div className="gauge gauge--wind">
          <svg className="dial" viewBox="0 0 84 84" role="img" aria-label={`Wind pressure ${wind} of 100`}>
            <circle cx="42" cy="42" r="35" className="dial-face" />
            <circle cx="42" cy="42" r="29" className="dial-ring" />
            {Array.from({ length: 13 }, (_, index) => {
              const angle = (-120 + index * 20) * (Math.PI / 180);
              const inner = index % 3 === 0 ? 20 : 23;
              const outer = 29;
              return (
                <line
                  key={index}
                  x1={42 + Math.sin(angle) * inner}
                  y1={60 - Math.cos(angle) * inner}
                  x2={42 + Math.sin(angle) * outer}
                  y2={60 - Math.cos(angle) * outer}
                  className="dial-tick"
                />
              );
            })}
            <line
              x1="42"
              y1="60"
              x2="42"
              y2="19"
              className="dial-needle"
              transform={`rotate(${needleAngle} 42 60)`}
            />
            <circle cx="42" cy="60" r="3.2" className="dial-hub" />
          </svg>
          <div className="gauge-readout">
            <span className="gauge-value" data-testid="wind-value">
              {wind}
            </span>
            <span className="gauge-label">Wind</span>
          </div>
        </div>

        <div className="gauge gauge--tide">
          <div className="tide-readout">
            <span className="gauge-value" data-testid="tide-value">
              {tidePct}%
            </span>
            <span className="gauge-label">Tide</span>
          </div>
          <div
            className={`tide-track ${drowned ? 'is-drowned' : ''}`}
            role="meter"
            aria-label="Tide level"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={tidePct}
          >
            <div className="tide-fill" style={{ width: `${tidePct}%` }} />
            <div className="tide-mark tide-mark--awash" style={{ left: '78%' }} title="Bass pipes awash at 78%" />
            <div className="tide-mark tide-mark--drowned" style={{ left: '94%' }} title="The crypt drowns at 94%" />
          </div>
          <div className="tide-scale" aria-hidden="true">
            <span>calm</span>
            <span>78 awash</span>
            <span>94 drowned</span>
          </div>
        </div>
      </div>

      <label className="sluice-control" htmlFor="sluice-slider">
        <span className="sluice-label">
          <span>Sluice</span>
          <span className="sluice-value">{sluicePct}%</span>
        </span>
        <input
          id="sluice-slider"
          data-testid="sluice-slider"
          type="range"
          min={0}
          max={100}
          step={1}
          value={drowned ? 0 : sluiceLocal}
          disabled={drowned}
          aria-label="Sluice opening"
          onChange={(event) => onSluice(Number(event.currentTarget.value))}
        />
      </label>

      <div className="hold-row">
        <HoldButton label="Bellows" hint="Space" testId="bellows-button" onHold={(held) => stage?.setBellows(held)} />
        <HoldButton label="Sump" hint="P" testId="sump-button" onHold={(held) => stage?.setPumping(held)} />
      </div>
    </section>
  );
}
