import * as THREE from 'three';
import type { HotspotKey, LoadedAssets, PipeRank } from './AssetLoader';
import { KEY_NODE_BY_MIDI, type EngineFrame, type StopName } from '../sim/contracts';
import { PLACARDS } from '../content/placards';

const RANK_COLORS: Record<PipeRank, string> = {
  unda: '#cfe4ff',
  vox: '#f2c47c',
  vitrum: '#54e6c4',
  tonitrus: '#ff8a4c',
};

const RANK_SIZE: Record<PipeRank, number> = {
  unda: 28,
  vox: 21,
  vitrum: 32,
  tonitrus: 48,
};

const RANK_MATERIAL: Record<PipeRank, string> = {
  unda: 'MAT_Tin_Unda',
  vox: 'MAT_Tin_Vox',
  vitrum: 'MAT_Glass_Vitrum',
  tonitrus: 'MAT_Copper_Tonitrus',
};

const RANKS: PipeRank[] = ['unda', 'vox', 'vitrum', 'tonitrus'];

// Hotspot anchors are tuned to sit on visible features from the hero camera and
// above the bottom HUD panels. Coordinates are runtime/glTF space (metres).
const HOTSPOT_OVERRIDES: Partial<Record<HotspotKey, [number, number, number]>> = {
  console: [0, 3.1, 4.35],
  vitrum: [-2.1, 5.1, 2.0],
  turbine: [2.6, 3.0, 3.6],
  oculus: [-3.5, 11.6, -2.0],
};

const RANK_TO_STOP: Record<PipeRank, StopName> = {
  unda: 'unda',
  vox: 'vox',
  vitrum: 'vitrum',
  tonitrus: 'tonitrus',
};

const GLOW_VERTEX = /* glsl */ `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aAlpha;
  uniform float uViewportHeight;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (uViewportHeight / 1080.0) * (20.0 / max(4.0, -mv.z));
    gl_Position = projectionMatrix * mv;
  }
`;

const GLOW_FRAGMENT = /* glsl */ `
  precision highp float;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    float a = smoothstep(0.5, 0.0, d);
    a = pow(a, 1.6);
    gl_FragColor = vec4(vColor, a * vAlpha * 0.9);
  }
`;

interface MouthPoint {
  rank: PipeRank;
  midi: number;
  index: number;
}

interface KeyRecord {
  node: THREE.Object3D;
  rest: THREE.Vector3;
  dip: number;
}

interface StopRecord {
  node: THREE.Object3D;
  restZ: number;
  angle: number;
}

interface MaterialRecord {
  material: THREE.MeshStandardMaterial;
  originalIntensity: number;
}

export class OrganRig {
  private readonly assets: LoadedAssets;
  private readonly scenes: THREE.Object3D[];
  private readonly keys = new Map<number, KeyRecord>();
  private readonly stops: Partial<Record<StopName, StopRecord>> = {};
  private readonly swellL: THREE.Object3D | null;
  private readonly swellR: THREE.Object3D | null;
  private readonly swellLRestY: number;
  private readonly swellRRestY: number;
  private swellOpen = 0;
  private readonly needle: THREE.Object3D | null;
  private readonly needleRestZ: number;
  private readonly rotorTurbine: THREE.Object3D | null;
  private readonly rotorTurbineRestX: number;
  private turbineAngle = 0;
  private readonly wheelSluice: THREE.Object3D | null;
  private readonly wheelSluiceRestZ: number;
  private readonly sump: THREE.Object3D | null;
  private readonly bellows: { node: THREE.Object3D; restScaleY: number }[] = [];
  private readonly floats: { node: THREE.Object3D; rest: THREE.Vector3; restRotX: number; restRotZ: number; phase: number }[] = [];
  private readonly rankMaterials: Record<PipeRank, MaterialRecord[]> = {
    unda: [],
    vox: [],
    vitrum: [],
    tonitrus: [],
  };

  private readonly mouths: MouthPoint[] = [];
  private mouthPositions: Float32Array = new Float32Array(0);
  private mouthColors: Float32Array = new Float32Array(0);
  private mouthAlphas: Float32Array = new Float32Array(0);
  private mouthTargets: Float32Array = new Float32Array(0);
  private glowGeometry: THREE.BufferGeometry | null = null;
  private glowMaterial: THREE.ShaderMaterial | null = null;
  private glowPoints: THREE.Points | null = null;

