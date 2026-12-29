import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import {
  CameraMode,
  GamePhase,
  HudSnapshot,
  InputState,
  MOOD_PRESETS,
  MoodPreset,
  PAINT_FINISHES,
  PaintFinish,
  RaceResult,
  RivalState,
  ShowroomCameraPreset,
  VehicleState,
  WHEEL_FINISHES,
  WheelFinish,
} from '../game/types';
import {
  REDLINE_RPM,
  computePlayerPosition,
  createInitialRivals,
  createInitialVehicle,
  isWrongWay,
  saveRaceResult,
  stepRival,
  stepVehicle,
} from '../game/physics';
import { sampleTrack } from '../game/trackMath';
import { createProceduralTextures, ProceduralTexturePack } from './textures';
import {
  SpeedMotionBlurShader,
  createGpuBurstParticles,
  createGpuRainSystem,
  createSkyMaterial,
} from './shaders';
import { SculptedCarRig, createSculptedHypercar, exportCarToGLB } from './carGeometry';
import { BuiltWorld, buildCoastalWorld } from './worldBuilder';
import { EngineAudio } from '../audio/engineAudio';

export interface EngineCallbacks {
  onHudUpdate: (snap: HudSnapshot) => void;
  onRaceFinish: (result: RaceResult) => void;
  onContextLost: () => void;
}

// Pre-allocated zero-GC scratch objects outside render loop
const _camTargetPos = new THREE.Vector3();
const _camTargetLook = new THREE.Vector3();
const _camCurrentLook = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _sunVec = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  const probe = document.createElement('canvas');
  const gl = probe.getContext('webgl2') || probe.getContext('webgl');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param) || '');
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

const SHOWROOM_PRESETS: Record<ShowroomCameraPreset, { offset: [number, number, number]; look: [number, number, number] }> = {
  hero: { offset: [4.2, 1.55, 4.9], look: [0, 0.62, 0.15] },
  rear: { offset: [-3.9, 1.4, -4.8], look: [0, 0.58, -0.35] },
  wheel: { offset: [2.45, 0.56, 1.95], look: [0.85, 0.36, 1.32] },
  cockpit: { offset: [0.34, 0.96, -0.05], look: [0.3, 0.72, 2.2] },
  engine: { offset: [1.65, 1.95, -2.55], look: [0, 0.68, -1.25] },
};

