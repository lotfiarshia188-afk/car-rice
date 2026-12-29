import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { PaintFinish, WheelFinish } from '../game/types';
import { ProceduralTexturePack } from './textures';
import { createVolumetricConeMaterial } from './shaders';

export interface SculptedCarRig {
  root: THREE.Group;
  bodyTiltGroup: THREE.Group;
  paintMaterial: THREE.MeshPhysicalMaterial;
  wheelRimMaterial: THREE.MeshPhysicalMaterial;
  caliperMaterial: THREE.MeshStandardMaterial;
  brakeDiscMaterial: THREE.MeshStandardMaterial;
  tailLightMaterial: THREE.MeshStandardMaterial;
  headLightMaterial: THREE.MeshStandardMaterial;
  exhaustFlameMaterials: THREE.MeshBasicMaterial[];
  exhaustFlameMeshes: THREE.Mesh[];
  headlightConeMaterials: THREE.ShaderMaterial[];
  headlightCones: THREE.Mesh[];
  shiftLedMaterials: THREE.MeshStandardMaterial[];
  doorLeftPivot: THREE.Group;
  doorRightPivot: THREE.Group;
  engineCoverPivot: THREE.Group;
  frontWheelSteerPivots: [THREE.Group, THREE.Group];
  wheelSpinGroups: [THREE.Group, THREE.Group, THREE.Group, THREE.Group]; // FL, FR, RL, RR
  applyPaint: (finish: PaintFinish) => void;
  applyWheelFinish: (finish: WheelFinish) => void;
  setBrakeState: (brakeActive: boolean, glowTemp: number) => void;
  setHeadlightIntensity: (intensity: number) => void;
  setAfterfire: (intensity: number) => void;
  setInspectOpen: (openAmount: number) => void;
  setShiftLeds: (rpmRatio: number) => void;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Evaluates a smooth parametric hypercar cross-section station at longitudinal z in [-2.32, +2.32].
 * Produces dramatic wide wheel-arch fenders, concave side intakes, sculpted nosecone,
 * wasp-waisted cockpit, and muscular rear haunches (zero primitive boxes!).
 */
interface CarStation {
  halfW: number;
  floorY: number;
  shoulderY: number;
  hoodY: number;
  sideIndent: number;
  archFlare: number;
  shoulderRound: number;
}

function evaluateCarStation(z: number): CarStation {
  // Normalized from rear (-1) to nose (+1)
  const u = z / 2.32;

  // Base planform width tapering at nose & tail with wide rear stance
  let halfW = 0.94;
  if (z > 1.55) {
    // Swept sculpted nosecone
    halfW = 0.94 - Math.pow((z - 1.55) / 0.77, 1.85) * 0.34;
  } else if (z < -1.65) {
    // Slight Kammback rear taper
    halfW = 0.96 - Math.pow((-1.65 - z) / 0.67, 1.7) * 0.12;
  }

  // Dramatic front & rear wheel arch muscular fender flares
  const frontArch = Math.exp(-Math.pow((z - 1.36) / 0.5, 2));
  const rearArch = Math.exp(-Math.pow((z + 1.34) / 0.56, 2));
  const archFlare = frontArch * 0.085 + rearArch * 0.125;

  // Deep mid-body side air-channel scallop (coke-bottle waist)
  const waist = Math.exp(-Math.pow((z + 0.08) / 0.68, 2));
  const sideIndent = waist * 0.115;

  // Ground clearance & sculpted front splitter/rear diffuser rake
  let floorY = 0.135;
  if (z > 1.85) floorY = 0.135 + ((z - 1.85) / 0.47) * 0.055;
  if (z < -1.6) floorY = 0.135 + ((-1.6 - z) / 0.72) * 0.16;

  // Fender shoulder line height — low exotic nose peaking over arches, sweeping high over rear haunches
  let shoulderY = 0.64;
  if (z > 0.6) {
    // Nose slope dipping cleanly toward splitter
    const t = smoothstep(0.6, 2.32, z);
    shoulderY = 0.66 - t * 0.32 + frontArch * 0.12;
  } else if (z < -0.5) {
    // Muscular rising haunch over rear V10 bay
    const t = smoothstep(-0.5, -1.75, z);
    shoulderY = 0.66 + t * 0.11 + rearArch * 0.08;
    if (z < -1.85) {
      shoulderY -= smoothstep(-1.85, -2.32, z) * 0.08;
    }
  } else {
    shoulderY = 0.63 + waist * -0.025;
  }

  // Center hood / rear deck crown height (slightly recessed nose center, twin rear haunches)
  let hoodY = shoulderY + 0.04;
  if (z > 0.85) {
    hoodY = shoulderY - 0.025 + Math.exp(-Math.pow((z - 1.45) / 0.6, 2)) * 0.02;
  } else if (z < -0.9 && z > -2.0) {
    hoodY = shoulderY + 0.06;
  }

  // Shoulder curvature softness
  const shoulderRound = 0.2 + 0.15 * Math.abs(u);

  return { halfW, floorY, shoulderY, hoodY, sideIndent, archFlare, shoulderRound };
}

/**
 * Generates the closed sculpted lower monocoque body shell via parametric station lofting
 * with welded smooth normals, triplanar-friendly UVs, and computed tangents.
 */
function buildSculptedChassisGeometry(): THREE.BufferGeometry {
  const zSteps = 44;
  const ringSteps = 32; // Closed cross-section profile
  const zMin = -2.3;
  const zMax = 2.32;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iz = 0; iz <= zSteps; iz++) {
    const vz = iz / zSteps;
    const z = zMin + (zMax - zMin) * vz;
    const st = evaluateCarStation(z);

    // Wheel arch cutout lifts the outer bottom skirt tightly over each tire
    const fWheel = Math.max(0, 1 - Math.pow((z - 1.36) / 0.43, 2));
    const rWheel = Math.max(0, 1 - Math.pow((z + 1.34) / 0.46, 2));
    const archLift = Math.sqrt(Math.max(fWheel, rWheel)) * 0.43;

    const totalW = st.halfW + st.archFlare - st.sideIndent * 0.55;

    for (let ir = 0; ir <= ringSteps; ir++) {
      const vr = ir / ringSteps;
      const angle = vr * Math.PI * 2; // 0 = top center, PI/2 = +X side, PI = bottom, 3PI/2 = -X side
      const sa = Math.sin(angle);
      const ca = Math.cos(angle);

      let x = 0;
      let y = 0;
      const absSa = Math.abs(sa);
      const signX = sa >= 0 ? 1 : -1;

      if (ca >= 0) {
        // Upper sculpted deck & muscular fenders
        const lateralFrac = Math.pow(absSa, 0.88);
        x = signX * totalW * lateralFrac;
        const archShoulderBoost =
          (Math.exp(-Math.pow((z - 1.36) / 0.48, 2)) * 0.065 +
            Math.exp(-Math.pow((z + 1.34) / 0.52, 2)) * 0.075) *
          Math.pow(absSa, 1.8) *
          smoothstep(0.0, 0.5, 1 - ca * 0.5);

        const deckBlend = Math.pow(ca, 0.62);
        // Sculpted center hood crease
        const centerScoop =
          z > 0.7 && z < 2.1 ? -Math.exp(-Math.pow(lateralFrac / 0.34, 2)) * 0.042 : 0;

        y = st.floorY + 0.14 + (st.shoulderY - (st.floorY + 0.14)) * (1 - Math.pow(1 - ca, 2.2));
        y = THREE.MathUtils.lerp(y, st.hoodY + centerScoop, Math.pow(deckBlend, 1.6)) + archShoulderBoost;

        // Round the lower outer fender bevel down gently
        if (ca < 0.25) {
          const tuck = smoothstep(0.25, 0.0, ca);
          y -= tuck * 0.12;
        }
      } else {
        // Lower side skirt sculpting + underbody diffuser tuck
        const underT = -ca; // 0 at mid-side -> 1 at center floor
        const sideScoop =
          st.sideIndent * Math.exp(-Math.pow((underT - 0.32) / 0.28, 2)) * 0.9;
        const lowerWidth = totalW - sideScoop - Math.pow(underT, 2.4) * (totalW * 0.12);
        x = signX * Math.max(0, lowerWidth * Math.pow(absSa, 0.65));

        const outerLift = archLift * Math.pow(absSa, 2.4);
        const yMid = (st.floorY + st.shoulderY) * 0.52;
        y = THREE.MathUtils.lerp(yMid, st.floorY + outerLift, Math.pow(underT, 0.45));
      }

      // Nose & tail soft longitudinal cap rounding so ends are sculpted rather than razor flat
      let zMod = z;
      if (iz === 0 || iz === zSteps) {
        const capPull = 0.08 * (1 - Math.abs(x) / Math.max(0.2, totalW));
        zMod += iz === zSteps ? -0.02 + capPull * 0.4 : 0.02 - capPull * 0.4;
      }

      positions.push(x, y, zMod);
      uvs.push(vr * 4.0, vz * 5.0);
    }
  }

