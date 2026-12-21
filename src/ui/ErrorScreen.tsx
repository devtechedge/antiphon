import { useAppStore } from '../state/store';

export function ErrorScreen(): React.JSX.Element {
  const error = useAppStore((state) => state.error) ?? 'The organ could not be opened.';

  return (
    <section className="error-screen" data-testid="error-screen" role="alert">
      <p className="loading-kicker">The chapel is dark</p>
      <h1 className="error-title">The organ could not be opened.</h1>
      <p className="error-message">{error}</p>
      <button type="button" className="transport-button" onClick={() => window.location.reload()}>
        Try again
      </button>
    </section>
  );
}
