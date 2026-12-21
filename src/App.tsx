import { useEffect, useRef } from 'react';
import { TideStage } from './engine/TideStage';
import { setCurrentStage } from './engine/stageAccess';
import { useAppStore } from './state/store';
import { ErrorScreen } from './ui/ErrorScreen';
import { Hud } from './ui/Hud';
import { LoadingScreen } from './ui/LoadingScreen';
import { Placard } from './ui/Placard';

export default function App(): React.JSX.Element {
  const mountRef = useRef<HTMLDivElement>(null);
  const ready = useAppStore((state) => state.ready);
  const error = useAppStore((state) => state.error);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let active = true;
    const stage = new TideStage(mount);
    setCurrentStage(stage);
    stage.init().catch((reason: unknown) => {
      if (!active) return;
      const message = reason instanceof Error ? reason.message : String(reason);
      useAppStore.getState().setError(message);
    });
    return () => {
      active = false;
      setCurrentStage(null);
      stage.dispose();
    };
  }, []);

  return (
    <main className="app">
      <div ref={mountRef} className="stage-mount" data-testid="stage-mount" />
      <div className="vignette" aria-hidden="true" />
      {error ? <ErrorScreen /> : !ready ? <LoadingScreen /> : null}
      {!error && ready ? <Hud /> : null}
      {!error && ready ? <Placard /> : null}
    </main>
  );
}
