import { useEffect, useState } from 'react';
import { useAppStore } from '../state/store';
import type { EngineFrame } from '../sim/contracts';
import { CameraDock } from './CameraDock';
import { Hotspots } from './Hotspots';
import { Keyboard } from './Keyboard';
import { MobileConsole } from './MobileConsole';
import { StopBank } from './StopBank';
import { TideControls } from './TideControls';
import { ThemeToggle } from './ThemeToggle';
import { Transport } from './Transport';

function useIsNarrow(): boolean {
  const [narrow, setNarrow] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 700px)').matches : false,
  );
  useEffect(() => {
    const query = window.matchMedia('(max-width: 700px)');
    const onChange = (): void => setNarrow(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return narrow;
}

function buildHint(frame: EngineFrame | null, audioReady: boolean): string {
  if (!frame) return 'Opening the chapel...';
  if (frame.state === 'drowned') return 'The crypt is drowned. Hold Sump to drain the tide below 86%.';
  if (frame.state === 'greatSwell') return 'The Great Swell.';
  if (frame.awaitingSwell) return 'The Antiphon waits for wind of 50 or more and a tide of 85% or lower.';
  if (frame.antiphon.active) {
    const phrase = Math.min(4, Math.floor(frame.antiphon.beat / 12) + 1);
    const remaining = Math.max(0, Math.ceil(48 - frame.antiphon.beat));
    return `Antiphon · phrase ${phrase} of 4 · ${remaining}s remaining`;
  }
  if (frame.soundingNotes.length > 0) {
    return `${frame.soundingNotes.length} note${frame.soundingNotes.length === 1 ? '' : 's'} sounding · wind ${Math.round(frame.wind)} · tide ${Math.round(frame.tide * 100)}%`;
  }
  if (!audioReady) return 'Touch or click the organ to wake its voice.';
  return 'Hold a key to play. Hold Bellows for wind; open the sluice to raise the tide.';
}

export function Hud(): React.JSX.Element {
  const frame = useAppStore((state) => state.frame);
  const audioReady = useAppStore((state) => state.audioReady);
  const isNarrow = useIsNarrow();
  const hint = buildHint(frame, audioReady);

  return (
    <div className="hud">
      <header className="title-plate">
        <p className="title-kicker">The chapel of Saint Aegir</p>
        <h1>ANTIPHON</h1>
        <p className="title-sub">The Drowned Organ</p>
        <div className="title-rule" aria-hidden="true" />
      </header>

      <p className="hint-line" data-testid="hint-line" aria-live="polite">
        {hint}
      </p>

      <Hotspots />
      <CameraDock compact={isNarrow} />
      <ThemeToggle />

      {isNarrow ? (
        <MobileConsole />
      ) : (
        <div className="desktop-ui">
          <StopBank />
          <div className="centre-console">
            <Transport />
            <Keyboard />
          </div>
          <TideControls />
        </div>
      )}
    </div>
  );
}