  for (let iz = 0; iz < zSteps; iz++) {
    for (let ir = 0; ir < ringSteps; ir++) {
      const a = iz * (ringSteps + 1) + ir;
      const b = a + ringSteps + 1;
      const c = b + 1;
      const d = a + 1;
      // Outward-facing CCW winding (verified: +z cross +angle-tangent points radially outward)
      indices.push(a, b, d);
      indices.push(d, b, c);
    }
  }

  // Cap rear and front cleanly to avoid hollow look
  const addCap = (ringIdx: number, centerZ: number, centerY: number, isFront: boolean) => {
    const cIdx = positions.length / 3;
    positions.push(0, centerY, centerZ);
    uvs.push(0.5, 0.5);
    const base = ringIdx * (ringSteps + 1);
    for (let ir = 0; ir < ringSteps; ir++) {
      const p1 = base + ir;
      const p2 = base + ir + 1;
      if (isFront) indices.push(cIdx, p1, p2);
      else indices.push(cIdx, p2, p1);
    }
  };
  addCap(0, zMin - 0.015, 0.5, false);
  addCap(zSteps, zMax + 0.015, 0.28, true);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeTangents();
  return geo;
}

/**
 * Generates the sculpted teardrop cockpit canopy / glasshouse dome (separate lofted shell).
 */
