import * as THREE from 'three';

type QualityLevel = 'high' | 'medium' | 'low';

const WATER_VERTEX = /* glsl */ `
  varying vec3 vWorld;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const WATER_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uTide;
  uniform float uEnergy;
  uniform float uHasReflection;
  uniform sampler2D uReflection;
  uniform vec2 uResolution;
  uniform vec3 uDeep;
  uniform vec3 uShallow;
  uniform vec3 uMoon;
  uniform vec3 uGlow;
  varying vec3 vWorld;
  varying vec2 vUv;

  void main() {
    vec2 p = vWorld.xz;
    float t = uTime;
    float w1 = sin(p.x * 0.55 + t * 0.9 + p.y * 0.25);
    float w2 = sin(p.y * 1.10 - t * 1.3 + p.x * 0.35);
    float w3 = sin((p.x + p.y) * 2.20 + t * 2.1);
    vec2 ripple = vec2(w1 * 0.012 + w3 * 0.006, w2 * 0.012 + w3 * 0.005);
    vec3 normal = normalize(vec3(w1 * 0.12 + w3 * 0.06, 1.0, w2 * 0.12 + w3 * 0.06));
    vec3 viewDir = normalize(cameraPosition - vWorld);
    float fresnel = pow(1.0 - max(dot(normal, viewDir), 0.0), 3.0);
    fresnel = mix(0.08, 1.0, fresnel);

    vec2 screenUv = gl_FragCoord.xy / uResolution;
    vec3 reflection = uHasReflection > 0.5
      ? texture2D(uReflection, screenUv + ripple).rgb
      : mix(uDeep, uMoon, 0.22);
    // Mirror the vertical sampling on some GPU drivers yields a flipped read; the
    // virtual camera already matches the main camera, so this is the only correction.
    // (kept as a named uniform-free constant for clarity)
    vec3 base = mix(uDeep, uShallow, 0.38 + 0.22 * w1);
    vec3 col = mix(base, reflection, clamp(fresnel * 1.15, 0.0, 0.88));

    vec3 lightDir = normalize(vec3(-0.35, 0.85, -0.4));
    float spec = pow(max(dot(reflect(-lightDir, normal), viewDir), 0.0), 90.0);
    col += uMoon * spec * (0.85 + uEnergy * 0.45);

    float glow = exp(-length(p - vec2(0.0, 9.0)) * 0.16);
    col += uGlow * glow * (0.12 + 0.10 * uEnergy) * (0.75 + 0.25 * sin(t * 1.5 + p.x));

    float foam = smoothstep(6.2, 5.0, p.y) * (0.5 + 0.5 * w3);
    col = mix(col, vec3(0.62, 0.78, 0.82), foam * 0.12);

    gl_FragColor = vec4(col, 0.95);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class AntiphonWater {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly uniforms: Record<string, THREE.IUniform>;
  private reflectionTarget: THREE.WebGLRenderTarget | null = null;
  private readonly virtualCamera: THREE.PerspectiveCamera;
  private reflectionEnabled: boolean;
  private frame = 0;
  level = 0.7;

  constructor(scene: THREE.Scene, quality: QualityLevel) {
    this.reflectionEnabled = quality === 'high';
    this.uniforms = {
      uTime: { value: 0 },
      uTide: { value: 0.45 },
      uEnergy: { value: 0 },
      uHasReflection: { value: 0 },
      uReflection: { value: null },
      uResolution: { value: new THREE.Vector2(1920, 1080) },
      uDeep: { value: new THREE.Color('#04121a') },
      uShallow: { value: new THREE.Color('#0d3540') },
      uMoon: { value: new THREE.Color('#bfe0ff') },
      uGlow: { value: new THREE.Color('#54e6c4') },
    };

    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: WATER_VERTEX,
      fragmentShader: WATER_FRAGMENT,
      transparent: true,
      depthWrite: false,
      toneMapped: true,
      side: THREE.FrontSide,
    });

    const geometry = new THREE.PlaneGeometry(32, 26, 1, 1);
    geometry.rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.name = 'RUNTIME_Water';
    this.mesh.position.set(0, this.level, 18);
    this.mesh.renderOrder = 4;
    scene.add(this.mesh);

    this.virtualCamera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 220);

    if (this.reflectionEnabled) {
      this.reflectionTarget = new THREE.WebGLRenderTarget(1024, 576, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
      });
    }
  }

  setReflectionEnabled(enabled: boolean): void {
    this.reflectionEnabled = enabled;
    if (enabled && !this.reflectionTarget) {
      this.reflectionTarget = new THREE.WebGLRenderTarget(1024, 576, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
      });
    }
    if (!enabled) {
      this.uniforms.uHasReflection.value = 0;
    }
  }

  setLevel(level: number): void {
    const clamped = Math.min(1, Math.max(0, level));
    this.level = 0.1 + 1.4 * clamped;
    this.mesh.position.y = this.level;
    this.uniforms.uTide.value = clamped;
  }

  setResolution(width: number, height: number): void {
    (this.uniforms.uResolution.value as THREE.Vector2).set(width, height);
    if (this.reflectionTarget) {
      this.reflectionTarget.setSize(Math.min(1280, Math.max(512, Math.floor(width / 2))), Math.min(720, Math.max(288, Math.floor(height / 2))));
    }
  }

  update(
    camera: THREE.PerspectiveCamera,
    scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    time: number,
    energy: number,
    hideDuringReflection: THREE.Object3D[] = [],
  ): void {
    this.uniforms.uTime.value = time;
    this.uniforms.uEnergy.value = energy;
    this.frame += 1;

    if (!this.reflectionEnabled || !this.reflectionTarget) return;

    // Planar reflection: mirror the camera across the water plane and render the
    // real scene (above-water geometry) into a half-resolution target.
    const cameraPosition = camera.getWorldPosition(new THREE.Vector3());
    const cameraForward = camera.getWorldDirection(new THREE.Vector3());
    const cameraUp = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);

    const mirroredPosition = cameraPosition.clone();
    mirroredPosition.y = 2 * this.level - cameraPosition.y;
    const mirroredForward = cameraForward.clone();
    mirroredForward.y = -mirroredForward.y;
    const mirroredUp = cameraUp.clone();
    mirroredUp.y = -mirroredUp.y;

    this.virtualCamera.position.copy(mirroredPosition);
    this.virtualCamera.up.copy(mirroredUp);
    this.virtualCamera.lookAt(mirroredPosition.clone().add(mirroredForward));
    this.virtualCamera.aspect = camera.aspect;
    this.virtualCamera.fov = camera.fov;
    this.virtualCamera.near = camera.near;
    this.virtualCamera.far = camera.far;
    this.virtualCamera.updateProjectionMatrix();
    this.virtualCamera.updateMatrixWorld(true);

    this.mesh.visible = false;
    const hidden: THREE.Object3D[] = [];
    for (const obj of hideDuringReflection) {
      if (obj && obj.visible) {
        obj.visible = false;
        hidden.push(obj);
      }
    }

    const previousTarget = renderer.getRenderTarget();
    const previousColor = renderer.getClearColor(new THREE.Color());
    const previousAlpha = renderer.getClearAlpha();
    renderer.setRenderTarget(this.reflectionTarget);
    renderer.setClearColor(0x03080c, 1);
    renderer.clear();
    renderer.render(scene, this.virtualCamera);
    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(previousColor, previousAlpha);

    for (const obj of hidden) obj.visible = true;
    this.mesh.visible = true;

    this.uniforms.uReflection.value = this.reflectionTarget.texture;
    this.uniforms.uHasReflection.value = 1;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.reflectionTarget?.dispose();
  }
}
