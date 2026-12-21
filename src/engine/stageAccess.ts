import type { TideStage } from './TideStage';

let currentStage: TideStage | null = null;

export function setCurrentStage(stage: TideStage | null): void {
  currentStage = stage;
}

export function getCurrentStage(): TideStage | null {
  return currentStage;
}
