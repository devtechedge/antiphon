import { useEffect } from 'react';
import { getCurrentStage } from '../engine/stageAccess';
import { useAppStore } from '../state/store';
import { PLACARDS } from '../content/placards';

export function Placard(): React.JSX.Element | null {
  const placard = useAppStore((state) => state.placard);
  const stage = getCurrentStage();

  useEffect(() => {
    if (!placard) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') stage?.closeHotspot();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [placard, stage]);

  if (!placard) return null;
  const content = PLACARDS[placard];

  return (
    <aside className="placard" role="dialog" aria-label={content.title} data-testid={`placard-${placard}`}>
      <button
        type="button"
        className="placard-close"
        data-testid="placard-close"
        aria-label="Close detail"
        onClick={() => stage?.closeHotspot()}
      >
        Close
      </button>
      <p className="placard-kicker">{content.kicker}</p>
      <h2>{content.title}</h2>
      <div className="placard-rule" aria-hidden="true" />
      <p className="placard-body">{content.body}</p>
    </aside>
  );
}
