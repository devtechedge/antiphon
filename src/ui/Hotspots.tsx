import { useEffect, useRef } from 'react';
import { getCurrentStage } from '../engine/stageAccess';
import { useAppStore, type HotspotId } from '../state/store';
import { PLACARDS } from '../content/placards';

const IDS: HotspotId[] = ['console', 'vitrum', 'turbine', 'oculus'];

export function Hotspots(): React.JSX.Element {
  const refs = useRef<Record<HotspotId, HTMLButtonElement | null>>({
    console: null,
    vitrum: null,
    turbine: null,
    oculus: null,
  });
  const placard = useAppStore((state) => state.placard);

  useEffect(() => {
    let raf = 0;
    const loop = (): void => {
      raf = requestAnimationFrame(loop);
      const stage = getCurrentStage();
      if (!stage) return;
      const screens = stage.getHotspotScreens();
      for (const id of IDS) {
        const el = refs.current[id];
        if (!el) continue;
        const pos = screens[id];
        el.style.transform = `translate(${pos.x}px, ${pos.y}px) translate(-50%, -50%)`;
        el.style.opacity = pos.visible ? '1' : '0';
        el.style.pointerEvents = pos.visible ? 'auto' : 'none';
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="hotspot-layer" aria-label="Inspect the organ">
      {IDS.map((id) => (
        <button
          key={id}
          ref={(el) => {
            refs.current[id] = el;
          }}
          type="button"
          className={`hotspot ${placard === id ? 'is-open' : ''}`}
          data-testid={`hotspot-${id}`}
          aria-label={`Inspect ${PLACARDS[id].title}`}
          aria-expanded={placard === id}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => getCurrentStage()?.openHotspot(id)}
        >
          <span aria-hidden="true">+</span>
        </button>
      ))}
    </div>
  );
}
