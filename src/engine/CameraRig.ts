import * as THREE from 'three';
import type { CameraPreset } from '../state/store';

export type NamedPreset = 'nave' | 'console' | 'crown' | 'crypt';

interface PresetDefinition {
  position: [number, number, number];
  target: [number, number, number];
  fov: number;
}

interface SphericalPose {
  target: THREE.Vector3;
  radius: number;
  theta: number;
  phi: number;
  fov: number;
}

export const CAMERA_PRESETS: Record<NamedPreset, PresetDefinition> = {
  nave: { position: [0, 3.8, 20.0], target: [0, 5.6, 0], fov: 44 },
  console: { position: [0, 2.6, 8.2], target: [0, 2.2, 4.0], fov: 36 },
  crown: { position: [-6.5, 11.5, 10.5], target: [0, 9.0, 0], fov: 42 },
  crypt: { position: [4.8, 1.0, 8.8], target: [0, 0.9, 3.2], fov: 40 },
};

function poseFromPreset(preset: PresetDefinition): SphericalPose {
  const target = new THREE.Vector3(...preset.target);
  const pos = new THREE.Vector3(...preset.position);
  const offset = pos.clone().sub(target);
  const radius = offset.length();
  const theta = Math.atan2(offset.x, offset.z);
  const phi = Math.acos(THREE.MathUtils.clamp(offset.y / radius, -1, 1));
  return { target, radius, theta, phi, fov: preset.fov };
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  private readonly dom: HTMLElement;
  private readonly onChange: (preset: CameraPreset) => void;

  private target = new THREE.Vector3(0, 6.2, 0);
  private desiredTarget = new THREE.Vector3(0, 6.2, 0);
  private radius = 19.5;
  private desiredRadius = 19.5;
  private theta = 0;
  private desiredTheta = 0;
  private phi = 1.725;
  private desiredPhi = 1.725;
  private fov = 40;

  private preset: CameraPreset = 'nave';
  private transition: {
    from: SphericalPose;
    to: SphericalPose;
    elapsed: number;
    duration: number;
  } | null = null;

  private readonly pointers = new Map<number, { x: number; y: number }>();
  private dragMode: 'none' | 'orbit' | 'pan' | 'pinch' = 'none';
  private lastPointer = { x: 0, y: 0 };
  private lastPinchDistance = 0;
  private lastPinchMid = { x: 0, y: 0 };
  private moved = false;

  constructor(camera: THREE.PerspectiveCamera, dom: HTMLElement, onChange: (preset: CameraPreset) => void) {
    this.camera = camera;
    this.dom = dom;
    this.onChange = onChange;
    const initial = poseFromPreset(CAMERA_PRESETS.nave);
    this.target.copy(initial.target);
    this.desiredTarget.copy(initial.target);
    this.radius = initial.radius;
    this.desiredRadius = initial.radius;
    this.theta = initial.theta;
    this.desiredTheta = initial.theta;
    this.phi = initial.phi;
    this.desiredPhi = initial.phi;
    this.fov = initial.fov;
    this.applyCamera();

    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('pointercancel', this.onPointerUp);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    dom.addEventListener('contextmenu', this.onContextMenu);
  }

  getPreset(): CameraPreset {
    return this.preset;
  }

  setPreset(name: NamedPreset): void {
    const to = poseFromPreset(CAMERA_PRESETS[name]);
    // Normalise the winding direction so transitions take the short way round.
    let targetTheta = to.theta;
    while (targetTheta - this.theta > Math.PI) targetTheta -= Math.PI * 2;
    while (targetTheta - this.theta < -Math.PI) targetTheta += Math.PI * 2;
    to.theta = targetTheta;
    this.transition = {
      from: { target: this.target.clone(), radius: this.radius, theta: this.theta, phi: this.phi, fov: this.fov },
      to,
      elapsed: 0,
      duration: 1.2,
    };
    this.preset = name;
    this.onChange(name);
  }

  private readonly onContextMenu = (event: Event): void => {
    event.preventDefault();
  };

  private readonly onPointerDown = (event: PointerEvent): void => {
    try {
      this.dom.setPointerCapture?.(event.pointerId);
    } catch {
      /* synthetic pointers have no capture target */
    }
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    this.transition = null;
    if (this.pointers.size === 2) {
      const pts = [...this.pointers.values()];
      this.lastPinchDistance = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      this.lastPinchMid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      this.dragMode = 'pinch';
    } else if (event.button === 2 || event.shiftKey) {
      this.dragMode = 'pan';
      this.lastPointer = { x: event.clientX, y: event.clientY };
    } else {
      this.dragMode = 'orbit';
      this.lastPointer = { x: event.clientX, y: event.clientY };
      this.moved = false;
    }
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (!this.pointers.has(event.pointerId)) return;
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (this.dragMode === 'pinch' && this.pointers.size >= 2) {
      const pts = [...this.pointers.values()];
      const distance = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      if (this.lastPinchDistance > 0) {
        const scale = distance / this.lastPinchDistance;
        this.desiredRadius = THREE.MathUtils.clamp(this.desiredRadius / Math.max(0.5, Math.min(2, scale)), 4.0, 27.0);
        this.pan(mid.x - this.lastPinchMid.x, mid.y - this.lastPinchMid.y);
      }
      this.lastPinchDistance = distance;
      this.lastPinchMid = mid;
      this.moved = true;
      return;
    }

    if (this.dragMode === 'pan') {
      this.pan(event.clientX - this.lastPointer.x, event.clientY - this.lastPointer.y);
      this.lastPointer = { x: event.clientX, y: event.clientY };
      this.moved = true;
    } else if (this.dragMode === 'orbit') {
      const dx = event.clientX - this.lastPointer.x;
      const dy = event.clientY - this.lastPointer.y;
      if (Math.abs(dx) + Math.abs(dy) > 0) this.moved = true;
      this.desiredTheta = THREE.MathUtils.clamp(this.desiredTheta - dx * 0.0045, -1.2, 1.2);
      this.desiredPhi = THREE.MathUtils.clamp(this.desiredPhi - dy * 0.003, 0.95, 1.78);
      this.lastPointer = { x: event.clientX, y: event.clientY };
    }
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    this.pointers.delete(event.pointerId);
    if (this.pointers.size === 0) {
      if (this.moved && this.preset !== 'free') {
        this.preset = 'free';
        this.onChange('free');
      }
      this.dragMode = 'none';
    } else if (this.pointers.size === 1) {
      const remaining = [...this.pointers.values()][0];
      this.lastPointer = { x: remaining.x, y: remaining.y };
      this.dragMode = 'orbit';
    }
  };

  private pan(dx: number, dy: number): void {
    const right = new THREE.Vector3();
    const up = new THREE.Vector3();
    this.camera.matrixWorld.extractBasis(right, up, new THREE.Vector3());
    const scale = this.desiredRadius * 0.0016;
    this.desiredTarget.addScaledVector(right, -dx * scale);
    this.desiredTarget.addScaledVector(up, dy * scale);
    this.desiredTarget.x = THREE.MathUtils.clamp(this.desiredTarget.x, -4, 4);
    this.desiredTarget.y = THREE.MathUtils.clamp(this.desiredTarget.y, 0.8, 9.5);
    this.desiredTarget.z = THREE.MathUtils.clamp(this.desiredTarget.z, -1, 7);
  }

  private readonly onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    this.transition = null;
    this.desiredRadius = THREE.MathUtils.clamp(this.desiredRadius * Math.exp(event.deltaY * 0.001), 4.0, 27.0);
    this.desiredRadius = THREE.MathUtils.clamp(this.desiredRadius, 4.0, 27.0);
  };

  update(dt: number): void {
    if (this.transition) {
      this.transition.elapsed += dt;
      const raw = Math.min(1, this.transition.elapsed / this.transition.duration);
      const k = easeInOutCubic(raw);
      const from = this.transition.from;
      const to = this.transition.to;
      this.target.lerpVectors(from.target, to.target, k);
      this.desiredTarget.copy(this.target);
      this.radius = THREE.MathUtils.lerp(from.radius, to.radius, k);
      this.desiredRadius = this.radius;
      this.theta = THREE.MathUtils.lerp(from.theta, to.theta, k);
      this.desiredTheta = this.theta;
      this.phi = THREE.MathUtils.lerp(from.phi, to.phi, k);
      this.desiredPhi = this.phi;
      this.fov = THREE.MathUtils.lerp(from.fov, to.fov, k);
      if (raw >= 1) this.transition = null;
      this.applyCamera();
      return;
    }

    const smoothing = 1 - Math.exp(-dt * 12);
    this.target.lerp(this.desiredTarget, smoothing);
    this.radius += (this.desiredRadius - this.radius) * smoothing;
    this.theta += (this.desiredTheta - this.theta) * smoothing;
    this.phi += (this.desiredPhi - this.phi) * smoothing;
    this.applyCamera();
  }

  private applyCamera(): void {
    const sinPhi = Math.sin(this.phi);
    this.camera.position.set(
      this.target.x + this.radius * sinPhi * Math.sin(this.theta),
      this.target.y + this.radius * Math.cos(this.phi),
      this.target.z + this.radius * sinPhi * Math.cos(this.theta),
    );
    this.camera.lookAt(this.target);
    if (Math.abs(this.camera.fov - this.fov) > 0.001) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();
  }

  dispose(): void {
    this.dom.removeEventListener('pointerdown', this.onPointerDown);
    this.dom.removeEventListener('pointermove', this.onPointerMove);
    this.dom.removeEventListener('pointerup', this.onPointerUp);
    this.dom.removeEventListener('pointercancel', this.onPointerUp);
    this.dom.removeEventListener('wheel', this.onWheel);
    this.dom.removeEventListener('contextmenu', this.onContextMenu);
  }
}
