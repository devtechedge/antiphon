import { getCurrentStage } from '../engine/stageAccess';
import { useAppStore, type CameraPreset } from '../state/store';
import type { NamedPreset } from '../engine/CameraRig';

const PRESETS: { id: NamedPreset; label: string; hint: string }[] = [
  { id: 'nave', label: 'Nave', hint: 'The whole organ from the pool' },
  { id: 'console', label: 'Console', hint: 'The keys and stops' },
  { id: 'crown', label: 'Crown', hint: 'The pipe ranks and oculus' },
  { id: 'crypt', label: 'Tide Crypt', hint: 'The bellows, turbine and sluice' },
];

export function CameraDock({ compact = false }: { compact?: boolean }): React.JSX.Element {
  const current = useAppStore((state) => state.cameraPreset);
  const stage = getCurrentStage();

  return (
    <nav className={`camera-dock ${compact ? 'camera-dock--compact' : ''}`} aria-label="Camera views">
      {PRESETS.map((preset) => (
        <button
          key={preset.id}
          type="button"
          className={`camera-button ${current === (preset.id as CameraPreset) ? 'is-active' : ''}`}
          data-testid={`camera-${preset.id}`}
          aria-pressed={current === preset.id}
          title={preset.hint}
          onClick={() => stage?.setCameraPreset(preset.id)}
        >
          {preset.label}
        </button>
      ))}
      <span className="camera-hint" aria-hidden="true">
        drag to orbit
      </span>
    </nav>
  );
}
