import * as THREE from 'three';
import type { EngineFrame } from '../sim/contracts';

function makeGlowTexture(size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grd = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.22, 'rgba(255,255,255,0.86)');
    grd.addColorStop(0.55, 'rgba(255,255,255,0.24)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

const SKY_VERTEX = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT = /* glsl */ `
  precision highp float;
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 horizon = vec3(0.050, 0.115, 0.165);
    vec3 zenith = vec3(0.006, 0.020, 0.040);
    vec3 col = mix(horizon, zenith, smoothstep(0.44, 0.95, h));
    vec3 moonDir = normalize(vec3(-0.24, 0.34, -0.91));
    float m = max(dot(d, moonDir), 0.0);
    col += vec3(0.58, 0.75, 1.0) * (pow(m, 950.0) * 2.0 + pow(m, 32.0) * 0.14);
    float stars = step(0.9992, fract(sin(dot(floor(d.xz * 720.0), vec2(12.9898, 78.233))) * 43758.5453));
    col += vec3(0.65, 0.78, 1.0) * stars * 0.24 * smoothstep(0.05, 0.35, d.y);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const BEAM_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BEAM_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    float edge = smoothstep(0.0, 0.24, vUv.x) * smoothstep(1.0, 0.76, vUv.x);
    float along = smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.52, vUv.y);
    float alpha = edge * along * uOpacity;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

const DUST_VERTEX = /* glsl */ `
  attribute float aPhase;
  attribute float aSize;
  uniform float uTime;
  varying float vAlpha;
  void main() {
    vec3 p = position;
    p.x += sin(uTime * 0.17 + aPhase * 6.283) * 0.55;
    p.y += sin(uTime * 0.22 + aPhase * 9.0) * 0.42;
    p.z += cos(uTime * 0.13 + aPhase * 4.0) * 0.45;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = aSize * (48.0 / max(1.0, -mv.z));
    gl_Position = projectionMatrix * mv;
    vAlpha = 0.4 + 0.35 * sin(uTime * 0.8 + aPhase * 11.0);
  }
`;

const DUST_FRAGMENT = /* glsl */ `
  precision highp float;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    float a = smoothstep(0.5, 0.0, d);
    gl_FragColor = vec4(vec3(0.82, 0.90, 1.0), a * 0.55 * vAlpha);
  }
`;

const DRIP_VERTEX = /* glsl */ `
  attribute float aPhase;
  attribute float aX;
  attribute float aZ;
  uniform float uTime;
  uniform float uWaterY;
  varying float vAlpha;
  void main() {
    float cycle = fract(uTime * 0.14 + aPhase);
    float top = 11.5;
    float y = mix(top, uWaterY, cycle * cycle);
    vec4 mv = modelViewMatrix * vec4(aX, y, aZ, 1.0);
    gl_PointSize = 3.2 * (170.0 / max(1.0, -mv.z));
    gl_Position = projectionMatrix * mv;
    vAlpha = (1.0 - cycle) * smoothstep(0.0, 0.12, cycle);
  }
`;

const DRIP_FRAGMENT = /* glsl */ `
  precision highp float;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    float a = smoothstep(0.5, 0.0, d);
    gl_FragColor = vec4(vec3(0.70, 0.86, 1.0), a * 0.68 * vAlpha);
  }