  constructor(scene: THREE.Scene, assets: LoadedAssets) {
    this.assets = assets;
    this.scenes = [assets.cavern.scene, assets.organ.scene, assets.tideworks.scene, assets.props.scene];

    // Keys.
    for (let midi = 48; midi <= 71; midi += 1) {
      const name = KEY_NODE_BY_MIDI[midi];
      const node = this.findNode(name);
      if (node) {
        this.keys.set(midi, { node, rest: node.position.clone(), dip: 0 });
      }
    }

    // Stop knobs.
    const stopNodes: Record<StopName, string> = {
      vox: 'STOP_VOX',
      unda: 'STOP_UNDA',
      vitrum: 'STOP_VITRUM',
      tonitrus: 'STOP_TONITRUS',
    };
    (Object.keys(stopNodes) as StopName[]).forEach((stop) => {
      const node = this.findNode(stopNodes[stop]);
      if (node) this.stops[stop] = { node, restZ: node.rotation.z, angle: 0 };
    });

    this.swellL = this.findNode('MECH_SwellL');
    this.swellR = this.findNode('MECH_SwellR');
    this.swellLRestY = this.swellL ? this.swellL.rotation.y : 0;
    this.swellRRestY = this.swellR ? this.swellR.rotation.y : 0;

    this.needle = this.findNode('GAUGE_NEEDLE');
    this.needleRestZ = this.needle ? this.needle.rotation.z : 0;

    this.rotorTurbine = this.findNode('ROTOR_Turbine');
    this.rotorTurbineRestX = this.rotorTurbine ? this.rotorTurbine.rotation.x : 0;

    this.wheelSluice = this.findNode('WHEEL_Sluice');
    this.wheelSluiceRestZ = this.wheelSluice ? this.wheelSluice.rotation.z : 0;

    this.sump = this.findNode('MECH_Sump');

    for (const name of ['MECH_BellowsA', 'MECH_BellowsB', 'MECH_BellowsC']) {
      const node = this.findNode(name);
      if (node) this.bellows.push({ node, restScaleY: node.scale.y });
    }

    const floatsRoot = this.findNode('PROP_Floats');
    if (floatsRoot) {
      let index = 0;
      for (const child of floatsRoot.children) {
        if (child.name.startsWith('PROP_Float') || (child as THREE.Mesh).isMesh) {
          this.floats.push({
            node: child,
            rest: child.position.clone(),
            restRotX: child.rotation.x,
            restRotZ: child.rotation.z,
            phase: index * 1.37,
          });
          index += 1;
        }
      }
    }

    this.collectMaterials();
    this.buildMouthGlow(scene);
    this.applyInitialMaterialSettings();
  }

  private findNode(name: string): THREE.Object3D | null {
    for (const root of this.scenes) {
      const found = root.getObjectByName(name);
      if (found) return found;
    }
    return null;
  }

