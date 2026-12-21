import { create } from 'zustand';
import type { EngineFrame } from '../sim/contracts';

export type CameraPreset = 'nave' | 'console' | 'crown' | 'crypt' | 'free';
export type HotspotId = 'console' | 'vitrum' | 'turbine' | 'oculus';
export type QualityLevel = 'high' | 'medium' | 'low';
export type MobileTab = 'keys' | 'stops' | 'music' | null;

export interface AppState {
  ready: boolean;
  loadingProgress: number;
  loadingLabel: string;
  error: string | null;
  frame: EngineFrame | null;
  muted: boolean;
  audioReady: boolean;
  quality: QualityLevel;
  cameraPreset: CameraPreset;
  placard: HotspotId | null;
  fps: number;
  hint: string;
  mobileTab: MobileTab;
  setReady: (ready: boolean) => void;
  setLoading: (progress: number, label: string) => void;
  setError: (error: string | null) => void;
  setFrame: (frame: EngineFrame) => void;
  setMuted: (muted: boolean) => void;
  setAudioReady: (ready: boolean) => void;
  setQuality: (quality: QualityLevel) => void;
  setCameraPreset: (preset: CameraPreset) => void;
  setPlacard: (placard: HotspotId | null) => void;
  setFps: (fps: number) => void;
  setHint: (hint: string) => void;
  setMobileTab: (tab: MobileTab) => void;
}

export const useAppStore = create<AppState>((set) => ({
  ready: false,
  loadingProgress: 0,
  loadingLabel: 'Opening the chapel',
  error: null,
  frame: null,
  muted: false,
  audioReady: false,
  quality: 'high',
  cameraPreset: 'nave',
  placard: null,
  fps: 60,
  hint: '',
  mobileTab: null,
  setReady: (ready) => set({ ready }),
  setLoading: (loadingProgress, loadingLabel) => set({ loadingProgress, loadingLabel }),
  setError: (error) => set({ error }),
  setFrame: (frame) => set({ frame }),
  setMuted: (muted) => set({ muted }),
  setAudioReady: (audioReady) => set({ audioReady }),
  setQuality: (quality) => set({ quality }),
  setCameraPreset: (cameraPreset) => set({ cameraPreset }),
  setPlacard: (placard) => set({ placard }),
  setFps: (fps) => set({ fps }),
  setHint: (hint) => set({ hint }),
  setMobileTab: (mobileTab) => set({ mobileTab }),
}));