export class RacingEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private audio: EngineAudio;
  public readonly isSoftwareGl: boolean;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private motionBlurPass: ShaderPass | null = null;

  private textures: ProceduralTexturePack;
  private pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private skyMat: THREE.ShaderMaterial;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private softboxes: THREE.RectAreaLight[] = [];
  private world: BuiltWorld;
  private playerCar: SculptedCarRig;
  private rivalCars: Array<{ state: RivalState; rig: SculptedCarRig }> = [];
  private rainSys: ReturnType<typeof createGpuRainSystem>;
  private burstSys: ReturnType<typeof createGpuBurstParticles>;

  private phase: GamePhase = 'title';
  private cameraMode: CameraMode = 'chase';
  private mood: MoodPreset = MOOD_PRESETS[0];
  private paint: PaintFinish = PAINT_FINISHES[0];
  private wheelFinish: WheelFinish = WHEEL_FINISHES[0];
  private inspectOpenTarget = 0;
  private inspectOpenCurrent = 0;
  private showroomCamGoal: { pos: THREE.Vector3; look: THREE.Vector3 } | null = null;

  private vehicle: VehicleState = createInitialVehicle();
  private rivals: RivalState[] = createInitialRivals();
  private input: InputState = {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    boost: false,
    shiftUpQueued: false,
    shiftDownQueued: false,
  };

  private countdownTimer = 3.6;
  private lastCountdownInt = 4;
  private finishNotified = false;
  private trauma = 0;
  private elapsedSec = 0;
  private lastTimeMs = 0;
  private lastHudPushMs = 0;
  private frameId = 0;
  private disposed = false;
  private resizeObs: ResizeObserver;

  constructor(container: HTMLElement, audio: EngineAudio, callbacks: EngineCallbacks) {
    this.container = container;
    this.audio = audio;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();

    const width = Math.max(1, container.clientWidth || window.innerWidth);
    const height = Math.max(1, container.clientHeight || window.innerHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.mood.exposure;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.callbacks.onContextLost();
    });
    container.appendChild(canvas);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(this.mood.fogHex, this.mood.fogDensity);
    this.scene.background = new THREE.Color(this.mood.fogHex);

    this.camera = new THREE.PerspectiveCamera(54, width / height, 0.15, 5600);
    this.camera.position.set(4.5, 8.5, 5.2);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = false;
    this.controls.minDistance = 2.0;
    this.controls.maxDistance = 12.0;
    this.controls.maxPolarAngle = Math.PI * 0.485;
    this.controls.enabled = false;
    this.controls.addEventListener('start', () => {
      this.showroomCamGoal = null;
    });

    // Procedural PBR textures pack
    this.textures = createProceduralTextures(this.renderer.capabilities.getMaxAnisotropy());

    // Luminous atmospheric Rayleigh/Mie sky dome (scaled past far terrain peaks)
    this.skyMat = createSkyMaterial();
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(3400, 36, 24), this.skyMat);
    this.scene.add(skyDome);

    // Dynamic PMREM generator (re-baked from our real sky dome per mood!)
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmrem.compileEquirectangularShader();

    // Warm/cool 3-point lighting rig + tight shadow frustum tracking the player car
    this.hemiLight = new THREE.HemisphereLight(
      this.mood.hemiSkyHex,
      this.mood.hemiGroundHex,
      this.mood.hemiIntensity
    );
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(this.mood.sunColorHex, this.mood.sunIntensity);
    this.sunLight.position.set(-60, 26, -72);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    const d = 32;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 180;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight(this.mood.rimColorHex, this.mood.rimIntensity);
    this.rimLight.position.set(40, 18, 65);
    this.scene.add(this.rimLight);

    // Studio softbox RectAreaLights for ultra-crisp liquid automotive paint reflections (GPU path!)
    if (!this.isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      const sb1 = new THREE.RectAreaLight('#fff0de', 2.4, 10, 2.2);
      sb1.position.set(0, 5.2, 2.5);
      sb1.lookAt(0, 0.8, 0);
      const sb2 = new THREE.RectAreaLight('#c6deff', 1.8, 8, 1.8);
      sb2.position.set(-6.5, 3.6, 0);
      sb2.lookAt(0, 0.8, 0);
      this.scene.add(sb1, sb2);
      this.softboxes.push(sb1, sb2);
    }

    // World & circuit (includes true planar Reflector + InstancedMesh props)
    this.world = buildCoastalWorld(this.textures, this.isSoftwareGl);
    this.scene.add(this.world.group);

    // Hero sculpted hypercar
    this.playerCar = createSculptedHypercar(this.textures, this.paint, this.wheelFinish, {
      isSoftwareGl: this.isSoftwareGl,
    });
    this.scene.add(this.playerCar.root);

    // Rival sculpted hypercars in distinct metallic liveries
    this.rivalCars = this.rivals.map((r) => {
      const rivalPaint: PaintFinish = {
        ...PAINT_FINISHES[0],
        hex: r.colorHex,
        caliperHex: r.caliperHex,
        metalness: 0.78,
        roughness: 0.22,
      };
      const rig = createSculptedHypercar(this.textures, rivalPaint, this.wheelFinish, {
        isSoftwareGl: this.isSoftwareGl,
        isRival: true,
      });
      this.scene.add(rig.root);
      return { state: r, rig };
    });

    // GPU rain streaks + pooled wet spray/spark/ember emitter
    this.rainSys = createGpuRainSystem(this.isSoftwareGl ? 240 : 1100);
    this.scene.add(this.rainSys.points);

    this.burstSys = createGpuBurstParticles(this.isSoftwareGl ? 180 : 480);
    this.scene.add(this.burstSys.points);

    // HDR Bloom + Speed-Reactive Radial Motion Blur post-processing stack (GPU path)
    if (!this.isSoftwareGl) {
      const rt = new THREE.WebGLRenderTarget(width, height, {
        type: THREE.HalfFloatType,
        samples: 2,
      });
      this.composer = new EffectComposer(this.renderer, rt);
      this.composer.addPass(new RenderPass(this.scene, this.camera));

      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.floor(width / 2), Math.floor(height / 2)),
        this.mood.bloomStrength,
        0.45,
        0.92
      );
      this.composer.addPass(this.bloomPass);

      this.motionBlurPass = new ShaderPass(SpeedMotionBlurShader);
      this.composer.addPass(this.motionBlurPass);
      this.composer.addPass(new OutputPass());
    }

    this.applyMood(this.mood);
    this.syncCarsToState(0.016);

    // Snap camera immediately to hero title framing so frame 0 is never empty/black
    const v = this.vehicle;
    const initAngle = 0.62;
    const initDist = 5.45;
    this.camera.position.set(
      v.x + Math.sin(v.heading + initAngle) * initDist,
      v.y + 1.28,
      v.z + Math.cos(v.heading + initAngle) * initDist
    );
    _camCurrentLook.set(
      v.x + Math.cos(v.heading) * 0.9,
      v.y + 0.58,
      v.z + Math.sin(v.heading) * 0.25
    );
    this.camera.lookAt(_camCurrentLook);
    this.camera.fov = 44;
    this.camera.updateProjectionMatrix();

    // Pre-warm shaders on GPU
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Responsive ResizeObserver
    this.resizeObs = new ResizeObserver(() => this.handleResize());
    this.resizeObs.observe(container);

    // Draw frame 0 immediately so screenshots and users see the sculpted car right away
    this.lastTimeMs = performance.now();
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
    this.scheduleNextFrame();
  }

  private handleResize(): void {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    if (this.composer) {
      this.composer.setSize(width, height);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(Math.floor(width / 2), Math.floor(height / 2));
    }
  }

  public setPhase(next: GamePhase): void {
    this.phase = next;
    document.body.dataset.state = next;
    this.controls.enabled = next === 'showroom';

    if (next === 'showroom') {
      this.inspectOpenTarget = 0;
      this.setShowroomCamera('hero');
      if (this.showroomCamGoal) {
        this.camera.position.copy(this.showroomCamGoal.pos);
        this.controls.target.copy(this.showroomCamGoal.look);
        this.controls.update();
        this.showroomCamGoal = null;
      }
      this.audio.playMechanicalClick(1.1);
    } else if (next === 'playing') {
      this.inspectOpenTarget = 0;
      this.showroomCamGoal = null;
      const portraitPull = this.camera.aspect < 1 ? 2.5 : 0;
      const portraitLift = this.camera.aspect < 1 ? 0.55 : 0;
      this.camera.position.set(
        this.vehicle.x - Math.sin(this.vehicle.heading) * (6.4 + portraitPull),
        this.vehicle.y + 2.35 + portraitLift,
        this.vehicle.z - Math.cos(this.vehicle.heading) * (6.4 + portraitPull)
      );
      this.camera.lookAt(
        this.vehicle.x + Math.sin(this.vehicle.heading) * 6,
        this.vehicle.y + 0.9,
        this.vehicle.z + Math.cos(this.vehicle.heading) * 6
      );
    } else {
      this.inspectOpenTarget = 0;
      this.world.setCountdownLights(99);
    }
  }

  public startNewRace(): void {
    this.vehicle = createInitialVehicle();
    this.rivals = createInitialRivals();
    this.rivalCars.forEach((rc, i) => {
      rc.state = this.rivals[i];
    });
    this.countdownTimer = 2.6;
    this.lastCountdownInt = 4;
    this.finishNotified = false;
    this.trauma = 0;
    this.setPhase('playing');
    this.syncCarsToState(0.016);
    this.pushHudSnapshot(true);
  }

  public setInput(partial: Partial<InputState>): void {
    Object.assign(this.input, partial);
  }

  public queueShift(dir: -1 | 1): void {
    if (dir > 0) this.input.shiftUpQueued = true;
    else this.input.shiftDownQueued = true;
  }

  public cycleCameraMode(): CameraMode {
    const order: CameraMode[] = ['chase', 'low', 'hood', 'cockpit'];
    const idx = order.indexOf(this.cameraMode);
    this.cameraMode = order[(idx + 1) % order.length];
    this.audio.playMechanicalClick(1.25);
    return this.cameraMode;
  }

  public setPaintFinish(finish: PaintFinish): void {
    this.paint = finish;
    this.playerCar.applyPaint(finish);
    this.audio.playMechanicalClick(1.0);
  }

  public setWheelFinish(finish: WheelFinish): void {
    this.wheelFinish = finish;
    this.playerCar.applyWheelFinish(finish);
    this.audio.playMechanicalClick(1.08);
  }

  public applyMood(mood: MoodPreset): void {
    this.mood = mood;
    this.skyMat.uniforms.uTopColor.value.set(mood.skyTopHex);
    this.skyMat.uniforms.uHorizonColor.value.set(mood.skyHorizonHex);
    this.skyMat.uniforms.uBottomColor.value.set(mood.skyBottomHex);
    this.skyMat.uniforms.uSunColor.value.set(mood.sunColorHex);
    _sunVec.set(mood.sunDir[0], mood.sunDir[1], mood.sunDir[2]).normalize();
    this.skyMat.uniforms.uSunDir.value.copy(_sunVec);

    this.hemiLight.color.set(mood.hemiSkyHex);
    this.hemiLight.groundColor.set(mood.hemiGroundHex);
    this.hemiLight.intensity = mood.hemiIntensity;

    this.sunLight.color.set(mood.sunColorHex);
    this.sunLight.intensity = mood.sunIntensity;

    this.rimLight.color.set(mood.rimColorHex);
    this.rimLight.intensity = mood.rimIntensity;

    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.set(mood.fogHex);
      this.scene.fog.density = mood.fogDensity;
    }
    this.scene.background = new THREE.Color(mood.fogHex);
    this.renderer.toneMappingExposure = mood.exposure;

    this.world.setWetness(mood.wetness);
    this.world.setMood(mood);
    this.playerCar.setHeadlightIntensity(mood.headlightIntensity);
    if (this.bloomPass) {
      this.bloomPass.strength = mood.bloomStrength;
    }

    // Re-bake IBL PMREM directly from our live sky dome so car clearcoat mirrors the real sunset/azure sky!
    const envScene = new THREE.Scene();
    const envSky = new THREE.Mesh(new THREE.SphereGeometry(60, 24, 16), this.skyMat);
    envScene.add(envSky);
    const nextEnv = this.pmrem.fromScene(envScene, 0.015);
    this.scene.environment = nextEnv.texture;
    if (this.envRT) this.envRT.dispose();
    this.envRT = nextEnv;
    envSky.geometry.dispose();
  }

  public setInspectOpen(open: boolean): void {
    this.inspectOpenTarget = open ? 1 : 0;
    this.audio.playMechanicalClick(open ? 0.85 : 1.15);
  }

  public setShowroomCamera(preset: ShowroomCameraPreset): void {
    const spec = SHOWROOM_PRESETS[preset];
    const h = this.vehicle.heading;
    const cosH = Math.cos(h);
    const sinH = Math.sin(h);
    const rx = (x: number, z: number) => x * cosH + z * sinH;
    const rz = (x: number, z: number) => -x * sinH + z * cosH;

    this.showroomCamGoal = {
      pos: new THREE.Vector3(
        this.vehicle.x + rx(spec.offset[0], spec.offset[2]),
        this.vehicle.y + spec.offset[1],
        this.vehicle.z + rz(spec.offset[0], spec.offset[2])
      ),
      look: new THREE.Vector3(
        this.vehicle.x + rx(spec.look[0], spec.look[2]),
        this.vehicle.y + spec.look[1],
        this.vehicle.z + rz(spec.look[0], spec.look[2])
      ),
    };
    this.audio.playMechanicalClick(1.18);
  }

  public async exportBlenderGLB(): Promise<void> {
    this.audio.playMechanicalClick(0.95);
    await exportCarToGLB(this.playerCar.root, 'riva_corsa_gtx.glb');
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (gl && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 80);
    }
  }

  private tick(): void {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min(Math.max((now - this.lastTimeMs) / 1000, 0.001), 0.05);
    this.lastTimeMs = now;
    this.elapsedSec += dt;

    // 1. Advance simulation
    let raceActive = false;
    if (this.phase === 'playing') {
      if (this.countdownTimer > 0) {
        this.countdownTimer = Math.max(0, this.countdownTimer - dt);
        const cInt = Math.ceil(this.countdownTimer);
        if (cInt < this.lastCountdownInt && cInt >= 0 && cInt <= 3) {
          this.lastCountdownInt = cInt;
          this.audio.playCountdownTone(cInt === 0);
        }
        this.world.setCountdownLights(this.countdownTimer);
      } else {
        raceActive = true;
        this.world.setCountdownLights(0);
      }

      stepVehicle(this.vehicle, this.input, dt, raceActive);
      this.input.shiftUpQueued = false;
      this.input.shiftDownQueued = false;

      for (const r of this.rivals) {
        stepRival(r, dt, raceActive && !this.vehicle.finished, this.elapsedSec);
      }

      if (this.vehicle.wallHitImpulse > 0.25) {
        this.trauma = Math.min(1, this.trauma + this.vehicle.wallHitImpulse * 0.65);
      }

      if (this.vehicle.finished && !this.finishNotified) {
        this.finishNotified = true;
        const pos = computePlayerPosition(this.vehicle, this.rivals);
        const result = saveRaceResult(this.vehicle, pos, this.rivals.length + 1);
        this.callbacks.onRaceFinish(result);
        this.setPhase('gameover');
      }
    } else {
      // Smooth dihedral door / rear engine clamshell animation in Showroom
      this.inspectOpenCurrent = THREE.MathUtils.damp(this.inspectOpenCurrent, this.inspectOpenTarget, 4.5, dt);
      this.playerCar.setInspectOpen(this.inspectOpenCurrent);
    }

    // 2. Sync 3D cars & lights to state
    this.syncCarsToState(dt);
    this.skyMat.uniforms.uTime.value = this.elapsedSec;
    this.world.updateTime(this.elapsedSec);

    // 3. Emit wet tire spray, titanium drift sparks & exhaust embers
    this.emitParticles(dt);
    this.rainSys.update(
      this.elapsedSec,
      this.vehicle.x,
      this.vehicle.y,
      this.vehicle.z,
      this.vehicle.vx,
      this.vehicle.vz,
      this.mood.rainDensity
    );
    this.burstSys.update(dt);

    // 4. Update camera rig
    this.updateCamera(dt);

    // 5. Follow tight shadow frustum & studio softboxes around the player car
    _sunVec.set(this.mood.sunDir[0], this.mood.sunDir[1], this.mood.sunDir[2]).normalize();
    this.sunLight.position.set(
      this.vehicle.x + _sunVec.x * 75,
      this.vehicle.y + Math.max(22, _sunVec.y * 85),
      this.vehicle.z + _sunVec.z * 75
    );
    this.sunLight.target.position.set(this.vehicle.x, this.vehicle.y, this.vehicle.z);
    if (this.softboxes.length >= 2) {
      this.softboxes[0].position.set(this.vehicle.x, this.vehicle.y + 5.2, this.vehicle.z + 2.5);
      this.softboxes[0].lookAt(this.vehicle.x, this.vehicle.y + 0.8, this.vehicle.z);
      this.softboxes[1].position.set(this.vehicle.x - 6.5, this.vehicle.y + 3.6, this.vehicle.z);
      this.softboxes[1].lookAt(this.vehicle.x, this.vehicle.y + 0.8, this.vehicle.z);
    }

    // 6. Drive speed-reactive motion blur & chromatic aberration pass
    if (this.motionBlurPass) {
      const speedNorm = THREE.MathUtils.clamp((Math.abs(this.vehicle.speed) - 32) / 62, 0, 1);
      const blurAmt =
        this.phase === 'playing'
          ? speedNorm * 0.65 + (this.vehicle.boosting ? 0.38 : 0) + (this.vehicle.drifting ? 0.16 : 0)
          : 0;
      this.motionBlurPass.uniforms.uStrength.value = blurAmt;
      this.motionBlurPass.uniforms.uChromatic.value = this.vehicle.boosting ? 0.85 : speedNorm * 0.35;
    }

    // 7. Update studio audio engine
    this.audio.update({
      rpm: this.vehicle.rpm,
      throttle: this.input.throttle,
      brake: this.input.brake,
      speedMs: this.vehicle.speed,
      turboBoost: this.vehicle.turboBoost,
      slipAngle: this.vehicle.slipAngle,
      brakeGlow: this.vehicle.brakeGlow,
      rainDensity: this.mood.rainDensity,
      wetness: this.mood.wetness,
      boosting: this.vehicle.boosting,
      shiftDir: this.vehicle.lastShiftDir,
      blowOffPulse: this.vehicle.blowOffPulse,
      backfirePulse: this.vehicle.backfirePulse,
      wallHitImpulse: this.vehicle.wallHitImpulse,
      active: this.phase === 'playing' && !this.vehicle.finished,
    });

    // 8. Render frame
    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    // 9. Throttled HUD updates (~15Hz max to keep React zero-jank)
    if (this.phase === 'playing' && now - this.lastHudPushMs > 65) {
      this.lastHudPushMs = now;
      this.pushHudSnapshot(false);
    }

    this.scheduleNextFrame();
  }

  private syncCarsToState(dt: number): void {
    const v = this.vehicle;
    const sp = sampleTrack(v.trackS);
    this.playerCar.root.position.set(v.x, v.y + v.suspensionBump, v.z);
    this.playerCar.root.rotation.order = 'YXZ';
    this.playerCar.root.rotation.y = v.heading;
    this.playerCar.root.rotation.x = -sp.ty * 0.45;
    this.playerCar.root.rotation.z = sp.bankAngle * 0.4;

    this.playerCar.bodyTiltGroup.rotation.x = v.pitch;
    this.playerCar.bodyTiltGroup.rotation.z = v.roll;

    this.playerCar.frontWheelSteerPivots[0].rotation.y = v.steerAngle;
    this.playerCar.frontWheelSteerPivots[1].rotation.y = v.steerAngle;
    for (const w of this.playerCar.wheelSpinGroups) {
      w.rotation.x = v.wheelSpin;
    }

    this.playerCar.setBrakeState(this.input.brake > 0.1 || this.phase !== 'playing', v.brakeGlow);
    this.playerCar.setAfterfire(v.boosting ? 0.92 + Math.random() * 0.15 : v.backfirePulse);
    this.playerCar.setShiftLeds((v.rpm - 1050) / (REDLINE_RPM - 1050));

    for (const cone of this.playerCar.headlightConeMaterials) {
      cone.uniforms.uTime.value = this.elapsedSec;
    }

    // Sync rival cars (hidden during solo Title & Showroom hero presentations)
    const showRivals = this.phase === 'playing' || this.phase === 'paused' || this.phase === 'gameover';
    for (const rc of this.rivalCars) {
      rc.rig.root.visible = showRivals;
      if (!showRivals) continue;
      const r = rc.state;
      const rsp = sampleTrack(r.trackS);
      rc.rig.root.position.set(r.x, r.y, r.z);
      rc.rig.root.rotation.order = 'YXZ';
      rc.rig.root.rotation.y = r.heading;
      rc.rig.root.rotation.x = -rsp.ty * 0.45;
      rc.rig.root.rotation.z = rsp.bankAngle * 0.4;
      rc.rig.frontWheelSteerPivots[0].rotation.y = r.steerAngle;
      rc.rig.frontWheelSteerPivots[1].rotation.y = r.steerAngle;
      for (const w of rc.rig.wheelSpinGroups) w.rotation.x = r.wheelSpin;
      rc.rig.setBrakeState(r.brakeGlow > 0.15, r.brakeGlow);
      rc.rig.setHeadlightIntensity(this.mood.headlightIntensity * 0.6);
    }

    this.trauma = Math.max(0, this.trauma - dt * 1.9);
  }

  private emitParticles(dt: number): void {
    const v = this.vehicle;
    if (this.phase !== 'playing' || Math.abs(v.speed) < 8) return;

    _fwd.set(Math.sin(v.heading), 0, Math.cos(v.heading));
    _right.set(-Math.cos(v.heading), 0, Math.sin(v.heading));

    // Wet-road roostertail tire spray behind rear tires
    if (this.mood.wetness > 0.2 && Math.random() < Math.min(0.95, (Math.abs(v.speed) / 40) * dt * 65)) {
      for (const side of [-0.88, 0.88]) {
        const px = v.x - _fwd.x * 1.65 + _right.x * side;
        const pz = v.z - _fwd.z * 1.65 + _right.z * side;
        this.burstSys.spawn(
          px,
          v.y + 0.16,
          pz,
          (Math.random() - 0.5) * 1.4 - v.vx * 0.18,
          1.2 + Math.random() * 1.8,
          (Math.random() - 0.5) * 1.4 - v.vz * 0.18,
          0.42 + Math.random() * 0.24,
          0.35 + (v.drifting ? 0.35 : 0.08),
          0.72,
          0.8,
          0.9
        );
      }
    }

    // Titanium drift / guardrail sparks
    if (v.drifting || v.wallHitImpulse > 0.15) {
      const burst = v.wallHitImpulse > 0.15 ? 4 : 1;
      for (let i = 0; i < burst; i++) {
        const side = v.drifting ? (v.slipAngle > 0 ? -0.92 : 0.92) : (v.lateralOffset > 0 ? 1.0 : -1.0);
        this.burstSys.spawn(
          v.x - _fwd.x * 1.2 + _right.x * side,
          v.y + 0.12,
          v.z - _fwd.z * 1.2 + _right.z * side,
          (Math.random() - 0.5) * 5.0 - v.vx * 0.22,
          1.5 + Math.random() * 3.2,
          (Math.random() - 0.5) * 5.0 - v.vz * 0.22,
          0.26 + Math.random() * 0.18,
          0.14,
          1.0,
          0.65,
          0.22
        );
      }
    }

    // Nitro exhaust blue-amber embers
    if (v.boosting) {
      for (const ex of [-0.14, 0.14]) {
        this.burstSys.spawn(
          v.x - _fwd.x * 2.4 + _right.x * ex,
          v.y + 0.39,
          v.z - _fwd.z * 2.4 + _right.z * ex,
          (Math.random() - 0.5) * 0.8 - _fwd.x * 8,
          0.3 + Math.random() * 0.6,
          (Math.random() - 0.5) * 0.8 - _fwd.z * 8,
          0.18,
          0.26,
          0.55,
          0.78,
          1.0
        );
      }
    }
  }

  private updateCamera(dt: number): void {
    const v = this.vehicle;

    if (this.phase === 'title') {
      // Dramatic low cinematic hero orbit framing the hypercar in the right/center third
      // with calm negative space on the left for the Riva Corsa title lockup!
      const angle = 0.62 + Math.sin(this.elapsedSec * 0.22) * 0.24;
      const dist = 5.45;
      _camTargetPos.set(
        v.x + Math.sin(v.heading + angle) * dist,
        v.y + 1.28 + Math.sin(this.elapsedSec * 0.35) * 0.08,
        v.z + Math.cos(v.heading + angle) * dist
      );
      _camTargetLook.set(
        v.x + Math.cos(v.heading) * 0.9,
        v.y + 0.58,
        v.z + Math.sin(v.heading) * 0.25
      );
      this.camera.position.lerp(_camTargetPos, 1 - Math.exp(-3.5 * dt));
      _camCurrentLook.lerp(_camTargetLook, 1 - Math.exp(-4.0 * dt));
      this.camera.lookAt(_camCurrentLook);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 44, 5, dt);
      this.camera.updateProjectionMatrix();
      return;
    }

    if (this.phase === 'showroom') {
      if (this.showroomCamGoal) {
        const k = 1 - Math.exp(-5.0 * dt);
        this.camera.position.lerp(this.showroomCamGoal.pos, k);
        this.controls.target.lerp(this.showroomCamGoal.look, k);
        if (this.camera.position.distanceTo(this.showroomCamGoal.pos) < 0.04) {
          this.showroomCamGoal = null;
        }
      }
      this.controls.update();
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 44, 5, dt);
      this.camera.updateProjectionMatrix();
      return;
    }

    // Active Racing Cameras
    _fwd.set(Math.sin(v.heading), 0, Math.cos(v.heading));
    _right.set(-Math.cos(v.heading), 0, Math.sin(v.heading));
    const speedRatio = THREE.MathUtils.clamp(Math.abs(v.speed) / 90, 0, 1);

    const portrait = this.camera.aspect < 1;
    const portraitPull = portrait ? 2.5 : 0;
    const portraitLift = portrait ? 0.55 : 0;
    let desiredFov = (portrait ? 64 : 54) + speedRatio * 18 + (v.boosting ? 8 : 0);
    let dampPos = 9.0;

    if (this.cameraMode === 'chase') {
      const pull = 6.2 + speedRatio * 1.3 + portraitPull;
      const sway = v.slipAngle * 1.9;
      _camTargetPos.set(
        v.x - _fwd.x * pull + _right.x * sway,
        v.y + 2.28 + portraitLift + speedRatio * 0.15,
        v.z - _fwd.z * pull + _right.z * sway
      );
      _camTargetLook.set(v.x + _fwd.x * 7.5, v.y + 0.92, v.z + _fwd.z * 7.5);
    } else if (this.cameraMode === 'low') {
      _camTargetPos.set(
        v.x - _fwd.x * (4.8 + portraitPull * 0.7) + _right.x * v.slipAngle * 1.4,
        v.y + 1.25 + portraitLift * 0.4,
        v.z - _fwd.z * (4.8 + portraitPull * 0.7) + _right.z * v.slipAngle * 1.4
      );
      _camTargetLook.set(v.x + _fwd.x * 11, v.y + 0.72, v.z + _fwd.z * 11);
      desiredFov += 6;
    } else if (this.cameraMode === 'hood') {
      _camTargetPos.set(v.x + _fwd.x * 0.85, v.y + 1.05, v.z + _fwd.z * 0.85);
      _camTargetLook.set(v.x + _fwd.x * 18, v.y + 0.85, v.z + _fwd.z * 18);
      dampPos = 26;
      desiredFov += 8;
    } else {
      // Cockpit view (inside sculpted interior behind steering wheel!)
      _camTargetPos.set(
        v.x + _fwd.x * 0.02 + _right.x * -0.34,
        v.y + 0.88,
        v.z + _fwd.z * 0.02 + _right.z * -0.34
      );
      _camTargetLook.set(v.x + _fwd.x * 16 + _right.x * -0.3, v.y + 0.74, v.z + _fwd.z * 16 + _right.z * -0.3);
      dampPos = 30;
      desiredFov = 62 + speedRatio * 10;
    }

    const shake = this.trauma * this.trauma * 0.28;
    if (shake > 0.001) {
      _camTargetPos.x += (Math.random() - 0.5) * shake;
      _camTargetPos.y += (Math.random() - 0.5) * shake;
    }

    this.camera.position.lerp(_camTargetPos, 1 - Math.exp(-dampPos * dt));
    _camCurrentLook.lerp(_camTargetLook, 1 - Math.exp(-16 * dt));
    this.camera.lookAt(_camCurrentLook);
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, desiredFov, 7, dt);
    this.camera.updateProjectionMatrix();
  }

  private pushHudSnapshot(force: boolean): void {
    if (!force && this.disposed) return;
    this.callbacks.onHudUpdate({
      speedKmh: Math.round(Math.abs(this.vehicle.speed) * 3.6),
      rpm: Math.round(this.vehicle.rpm),
      redlineRpm: REDLINE_RPM,
      gear: this.vehicle.gear,
      turboBoost: this.vehicle.turboBoost,
      nitro: Math.round(this.vehicle.nitro),
      boosting: this.vehicle.boosting,
      drifting: this.vehicle.drifting,
      driftCurrent: Math.round(this.vehicle.driftScoreCurrent),
      driftTotal: Math.round(this.vehicle.driftScoreTotal),
      lap: this.vehicle.lap,
      totalLaps: this.vehicle.totalLaps,
      position: computePlayerPosition(this.vehicle, this.rivals),
      totalCars: this.rivals.length + 1,
      lapTimeMs: Math.round(this.vehicle.lapTimeMs),
      bestLapMs: this.vehicle.bestLapMs ? Math.round(this.vehicle.bestLapMs) : null,
      totalTimeMs: Math.round(this.vehicle.totalTimeMs),
      autoGearbox: this.vehicle.autoGearbox,
      wrongWay: isWrongWay(this.vehicle),
      countdownSec: Math.ceil(this.countdownTimer),
      offTrack: this.vehicle.offTrack,
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.resizeObs.disconnect();
    this.controls.dispose();
    this.rainSys.dispose();
    this.burstSys.dispose();
    this.world.dispose();
    this.textures.dispose();
    this.envRT?.dispose();
    this.pmrem.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