  private collectMaterials(): void {
    const seen = new Set<THREE.Material>();
    for (const root of this.scenes) {
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const raw of list) {
          if (!raw || seen.has(raw)) continue;
          seen.add(raw);
          const material = raw as THREE.MeshStandardMaterial;
          if (!('emissive' in material)) continue;
          for (const rank of RANKS) {
            if (material.name.startsWith(RANK_MATERIAL[rank])) {
              this.rankMaterials[rank].push({ material, originalIntensity: material.emissiveIntensity ?? 0 });
            }
          }
        }
      });
    }
  }

  private applyInitialMaterialSettings(): void {
    for (const rank of RANKS) {
      const color = new THREE.Color(RANK_COLORS[rank]);
      for (const record of this.rankMaterials[rank]) {
        record.material.emissive.copy(color);
        record.material.emissiveIntensity = 0.04;
        record.material.envMapIntensity = 0.8;
        if (rank === 'vitrum') record.material.color.set('#a8c9c0');
        record.material.needsUpdate = true;
      }
    }
  }

  private buildMouthGlow(scene: THREE.Scene): void {
    const anchors = this.assets.manifest.anchors?.pipeMouths;
    const all: { rank: PipeRank; midi: number; position: THREE.Vector3 }[] = [];

    for (const rank of RANKS) {
      let list = anchors?.[rank] ?? [];
      if (!list || list.length === 0) {
        // Defensive fallback: procedural arc if a manifest anchor is missing.
        const count = rank === 'tonitrus' ? 4 : 24;
        list = Array.from({ length: count }, (_, i) => {
          const t = i / (count - 1);
          const x = rank === 'tonitrus' ? (i < 2 ? -3.9 - 0.3 * i : 3.9 + 0.3 * (i - 2)) : (t - 0.5) * 7.6;
          const arch = Math.sin(t * Math.PI);
          const baseY = rank === 'tonitrus' ? 3.4 : rank === 'vitrum' ? 4.3 + arch * 1.4 : 4.2 + arch * 4.3;
          const z = rank === 'vox' ? -0.35 : rank === 'vitrum' ? 1.35 : rank === 'tonitrus' ? 0.2 : 0.35;
          return { midi: rank === 'tonitrus' ? [38, 45, 50, 57][i] : 48 + i, position: [x, baseY, z] as [number, number, number] };
        });
      }
      for (const anchor of list) {
        const position = new THREE.Vector3(anchor.position[0], anchor.position[1], anchor.position[2]);
        all.push({ rank, midi: anchor.midi, position });
      }
    }

    this.mouths.length = 0;
    const positions = new Float32Array(all.length * 3);
    const colors = new Float32Array(all.length * 3);
    const alphas = new Float32Array(all.length);
    const sizes = new Float32Array(all.length);
    const targets = new Float32Array(all.length);
    const tmpColor = new THREE.Color();

    all.forEach((entry, index) => {
      this.mouths.push({ rank: entry.rank, midi: entry.midi, index });
      positions[index * 3] = entry.position.x;
      positions[index * 3 + 1] = entry.position.y;
      positions[index * 3 + 2] = entry.position.z;
      tmpColor.set(RANK_COLORS[entry.rank]);
      colors[index * 3] = tmpColor.r;
      colors[index * 3 + 1] = tmpColor.g;
      colors[index * 3 + 2] = tmpColor.b;
      sizes[index] = RANK_SIZE[entry.rank];
    });
    this.mouthPositions = positions;
    this.mouthColors = colors;
    this.mouthAlphas = alphas;
    this.mouthTargets = targets;

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
    const material = new THREE.ShaderMaterial({
      uniforms: { uViewportHeight: { value: 1080 } },
      vertexShader: GLOW_VERTEX,
      fragmentShader: GLOW_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const points = new THREE.Points(geometry, material);
    points.name = 'RUNTIME_PipeMouthGlow';
    points.frustumCulled = false;
    points.renderOrder = 8;
    scene.add(points);
    this.glowGeometry = geometry;
    this.glowMaterial = material;
    this.glowPoints = points;
  }

  setViewportHeight(height: number): void {
    if (this.glowMaterial) this.glowMaterial.uniforms.uViewportHeight.value = height;
  }

  getHotspotWorldPosition(id: HotspotKey): THREE.Vector3 {
    const anchor = HOTSPOT_OVERRIDES[id] ?? this.assets.manifest.anchors?.hotspots?.[id] ?? PLACARDS[id].anchor;
    return new THREE.Vector3(anchor[0], anchor[1], anchor[2]);
  }

  setEnvironmentIntensity(intensity: number): void {
    for (const root of this.scenes) {
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const raw of list) {
          const material = raw as THREE.MeshStandardMaterial;
          if ('envMapIntensity' in material) material.envMapIntensity = intensity;
        }
      });
    }
  }

  update(frame: EngineFrame, dt: number, time: number, pumping: boolean): void {
    const sounding = new Set(frame.soundingNotes);
    const activeStops = new Set(frame.activeStops);
    const isGreatSwell = frame.state === 'greatSwell';
    const noteCount = frame.soundingNotes.length;

    // 1. Keys dip when sounding (manual notes and score notes alike).
    for (const [midi, record] of this.keys) {
      const target = sounding.has(midi) ? 1 : 0;
      record.dip += (target - record.dip) * Math.min(1, dt * 22);
      record.node.position.y = record.rest.y - 0.018 * record.dip;
    }

    // 2. Stop knobs turn with the audible stop set.
    (Object.keys(this.stops) as StopName[]).forEach((stop) => {
      const record = this.stops[stop];
      if (!record) return;
      const target = activeStops.has(stop) ? 1 : 0;
      record.angle += (target - record.angle) * Math.min(1, dt * 9);
      record.node.rotation.z = record.restZ + record.angle * 0.85;
    });

    // 3. Swell shutters: follow wind pressure and open fully in the Great Swell.
    const targetOpen = isGreatSwell ? 1 : Math.min(1, Math.max(0.25, 0.25 + 0.75 * (frame.wind / 100)));
    this.swellOpen += (targetOpen - this.swellOpen) * Math.min(1, dt * 3.5);
    if (this.swellL) this.swellL.rotation.y = this.swellLRestY - 0.9 * this.swellOpen;
    if (this.swellR) this.swellR.rotation.y = this.swellRRestY + 0.9 * this.swellOpen;

    // 4. Pressure gauge needle: W=0 -> +120 deg, W=100 -> -120 deg.
    if (this.needle) {
      const angle = THREE.MathUtils.degToRad(120 - 2.4 * THREE.MathUtils.clamp(frame.wind, 0, 100));
      this.needle.rotation.z = this.needleRestZ + angle;
    }

    // 5. Bellows breathe with wind pressure.
    for (const bellows of this.bellows) {
      bellows.node.scale.y = bellows.restScaleY * (0.82 + 0.18 * THREE.MathUtils.clamp(frame.wind / 100, 0, 1));
    }

    // 6. Turbine follows the tide yield, not just the raw level.
    const yieldValue = Math.max(0.15, Math.min(1, 1 - Math.pow((frame.tide - 0.68) / 0.68, 2)));
    if (this.rotorTurbine) {
      this.turbineAngle += dt * (0.35 + 3.0 * yieldValue) * (frame.drowned ? 0.35 : 1);
      this.rotorTurbine.rotation.x = this.rotorTurbineRestX + this.turbineAngle;
    }

    // 7. Sluice wheel follows the sluice opening; sump turns while pumping.
    if (this.wheelSluice) {
      this.wheelSluice.rotation.z = this.wheelSluiceRestZ + frame.sluice * Math.PI * 2;
    }
    if (this.sump && pumping) {
      this.sump.rotation.z += dt * 4.5;
    }

    // 8. Floating brass floats bob with the tide.
    for (const float of this.floats) {
      float.node.position.y = float.rest.y + 0.035 * Math.sin(time * 0.8 + float.phase) + 0.06 * (frame.tide - 0.45);
      float.node.rotation.x = float.restRotX + 0.05 * Math.sin(time * 0.7 + float.phase);
      float.node.rotation.z = float.restRotZ + 0.04 * Math.cos(time * 0.6 + float.phase * 1.3);
    }

    // 9. Pipe-mouth glow.
    for (const mouth of this.mouths) {
      const rank = mouth.rank;
      const stopActive = activeStops.has(RANK_TO_STOP[rank]);
      let target = 0;
      if (stopActive && noteCount > 0) {
        if (rank === 'tonitrus') {
          target = 0.82;
        } else if (sounding.has(mouth.midi)) {
          target = 1;
        }
      }
      if (isGreatSwell) target = Math.max(target, 0.9);
      if (frame.drowned && rank === 'vitrum') target = 0;
      this.mouthTargets[mouth.index] = target;
    }
    let dirty = false;
    for (let i = 0; i < this.mouthAlphas.length; i += 1) {
      const next = this.mouthAlphas[i] + (this.mouthTargets[i] - this.mouthAlphas[i]) * Math.min(1, dt * 10);
      if (Math.abs(next - this.mouthAlphas[i]) > 0.0005) {
        this.mouthAlphas[i] = next;
        dirty = true;
      }
    }
    if (dirty && this.glowGeometry) {
      const attr = this.glowGeometry.getAttribute('aAlpha') as THREE.BufferAttribute;
      attr.needsUpdate = true;
    }

    // 10. Whole-rank emissive response.
    for (const rank of RANKS) {
      const stopActive = activeStops.has(RANK_TO_STOP[rank]);
      const dimmed = (rank === 'vitrum' && frame.drowned) || (rank === 'tonitrus' && frame.tide >= 0.78);
      let target = 0.025;
      if (isGreatSwell && !dimmed) target = 0.8;
      else if (stopActive && !dimmed) target = noteCount > 0 ? 0.45 : 0.11;
      if (frame.drowned && rank === 'vitrum') target = 0.008;
      for (const record of this.rankMaterials[rank]) {
        const current = record.material.emissiveIntensity ?? 0;
        record.material.emissiveIntensity = current + (target - current) * Math.min(1, dt * 8);
      }
    }
  }

  dispose(): void {
    this.glowGeometry?.dispose();
    this.glowMaterial?.dispose();
  }
}