`;

interface Beam {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  baseOpacity: number;
}

export class AntiphonAtmosphere {
  private readonly sky: THREE.Mesh;
  private readonly beams: Beam[] = [];
  private readonly dustMaterial: THREE.ShaderMaterial;
  private readonly dripMaterial: THREE.ShaderMaterial;
  private readonly glowTexture: THREE.CanvasTexture;
  private readonly flames: { sprite: THREE.Sprite; baseX: number; baseY: number; phase: number }[] = [];
  private readonly flameLights: { light: THREE.PointLight; base: number; phase: number }[] = [];
  private readonly skyUniforms: Record<string, THREE.IUniform> = {};

  constructor(scene: THREE.Scene) {
    this.glowTexture = makeGlowTexture(128);

    // Sky dome visible through the broken rose oculus and above the sea.
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(120, 32, 18),
      new THREE.ShaderMaterial({
        uniforms: this.skyUniforms,
        vertexShader: SKY_VERTEX,
        fragmentShader: SKY_FRAGMENT,
        side: THREE.BackSide,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.sky.name = 'RUNTIME_Sky';
    this.sky.position.set(0, 6, 0);
    this.sky.renderOrder = -10;
    scene.add(this.sky);

    // Volumetric moon shafts falling from the oculus across the pipes and pool.
    const oculus = new THREE.Vector3(-3.5, 16.5, -4.5);
    const beamSpecs: { bottom: THREE.Vector3; rTop: number; rBottom: number; opacity: number }[] = [
      { bottom: new THREE.Vector3(0.4, 1.0, 4.8), rTop: 0.7, rBottom: 5.4, opacity: 0.055 },
      { bottom: new THREE.Vector3(-2.4, 1.0, 6.4), rTop: 0.55, rBottom: 4.2, opacity: 0.040 },
      { bottom: new THREE.Vector3(2.2, 1.2, 3.2), rTop: 0.45, rBottom: 3.4, opacity: 0.032 },
    ];
    for (const spec of beamSpecs) {
      const length = oculus.distanceTo(spec.bottom);
      const geometry = new THREE.CylinderGeometry(spec.rTop, spec.rBottom, length, 32, 1, true);
      const material = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color('#bcd9ff') },
          uOpacity: { value: spec.opacity },
        },
        vertexShader: BEAM_VERTEX,
        fragmentShader: BEAM_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.copy(oculus).add(spec.bottom).multiplyScalar(0.5);
      const down = new THREE.Vector3().subVectors(spec.bottom, oculus).normalize();
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), down);
      mesh.renderOrder = 6;
      scene.add(mesh);
      this.beams.push({ mesh, material, baseOpacity: spec.opacity });
    }

    // Dust motes in the moonbeam.
    const dustCount = 180;
    const dustPositions = new Float32Array(dustCount * 3);
    const dustPhases = new Float32Array(dustCount);
    const dustSizes = new Float32Array(dustCount);
    let seed = 90210;
    const rand = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < dustCount; i += 1) {
      dustPositions[i * 3] = -6 + rand() * 12;
      dustPositions[i * 3 + 1] = 1.2 + rand() * 13.5;
      dustPositions[i * 3 + 2] = -3 + rand() * 12;
      dustPhases[i] = rand();
      dustSizes[i] = 0.9 + rand() * 2.2;
    }
    const dustGeometry = new THREE.BufferGeometry();
    dustGeometry.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
    dustGeometry.setAttribute('aPhase', new THREE.BufferAttribute(dustPhases, 1));
    dustGeometry.setAttribute('aSize', new THREE.BufferAttribute(dustSizes, 1));
    this.dustMaterial = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: DUST_VERTEX,
      fragmentShader: DUST_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const dust = new THREE.Points(dustGeometry, this.dustMaterial);
    dust.name = 'RUNTIME_MoonDust';
    dust.frustumCulled = false;
    dust.renderOrder = 8;
    scene.add(dust);

    // Sparse drips from the roof to the tide pool.
    const dripCount = 28;
    const dripX = new Float32Array(dripCount);
    const dripZ = new Float32Array(dripCount);
    const dripPhase = new Float32Array(dripCount);
    for (let i = 0; i < dripCount; i += 1) {
      dripX[i] = -10 + rand() * 20;
      dripZ[i] = 4.5 + rand() * 14;
      dripPhase[i] = rand();
    }
    const dripGeometry = new THREE.BufferGeometry();
    dripGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(dripCount * 3), 3));
    dripGeometry.setAttribute('aX', new THREE.BufferAttribute(dripX, 1));
    dripGeometry.setAttribute('aZ', new THREE.BufferAttribute(dripZ, 1));
    dripGeometry.setAttribute('aPhase', new THREE.BufferAttribute(dripPhase, 1));
    this.dripMaterial = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uWaterY: { value: 0.73 } },
      vertexShader: DRIP_VERTEX,
      fragmentShader: DRIP_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const drips = new THREE.Points(dripGeometry, this.dripMaterial);
    drips.name = 'RUNTIME_Drips';
    drips.frustumCulled = false;
    drips.renderOrder = 7;
    scene.add(drips);

    // Candle flames and warm practical lights.
    const flamePositions: [number, number, number][] = [
      [-1.18, 2.86, 4.38],
      [1.18, 2.86, 4.38],
      [-5.35, 1.66, 4.7],
      [-5.9, 1.5, 5.3],
      [5.3, 1.7, 4.55],
      [5.9, 1.52, 5.25],
      [-4.15, 6.15, 1.15],
      [4.15, 6.15, 1.15],
    ];
    flamePositions.forEach(([x, y, z], index) => {
      const material = new THREE.SpriteMaterial({
        map: this.glowTexture,
        color: 0xffb45c,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        opacity: 0.92,
      });
      const sprite = new THREE.Sprite(material);
      sprite.position.set(x, y, z);
      sprite.scale.set(0.3, 0.55, 1);
      sprite.renderOrder = 9;
      scene.add(sprite);
      this.flames.push({ sprite, baseX: x, baseY: y, phase: index * 1.73 });
    });

    const lightSpecs: { pos: [number, number, number]; intensity: number; distance: number }[] = [
      { pos: [0, 3.2, 4.8], intensity: 9, distance: 11 },
      { pos: [-5.2, 2.1, 5.0], intensity: 5, distance: 9 },
      { pos: [5.2, 2.1, 5.0], intensity: 5, distance: 9 },
    ];
    lightSpecs.forEach((spec, index) => {
      const light = new THREE.PointLight(0xffb45c, spec.intensity, spec.distance, 2);
      light.position.set(...spec.pos);
      scene.add(light);
      this.flameLights.push({ light, base: spec.intensity, phase: index * 2.31 });
    });
  }

  update(time: number, frame: EngineFrame, waterY: number): void {
    const swell = frame.greatSwellRemaining > 0 ? 1.6 : 1;
    for (const beam of this.beams) {
      beam.material.uniforms.uOpacity.value = beam.baseOpacity * swell;
    }
    this.dustMaterial.uniforms.uTime.value = time;
    this.dripMaterial.uniforms.uTime.value = time;
    this.dripMaterial.uniforms.uWaterY.value = waterY;

    for (const flame of this.flames) {
      const flicker = 1 + 0.09 * Math.sin(time * 9.1 + flame.phase) + 0.05 * Math.sin(time * 17.3 + flame.phase * 2.1);
      flame.sprite.scale.set(0.3 * flicker, 0.55 * flicker, 1);
      const material = flame.sprite.material as THREE.SpriteMaterial;
      material.opacity = 0.82 + 0.12 * Math.sin(time * 11.0 + flame.phase);
      flame.sprite.position.x = flame.baseX + Math.sin(time * 2.3 + flame.phase) * 0.006;
    }

    for (const flameLight of this.flameLights) {
      const flicker = 1 + 0.08 * Math.sin(time * 8.7 + flameLight.phase) + 0.04 * Math.sin(time * 19.1 + flameLight.phase);
      flameLight.light.intensity = flameLight.base * flicker * (frame.state === 'greatSwell' ? 1.25 : 1);
    }
  }

  setVisible(visible: boolean): void {
    this.sky.visible = visible;
    for (const beam of this.beams) beam.mesh.visible = visible;
  }

  dispose(): void {
    this.sky.geometry.dispose();
    (this.sky.material as THREE.Material).dispose();
    this.glowTexture.dispose();
    for (const beam of this.beams) {
      beam.mesh.geometry.dispose();
      beam.material.dispose();
    }
    this.dustMaterial.dispose();
    this.dripMaterial.dispose();
  }
}
