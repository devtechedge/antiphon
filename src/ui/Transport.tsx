import { getCurrentStage } from '../engine/stageAccess';
import { useAppStore } from '../state/store';
import { ANTIPHON_BEATS, ANTIPHON_DURATION_S } from '../sim/AntiphonScore';

export function Transport(): React.JSX.Element {
  const frame = useAppStore((state) => state.frame);
  const muted = useAppStore((state) => state.muted);
  const stage = getCurrentStage();
  const state = frame?.state ?? 'loading';
  const isAntiphon = state === 'antiphon';
  const isGreatSwell = state === 'greatSwell';
  const progress = Math.max(0, Math.min(1, (frame?.antiphon.beat ?? 0) / ANTIPHON_BEATS));

  return (
    <div className="transport" aria-label="Performance transport">
      <button
        type="button"
        className={`transport-button transport-button--primary ${isAntiphon ? 'is-active' : ''}`}
        data-testid="antiphon-button"
        aria-pressed={isAntiphon}
        disabled={isGreatSwell || state === 'drowned' || state === 'loading' || state === 'error'}
        onClick={() => stage?.toggleAntiphon()}
      >
        <span className="transport-glyph" aria-hidden="true">
          {isAntiphon ? '■' : '▶'}
        </span>
        <span>{isAntiphon ? 'Stop Antiphon' : isGreatSwell ? 'Great Swell' : 'Play Antiphon'}</span>
      </button>
      <div className="antiphon-progress" aria-hidden="true">
        <div className="antiphon-progress-fill" style={{ width: `${progress * 100}%` }} />
      </div>
      <span className="antiphon-time" aria-hidden="true">
        {ANTIPHON_DURATION_S}s
      </span>
      <button
        type="button"
        className="transport-button"
        data-testid="mute-button"
        aria-pressed={muted}
        aria-label={muted ? 'Unmute organ audio' : 'Mute organ audio'}
        onClick={() => stage?.toggleMute()}
      >
        <span className="transport-glyph" aria-hidden="true">
          {muted ? '×' : '♪'}
        </span>
        <span>{muted ? 'Muted' : 'Sound'}</span>
      </button>
    </div>
  );
}
