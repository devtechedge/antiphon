import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import manifestJson from '../../blender/manifest.json';

export type AssetKey = 'cavern' | 'organ' | 'tideworks' | 'props';
export type PipeRank = 'unda' | 'vox' | 'vitrum' | 'tonitrus';
export type HotspotKey = 'console' | 'vitrum' | 'turbine' | 'oculus';

export interface PipeMouthAnchor {
  midi: number;
  note?: string;
  position: [number, number, number];
}

export interface ManifestFileInfo {
  path: string;
  bytes: number;
  triangles: number;
  nodes: string[];
  materials: string[];
  extensionsUsed: string[];
}

export interface AntiphonManifest {
  generatedBy: string;
  seed: number;
  blenderVersion: string;
  files: Record<AssetKey, ManifestFileInfo>;
  anchors: {
    pipeMouths: Record<PipeRank, PipeMouthAnchor[]>;
    hotspots: Record<HotspotKey, [number, number, number]>;
  };
  totals: { triangles: number };
}

export interface LoadedAssets {
  cavern: GLTF;
  organ: GLTF;
  tideworks: GLTF;
  props: GLTF;
  manifest: AntiphonManifest;
}

const LOAD_LABELS: Record<AssetKey, string> = {
  cavern: 'Raising the cavern',
  organ: 'Setting the pipes',
  tideworks: 'Winding the tideworks',
  props: 'Lighting the candles',
};

const ASSET_KEYS: AssetKey[] = ['cavern', 'organ', 'tideworks', 'props'];

export async function loadAntiphonAssets(
  onProgress: (progress: number, label: string) => void,
): Promise<LoadedAssets> {
  const loader = new GLTFLoader();
  let loaded = 0;
  const total = ASSET_KEYS.length;

  onProgress(0.02, 'Opening the chapel');

  const loadOne = async (key: AssetKey): Promise<GLTF> => {
    onProgress(loaded / total, LOAD_LABELS[key]);
    const gltf = await loader.loadAsync(`/assets/${key}.glb`);
    loaded += 1;
    onProgress(loaded / total, LOAD_LABELS[key]);
    return gltf;
  };

  const results = await Promise.all(ASSET_KEYS.map((key) => loadOne(key)));
  const [cavern, organ, tideworks, props] = results;

  onProgress(1, 'The organ is awake');

  return {
    cavern,
    organ,
    tideworks,
    props,
    manifest: manifestJson as unknown as AntiphonManifest,
  };
}
