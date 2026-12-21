import { useAppStore } from '../state/store';

export function LoadingScreen(): React.JSX.Element {
  const progress = useAppStore((state) => state.loadingProgress);
  const label = useAppStore((state) => state.loadingLabel);
  const clamped = Math.max(0, Math.min(100, progress));

  return (
    <section className="loading-screen" data-testid="loading-screen" role="status" aria-live="polite">
      <div className="loading-sigil" aria-hidden="true">
        <svg viewBox="0 0 120 120">
          <circle cx="60" cy="60" r="52" />
          <circle cx="60" cy="60" r="38" />
          <circle cx="60" cy="60" r="24" />
          <path d="M60 8v18M60 94v18M8 60h18M94 60h18" />
          <path d="M38 74V48c0-12 8-20 22-20s22 8 22 20v26" />
        </svg>
      </div>
      <p className="loading-kicker">The chapel of Saint Aegir</p>
      <h1 className="loading-title">ANTIPHON</h1>
      <p className="loading-sub">The Drowned Organ</p>
      <div className="loading-bar" aria-hidden="true">
        <div className="loading-fill" style={{ width: `${clamped}%` }} />
      </div>
      <p className="loading-label">{label}</p>
      <p className="loading-percent">{clamped}%</p>
    </section>
  );
}
