import * as THREE from 'three';

export interface ProceduralTexturePack {
  // Automotive paint micro-flake & clearcoat orange-peel normal
  paintFlakeNormal: THREE.DataTexture;
  paintClearcoatNormal: THREE.DataTexture;
  // Twill 2x2 carbon fiber
  carbonMap: THREE.CanvasTexture;
  carbonNormal: THREE.DataTexture;
  carbonRoughness: THREE.CanvasTexture;
  // Hexagonal alpha-mapped radiator grille
  grilleMap: THREE.CanvasTexture;
  grilleAlpha: THREE.CanvasTexture;
  grilleNormal: THREE.DataTexture;
  // Engine louver slats alpha map
  louverAlpha: THREE.CanvasTexture;
  // Cross-drilled carbon-ceramic brake rotor
  rotorMap: THREE.CanvasTexture;
  rotorNormal: THREE.DataTexture;
  rotorAlpha: THREE.CanvasTexture;
  // Radial tire tread
  tireNormal: THREE.DataTexture;
  tireRoughness: THREE.CanvasTexture;
  // Wet rain-slick asphalt road
  asphaltMap: THREE.CanvasTexture;
  asphaltNormal: THREE.DataTexture;
  asphaltRoughness: THREE.CanvasTexture;
  // Motorsport curbing
  curbMap: THREE.CanvasTexture;
  curbNormal: THREE.DataTexture;
  // Brushed aluminum (interior, struts, center-lock nuts)
  brushedNormal: THREE.DataTexture;
  // Perforated leather / alcantara
  alcantaraNormal: THREE.DataTexture;
  // Coastal rock / cliff
  cliffMap: THREE.CanvasTexture;
  cliffNormal: THREE.DataTexture;
  // Soft contact shadow disc
  contactShadow: THREE.CanvasTexture;
  // Checkered start line strip
  startLineMap: THREE.CanvasTexture;
  // Boost pad chevron emissive map
  boostPadMap: THREE.CanvasTexture;
  // Architectural Mediterranean harbor building facades + warm window lights
  cityFacadeMap: THREE.CanvasTexture;
  cityEmissiveMap: THREE.CanvasTexture;
  dispose: () => void;
}

