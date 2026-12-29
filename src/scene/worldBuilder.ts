import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import {
  START_LINE_S,
  TRACK_BOOST_PADS_S,
  TUNNEL_S_RANGE,
  sampleTrack,
  trackHeadingAt,
  trackPointToWorld,
} from '../game/trackMath';
import { MoodPreset } from '../game/types';
import { ProceduralTexturePack } from './textures';
import { createOceanMaterial, createVolumetricConeMaterial } from './shaders';

export interface BuiltWorld {
  group: THREE.Group;
  asphaltMaterial: THREE.MeshPhysicalMaterial;
  oceanMaterial: THREE.ShaderMaterial;
  gantryCountdownMeshes: THREE.MeshStandardMaterial[];
  gantryLightCones: THREE.ShaderMaterial[];
  planarReflector: Reflector | null;
  setWetness: (wetness: number) => void;
  setMood: (mood: MoodPreset) => void;
  setCountdownLights: (sec: number) => void;
  updateTime: (time: number) => void;
  dispose: () => void;
}

/**
 * Generates a swept ribbon BufferGeometry along the closed coastal circuit spline.
 */
function buildTrackRibbon(
  segments: number,
  leftOffset: number,
  rightOffset: number,
  yOffset: number,
  uvRepeatLen: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const s = i / segments;
    const sp = sampleTrack(s);
    const lx = sp.x + sp.rx * leftOffset;
    const ly = sp.y + yOffset + Math.sin(sp.bankAngle) * leftOffset * 0.25;
    const lz = sp.z + sp.rz * leftOffset;

    const rx = sp.x + sp.rx * rightOffset;
    const ry = sp.y + yOffset + Math.sin(sp.bankAngle) * rightOffset * 0.25;
    const rz = sp.z + sp.rz * rightOffset;

    positions.push(lx, ly, lz, rx, ry, rz);
    uvs.push(0, s * uvRepeatLen, 1, s * uvRepeatLen);
  }

  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    // Outward UP (+Y) CCW winding (track right = cross(forward, up))
    indices.push(a, b, c);
    indices.push(b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates low sculpted roadside concrete barriers along either side of the track.
 */
function buildBarrierWall(
  segments: number,
  offsetSign: -1 | 1,
  wallHeight = 1.15,
  wallThickness = 0.65
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const s = i / segments;
    const sp = sampleTrack(s);
    const innerOff = offsetSign * (sp.halfWidth + 0.95);
    const outerOff = offsetSign * (sp.halfWidth + 0.95 + wallThickness);
    const yBase = sp.y + Math.sin(sp.bankAngle) * innerOff * 0.25 - 0.15;
    const yTop = yBase + wallHeight;

    positions.push(
      sp.x + sp.rx * innerOff, yBase, sp.z + sp.rz * innerOff,
      sp.x + sp.rx * innerOff, yTop, sp.z + sp.rz * innerOff,
      sp.x + sp.rx * outerOff, yTop, sp.z + sp.rz * outerOff,
      sp.x + sp.rx * outerOff, yBase, sp.z + sp.rz * outerOff
    );
    const u = s * 220;
    uvs.push(u, 0, u, 1, u, 1.3, u, 2.3);
  }

  for (let i = 0; i < segments; i++) {
    const r0 = i * 4;
    const r1 = (i + 1) * 4;
    const quad = (a: number, b: number, c: number, d: number) => {
      if (offsetSign > 0) {
        indices.push(a, c, b, b, c, d);
      } else {
        indices.push(a, b, c, b, d, c);
      }
    };
    quad(r0 + 0, r0 + 1, r1 + 0, r1 + 1);
    quad(r0 + 1, r0 + 2, r1 + 1, r1 + 2);
    quad(r0 + 2, r0 + 3, r1 + 2, r1 + 3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates an architectural vaulted concrete mountain tunnel gallery along a spline arc range.
 */
function buildTunnelGallery(
  sStart: number,
  sEnd: number,
  lengthSegs: number,
  archSegs: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= lengthSegs; i++) {
    const v = i / lengthSegs;
    const s = sStart + (sEnd - sStart) * v;
    const sp = sampleTrack(s);
    const rWidth = sp.halfWidth + 2.2;
    const rHeight = 8.4;

    for (let j = 0; j <= archSegs; j++) {
      const u = j / archSegs;
      const angle = Math.PI * u; // 0 (right base) -> PI (left base)
      const lat = Math.cos(angle) * rWidth;
      const elev = Math.sin(angle) * rHeight - 0.5;
      positions.push(
        sp.x + sp.rx * lat,
        sp.y + elev,
        sp.z + sp.rz * lat
      );
      uvs.push(u * 3.0, v * 10.0);
    }
  }

  for (let i = 0; i < lengthSegs; i++) {
    for (let j = 0; j < archSegs; j++) {
      const a = i * (archSegs + 1) + j;
      const b = a + archSegs + 1;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, b, d);
      indices.push(d, b, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a sweeping, vertex-colored Mediterranean coastal mountain & cliff terrain
 * that stays clear of the harbor bay and never clips through any meter of the 3.2 km road.
 */
function buildCoastalTerrain(): THREE.BufferGeometry {
  const size = 3400;
  const segs = 112;
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);

  // Pre-sample track centerline for fast clearance carving
  const trackSamples = Array.from({ length: 140 }, (_, i) => {
    const sp = sampleTrack(i / 140);
    return { x: sp.x, y: sp.y, z: sp.z };
  });

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  const hash = (x: number, z: number) => {
    const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
    return s - Math.floor(s);
  };

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);

    // Keep the western harbor bay (x < 95) wide open for dramatic sea vistas & cable bridge!
    const coastMask = THREE.MathUtils.smoothstep(x, 70, 290);
    // Secondary scenic northern headland island peninsula behind Turn 1
    const capeDist = Math.hypot((x + 420) * 0.85, (z - 560) * 0.7);
    const capeIsland = Math.max(0, 1 - capeDist / 340) * 44;

    // Dramatic layered mountain amphitheater behind the east ridge
    const eastRidge = Math.exp(-Math.pow((x - 860) / 360, 2)) * 225;
    const southPeaks = Math.exp(-Math.pow((x - 540) / 280, 2) - Math.pow((z + 780) / 300, 2)) * 165;
    const northPeaks = Math.exp(-Math.pow((x - 420) / 320, 2) - Math.pow((z - 860) / 290, 2)) * 175;
    const farBackdrop = Math.exp(-Math.pow((x - 1180) / 480, 2)) * 310;

    // Rich fractal-like multi-octave ridge undulation
    const ridge1 = Math.sin(x * 0.006 + z * 0.004) * Math.cos(z * 0.005 - x * 0.003) * 38;
    const ridge2 = Math.sin(x * 0.017 - z * 0.013) * 16;
    const ridge3 = Math.cos(x * 0.042 + z * 0.036) * 5.5;
    const detail = (hash(Math.round(x * 0.05), Math.round(z * 0.05)) - 0.5) * 3.0;

    let y = -16 + coastMask * (eastRidge + southPeaks + northPeaks + farBackdrop + ridge1 + ridge2 + ridge3 + 22) + capeIsland + detail * 0.4;

    // Carve smooth clearance under road corridor so terrain NEVER pokes through the asphalt
    let minD2 = Infinity;
    let nearestY = 7;
    for (let k = 0; k < trackSamples.length; k++) {
      const ts = trackSamples[k];
      const dx = x - ts.x;
      const dz = z - ts.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD2) {
        minD2 = d2;
        nearestY = ts.y;
      }
    }
    const minDist = Math.sqrt(minD2);
    // Keep wide bridge bay completely underwater around the start/finish harbor straight
    if (Math.abs(x) < 120 && Math.abs(z) < 340) {
      y = Math.min(y, -11.5);
    } else if (minDist < 42) {
      const clear = THREE.MathUtils.smoothstep(minDist, 18, 42);
      const carvedY = Math.min(y, nearestY - 5.5);
      y = THREE.MathUtils.lerp(carvedY, y, clear);
    }

    pos.setY(i, y);
  }

  geo.computeVertexNormals();
  const norm = geo.attributes.normal as THREE.BufferAttribute;
  const tmpColor = new THREE.Color();

  // Assign geological Mediterranean biome vertex colors
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const slope = 1.0 - Math.max(0, norm.getY(i)); // 0 = flat, 1 = vertical cliff
    const n = hash(Math.floor(pos.getX(i) * 0.02), Math.floor(pos.getZ(i) * 0.02));

    if (y < 1.2) {
      // Damp shoreline pebbles & dark sea rock
      tmpColor.setHex(0x4b473e);
    } else if (slope > 0.34) {
      // Warm sunlit Mediterranean limestone cliff strata
      tmpColor.setHex(n > 0.5 ? 0x8f7e68 : 0x726455);
    } else if (y > 165) {
      // High sunlit alpine rock ridge
      tmpColor.setHex(n > 0.65 ? 0x7a8391 : 0x5c6472);
    } else if (y > 88) {
      // Upper scrub pine & rocky shoulder
      tmpColor.setHex(0x3a4f36);
    } else {
      // Lush Mediterranean olive & coastal cypress hills
      tmpColor.setHex(n > 0.45 ? 0x355233 : 0x455e3b);
    }

    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/**
 * Helper: builds an architectural cable-stayed twin A-frame bridge pylon with harp stay cables.
 */
function buildBridgeTower(
  zPos: number,
  deckY: number,
  halfWidth: number,
  towerMat: THREE.Material,
  cableMat: THREE.Material,
  beaconMat: THREE.Material,
  trackRes: <T extends { dispose: () => void }>(item: T) => T
): THREE.Group {
  const tower = new THREE.Group();
  tower.position.set(0, deckY, zPos);

  const pylonH = 56;
  const baseHalf = halfWidth + 3.4;
  const topHalf = halfWidth - 2.2;
  const leanX = baseHalf - topHalf; // inward lean from base to top
  const legAngle = Math.atan2(leanX, pylonH);
  const legLen = Math.hypot(leanX, pylonH);
  const legXAtY = (y: number) => baseHalf - leanX * (y / pylonH);

  for (const side of [-1, 1]) {
    // Pier footing descending cleanly into the ocean
    const pier = new THREE.Mesh(trackRes(new THREE.BoxGeometry(4.2, 22, 5.4)), towerMat);
    pier.position.set(side * (baseHalf + 0.2), -11, 0);
    tower.add(pier);

    // Tapered soaring architectural A-frame leg
    const leg = new THREE.Mesh(trackRes(new THREE.BoxGeometry(2.15, legLen, 3.2)), towerMat);
    leg.position.set(side * ((baseHalf + topHalf) * 0.5), pylonH * 0.5, 0);
    leg.rotation.z = side * legAngle;
    leg.castShadow = true;
    tower.add(leg);

    // Harp-fan stay cables anchored solidly into the tilted leg and bridge deck
    for (let c = 0; c < 6; c++) {
      const anchorY = 18 + c * 6.0;
      const anchorX = side * legXAtY(anchorY);
      for (const dirZ of [-1, 1]) {
        const deckZ = dirZ * (24 + c * 16);
        const start = new THREE.Vector3(anchorX, anchorY, 0);
        const end = new THREE.Vector3(side * (halfWidth + 1.25), 1.0, deckZ);
        const spanLen = start.distanceTo(end);
        const cable = new THREE.Mesh(
          trackRes(new THREE.CylinderGeometry(0.11, 0.11, spanLen, 6)),
          cableMat
        );
        cable.position.copy(start).add(end).multiplyScalar(0.5);
        cable.quaternion.setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          end.clone().sub(start).normalize()
        );
        tower.add(cable);
      }
    }
  }

  // Sculpted upper & mid architectural crossbeams seated solidly into BOTH legs
  const midY = 28;
  const midBeam = new THREE.Mesh(trackRes(new THREE.BoxGeometry(legXAtY(midY) * 2 + 1.6, 2.3, 2.8)), towerMat);
  midBeam.position.set(0, midY, 0);
  tower.add(midBeam);

  const topY = 49;
  const topBeam = new THREE.Mesh(trackRes(new THREE.BoxGeometry(legXAtY(topY) * 2 + 1.6, 2.8, 3.2)), towerMat);
  topBeam.position.set(0, topY, 0);
  tower.add(topBeam);

  // Subtle red aviation beacons atop the bridge pylons
  for (const side of [-1, 1]) {
    const beacon = new THREE.Mesh(trackRes(new THREE.SphereGeometry(0.48, 8, 8)), beaconMat);
    beacon.position.set(side * topHalf, pylonH + 0.35, 0);
    tower.add(beacon);
  }

  return tower;
}

export function buildCoastalWorld(
  textures: ProceduralTexturePack,
  isSoftwareGl: boolean
): BuiltWorld {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const trackRes = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // ---- Main Dark Wet Asphalt Road Ribbon (calibrated roughness prevents whiteout glare!) ----
  const asphaltGeo = trackRes(buildTrackRibbon(520, -10.8, 10.8, 0.0, 5.0));
  const asphaltMaterial = trackRes(
    new THREE.MeshPhysicalMaterial({
      color: 0x5d6572,
      map: textures.asphaltMap,
      normalMap: textures.asphaltNormal,
      normalScale: new THREE.Vector2(0.36, 0.36),
      roughnessMap: textures.asphaltRoughness,
      roughness: 0.78,
      metalness: 0.05,
      clearcoat: 0.36,
      clearcoatRoughness: 0.22,
      envMapIntensity: 0.45,
      transparent: !isSoftwareGl,
      opacity: isSoftwareGl ? 1.0 : 0.9,
    })
  );
  const asphaltMesh = new THREE.Mesh(asphaltGeo, asphaltMaterial);
  asphaltMesh.receiveShadow = true;
  asphaltMesh.renderOrder = 0;
  group.add(asphaltMesh);

  // ---- True Planar Reflection on the Grand Bridge Straight (GPU path!) ----
  let planarReflector: Reflector | null = null;
  if (!isSoftwareGl) {
    const reflGeo = trackRes(new THREE.PlaneGeometry(24, 580));
    planarReflector = new Reflector(reflGeo, {
      clipBias: 0.004,
      textureWidth: 512,
      textureHeight: 512,
      color: 0x454e5c,
    });
    planarReflector.rotation.x = -Math.PI / 2;
    planarReflector.position.set(0, 6.98, 0);
    planarReflector.renderOrder = -1;
    group.add(planarReflector);
  }

  // ---- Viaduct Road Underside Box-Girder Slab ----
  const deckGeo = trackRes(buildTrackRibbon(360, -12.6, 12.6, -0.75, 1.0));
  const concreteMat = trackRes(
    new THREE.MeshStandardMaterial({
      color: 0x3b424d,
      roughness: 0.86,
      metalness: 0.08,
      normalMap: textures.cliffNormal,
      normalScale: new THREE.Vector2(0.35, 0.35),
      side: THREE.DoubleSide,
    })
  );
  group.add(new THREE.Mesh(deckGeo, concreteMat));

  // ---- Motorsport Apex Curbing (Rosso + Warm White) ----
  const curbMat = trackRes(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.curbMap,
      normalMap: textures.curbNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.58,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  const leftCurbGeo = trackRes(buildTrackRibbon(400, -11.55, -10.15, 0.03, 3.0));
  const rightCurbGeo = trackRes(buildTrackRibbon(400, 10.15, 11.55, 0.03, 3.0));
  const lc = new THREE.Mesh(leftCurbGeo, curbMat);
  const rc = new THREE.Mesh(rightCurbGeo, curbMat);
  lc.receiveShadow = true;
  rc.receiveShadow = true;
  group.add(lc, rc);

  // ---- Concrete Guardrail Barriers + Metallic Armco Top Rail ----
  const barrierMat = trackRes(
    new THREE.MeshStandardMaterial({
      color: 0x4f5663,
      roughness: 0.72,
      metalness: 0.16,
      normalMap: textures.cliffNormal,
      normalScale: new THREE.Vector2(0.3, 0.3),
      side: THREE.DoubleSide,
    })
  );
  const leftWall = new THREE.Mesh(trackRes(buildBarrierWall(380, -1)), barrierMat);
  const rightWall = new THREE.Mesh(trackRes(buildBarrierWall(380, 1)), barrierMat);
  leftWall.castShadow = true;
  leftWall.receiveShadow = true;
  rightWall.castShadow = true;
  rightWall.receiveShadow = true;
  group.add(leftWall, rightWall);

  // Sleek steel safety top-rail cap along both sides of the circuit
  const railMat = trackRes(
    new THREE.MeshStandardMaterial({
      color: 0xb0b8c4,
      metalness: 0.85,
      roughness: 0.32,
    })
  );
  const leftRail = new THREE.Mesh(trackRes(buildTrackRibbon(320, -11.65, -11.35, 1.04, 1.0)), railMat);
  const rightRail = new THREE.Mesh(trackRes(buildTrackRibbon(320, 11.35, 11.65, 1.04, 1.0)), railMat);
  group.add(leftRail, rightRail);

  // ---- Grand Cable-Stayed Harbor Bridge Towers (iconic hero silhouette!) ----
  const bridgeTowerMat = trackRes(
    new THREE.MeshStandardMaterial({
      color: 0xd8dde5,
      roughness: 0.54,
      metalness: 0.14,
      normalMap: textures.cliffNormal,
      normalScale: new THREE.Vector2(0.18, 0.18),
    })
  );
  const cableMat = trackRes(
    new THREE.MeshStandardMaterial({
      color: 0x9aa4b2,
      metalness: 0.9,
      roughness: 0.25,
    })
  );
  const beaconMat = trackRes(
    new THREE.MeshStandardMaterial({
      color: 0xff2b2b,
      emissive: new THREE.Color('#ff2222'),
      emissiveIntensity: 3.0,
      toneMapped: false,
    })
  );
  group.add(
    buildBridgeTower(128, 7.0, 10.5, bridgeTowerMat, cableMat, beaconMat, trackRes),
    buildBridgeTower(-142, 7.0, 10.5, bridgeTowerMat, cableMat, beaconMat, trackRes)
  );

  // ---- Vaulted Mountain Gallery Tunnel (east cliffside landmark!) ----
  const tunnelMat = trackRes(
    new THREE.MeshStandardMaterial({
      color: 0x3b4048,
      roughness: 0.86,
      metalness: 0.1,
      normalMap: textures.cliffNormal,
      normalScale: new THREE.Vector2(0.6, 0.6),
      side: THREE.DoubleSide,
    })
  );
  const tunnelGeo = trackRes(buildTunnelGallery(TUNNEL_S_RANGE[0], TUNNEL_S_RANGE[1], 44, 16));
  const tunnelMesh = new THREE.Mesh(tunnelGeo, tunnelMat);
  tunnelMesh.receiveShadow = true;
  group.add(tunnelMesh);

  // Recessed warm sodium light strips along tunnel vault ceiling
  const tStripMat = trackRes(
    new THREE.MeshStandardMaterial({
      color: 0xffdfad,
      emissive: new THREE.Color('#ffae42'),
      emissiveIntensity: 3.0,
      toneMapped: false,
    })
  );
  const tStripGeo = trackRes(new THREE.BoxGeometry(0.45, 0.16, 4.2));
  const tStripCount = 24;
  const tStrips = new THREE.InstancedMesh(tStripGeo, tStripMat, tStripCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < tStripCount; i++) {
    const s = THREE.MathUtils.lerp(TUNNEL_S_RANGE[0] + 0.004, TUNNEL_S_RANGE[1] - 0.004, i / (tStripCount - 1));
    const sp = sampleTrack(s);
    dummy.position.set(sp.x, sp.y + 7.55, sp.z);
    dummy.rotation.set(0, Math.atan2(sp.tx, sp.tz), 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    tStrips.setMatrixAt(i, dummy.matrix);
  }
  tStrips.instanceMatrix.needsUpdate = true;
  tStrips.computeBoundingSphere();
  group.add(tStrips);

  // ---- Start / Finish Checkered Strip ----
  textures.startLineMap.repeat.set(2, 1);
  const startMat = trackRes(
    new THREE.MeshStandardMaterial({
      color: 0xd6d9df,
      map: textures.startLineMap,
      roughness: 0.48,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  const startPos = trackPointToWorld(START_LINE_S, 0, 0.025);
  const startStrip = new THREE.Mesh(trackRes(new THREE.PlaneGeometry(20.4, 2.5)), startMat);
  startStrip.rotation.x = -Math.PI / 2;
  startStrip.rotation.z = -trackHeadingAt(START_LINE_S);
  startStrip.position.set(startPos.x, startPos.y, startPos.z);
  group.add(startStrip);

  // ---- Emissive Boost Pads along the 3.2 km circuit ----
  const boostMat = trackRes(
    new THREE.MeshStandardMaterial({
      color: 0xffaa33,
      map: textures.boostPadMap,
      emissive: new THREE.Color('#ff8c1a'),
      emissiveMap: textures.boostPadMap,
      emissiveIntensity: 2.0,
      roughness: 0.25,
      metalness: 0.2,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      toneMapped: false,
    })
  );
  for (const padS of TRACK_BOOST_PADS_S) {
    const bp = trackPointToWorld(padS, 0, 0.032);
    const pad = new THREE.Mesh(trackRes(new THREE.PlaneGeometry(4.4, 10.0)), boostMat);
    pad.rotation.x = -Math.PI / 2;
    pad.rotation.z = -trackHeadingAt(padS);
    pad.position.set(bp.x, bp.y, bp.z);
    group.add(pad);
  }

  // ---- Architectural Start / Finish Gantry Landmark ----
  const gantry = new THREE.Group();
  const gs = sampleTrack(START_LINE_S);
  gantry.position.set(gs.x, gs.y, gs.z);
  gantry.rotation.y = Math.atan2(gs.tx, gs.tz);

  const trussMat = trackRes(
    new THREE.MeshStandardMaterial({
      color: 0x1e2430,
      metalness: 0.85,
      roughness: 0.34,
      normalMap: textures.brushedNormal,
    })
  );
  const redAccentMat = trackRes(
    new THREE.MeshStandardMaterial({
      color: 0xd92b2b,
      emissive: new THREE.Color('#d92b2b'),
      emissiveIntensity: 1.5,
      roughness: 0.25,
      toneMapped: false,
    })
  );

  for (const side of [-1, 1]) {
    const pylon = new THREE.Mesh(trackRes(new THREE.BoxGeometry(1.15, 10.8, 1.85)), trussMat);
    pylon.position.set(side * 12.1, 5.2, 0);
    pylon.castShadow = true;
    gantry.add(pylon);

    const accentStrip = new THREE.Mesh(trackRes(new THREE.BoxGeometry(0.18, 9.8, 0.14)), redAccentMat);
    accentStrip.position.set(side * 11.48, 5.0, -0.9);
    gantry.add(accentStrip);
  }
  const bridgeBeam = new THREE.Mesh(trackRes(new THREE.BoxGeometry(25.8, 1.8, 2.7)), trussMat);
  bridgeBeam.position.set(0, 9.8, 0);
  bridgeBeam.castShadow = true;
  gantry.add(bridgeBeam);

  // Race start countdown light pods (5 glowing LEDs)
  const gantryCountdownMeshes: THREE.MeshStandardMaterial[] = [];
  for (let i = 0; i < 5; i++) {
    const cm = trackRes(
      new THREE.MeshStandardMaterial({
        color: 0x241010,
        emissive: new THREE.Color('#ff1c1c'),
        emissiveIntensity: 0.0,
        roughness: 0.2,
        toneMapped: false,
      })
    );
    const pod = new THREE.Mesh(trackRes(new THREE.CylinderGeometry(0.32, 0.32, 0.2, 16)), cm);
    pod.rotation.x = Math.PI / 2;
    pod.position.set((i - 2) * 1.48, 9.8, -1.38);
    gantry.add(pod);
    gantryCountdownMeshes.push(cm);
  }
  group.add(gantry);

  // ---- Cantilevered Spectator Grandstand beside the Marina Sweeper ----
  const standGroup = new THREE.Group();
  const standBase = sampleTrack(0.88);
  standGroup.position.set(standBase.x + standBase.rx * 22, standBase.y - 0.5, standBase.z + standBase.rz * 22);
  standGroup.rotation.y = Math.atan2(standBase.tx, standBase.tz) + Math.PI;
  const canopyRoof = new THREE.Mesh(trackRes(new THREE.BoxGeometry(16, 1.2, 58)), bridgeTowerMat);
  canopyRoof.position.set(0, 12.5, 0);
  canopyRoof.rotation.z = 0.14;
  standGroup.add(canopyRoof);
  const redLip = new THREE.Mesh(trackRes(new THREE.BoxGeometry(0.8, 0.6, 58)), redAccentMat);
  redLip.position.set(-7.8, 11.4, 0);
  standGroup.add(redLip);
  for (let step = 0; step < 5; step++) {
    const tier = new THREE.Mesh(trackRes(new THREE.BoxGeometry(2.8, 1.4, 56)), concreteMat);
    tier.position.set(-2 + step * 2.2, 1.2 + step * 1.4, 0);
    standGroup.add(tier);
  }
  group.add(standGroup);

  // ---- Instanced Trackside Light Pylons + Volumetric Cones ----
  const pylonCount = 56;
  const pylonPostGeo = trackRes(new THREE.CylinderGeometry(0.11, 0.17, 8.2, 8));
  pylonPostGeo.translate(0, 4.1, 0);
  const pylonArmGeo = trackRes(new THREE.BoxGeometry(3.4, 0.18, 0.24));
  pylonArmGeo.translate(1.6, 8.1, 0);
  const lampHeadMat = trackRes(
    new THREE.MeshStandardMaterial({
      color: 0xffeedd,
      emissive: new THREE.Color('#ffd3a1'),
      emissiveIntensity: 2.5,
      toneMapped: false,
    })
  );
  const lampHeadGeo = trackRes(new THREE.BoxGeometry(1.05, 0.12, 0.38));

  const pylonPosts = new THREE.InstancedMesh(pylonPostGeo, trussMat, pylonCount);
  const pylonArms = new THREE.InstancedMesh(pylonArmGeo, trussMat, pylonCount);
  const pylonLamps = new THREE.InstancedMesh(lampHeadGeo, lampHeadMat, pylonCount);
  const gantryLightCones: THREE.ShaderMaterial[] = [];

  for (let i = 0; i < pylonCount; i++) {
    const s = (i / pylonCount + 0.01) % 1;
    // Skip placing external street pylons inside the covered mountain tunnel
    if (s > TUNNEL_S_RANGE[0] - 0.006 && s < TUNNEL_S_RANGE[1] + 0.006) {
      dummy.scale.setScalar(0);
      dummy.updateMatrix();
      pylonPosts.setMatrixAt(i, dummy.matrix);
      pylonArms.setMatrixAt(i, dummy.matrix);
      pylonLamps.setMatrixAt(i, dummy.matrix);
      continue;
    }
    const sp = sampleTrack(s);
    const side = i % 2 === 0 ? -1 : 1;
    const px = sp.x + sp.rx * side * (sp.halfWidth + 1.5);
    const py = sp.y;
    const pz = sp.z + sp.rz * side * (sp.halfWidth + 1.5);

    dummy.position.set(px, py, pz);
    dummy.rotation.set(0, Math.atan2(sp.tx, sp.tz) + (side > 0 ? Math.PI / 2 : -Math.PI / 2), 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    pylonPosts.setMatrixAt(i, dummy.matrix);
    pylonArms.setMatrixAt(i, dummy.matrix);

    const lx = sp.x + sp.rx * side * (sp.halfWidth - 1.6);
    const lz = sp.z + sp.rz * side * (sp.halfWidth - 1.6);
    dummy.position.set(lx, py + 8.0, lz);
    dummy.updateMatrix();
    pylonLamps.setMatrixAt(i, dummy.matrix);

    if (i < 8 || i % 6 === 0) {
      const vcMat = trackRes(createVolumetricConeMaterial('#ffd6a6', 0.07));
      const vcGeo = trackRes(new THREE.ConeGeometry(4.6, 8.2, 16, 1, true));
      vcGeo.translate(0, -4.1, 0);
      const vc = new THREE.Mesh(vcGeo, vcMat);
      vc.position.set(lx, py + 7.9, lz);
      vc.renderOrder = 5;
      group.add(vc);
      gantryLightCones.push(vcMat);
    }
  }
  pylonPosts.instanceMatrix.needsUpdate = true;
  pylonArms.instanceMatrix.needsUpdate = true;
  pylonLamps.instanceMatrix.needsUpdate = true;
  pylonPosts.computeBoundingSphere();
  pylonArms.computeBoundingSphere();
  pylonLamps.computeBoundingSphere();
  group.add(pylonPosts, pylonArms, pylonLamps);

  // ---- Instanced Corner Chevron Reflector Arrow Boards ----
  const chevronSamples: Array<{ x: number; y: number; z: number; yaw: number }> = [];
  for (let i = 0; i < 240; i++) {
    const s = i / 240;
    const sp = sampleTrack(s);
    if (Math.abs(sp.curvature) > 0.008) {
      const outSide = sp.curvature > 0 ? -1 : 1;
      chevronSamples.push({
        x: sp.x + sp.rx * outSide * (sp.halfWidth + 1.3),
        y: sp.y + 1.45,
        z: sp.z + sp.rz * outSide * (sp.halfWidth + 1.3),
        yaw: Math.atan2(sp.tx, sp.tz) + Math.PI,
      });
    }
  }
  if (chevronSamples.length > 0) {
    const chevMat = trackRes(
      new THREE.MeshStandardMaterial({
        color: 0xff8a24,
        emissive: new THREE.Color('#ff6a00'),
        emissiveIntensity: 2.1,
        roughness: 0.25,
        toneMapped: false,
      })
    );
    const chevGeo = trackRes(new THREE.BoxGeometry(1.1, 0.65, 0.1));
    const chevMesh = new THREE.InstancedMesh(chevGeo, chevMat, chevronSamples.length);
    chevronSamples.forEach((c, idx) => {
      dummy.position.set(c.x, c.y, c.z);
      dummy.rotation.set(0, c.yaw, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      chevMesh.setMatrixAt(idx, dummy.matrix);
    });
    chevMesh.instanceMatrix.needsUpdate = true;
    chevMesh.computeBoundingSphere();
    group.add(chevMesh);
  }

  // ---- Instanced Viaduct Support Piers (grounding elevated road deck into bay & cliffs!) ----
  const pierCount = 54;
  const pierGeo = trackRes(new THREE.CylinderGeometry(1.35, 2.2, 46, 10));
  pierGeo.translate(0, -23.5, 0);
  const piers = new THREE.InstancedMesh(pierGeo, concreteMat, pierCount);
  for (let i = 0; i < pierCount; i++) {
    const sp = sampleTrack(i / pierCount);
    dummy.position.set(sp.x, sp.y - 0.6, sp.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    piers.setMatrixAt(i, dummy.matrix);
  }
  piers.instanceMatrix.needsUpdate = true;
  piers.computeBoundingSphere();
  group.add(piers);

  // ---- Instanced Multi-Tier Mediterranean Umbrella Pines & Coastal Cypresses ----
  const pineCount = 180;
  const trunkGeo = trackRes(new THREE.CylinderGeometry(0.24, 0.42, 6.2, 7));
  trunkGeo.translate(0, 3.1, 0);
  // Sculpted umbrella stone-pine canopy (broad flat dome cluster!)
  const crownGeo = trackRes(new THREE.SphereGeometry(3.8, 10, 7));
  crownGeo.scale(1.25, 0.55, 1.15);
  crownGeo.translate(0, 7.6, 0);
  const crownSubGeo = trackRes(new THREE.SphereGeometry(2.6, 8, 6));
  crownSubGeo.scale(1.2, 0.55, 1.1);
  crownSubGeo.translate(2.1, 6.8, 1.2);

  const trunkMat = trackRes(new THREE.MeshStandardMaterial({ color: 0x4a392d, roughness: 0.92 }));
  const pineMat = trackRes(new THREE.MeshStandardMaterial({ color: 0x3b5c3b, roughness: 0.86 }));

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, pineCount);
  const crowns = new THREE.InstancedMesh(crownGeo, pineMat, pineCount);
  const crownSubs = new THREE.InstancedMesh(crownSubGeo, pineMat, pineCount);
  const tint = new THREE.Color();
  let placed = 0;

  for (let i = 0; i < pineCount * 3 && placed < pineCount; i++) {
    const s = (i * 0.6180339887) % 1;
    const sp = sampleTrack(s);
    const side = i % 2 === 0 ? 1 : -1;
    const dist = 24 + ((i * 29) % 62);
    const tx = sp.x + sp.rx * side * dist;
    const tz = sp.z + sp.rz * side * dist;
    if (tx < 120) continue; // Keep ocean bay clean & open!
    const sc = 0.78 + ((i * 37) % 52) / 100;
    const ty = sp.y - 3.6 + (side > 0 ? 1.5 : -0.8);
    dummy.position.set(tx, ty, tz);
    dummy.rotation.set(0, (i * 2.1) % (Math.PI * 2), 0);
    dummy.scale.set(sc, sc * (0.9 + (i % 4) * 0.14), sc);
    dummy.updateMatrix();
    trunks.setMatrixAt(placed, dummy.matrix);
    crowns.setMatrixAt(placed, dummy.matrix);
    crownSubs.setMatrixAt(placed, dummy.matrix);
    tint.setHSL(0.28 + ((i % 7) - 3) * 0.018, 0.28, 0.24 + (i % 5) * 0.032);
    crowns.setColorAt(placed, tint);
    crownSubs.setColorAt(placed, tint);
    placed++;
  }
  trunks.count = placed;
  crowns.count = placed;
  crownSubs.count = placed;
  trunks.instanceMatrix.needsUpdate = true;
  crowns.instanceMatrix.needsUpdate = true;
  crownSubs.instanceMatrix.needsUpdate = true;
  if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
  if (crownSubs.instanceColor) crownSubs.instanceColor.needsUpdate = true;
  trunks.computeBoundingSphere();
  crowns.computeBoundingSphere();
  crownSubs.computeBoundingSphere();
  group.add(trunks, crowns, crownSubs);

  // ---- Illuminated Harbor Marina Skyline (textured facades + warm glowing windows!) ----
  const towerCount = 46;
  const towerGeo = trackRes(new THREE.BoxGeometry(1, 1, 1));
  towerGeo.translate(0, 0.5, 0);
  const towerMat = trackRes(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.cityFacadeMap,
      emissive: new THREE.Color('#ffcc88'),
      emissiveMap: textures.cityEmissiveMap,
      emissiveIntensity: 0.72,
      roughness: 0.6,
      metalness: 0.28,
    })
  );
  const towers = new THREE.InstancedMesh(towerGeo, towerMat, towerCount);
  for (let i = 0; i < towerCount; i++) {
    const cluster = i < 24 ? 0 : 1;
    const angle = cluster === 0 ? -0.45 + (i / 24) * 1.15 : 1.05 + ((i - 24) / 22) * 1.0;
    const rad = cluster === 0 ? 520 + (i % 6) * 42 : 660 + (i % 5) * 46;
    const w = 18 + (i % 4) * 9;
    const h = cluster === 0 ? 44 + ((i * 31) % 98) : 28 + ((i * 23) % 64);
    dummy.position.set(
      Math.sin(angle) * rad + 260,
      cluster === 0 ? -8 : 2,
      Math.cos(angle) * rad + 120
    );
    dummy.rotation.set(0, angle * 0.4, 0);
    dummy.scale.set(w, h, w * 0.8);
    dummy.updateMatrix();
    towers.setMatrixAt(i, dummy.matrix);
  }
  towers.instanceMatrix.needsUpdate = true;
  towers.computeBoundingSphere();
  group.add(towers);

  // ---- Anchored White Sailboats out in the Open Harbor Bay ----
  const boatCount = 10;
  const hullGeo = trackRes(new THREE.BoxGeometry(3.4, 1.5, 11.5));
  const sailShape = new THREE.Shape();
  sailShape.moveTo(0, 0);
  sailShape.lineTo(0, 12.0);
  sailShape.lineTo(5.6, 0.6);
  sailShape.closePath();
  const sailGeo = trackRes(
    new THREE.ExtrudeGeometry(sailShape, { depth: 0.18, bevelEnabled: false })
  );
  sailGeo.rotateY(Math.PI / 2);
  sailGeo.translate(-0.09, 1.2, 2.0);

  const whiteMat = trackRes(new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.4, metalness: 0.1, side: THREE.DoubleSide }));
  const hulls = new THREE.InstancedMesh(hullGeo, whiteMat, boatCount);
  const sails = new THREE.InstancedMesh(sailGeo, whiteMat, boatCount);
  for (let i = 0; i < boatCount; i++) {
    const bx = -165 - (i % 4) * 75 - Math.sin(i * 2.3) * 35;
    const bz = -280 + i * 74;
    dummy.position.set(bx, -9.2, bz);
    dummy.rotation.set(0, 0.4 + i * 0.65, 0);
    dummy.scale.setScalar(1.0 + (i % 3) * 0.35);
    dummy.updateMatrix();
    hulls.setMatrixAt(i, dummy.matrix);
    sails.setMatrixAt(i, dummy.matrix);
  }
  hulls.instanceMatrix.needsUpdate = true;
  sails.instanceMatrix.needsUpdate = true;
  group.add(hulls, sails);

  // ---- Vertex-Colored Mediterranean Coastal Mountain Terrain ----
  const terrainMat = trackRes(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      normalMap: textures.cliffNormal,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughness: 0.9,
      metalness: 0.03,
    })
  );
  const terrain = new THREE.Mesh(trackRes(buildCoastalTerrain()), terrainMat);
  terrain.receiveShadow = true;
  group.add(terrain);

  // ---- Vast Animated GLSL Coastal Ocean ----
  const oceanGeo = trackRes(new THREE.PlaneGeometry(4200, 4200, 1, 1));
  const oceanMaterial = trackRes(createOceanMaterial());
  const ocean = new THREE.Mesh(oceanGeo, oceanMaterial);
  ocean.rotation.x = -Math.PI / 2;
  ocean.position.y = -9.5;
  group.add(ocean);

  return {
    group,
    asphaltMaterial,
    oceanMaterial,
    gantryCountdownMeshes,
    gantryLightCones,
    planarReflector,
    setWetness: (wetness: number) => {
      asphaltMaterial.clearcoat = 0.14 + wetness * 0.36;
      asphaltMaterial.clearcoatRoughness = THREE.MathUtils.lerp(0.45, 0.2, wetness);
      asphaltMaterial.envMapIntensity = 0.32 + wetness * 0.2;
      asphaltMaterial.opacity = isSoftwareGl ? 1.0 : THREE.MathUtils.lerp(0.98, 0.88, wetness);
      if (planarReflector) planarReflector.visible = wetness > 0.25;
    },
    setMood: (mood: MoodPreset) => {
      oceanMaterial.uniforms.uSunDir.value.set(mood.sunDir[0], mood.sunDir[1], mood.sunDir[2]).normalize();
      oceanMaterial.uniforms.uSunColor.value.set(mood.sunColorHex);
      oceanMaterial.uniforms.uSkyTop.value.set(mood.skyTopHex);
      oceanMaterial.uniforms.uSkyHorizon.value.set(mood.skyHorizonHex);
      oceanMaterial.uniforms.uFogColor.value.set(mood.fogHex);
      oceanMaterial.uniforms.uFogDensity.value = mood.fogDensity;
      towerMat.emissiveIntensity = mood.id === 'golden_hour' ? 0.28 : mood.id === 'dusk_rain' ? 0.95 : 1.45;
    },
    setCountdownLights: (sec: number) => {
      if (sec > 3) {
        gantryCountdownMeshes.forEach((m) => (m.emissiveIntensity = 0));
        return;
      }
      if (sec <= 0) {
        gantryCountdownMeshes.forEach((m) => {
          m.emissive.set('#22d973');
          m.emissiveIntensity = 3.2;
        });
        return;
      }
      const litCount = Math.max(1, 5 - Math.ceil(sec));
      gantryCountdownMeshes.forEach((m, idx) => {
        m.emissive.set('#ff1c1c');
        m.emissiveIntensity = idx < litCount ? 3.5 : 0.1;
      });
    },
    updateTime: (time: number) => {
      oceanMaterial.uniforms.uTime.value = time;
      for (const cone of gantryLightCones) {
        cone.uniforms.uTime.value = time;
      }
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
