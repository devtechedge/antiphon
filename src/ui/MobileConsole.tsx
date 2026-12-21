import { useAppStore, type MobileTab } from '../state/store';
import { Keyboard } from './Keyboard';
import { StopBank } from './StopBank';
import { TideControls } from './TideControls';
import { Transport } from './Transport';

const TABS: { id: Exclude<MobileTab, null>; label: string; hint: string }[] = [
  { id: 'keys', label: 'Keys', hint: 'Hold to sustain' },
  { id: 'stops', label: 'Stops & Tide', hint: 'Ranks, wind, water' },
  { id: 'music', label: 'Music', hint: 'Antiphon and sound' },
];

export function MobileConsole(): React.JSX.Element {
  const tab = useAppStore((state) => state.mobileTab);
  const setTab = useAppStore((state) => state.setMobileTab);
  const frame = useAppStore((state) => state.frame);

  return (
    <div className="mobile-console">
      {tab !== null && (
        <section className="mobile-sheet" data-testid={`mobile-sheet-${tab}`} aria-label={`${tab} controls`}>
          <header className="mobile-sheet-head">
            <span>{TABS.find((item) => item.id === tab)?.label}</span>
            <button
              type="button"
              className="mobile-sheet-close"
              data-testid="mobile-sheet-close"
              aria-label="Close control sheet"
              onClick={() => setTab(null)}
            >
              Close
            </button>
          </header>
          {tab === 'keys' && (
            <>
              <p className="mobile-sheet-note">Hold keys to sustain. Low wind makes the pipes sag; at 2 or less they fall silent.</p>
              <Keyboard compact />
            </>
          )}
          {tab === 'stops' && (
            <>
              <StopBank />
              <TideControls />
            </>
          )}
          {tab === 'music' && (
            <>
              <Transport />
              <p className="mobile-sheet-note">
                {frame?.antiphon.active
                  ? `Antiphon in progress, beat ${frame.antiphon.beat.toFixed(0)} of 48.`
                  : 'The Antiphon draws the stops, plays the keys and calls the Great Swell at 48 seconds when wind is at least 50 and tide is 85% or lower.'}
              </p>
            </>
          )}
        </section>
      )}
      <nav className="mobile-tabs" aria-label="Console sections">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`mobile-tab ${tab === item.id ? 'is-active' : ''}`}
            data-testid={`mobile-tab-${item.id}`}
            aria-expanded={tab === item.id}
            aria-label={`${item.label}: ${item.hint}`}
            onClick={() => setTab(tab === item.id ? null : item.id)}
          >
            <span>{item.label}</span>
            <small>{item.hint}</small>
          </button>
        ))}
      </nav>
    </div>
  );
}