function hash2D(x: number, y: number, seed = 0): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothNoise(x: number, y: number, period: number, seed = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y0 = ((yi % period) + period) % period;
  const y1 = (y0 + 1) % period;
  const a = hash2D(x0, y0, seed);
  const b = hash2D(x1, y0, seed);
  const c = hash2D(x0, y1, seed);
  const d = hash2D(x1, y1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbmTileable(u: number, v: number, baseFreq: number, octaves: number, seed = 0): number {
  let sum = 0;
  let amp = 0.5;
  let freq = baseFreq;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += smoothNoise(u * freq, v * freq, freq, seed + i * 19) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

/**
 * Converts a tileable scalar heightfield into a tangent-space normal DataTexture (linear space).
 */
function heightToNormalTexture(
  height: Float32Array,
  size: number,
  strength: number,
  repeatX = 1,
  repeatY = 1
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const tl = height[ym * size + xm];
      const t = height[ym * size + x];
      const tr = height[ym * size + xp];
      const l = height[y * size + xm];
      const r = height[y * size + xp];
      const bl = height[yp * size + xm];
      const b = height[yp * size + x];
      const br = height[yp * size + xp];

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const len = Math.hypot(dx, dy, dz);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round(((dz / len) * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function configureTexture(
  tex: THREE.Texture,
  isSRGB: boolean,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1
) {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTexturePack {
  const aniso = Math.min(8, Math.max(1, maxAnisotropy));
  const created: THREE.Texture[] = [];
  const track = <T extends THREE.Texture>(t: T): T => {
    created.push(t);
    return t;
  };

  // 1. Metallic paint flake normal + micro clearcoat orange-peel normal
  const flakeSize = 256;
  const flakeData = new Uint8Array(flakeSize * flakeSize * 4);
  for (let y = 0; y < flakeSize; y++) {
    for (let x = 0; x < flakeSize; x++) {
      const idx = (y * flakeSize + x) * 4;
      const nx = (hash2D(x, y, 1) - 0.5) * 0.22;
      const ny = (hash2D(x, y, 2) - 0.5) * 0.22;
      const nz = 1.0;
      const len = Math.hypot(nx, ny, nz);
      flakeData[idx] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      flakeData[idx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      flakeData[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      flakeData[idx + 3] = 255;
    }
  }
  const paintFlakeNormal = track(new THREE.DataTexture(flakeData, flakeSize, flakeSize, THREE.RGBAFormat));
  configureTexture(paintFlakeNormal, false, aniso, 14, 14);

  const peelHeight = new Float32Array(128 * 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      peelHeight[y * 128 + x] = fbmTileable(x / 128, y / 128, 12, 3, 44);
    }
  }
  const paintClearcoatNormal = track(heightToNormalTexture(peelHeight, 128, 0.28, 8, 8));
  paintClearcoatNormal.anisotropy = aniso;

  // 2. Twill 2x2 carbon fiber (albedo + normal + roughness)
  const cfSize = 256;
  const cfCanvas = document.createElement('canvas');
  cfCanvas.width = cfSize;
  cfCanvas.height = cfSize;
  const cfCtx = cfCanvas.getContext('2d')!;
  const cfRCanvas = document.createElement('canvas');
  cfRCanvas.width = cfSize;
  cfRCanvas.height = cfSize;
  const cfRCtx = cfRCanvas.getContext('2d')!;
  const cfHeight = new Float32Array(cfSize * cfSize);

  const cells = 16;
  const cellPx = cfSize / cells;
  for (let y = 0; y < cfSize; y++) {
    for (let x = 0; x < cfSize; x++) {
      const cx = Math.floor(x / cellPx);
      const cy = Math.floor(y / cellPx);
      const lx = (x % cellPx) / cellPx;
      const ly = (y % cellPx) / cellPx;
      const phase = (cx + cy) % 4;
      const isWarp = phase < 2;
      const strand = isWarp ? Math.sin(ly * Math.PI) : Math.sin(lx * Math.PI);
      const across = isWarp ? Math.sin(lx * Math.PI) : Math.sin(ly * Math.PI);
      const h = strand * 0.65 + across * 0.35;
      cfHeight[y * cfSize + x] = h;

      const sheen = isWarp ? 26 + h * 34 : 18 + h * 26;
      const v = Math.round(sheen);
      cfCtx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
      cfCtx.fillRect(x, y, 1, 1);

      const rough = Math.round(isWarp ? 72 + (1 - h) * 65 : 95 + (1 - h) * 70);
      cfRCtx.fillStyle = `rgb(${rough},${rough},${rough})`;
      cfRCtx.fillRect(x, y, 1, 1);
    }
  }
  const carbonMap = track(new THREE.CanvasTexture(cfCanvas));
  configureTexture(carbonMap, true, aniso, 5, 5);
  const carbonRoughness = track(new THREE.CanvasTexture(cfRCanvas));
  configureTexture(carbonRoughness, false, aniso, 5, 5);
  const carbonNormal = track(heightToNormalTexture(cfHeight, cfSize, 1.35, 5, 5));
  carbonNormal.anisotropy = aniso;

  // 3. Hexagonal front radiator grille (alpha-mapped!)
  const grSize = 256;
  const grColorCanvas = document.createElement('canvas');
  grColorCanvas.width = grSize;
  grColorCanvas.height = grSize;
  const grCCtx = grColorCanvas.getContext('2d')!;
  const grAlphaCanvas = document.createElement('canvas');
  grAlphaCanvas.width = grSize;
  grAlphaCanvas.height = grSize;
  const grACtx = grAlphaCanvas.getContext('2d')!;
  grCCtx.fillStyle = '#1b1f26';
  grCCtx.fillRect(0, 0, grSize, grSize);
  grACtx.fillStyle = '#000000';
  grACtx.fillRect(0, 0, grSize, grSize);

  const hexR = 16;
  const hexH = Math.sqrt(3) * hexR;
  const drawHexStroke = (ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string, lw: number) => {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.stroke();
  };

  for (let row = -1; row < grSize / (hexH * 0.5) + 2; row++) {
    for (let col = -1; col < grSize / (hexR * 1.5) + 2; col++) {
      const cx = col * hexR * 1.5;
      const cy = row * hexH + (col % 2 === 0 ? 0 : hexH * 0.5);
      drawHexStroke(grCCtx, cx, cy, hexR * 0.92, '#3a404a', 4.6);
      drawHexStroke(grCCtx, cx, cy, hexR * 0.92, '#5c6472', 1.4);
      drawHexStroke(grACtx, cx, cy, hexR * 0.92, '#ffffff', 4.6);
    }
  }
  const grImgData = grACtx.getImageData(0, 0, grSize, grSize).data;
  const grHeight = new Float32Array(grSize * grSize);
  for (let i = 0; i < grSize * grSize; i++) grHeight[i] = grImgData[i * 4] / 255;

  const grilleMap = track(new THREE.CanvasTexture(grColorCanvas));
  configureTexture(grilleMap, true, aniso, 5, 2.5);
  const grilleAlpha = track(new THREE.CanvasTexture(grAlphaCanvas));
  configureTexture(grilleAlpha, false, aniso, 5, 2.5);
  const grilleNormal = track(heightToNormalTexture(grHeight, grSize, 2.0, 5, 2.5));
  grilleNormal.anisotropy = aniso;

  // 4. Engine bay louver alpha map
  const lvCanvas = document.createElement('canvas');
  lvCanvas.width = 256;
  lvCanvas.height = 256;
  const lvCtx = lvCanvas.getContext('2d')!;
  lvCtx.fillStyle = '#ffffff';
  lvCtx.fillRect(0, 0, 256, 256);
  lvCtx.fillStyle = '#181818';
  for (let y = 16; y < 244; y += 28) {
    lvCtx.fillRect(20, y, 216, 13);
  }
  const louverAlpha = track(new THREE.CanvasTexture(lvCanvas));
  configureTexture(louverAlpha, false, aniso, 1, 1);

  // 5. Cross-drilled carbon-ceramic brake rotor
  const rtSize = 512;
  const rtCanvas = document.createElement('canvas');
  rtCanvas.width = rtSize;
  rtCanvas.height = rtSize;
  const rtCtx = rtCanvas.getContext('2d')!;
  const rtAlphaCanvas = document.createElement('canvas');
  rtAlphaCanvas.width = rtSize;
  rtAlphaCanvas.height = rtSize;
  const rtACtx = rtAlphaCanvas.getContext('2d')!;
  const cx = rtSize / 2;
  const cy = rtSize / 2;

  rtCtx.fillStyle = '#40444b';
  rtCtx.fillRect(0, 0, rtSize, rtSize);
  rtACtx.fillStyle = '#000000';
  rtACtx.fillRect(0, 0, rtSize, rtSize);
  rtACtx.fillStyle = '#ffffff';
  rtACtx.beginPath();
  rtACtx.arc(cx, cy, rtSize * 0.48, 0, Math.PI * 2);
  rtACtx.fill();
  // Cut out inner hub
  rtACtx.fillStyle = '#000000';
  rtACtx.beginPath();
  rtACtx.arc(cx, cy, rtSize * 0.2, 0, Math.PI * 2);
  rtACtx.fill();

  // Concentric brushed scoring rings
  for (let r = rtSize * 0.22; r < rtSize * 0.47; r += 2) {
    const shade = 68 + Math.round(Math.sin(r * 0.7) * 14 + hash2D(r, 0, 7) * 16);
    rtCtx.strokeStyle = `rgb(${shade},${shade - 2},${shade - 4})`;
    rtCtx.lineWidth = 1.6;
    rtCtx.beginPath();
    rtCtx.arc(cx, cy, r, 0, Math.PI * 2);
    rtCtx.stroke();
  }
  // Inner dark hat
  rtCtx.fillStyle = '#1e2126';
  rtCtx.beginPath();
  rtCtx.arc(cx, cy, rtSize * 0.24, 0, Math.PI * 2);
  rtCtx.fill();

  // Cross-drilled ventilation holes + curved slots
  for (let i = 0; i < 12; i++) {
    const baseAngle = (i / 12) * Math.PI * 2;
    // Curved slot
    rtCtx.strokeStyle = '#14161a';
    rtCtx.lineWidth = 4;
    rtCtx.beginPath();
    rtCtx.moveTo(cx + Math.cos(baseAngle) * rtSize * 0.27, cy + Math.sin(baseAngle) * rtSize * 0.27);
    rtCtx.lineTo(cx + Math.cos(baseAngle + 0.14) * rtSize * 0.44, cy + Math.sin(baseAngle + 0.14) * rtSize * 0.44);
    rtCtx.stroke();

    // 4 drilled holes per sector
    for (let j = 0; j < 4; j++) {
      const rr = rtSize * (0.28 + j * 0.052);
      const aa = baseAngle + 0.25 + j * 0.05;
      const hx = cx + Math.cos(aa) * rr;
      const hy = cy + Math.sin(aa) * rr;
      rtCtx.fillStyle = '#0c0d10';
      rtCtx.beginPath();
      rtCtx.arc(hx, hy, 5.2, 0, Math.PI * 2);
      rtCtx.fill();
      rtACtx.fillStyle = '#000000';
      rtACtx.beginPath();
      rtACtx.arc(hx, hy, 4.4, 0, Math.PI * 2);
      rtACtx.fill();
    }
  }
  const rtPixels = rtCtx.getImageData(0, 0, rtSize, rtSize).data;
  const rtHeight = new Float32Array(rtSize * rtSize);
  for (let i = 0; i < rtSize * rtSize; i++) rtHeight[i] = rtPixels[i * 4] / 255;

  const rotorMap = track(new THREE.CanvasTexture(rtCanvas));
  configureTexture(rotorMap, true, aniso, 1, 1);
  const rotorAlpha = track(new THREE.CanvasTexture(rtAlphaCanvas));
  configureTexture(rotorAlpha, false, aniso, 1, 1);
  const rotorNormal = track(heightToNormalTexture(rtHeight, rtSize, 1.8, 1, 1));
  rotorNormal.anisotropy = aniso;

  // 6. Directional radial tire tread
  const trSize = 256;
  const trHeight = new Float32Array(trSize * trSize);
  const trRCanvas = document.createElement('canvas');
  trRCanvas.width = trSize;
  trRCanvas.height = trSize;
  const trRCtx = trRCanvas.getContext('2d')!;
  for (let y = 0; y < trSize; y++) {
    const v = y / trSize;
    for (let x = 0; x < trSize; x++) {
      const u = x / trSize;
      // 3 main longitudinal rain channels + V-shaped sipes
      const centerDist = Math.abs(u - 0.5);
      const groove =
        centerDist < 0.032 ||
        Math.abs(centerDist - 0.19) < 0.025 ||
        Math.abs(centerDist - 0.34) < 0.018;
      const chevron = Math.sin((v * 16 - centerDist * 10) * Math.PI * 2);
      const sipe = centerDist > 0.04 && centerDist < 0.44 && chevron > 0.78;
      const h = groove ? 0.15 : sipe ? 0.35 : 0.85 + hash2D(x, y, 9) * 0.08;
      trHeight[y * trSize + x] = h;
      const rv = Math.round(groove ? 215 : 155 + (1 - h) * 60);
      trRCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      trRCtx.fillRect(x, y, 1, 1);
    }
  }
  const tireNormal = track(heightToNormalTexture(trHeight, trSize, 2.2, 1, 6));
  tireNormal.anisotropy = aniso;
  const tireRoughness = track(new THREE.CanvasTexture(trRCanvas));
  configureTexture(tireRoughness, false, aniso, 1, 6);

  // 7. Wet rain-slick asphalt road (aggregate + lane markings + glossy puddle masks!)
  const rdSize = 512;
  const rdCanvas = document.createElement('canvas');
  rdCanvas.width = rdSize;
  rdCanvas.height = rdSize;
  const rdCtx = rdCanvas.getContext('2d')!;
  const rdRCanvas = document.createElement('canvas');
  rdRCanvas.width = rdSize;
  rdRCanvas.height = rdSize;
  const rdRCtx = rdRCanvas.getContext('2d')!;
  const rdHeight = new Float32Array(rdSize * rdSize);

  const rdCImg = rdCtx.createImageData(rdSize, rdSize);
  const rdRImg = rdRCtx.createImageData(rdSize, rdSize);

  for (let y = 0; y < rdSize; y++) {
    const v = y / rdSize;
    for (let x = 0; x < rdSize; x++) {
      const u = x / rdSize;
      const grain = fbmTileable(u, v, 32, 4, 13);
      const puddleNoise = fbmTileable(u, v, 4, 3, 91);
      const fine = hash2D(x, y, 5) * 0.25;
      const trackWear =
        Math.exp(-Math.pow((u - 0.3) / 0.14, 2)) + Math.exp(-Math.pow((u - 0.7) / 0.14, 2));
      const isPuddle = puddleNoise > 0.56 ? (puddleNoise - 0.56) * 2.3 : 0;
      const dampness = Math.min(1, isPuddle + trackWear * 0.35);

      const h = (grain * 0.7 + fine * 0.3) * (1 - Math.min(0.85, isPuddle));
      rdHeight[y * rdSize + x] = h;

      // Wet dark mineral aggregate (deep graphite asphalt, slightly darker in puddles)
      let base = 24 + grain * 22 + fine * 12 - dampness * 9;
      let r = base;
      let g = base + 1;
      let b = base + 3;

      // Crisp painted motorsport edge lines & dashed center lane
      const nearEdge = u < 0.042 || u > 0.958;
      const centerDash = Math.abs(u - 0.5) < 0.007 && (v % 0.25) < 0.1;
      // Floor roughness at ~0.28 so wet road gleams rich reflections WITHOUT blinding whiteout glare!
      let roughVal = 0.88 - dampness * 0.42 + grain * 0.1;
      if (nearEdge) {
        r = 218; g = 220; b = 224;
        roughVal = 0.52;
      } else if (centerDash) {
        r = 196; g = 198; b = 202;
        roughVal = 0.48;
      }

      const idx = (y * rdSize + x) * 4;
      rdCImg.data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      rdCImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      rdCImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      rdCImg.data[idx + 3] = 255;

      const rv = Math.max(12, Math.min(245, Math.round(roughVal * 255)));
      rdRImg.data[idx] = rv;
      rdRImg.data[idx + 1] = rv;
      rdRImg.data[idx + 2] = rv;
      rdRImg.data[idx + 3] = 255;
    }
  }
  rdCtx.putImageData(rdCImg, 0, 0);
  rdRCtx.putImageData(rdRImg, 0, 0);

  const asphaltMap = track(new THREE.CanvasTexture(rdCanvas));
  configureTexture(asphaltMap, true, aniso, 1, 24);
  const asphaltRoughness = track(new THREE.CanvasTexture(rdRCanvas));
  configureTexture(asphaltRoughness, false, aniso, 1, 24);
  const asphaltNormal = track(heightToNormalTexture(rdHeight, rdSize, 1.5, 1, 24));
  asphaltNormal.anisotropy = aniso;

  // 8. Motorsport apex curbing (rosso + off-white alternating blocks)
  const cbCanvas = document.createElement('canvas');
  cbCanvas.width = 256;
  cbCanvas.height = 256;
  const cbCtx = cbCanvas.getContext('2d')!;
  const cbHeight = new Float32Array(256 * 256);
  for (let y = 0; y < 256; y++) {
    const stripe = Math.floor(y / 64) % 2 === 0;
    for (let x = 0; x < 256; x++) {
      const wear = fbmTileable(x / 256, y / 256, 8, 3, 21);
      const ridge = Math.sin((y % 16) / 16 * Math.PI) * 0.6;
      cbHeight[y * 256 + x] = ridge * 0.7 + wear * 0.3;
      const dirt = wear * 32;
      if (stripe) {
        cbCtx.fillStyle = `rgb(${Math.round(178 - dirt)},${Math.round(32 - dirt * 0.2)},${Math.round(34 - dirt * 0.2)})`;
      } else {
        const w = Math.round(212 - dirt);
        cbCtx.fillStyle = `rgb(${w},${w - 2},${w - 5})`;
      }
      cbCtx.fillRect(x, y, 1, 1);
    }
  }
  const curbMap = track(new THREE.CanvasTexture(cbCanvas));
  configureTexture(curbMap, true, aniso, 1, 30);
  const curbNormal = track(heightToNormalTexture(cbHeight, 256, 1.8, 1, 30));
  curbNormal.anisotropy = aniso;

  // 9. Brushed anodized aluminum normal
  const brHeight = new Float32Array(128 * 128);
  for (let y = 0; y < 128; y++) {
    const rowBias = hash2D(0, y, 55) * 0.6;
    for (let x = 0; x < 128; x++) {
      brHeight[y * 128 + x] = rowBias + hash2D(x, y, 56) * 0.25;
    }
  }
  const brushedNormal = track(heightToNormalTexture(brHeight, 128, 0.45, 2, 2));
  brushedNormal.anisotropy = aniso;

  // 10. Alcantara / perforated leather normal
  const alHeight = new Float32Array(128 * 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const gx = (x % 8) - 4;
      const gy = (y % 8) - 4;
      const pit = gx * gx + gy * gy < 3.2 ? 0.15 : 0.85;
      alHeight[y * 128 + x] = pit + hash2D(x, y, 71) * 0.12;
    }
  }
  const alcantaraNormal = track(heightToNormalTexture(alHeight, 128, 0.9, 6, 6));
  alcantaraNormal.anisotropy = aniso;

  // 11. Coastal rock / cliff terrain
  const clSize = 256;
  const clCanvas = document.createElement('canvas');
  clCanvas.width = clSize;
  clCanvas.height = clSize;
  const clCtx = clCanvas.getContext('2d')!;
  const clImg = clCtx.createImageData(clSize, clSize);
  const clHeight = new Float32Array(clSize * clSize);
  for (let y = 0; y < clSize; y++) {
    for (let x = 0; x < clSize; x++) {
      const n = fbmTileable(x / clSize, y / clSize, 6, 4, 123);
      const strata = Math.sin((y / clSize) * Math.PI * 10 + n * 3.0) * 0.15;
      const h = Math.max(0, Math.min(1, n + strata));
      clHeight[y * clSize + x] = h;
      const idx = (y * clSize + x) * 4;
      clImg.data[idx] = Math.round(44 + h * 48);
      clImg.data[idx + 1] = Math.round(46 + h * 44);
      clImg.data[idx + 2] = Math.round(48 + h * 40);
      clImg.data[idx + 3] = 255;
    }
  }
  clCtx.putImageData(clImg, 0, 0);
  const cliffMap = track(new THREE.CanvasTexture(clCanvas));
  configureTexture(cliffMap, true, aniso, 12, 12);
  const cliffNormal = track(heightToNormalTexture(clHeight, clSize, 2.5, 12, 12));
  cliffNormal.anisotropy = aniso;

  // 12. Soft radial contact shadow
  const shCanvas = document.createElement('canvas');
  shCanvas.width = 256;
  shCanvas.height = 512;
  const shCtx = shCanvas.getContext('2d')!;
  shCtx.clearRect(0, 0, 256, 512);
  const grad = shCtx.createRadialGradient(128, 256, 20, 128, 256, 124);
  grad.addColorStop(0.0, 'rgba(0,0,0,0.88)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.52)');
  grad.addColorStop(1.0, 'rgba(0,0,0,0.0)');
  shCtx.fillStyle = grad;
  shCtx.save();
  shCtx.translate(128, 256);
  shCtx.scale(0.95, 1.9);
  shCtx.beginPath();
  shCtx.arc(0, 0, 124, 0, Math.PI * 2);
  shCtx.fill();
  shCtx.restore();
  const contactShadow = track(new THREE.CanvasTexture(shCanvas));
  contactShadow.colorSpace = THREE.SRGBColorSpace;

  // 13. Checkered start/finish line strip
  const stCanvas = document.createElement('canvas');
  stCanvas.width = 512;
  stCanvas.height = 128;
  const stCtx = stCanvas.getContext('2d')!;
  const sq = 32;
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 16; x++) {
      stCtx.fillStyle = (x + y) % 2 === 0 ? '#e4e6ea' : '#181a20';
      stCtx.fillRect(x * sq, y * sq, sq, sq);
    }
  }
  const startLineMap = track(new THREE.CanvasTexture(stCanvas));
  configureTexture(startLineMap, true, aniso, 1, 1);

  // 14. Boost pad chevron emissive map
  const bpCanvas = document.createElement('canvas');
  bpCanvas.width = 256;
  bpCanvas.height = 512;
  const bpCtx = bpCanvas.getContext('2d')!;
  bpCtx.fillStyle = '#080b10';
  bpCtx.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 4; i++) {
    const yy = i * 128 + 30;
    bpCtx.strokeStyle = i % 2 === 0 ? '#ff9e2c' : '#ffcf6b';
    bpCtx.lineWidth = 22;
    bpCtx.lineCap = 'round';
    bpCtx.lineJoin = 'round';
    bpCtx.beginPath();
    bpCtx.moveTo(42, yy + 68);
    bpCtx.lineTo(128, yy + 10);
    bpCtx.lineTo(214, yy + 68);
    bpCtx.stroke();
  }
  const boostPadMap = track(new THREE.CanvasTexture(bpCanvas));
  configureTexture(boostPadMap, true, aniso, 1, 1);

  // 15. Architectural harbor skyline building facade + warm glowing apartment windows
  const ctCanvas = document.createElement('canvas');
  ctCanvas.width = 256;
  ctCanvas.height = 512;
  const ctCtx = ctCanvas.getContext('2d')!;
  const ceCanvas = document.createElement('canvas');
  ceCanvas.width = 256;
  ceCanvas.height = 512;
  const ceCtx = ceCanvas.getContext('2d')!;

  ctCtx.fillStyle = '#364152';
  ctCtx.fillRect(0, 0, 256, 512);
  ceCtx.fillStyle = '#000000';
  ceCtx.fillRect(0, 0, 256, 512);

  // Horizontal concrete slab balconies & glass window bays
  for (let row = 0; row < 28; row++) {
    const yy = row * 18;
    ctCtx.fillStyle = row % 2 === 0 ? '#4e5b6e' : '#3d495b';
    ctCtx.fillRect(0, yy, 256, 4);
    for (let col = 0; col < 10; col++) {
      const xx = col * 24 + 10;
      const rnd = hash2D(col, row, 303);
      ctCtx.fillStyle = rnd > 0.68 ? '#87a2c4' : '#1b2636';
      ctCtx.fillRect(xx, yy + 5, 16, 10);
      if (rnd > 0.62) {
        const warm = rnd > 0.84 ? '#ffdca6' : '#ffb86e';
        ceCtx.fillStyle = warm;
        ceCtx.globalAlpha = 0.55 + hash2D(col, row, 404) * 0.45;
        ceCtx.fillRect(xx + 1, yy + 6, 14, 8);
      }
    }
  }
  ceCtx.globalAlpha = 1.0;

  const cityFacadeMap = track(new THREE.CanvasTexture(ctCanvas));
  configureTexture(cityFacadeMap, true, aniso, 1, 2);
  const cityEmissiveMap = track(new THREE.CanvasTexture(ceCanvas));
  configureTexture(cityEmissiveMap, true, aniso, 1, 2);

  return {
    paintFlakeNormal,
    paintClearcoatNormal,
    carbonMap,
    carbonNormal,
    carbonRoughness,
    grilleMap,
    grilleAlpha,
    grilleNormal,
    louverAlpha,
    rotorMap,
    rotorNormal,
    rotorAlpha,
    tireNormal,
    tireRoughness,
    asphaltMap,
    asphaltNormal,
    asphaltRoughness,
    curbMap,
    curbNormal,
    brushedNormal,
    alcantaraNormal,
    cliffMap,
    cliffNormal,
    contactShadow,
    startLineMap,
    boostPadMap,
    cityFacadeMap,
    cityEmissiveMap,
    dispose: () => {
      for (const t of created) t.dispose();
    },
  };
}