function buildCanopyGeometry(): THREE.BufferGeometry {
  const zSteps = 28;
  const xSteps = 22;
  const zMin = -1.2;
  const zMax = 1.05;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iz = 0; iz <= zSteps; iz++) {
    const vz = iz / zSteps;
    const z = zMin + (zMax - zMin) * vz;

    // Teardrop roof height peaking above driver cockpit (z ~ 0.08)
    let arch = 0;
    if (z >= 0.08) {
      const t = (z - 0.08) / (zMax - 0.08);
      arch = Math.pow(Math.max(0, 1 - t * t), 0.72);
    } else {
      const t = (0.08 - z) / (0.08 - zMin);
      arch = Math.pow(Math.max(0, 1 - Math.pow(t, 1.55)), 0.78);
    }
    const baseY = 0.61 + smoothstep(0.5, -1.2, z) * 0.06;
    const peakY = baseY + arch * 0.44;

    // Teardrop planform width tapering cleanly to rear flying buttress spine
    const widthProfile =
      0.73 *
      (z >= 0.08
        ? Math.pow(Math.max(0.08, 1 - Math.pow((z - 0.08) / 0.98, 2.2)), 0.52)
        : Math.pow(Math.max(0.08, 1 - Math.pow((0.08 - z) / 1.28, 1.65)), 0.6));

    for (let ix = 0; ix <= xSteps; ix++) {
      const vx = ix / xSteps;
      const u = (vx - 0.5) * 2; // -1..+1
      const x = u * widthProfile;
      // Double-bubble exotic roof profile
      const doubleBubble = 0.015 * Math.sin(Math.abs(u) * Math.PI) * arch;
      const dome = Math.pow(Math.max(0, 1 - u * u), 0.5);
      const y = baseY + (peakY - baseY) * dome + doubleBubble;
      positions.push(x, y, z);
      uvs.push(vx, vz);
    }
  }

  for (let iz = 0; iz < zSteps; iz++) {
    for (let ix = 0; ix < xSteps; ix++) {
      const a = iz * (xSteps + 1) + ix;
      const b = a + xSteps + 1;
      const c = b + 1;
      const d = a + 1;
      // Outward/upward facing CCW winding (+Z x +X = +Y up)
      indices.push(a, b, d);
      indices.push(d, b, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeTangents();
  return geo;
}

/**
 * Generates an airfoil cross-section ExtrudeGeometry for the GT swan-neck rear wing.
 */
function buildAirfoilWingGeometry(span: number, chord: number, thickness: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.bezierCurveTo(chord * 0.12, thickness * 1.4, chord * 0.45, thickness * 0.9, chord, thickness * 0.18);
  shape.lineTo(chord, -thickness * 0.08);
  shape.bezierCurveTo(chord * 0.55, -thickness * 0.15, chord * 0.18, -thickness * 0.55, 0, 0);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: span,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.01,
    bevelSegments: 2,
    curveSegments: 16,
  });
  // Orient so span runs along X, chord runs along -Z (leading edge toward +Z)
  geo.rotateY(-Math.PI / 2);
  geo.translate(span * 0.5, 0, chord * 0.45);
  // Subtle downforce angle of attack
  geo.rotateX(0.11);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a LatheGeometry sculpted racing tire with realistic curved sidewall & rim bead.
 */
function buildTireGeometry(outerRadius: number, innerRadius: number, width: number): THREE.BufferGeometry {
  const hw = width * 0.5;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(innerRadius, -hw * 0.86),
    new THREE.Vector2(innerRadius + 0.03, -hw * 0.98),
    new THREE.Vector2(outerRadius - 0.07, -hw * 1.01),
    new THREE.Vector2(outerRadius - 0.018, -hw * 0.92),
    new THREE.Vector2(outerRadius, -hw * 0.72),
    new THREE.Vector2(outerRadius + 0.004, 0),
    new THREE.Vector2(outerRadius, hw * 0.72),
    new THREE.Vector2(outerRadius - 0.018, hw * 0.92),
    new THREE.Vector2(outerRadius - 0.07, hw * 1.01),
    new THREE.Vector2(innerRadius + 0.03, hw * 0.98),
    new THREE.Vector2(innerRadius, hw * 0.86),
  ];
  const geo = new THREE.LatheGeometry(pts, 36);
  geo.rotateZ(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a deep-dish forged alloy wheel barrel via LatheGeometry.
 */
function buildRimBarrelGeometry(radius: number, width: number): THREE.BufferGeometry {
  const hw = width * 0.45;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(radius - 0.012, -hw),
    new THREE.Vector2(radius + 0.008, -hw),
    new THREE.Vector2(radius + 0.008, -hw + 0.025),
    new THREE.Vector2(radius - 0.018, -hw + 0.04),
    new THREE.Vector2(radius - 0.022, hw - 0.045),
    new THREE.Vector2(radius + 0.01, hw - 0.022),
    new THREE.Vector2(radius + 0.01, hw),
    new THREE.Vector2(radius - 0.012, hw),
  ];
  const geo = new THREE.LatheGeometry(pts, 32);
  geo.rotateZ(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a sculpted beveled Y-spoke forged wheel face (5 split-Y = 10 spokes!).
 */
function buildYSpokeGeometry(radius: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.014, 0.042);
  shape.lineTo(0.014, 0.042);
  shape.lineTo(0.018, radius * 0.46);
  shape.lineTo(0.068, radius * 0.96);
  shape.lineTo(0.045, radius * 0.96);
  shape.lineTo(0.004, radius * 0.56);
  shape.lineTo(-0.004, radius * 0.56);
  shape.lineTo(-0.045, radius * 0.96);
  shape.lineTo(-0.068, radius * 0.96);
  shape.lineTo(-0.018, radius * 0.46);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.024,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.004,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.012);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

// Shared static geometry cache so rival cars share buffers with zero duplicate GPU upload
interface SharedCarGeometries {
  chassis: THREE.BufferGeometry;
  canopy: THREE.BufferGeometry;
  rearWing: THREE.BufferGeometry;
  tireF: THREE.BufferGeometry;
  tireR: THREE.BufferGeometry;
  barrelF: THREE.BufferGeometry;
  barrelR: THREE.BufferGeometry;
  spokeF: THREE.BufferGeometry;
  spokeR: THREE.BufferGeometry;
  splitter: THREE.BufferGeometry;
  doorShell: THREE.BufferGeometry;
}

let sharedGeos: SharedCarGeometries | null = null;

function getSharedCarGeometries(): SharedCarGeometries {
  if (sharedGeos) return sharedGeos;

  // Front sculpted carbon splitter
  const spShape = new THREE.Shape();
  spShape.moveTo(-0.88, 0);
  spShape.quadraticCurveTo(-0.96, 0.25, -0.82, 0.46);
  spShape.quadraticCurveTo(0, 0.62, 0.82, 0.46);
  spShape.quadraticCurveTo(0.96, 0.25, 0.88, 0);
  spShape.closePath();
  const splitter = new THREE.ExtrudeGeometry(spShape, {
    depth: 0.026,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  splitter.rotateX(Math.PI / 2);
  splitter.translate(0, 0.145, 1.82);
  splitter.computeVertexNormals();

  // Sculpted dihedral door panel
  const dShape = new THREE.Shape();
  dShape.moveTo(0, 0);
  dShape.quadraticCurveTo(0.18, 0.12, 0.56, 0.16);
  dShape.lineTo(1.18, 0.19);
  dShape.quadraticCurveTo(1.28, 0.06, 1.2, -0.26);
  dShape.lineTo(0.08, -0.24);
  dShape.closePath();
  const doorShell = new THREE.ExtrudeGeometry(dShape, {
    depth: 0.06,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.02,
    bevelSegments: 3,
  });
  doorShell.rotateY(Math.PI / 2);
  doorShell.computeVertexNormals();

  sharedGeos = {
    chassis: buildSculptedChassisGeometry(),
    canopy: buildCanopyGeometry(),
    rearWing: buildAirfoilWingGeometry(1.94, 0.34, 0.042),
    tireF: buildTireGeometry(0.34, 0.228, 0.275),
    tireR: buildTireGeometry(0.36, 0.242, 0.335),
    barrelF: buildRimBarrelGeometry(0.232, 0.27),
    barrelR: buildRimBarrelGeometry(0.246, 0.325),
    spokeF: buildYSpokeGeometry(0.23),
    spokeR: buildYSpokeGeometry(0.244),
    splitter,
    doorShell,
  };
  return sharedGeos;
}

export function createSculptedHypercar(
  textures: ProceduralTexturePack,
  initialPaint: PaintFinish,
  initialWheels: WheelFinish,
  options: { isSoftwareGl: boolean; isRival?: boolean }
): SculptedCarRig {
  const geos = getSharedCarGeometries();
  const root = new THREE.Group();
  root.name = options.isRival ? 'RivalHypercar' : 'RivaCorsa_GTX';

  const bodyTiltGroup = new THREE.Group();
  root.add(bodyTiltGroup);

  // ---- PBR Materials ----
  const paintMaterial = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(initialPaint.hex),
    metalness: initialPaint.metalness,
    roughness: initialPaint.roughness,
    clearcoat: initialPaint.clearcoat,
    clearcoatRoughness: initialPaint.clearcoatRoughness,
    iridescence: initialPaint.iridescence,
    iridescenceIOR: 1.42,
    normalMap: textures.paintFlakeNormal,
    normalScale: new THREE.Vector2(0.08, 0.08),
    clearcoatNormalMap: textures.paintClearcoatNormal,
    clearcoatNormalScale: new THREE.Vector2(0.06, 0.06),
    envMapIntensity: 1.45,
  });

  const carbonMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: textures.carbonMap,
    normalMap: textures.carbonNormal,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughnessMap: textures.carbonRoughness,
    roughness: 0.48,
    metalness: 0.25,
    clearcoat: 0.92,
    clearcoatRoughness: 0.09,
    envMapIntensity: 1.15,
  });

  const grilleMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.grilleMap,
    alphaMap: textures.grilleAlpha,
    normalMap: textures.grilleNormal,
    normalScale: new THREE.Vector2(0.9, 0.9),
    alphaTest: 0.35,
    side: THREE.DoubleSide,
    metalness: 0.72,
    roughness: 0.42,
  });

  const glassMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x0b1018,
    metalness: 0.12,
    roughness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    transparent: true,
    opacity: options.isSoftwareGl ? 0.56 : 0.46,
    ior: 1.52,
    envMapIntensity: 1.65,
    depthWrite: false,
  });

  const brushedMetalMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xbec5cf,
    metalness: 0.96,
    roughness: 0.22,
    normalMap: textures.brushedNormal,
    normalScale: new THREE.Vector2(0.35, 0.35),
    anisotropy: 0.75,
    envMapIntensity: 1.35,
  });

  const titaniumExhaustMat = new THREE.MeshPhysicalMaterial({
    color: 0x8ea4c9,
    metalness: 0.96,
    roughness: 0.18,
    iridescence: 0.85,
    iridescenceIOR: 1.8,
    envMapIntensity: 1.5,
  });

  const alcantaraMaterial = new THREE.MeshStandardMaterial({
    color: 0x1a1d23,
    roughness: 0.88,
    metalness: 0.02,
    normalMap: textures.alcantaraNormal,
    normalScale: new THREE.Vector2(0.45, 0.45),
  });

  const darkTrimMaterial = new THREE.MeshStandardMaterial({
    color: 0x12151a,
    roughness: 0.62,
    metalness: 0.2,
  });

  const tireMaterial = new THREE.MeshStandardMaterial({
    color: 0x181a1f,
    normalMap: textures.tireNormal,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: textures.tireRoughness,
    roughness: 0.88,
    metalness: 0.04,
  });

  const wheelRimMaterial = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(initialWheels.hex),
    metalness: initialWheels.metalness,
    roughness: initialWheels.roughness,
    normalMap: textures.brushedNormal,
    normalScale: new THREE.Vector2(0.22, 0.22),
    anisotropy: 0.5,
    clearcoat: 0.4,
    clearcoatRoughness: 0.22,
    envMapIntensity: 1.4,
  });

  const caliperMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color(initialPaint.caliperHex),
    metalness: 0.45,
    roughness: 0.28,
  });

  const brakeDiscMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.rotorMap,
    normalMap: textures.rotorNormal,
    alphaMap: textures.rotorAlpha,
    alphaTest: 0.35,
    normalScale: new THREE.Vector2(0.95, 0.95),
    metalness: 0.82,
    roughness: 0.42,
    emissive: new THREE.Color('#ff3e08'),
    emissiveIntensity: 0.0,
    side: THREE.DoubleSide,
  });

  const headLightMaterial = new THREE.MeshStandardMaterial({
    color: 0xf4f8ff,
    emissive: new THREE.Color('#dceaff'),
    emissiveIntensity: 2.6,
    roughness: 0.12,
    metalness: 0.1,
    toneMapped: false,
  });

  const tailLightMaterial = new THREE.MeshStandardMaterial({
    color: 0xff1e24,
    emissive: new THREE.Color('#ff141b'),
    emissiveIntensity: 1.85,
    roughness: 0.14,
    metalness: 0.08,
    toneMapped: false,
  });

  // ---- Primary Sculpted Monocoque Body ----
  const bodyMesh = new THREE.Mesh(geos.chassis, paintMaterial);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  bodyMesh.name = 'Chassis_Body';
  bodyTiltGroup.add(bodyMesh);

  // Sculpted carbon floor undertray + side skirt aero blades
  const skirtGeo = new THREE.ExtrudeGeometry(
    (() => {
      const s = new THREE.Shape();
      s.moveTo(-1.05, 0);
      s.lineTo(1.05, 0);
      s.lineTo(1.08, 0.16);
      s.lineTo(-1.08, 0.16);
      s.closePath();
      return s;
    })(),
    { depth: 0.028, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2 }
  );
  skirtGeo.rotateX(Math.PI / 2);
  for (const side of [-1, 1]) {
    const skirt = new THREE.Mesh(skirtGeo, carbonMaterial);
    skirt.position.set(side * 0.92, 0.145, 0.02);
    skirt.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
    skirt.castShadow = true;
    bodyTiltGroup.add(skirt);

    // Side intake carved scoop bezel + alpha-mapped hex mesh
    const intakeCurve = new THREE.Shape();
    intakeCurve.moveTo(0, 0);
    intakeCurve.quadraticCurveTo(0.14, 0.24, 0.56, 0.26);
    intakeCurve.lineTo(0.48, -0.02);
    intakeCurve.closePath();
    const scoopFrame = new THREE.Mesh(
      new THREE.ExtrudeGeometry(intakeCurve, { depth: 0.05, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.01, bevelSegments: 2 }),
      carbonMaterial
    );
    scoopFrame.rotation.y = Math.PI / 2;
    scoopFrame.position.set(side * 0.89, 0.34, -0.42);
    bodyTiltGroup.add(scoopFrame);

    const sideGrille = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.22), grilleMaterial);
    sideGrille.position.set(side * 0.915, 0.45, -0.62);
    sideGrille.rotation.y = side * (Math.PI / 2 - 0.18);
    bodyTiltGroup.add(sideGrille);
  }

  // Front splitter + curved dive-plane canards + anodized struts
  const splitterMesh = new THREE.Mesh(geos.splitter, carbonMaterial);
  splitterMesh.castShadow = true;
  splitterMesh.receiveShadow = true;
  splitterMesh.name = 'Front_Splitter';
  bodyTiltGroup.add(splitterMesh);

  for (const side of [-1, 1]) {
    // Support strut
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.14, 8), brushedMetalMaterial);
    strut.position.set(side * 0.38, 0.21, 2.26);
    strut.rotation.x = 0.24;
    bodyTiltGroup.add(strut);

    // Front aero dive-plane canard (attached solidly to nosecone corner)
    const canardShape = new THREE.Shape();
    canardShape.moveTo(0, 0);
    canardShape.quadraticCurveTo(0.1, 0.01, 0.18, 0.06);
    canardShape.lineTo(0.15, 0.09);
    canardShape.quadraticCurveTo(0.06, 0.04, 0, 0.025);
    canardShape.closePath();
    const canard = new THREE.Mesh(
      new THREE.ExtrudeGeometry(canardShape, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 1 }),
      carbonMaterial
    );
    canard.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
    canard.rotation.z = side * 0.2;
    canard.position.set(side * 0.72, 0.26, 2.0);
    bodyTiltGroup.add(canard);
  }

  // Front recessed hexagonal alpha-mapped radiator grille + dark radiator core
  const frontRadiatorBack = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 0.13), darkTrimMaterial);
  frontRadiatorBack.position.set(0, 0.22, 2.21);
  bodyTiltGroup.add(frontRadiatorBack);

  const frontGrille = new THREE.Mesh(new THREE.PlaneGeometry(1.08, 0.14), grilleMaterial);
  frontGrille.position.set(0, 0.22, 2.26);
  frontGrille.rotation.x = -0.22;
  bodyTiltGroup.add(frontGrille);

  // Subtle metallic front emblem crest on nosecone
  const emblem = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.046, 0.008, 6), brushedMetalMaterial);
  emblem.rotation.x = Math.PI / 2 - 0.34;
  emblem.position.set(0, 0.435, 2.1);
  bodyTiltGroup.add(emblem);

  // ---- Teardrop Sculpted Laser Headlights + Volumetric Beams ----
  const headlightConeMaterials: THREE.ShaderMaterial[] = [];
  const headlightCones: THREE.Mesh[] = [];

  for (const side of [-1, 1]) {
    const lampGroup = new THREE.Group();
    lampGroup.position.set(side * 0.56, 0.405, 1.99);
    lampGroup.rotation.y = side * 0.28;
    lampGroup.rotation.x = 0.26;

    // Dark recessed projector housing seated flush into front fender
    const housing = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.21, 8, 14), darkTrimMaterial);
    housing.scale.set(0.88, 0.24, 0.84);
    housing.rotation.x = Math.PI / 2;
    lampGroup.add(housing);

    // Sculpted LED DRL blade (emissive bloom source!)
    const drlCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * -0.042, 0.015, -0.105),
      new THREE.Vector3(side * 0.014, 0.01, 0.0),
      new THREE.Vector3(side * 0.052, -0.004, 0.115),
    ]);
    const drl = new THREE.Mesh(new THREE.TubeGeometry(drlCurve, 14, 0.015, 8, false), headLightMaterial);
    lampGroup.add(drl);

    // Dual recessed projector lenses
    for (const pz of [-0.035, 0.055]) {
      const proj = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 12), headLightMaterial);
      proj.position.set(0, 0.016, pz);
      lampGroup.add(proj);
    }

    // Optical glass cover lens
    const lens = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.22, 8, 12), glassMaterial);
    lens.scale.set(0.9, 0.16, 0.88);
    lens.rotation.x = Math.PI / 2;
    lens.position.y = 0.02;
    lens.renderOrder = 3;
    lampGroup.add(lens);

    bodyTiltGroup.add(lampGroup);

    // Volumetric headlight cone (skip on rival cars to save overdraw)
    if (!options.isRival) {
      const coneGeo = new THREE.ConeGeometry(2.6, 15.0, 20, 1, true);
      coneGeo.translate(0, -7.5, 0);
      coneGeo.rotateX(Math.PI / 2);
      const coneMat = createVolumetricConeMaterial('#dce8ff', 0.16);
      const coneMesh = new THREE.Mesh(coneGeo, coneMat);
      coneMesh.position.set(side * 0.62, 0.45, 2.22);
      coneMesh.rotation.x = 0.09;
      coneMesh.rotation.y = side * -0.05;
      coneMesh.renderOrder = 6;
      bodyTiltGroup.add(coneMesh);
      headlightConeMaterials.push(coneMat);
      headlightCones.push(coneMesh);
    }
  }

  // ---- Sculpted Dihedral Butterfly Doors (Articulated, flush to waist!) ----
  const createDoorAssembly = (side: -1 | 1): THREE.Group => {
    const pivot = new THREE.Group();
    // Hinged near front A-pillar forward edge
    pivot.position.set(side * 0.86, 0.62, 0.66);

    const doorPanel = new THREE.Mesh(geos.doorShell, paintMaterial);
    doorPanel.position.set(side > 0 ? -0.025 : -0.035, -0.04, -0.05);
    doorPanel.scale.set(0.45, 0.88, 0.96);
    doorPanel.castShadow = true;
    pivot.add(doorPanel);

    // Sculpted aero wing mirror on curved carbon stalk
    const stalkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.06, -0.1),
      new THREE.Vector3(side * 0.13, 0.12, -0.12),
      new THREE.Vector3(side * 0.21, 0.14, -0.14),
    ]);
    const stalk = new THREE.Mesh(new THREE.TubeGeometry(stalkCurve, 10, 0.015, 8, false), carbonMaterial);
    pivot.add(stalk);

    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.065, 16, 12), carbonMaterial);
    cap.scale.set(1.4, 0.62, 0.9);
    cap.position.set(side * 0.23, 0.15, -0.15);
    pivot.add(cap);

    const mirrorGlass = new THREE.Mesh(new THREE.CircleGeometry(0.042, 12), brushedMetalMaterial);
    mirrorGlass.scale.set(1.5, 0.72, 1);
    mirrorGlass.position.set(side * 0.23, 0.15, -0.205);
    mirrorGlass.rotation.y = Math.PI;
    pivot.add(mirrorGlass);

    bodyTiltGroup.add(pivot);
    return pivot;
  };
  const doorLeftPivot = createDoorAssembly(1);
  const doorRightPivot = createDoorAssembly(-1);

  // ---- Canopy Glasshouse + Carbon A-Pillars + Roof Air Scoop ----
  const canopyMesh = new THREE.Mesh(geos.canopy, glassMaterial);
  canopyMesh.name = 'Cockpit_Glass';
  canopyMesh.renderOrder = 2;
  bodyTiltGroup.add(canopyMesh);

  // Sculpted carbon roof spine & flying buttresses
  for (const side of [-1, 1]) {
    const pillarCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.62, 0.66, 0.98),
      new THREE.Vector3(side * 0.56, 0.94, 0.45),
      new THREE.Vector3(side * 0.48, 1.07, -0.2),
      new THREE.Vector3(side * 0.58, 0.88, -1.15),
      new THREE.Vector3(side * 0.74, 0.74, -1.85),
    ]);
    const buttress = new THREE.Mesh(new THREE.TubeGeometry(pillarCurve, 26, 0.046, 10, false), paintMaterial);
    buttress.scale.set(1.0, 0.65, 1.0);
    buttress.castShadow = true;
    bodyTiltGroup.add(buttress);
  }

  // Roof snorkel carbon intake scoop
  const snorkelCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 1.11, -0.05),
    new THREE.Vector3(0, 1.09, -0.58),
    new THREE.Vector3(0, 0.91, -1.05),
  ]);
  const snorkel = new THREE.Mesh(new THREE.TubeGeometry(snorkelCurve, 14, 0.085, 10, false), carbonMaterial);
  snorkel.scale.set(1.15, 0.62, 1.0);
  bodyTiltGroup.add(snorkel);

  // ---- Detailed Interior Cabin (Seats, Dash, Shift Lights, Steering Wheel, Roll Hoop) ----
  const interior = new THREE.Group();
  bodyTiltGroup.add(interior);

  const floorPan = new THREE.Mesh(new THREE.PlaneGeometry(1.38, 1.6), carbonMaterial);
  floorPan.rotation.x = -Math.PI / 2;
  floorPan.position.set(0, 0.24, 0.05);
  interior.add(floorPan);

  // Twin racing bucket seats
  for (const side of [-1, 1]) {
    const seat = new THREE.Group();
    seat.position.set(side * 0.34, 0.31, -0.14);
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.09, 0.44), alcantaraMaterial);
    cushion.rotation.x = -0.12;
    seat.add(cushion);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.56, 0.08), alcantaraMaterial);
    back.position.set(0, 0.26, -0.24);
    back.rotation.x = -0.34;
    seat.add(back);
    const shell = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.58, 0.03), carbonMaterial);
    shell.position.set(0, 0.26, -0.285);
    shell.rotation.x = -0.34;
    seat.add(shell);
    interior.add(seat);
  }

  // Sculpted dashboard & center tunnel console
  const dash = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 1.24, 14), alcantaraMaterial);
  dash.rotation.z = Math.PI / 2;
  dash.scale.set(1.0, 0.58, 1.0);
  dash.position.set(0, 0.54, 0.52);
  interior.add(dash);

  const consoleMesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.24, 1.1), carbonMaterial);
  consoleMesh.position.set(0, 0.36, 0.06);
  interior.add(consoleMesh);

  // Steering wheel (left-hand drive: +X is left facing +Z)
  const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.017, 10, 24), alcantaraMaterial);
  wheelRim.position.set(0.34, 0.68, 0.32);
  wheelRim.rotation.x = -0.28;
  interior.add(wheelRim);
  const tdcStripe = new THREE.Mesh(new THREE.TorusGeometry(0.146, 0.019, 8, 6, 0.25), caliperMaterial);
  tdcStripe.position.copy(wheelRim.position);
  tdcStripe.rotation.set(-0.28, 0, Math.PI / 2 - 0.125);
  interior.add(tdcStripe);

  // Dashboard RPM shift-light LED array (emissive!)
  const shiftLedMaterials: THREE.MeshStandardMaterial[] = [];
  for (let i = 0; i < 7; i++) {
    const col = i < 4 ? '#39d98a' : i < 6 ? '#f59e0b' : '#ff2424';
    const lm = new THREE.MeshStandardMaterial({
      color: 0x16181e,
      emissive: new THREE.Color(col),
      emissiveIntensity: 0.0,
      toneMapped: false,
    });
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.012, 0.008), lm);
    led.position.set(0.34 + (i - 3) * 0.025, 0.77, 0.44);
    interior.add(led);
    shiftLedMaterials.push(lm);
  }

  // Tubular rear roll-cage hoop
  const hoopCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.52, 0.28, -0.58),
    new THREE.Vector3(-0.46, 0.94, -0.56),
    new THREE.Vector3(0, 1.0, -0.54),
    new THREE.Vector3(0.46, 0.94, -0.56),
    new THREE.Vector3(0.52, 0.28, -0.58),
  ]);
  interior.add(new THREE.Mesh(new THREE.TubeGeometry(hoopCurve, 22, 0.022, 8, false), brushedMetalMaterial));

  // ---- Visible Mid-Mounted V10 Engine Bay + Articulated Louver Clamshell ----
  const engineBay = new THREE.Group();
  engineBay.position.set(0, 0.52, -1.25);
  bodyTiltGroup.add(engineBay);

  const bayFloor = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.04, 1.0), darkTrimMaterial);
  bayFloor.position.y = -0.08;
  engineBay.add(bayFloor);

  // V10 twin-bank intake plenum + 10 anodized aluminum velocity stacks
  for (const side of [-1, 1]) {
    const bank = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.68), carbonMaterial);
    bank.position.set(side * 0.19, 0.08, 0.02);
    bank.rotation.z = side * 0.28;
    engineBay.add(bank);

    for (let c = 0; c < 5; c++) {
      const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.024, 0.11, 12), brushedMetalMaterial);
      stack.position.set(side * 0.17, 0.16, -0.22 + c * 0.12);
      stack.rotation.z = side * 0.28;
      engineBay.add(stack);
    }

    // Gold/titanium X-brace engine strut
    const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.92, 8), titaniumExhaustMat);
    brace.position.set(0, 0.22, 0);
    brace.rotation.x = Math.PI / 2;
    brace.rotation.z = side * 0.62;
    engineBay.add(brace);
  }

  // Articulated rear clamshell cover with alpha-mapped louvers
  const engineCoverPivot = new THREE.Group();
  engineCoverPivot.position.set(0, 0.78, -1.96);
  const louverMat = new THREE.MeshPhysicalMaterial({
    color: 0x161a20,
    alphaMap: textures.louverAlpha,
    alphaTest: 0.4,
    side: THREE.DoubleSide,
    metalness: 0.3,
    roughness: 0.35,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });
  const engineCoverMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 1.05), louverMat);
  engineCoverMesh.rotation.x = -Math.PI / 2 + 0.08;
  engineCoverMesh.position.set(0, 0.04, 0.56);
  engineCoverPivot.add(engineCoverMesh);
  bodyTiltGroup.add(engineCoverPivot);

  // ---- Swan-Neck GT Carbon Rear Wing ----
  const wingMesh = new THREE.Mesh(geos.rearWing, carbonMaterial);
  wingMesh.position.set(0, 1.05, -2.06);
  wingMesh.castShadow = true;
  wingMesh.name = 'GT_Rear_Wing';
  bodyTiltGroup.add(wingMesh);

  for (const side of [-1, 1]) {
    // Endplate
    const epShape = new THREE.Shape();
    epShape.moveTo(-0.24, -0.1);
    epShape.lineTo(0.24, -0.06);
    epShape.lineTo(0.28, 0.14);
    epShape.lineTo(-0.2, 0.1);
    epShape.closePath();
    const ep = new THREE.Mesh(
      new THREE.ExtrudeGeometry(epShape, { depth: 0.016, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 }),
      carbonMaterial
    );
    ep.rotation.y = Math.PI / 2;
    ep.position.set(side * 0.975, 1.04, -2.06);
    bodyTiltGroup.add(ep);

    // Swan-neck machined aluminum riser pylon
    const swanCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.34, 0.72, -1.96),
      new THREE.Vector3(side * 0.34, 1.02, -1.86),
      new THREE.Vector3(side * 0.34, 1.15, -1.98),
      new THREE.Vector3(side * 0.34, 1.07, -2.08),
    ]);
    const swan = new THREE.Mesh(new THREE.TubeGeometry(swanCurve, 14, 0.02, 8, false), brushedMetalMaterial);
    swan.scale.set(0.55, 1.0, 1.45);
    swan.castShadow = true;
    bodyTiltGroup.add(swan);
  }

  // ---- Rear Diffuser + Vertical Strakes + Twin Blued Titanium Exhausts ----
  const diffBack = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.24, 0.22), darkTrimMaterial);
  diffBack.position.set(0, 0.24, -2.2);
  bodyTiltGroup.add(diffBack);

  for (let i = 0; i < 6; i++) {
    const sx = -0.68 + (i / 5) * 1.36;
    const strake = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.22, 0.34), carbonMaterial);
    strake.position.set(sx, 0.24, -2.18);
    strake.rotation.x = 0.22;
    bodyTiltGroup.add(strake);
  }

  // Twin center-exit blued titanium exhaust tips + dynamic afterfire cones
  const exhaustFlameMaterials: THREE.MeshBasicMaterial[] = [];
  const exhaustFlameMeshes: THREE.Mesh[] = [];
  for (const exX of [-0.14, 0.14]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.052, 0.24, 18, 1, true), titaniumExhaustMat);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(exX, 0.39, -2.27);
    bodyTiltGroup.add(pipe);

    const bore = new THREE.Mesh(new THREE.CircleGeometry(0.049, 16), darkTrimMaterial);
    bore.position.set(exX, 0.39, -2.36);
    bore.rotation.y = Math.PI;
    bodyTiltGroup.add(bore);

    const flameMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ff8828'),
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const flameGeo = new THREE.ConeGeometry(0.052, 0.42, 12);
    flameGeo.rotateX(-Math.PI / 2);
    flameGeo.translate(0, 0, -0.2);
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(exX, 0.39, -2.35);
    flame.visible = false;
    bodyTiltGroup.add(flame);
    exhaustFlameMaterials.push(flameMat);
    exhaustFlameMeshes.push(flame);
  }

  // ---- Rear Full-Width Emissive OLED Lightbar (proud of its dark bezel!) ----
  const tailBarBackCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.82, 0.615, -2.28),
    new THREE.Vector3(-0.54, 0.638, -2.33),
    new THREE.Vector3(0, 0.645, -2.348),
    new THREE.Vector3(0.54, 0.638, -2.33),
    new THREE.Vector3(0.82, 0.615, -2.28),
  ]);
  bodyTiltGroup.add(
    new THREE.Mesh(new THREE.TubeGeometry(tailBarBackCurve, 30, 0.028, 8, false), darkTrimMaterial)
  );

  const tailBarCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.8, 0.615, -2.325),
    new THREE.Vector3(-0.54, 0.638, -2.375),
    new THREE.Vector3(0, 0.645, -2.392),
    new THREE.Vector3(0.54, 0.638, -2.375),
    new THREE.Vector3(0.8, 0.615, -2.325),
  ]);
  const tailBar = new THREE.Mesh(new THREE.TubeGeometry(tailBarCurve, 30, 0.022, 10, false), tailLightMaterial);
  bodyTiltGroup.add(tailBar);

  // Sculpted side tail light blades + rear rain light
  for (const side of [-1, 1]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.032, 0.024), tailLightMaterial);
    fin.position.set(side * 0.62, 0.56, -2.365);
    fin.rotation.y = side * -0.14;
    fin.rotation.z = side * 0.14;
    bodyTiltGroup.add(fin);
  }
  const rearRainLight = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.055, 0.024), tailLightMaterial);
  rearRainLight.position.set(0, 0.22, -2.375);
  bodyTiltGroup.add(rearRainLight);

  // ---- Rear Alpha-Mapped Heat Extraction Grille ----
  const rearGrilleBack = new THREE.Mesh(new THREE.PlaneGeometry(1.42, 0.17), darkTrimMaterial);
  rearGrilleBack.position.set(0, 0.49, -2.33);
  rearGrilleBack.rotation.y = Math.PI;
  bodyTiltGroup.add(rearGrilleBack);

  const rearGrille = new THREE.Mesh(new THREE.PlaneGeometry(1.44, 0.17), grilleMaterial);
  rearGrille.position.set(0, 0.49, -2.345);
  rearGrille.rotation.y = Math.PI;
  bodyTiltGroup.add(rearGrille);

  // ---- 4 Ultra-Detailed Wheel & Carbon-Ceramic Brake Assemblies ----
  const makeWheel = (
    x: number,
    y: number,
    z: number,
    isFront: boolean,
    isLeft: boolean
  ): { steerPivot: THREE.Group; spinGroup: THREE.Group } => {
    const steerPivot = new THREE.Group();
    steerPivot.position.set(x, y, z);

    // Stationary 6-piston painted monoblock brake caliper (mounted on knuckle!)
    const caliper = new THREE.Mesh(
      new THREE.TorusGeometry(isFront ? 0.165 : 0.175, 0.036, 10, 12, 1.05),
      caliperMaterial
    );
    caliper.rotation.y = Math.PI / 2;
    caliper.rotation.z = isFront ? -0.55 : Math.PI - 0.55;
    caliper.position.x = isLeft ? 0.03 : -0.03;
    steerPivot.add(caliper);

    // Rotating hub assembly (tire + barrel + Y-spokes + center-lock + cross-drilled rotor)
    const spinGroup = new THREE.Group();
    const tireMesh = new THREE.Mesh(isFront ? geos.tireF : geos.tireR, tireMaterial);
    tireMesh.castShadow = true;
    tireMesh.receiveShadow = true;
    spinGroup.add(tireMesh);

    const barrelMesh = new THREE.Mesh(isFront ? geos.barrelF : geos.barrelR, wheelRimMaterial);
    spinGroup.add(barrelMesh);

    const spokeGeo = isFront ? geos.spokeF : geos.spokeR;
    const faceOffset = (isLeft ? 1 : -1) * (isFront ? 0.098 : 0.122);
    for (let s = 0; s < 5; s++) {
      const spoke = new THREE.Mesh(spokeGeo, wheelRimMaterial);
      spoke.rotation.x = (s / 5) * Math.PI * 2;
      spoke.position.x = faceOffset;
      spinGroup.add(spoke);
    }

    // Anodized center-lock hub nut
    const lockNut = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.044, 0.036, 6), caliperMaterial);
    lockNut.rotation.z = Math.PI / 2;
    lockNut.position.x = faceOffset + (isLeft ? 0.018 : -0.018);
    spinGroup.add(lockNut);

    // Cross-drilled carbon-ceramic brake disc (glows molten orange under heavy braking!)
    const rotorR = isFront ? 0.19 : 0.195;
    const rotor = new THREE.Mesh(new THREE.CircleGeometry(rotorR, 32), brakeDiscMaterial);
    rotor.rotation.y = Math.PI / 2;
    rotor.position.x = isLeft ? 0.03 : -0.03;
    spinGroup.add(rotor);

    steerPivot.add(spinGroup);
    root.add(steerPivot);
    return { steerPivot, spinGroup };
  };

  const wFL = makeWheel(0.91, 0.34, 1.36, true, true);
  const wFR = makeWheel(-0.91, 0.34, 1.36, true, false);
  const wRL = makeWheel(0.95, 0.36, -1.34, false, true);
  const wRR = makeWheel(-0.95, 0.36, -1.34, false, false);

  // ---- Grounded Soft Contact Shadow Disc ----
  const contactShadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadow,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(2.85, 5.4), contactShadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(0, 0.025, 0);
  shadowPlane.renderOrder = 1;
  root.add(shadowPlane);

  return {
    root,
    bodyTiltGroup,
    paintMaterial,
    wheelRimMaterial,
    caliperMaterial,
    brakeDiscMaterial,
    tailLightMaterial,
    headLightMaterial,
    exhaustFlameMaterials,
    exhaustFlameMeshes,
    headlightConeMaterials,
    headlightCones,
    shiftLedMaterials,
    doorLeftPivot,
    doorRightPivot,
    engineCoverPivot,
    frontWheelSteerPivots: [wFL.steerPivot, wFR.steerPivot],
    wheelSpinGroups: [wFL.spinGroup, wFR.spinGroup, wRL.spinGroup, wRR.spinGroup],

    applyPaint: (finish: PaintFinish) => {
      paintMaterial.color.set(finish.hex);
      paintMaterial.metalness = finish.metalness;
      paintMaterial.roughness = finish.roughness;
      paintMaterial.clearcoat = finish.clearcoat;
      paintMaterial.clearcoatRoughness = finish.clearcoatRoughness;
      paintMaterial.iridescence = finish.iridescence;
      caliperMaterial.color.set(finish.caliperHex);
    },

    applyWheelFinish: (finish: WheelFinish) => {
      wheelRimMaterial.color.set(finish.hex);
      wheelRimMaterial.metalness = finish.metalness;
      wheelRimMaterial.roughness = finish.roughness;
    },

    setBrakeState: (brakeActive: boolean, glowTemp: number) => {
      tailLightMaterial.emissiveIntensity = brakeActive ? 4.4 : 1.75;
      brakeDiscMaterial.emissiveIntensity = glowTemp * 3.6;
    },

    setHeadlightIntensity: (intensity: number) => {
      headLightMaterial.emissiveIntensity = 1.6 + intensity * 2.1;
      for (let i = 0; i < headlightConeMaterials.length; i++) {
        headlightConeMaterials[i].uniforms.uOpacity.value = 0.14 * intensity;
        headlightCones[i].visible = intensity > 0.08;
      }
    },

    setAfterfire: (intensity: number) => {
      for (let i = 0; i < exhaustFlameMeshes.length; i++) {
        const active = intensity > 0.04;
        exhaustFlameMeshes[i].visible = active;
        if (active) {
          exhaustFlameMaterials[i].opacity = Math.min(1, intensity);
          const s = 0.55 + intensity * 1.15;
          exhaustFlameMeshes[i].scale.set(0.85, 0.85, s);
          exhaustFlameMaterials[i].color.set(intensity > 0.72 ? '#a8d8ff' : '#ff8c28');
        }
      }
    },

    setInspectOpen: (openAmount: number) => {
      // Dihedral butterfly swing + rear clamshell tilt
      doorLeftPivot.rotation.z = openAmount * 0.78;
      doorLeftPivot.rotation.x = openAmount * 0.24;
      doorRightPivot.rotation.z = -openAmount * 0.78;
      doorRightPivot.rotation.x = openAmount * 0.24;
      engineCoverPivot.rotation.x = -openAmount * 0.82;
    },

    setShiftLeds: (rpmRatio: number) => {
      for (let i = 0; i < shiftLedMaterials.length; i++) {
        const thresh = 0.5 + (i / shiftLedMaterials.length) * 0.48;
        shiftLedMaterials[i].emissiveIntensity = rpmRatio >= thresh ? 3.2 : 0.0;
      }
    },
  };
}

/**
 * Exports the sculpted hypercar directly to a Blender-compatible binary .glb file!
 */
export function exportCarToGLB(carRoot: THREE.Group, filename = 'riva_corsa_gtx.glb'): Promise<void> {
  return new Promise((resolve, reject) => {
    const exporter = new GLTFExporter();
    exporter.parse(
      carRoot,
      (result) => {
        if (result instanceof ArrayBuffer) {
          const blob = new Blob([result], { type: 'model/gltf-binary' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          resolve();
        } else {
          reject(new Error('Expected binary GLB output'));
        }
      },
      (err) => reject(err),
      { binary: true, onlyVisible: false }
    );
  });
}
