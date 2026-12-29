import * as THREE from 'three';

/**
 * Atmospheric Rayleigh/Mie horizon sky dome shader with layered twilight clouds and sun disc.
 */
export function createSkyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTopColor: { value: new THREE.Color('#184480') },
      uHorizonColor: { value: new THREE.Color('#f5b882') },
      uBottomColor: { value: new THREE.Color('#233a52') },
      uSunDir: { value: new THREE.Vector3(0.64, 0.34, -0.69).normalize() },
      uSunColor: { value: new THREE.Color('#ffe0b0') },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTopColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uBottomColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uTime;
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 5; i++) {
          v += a * noise(p);
          p = rot * p * 2.05;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        vec3 sunD = normalize(uSunDir);
        float h = dir.y;
        float sunCos = max(dot(dir, sunD), 0.0);

        // Three-band Rayleigh sky gradient (avoids muddy gray/brown RGB midpoint between blue & orange!)
        vec3 horizonBand = uHorizonColor;
        vec3 clearMid = mix(uTopColor * 1.45, vec3(0.38, 0.58, 0.88), 0.55);
        vec3 twilightMid = mix(clearMid, mix(horizonBand, vec3(0.76, 0.58, 0.78), 0.45), 0.35);
        vec3 upper = mix(horizonBand, twilightMid, smoothstep(0.0, 0.19, h));
        upper = mix(upper, clearMid, smoothstep(0.14, 0.42, h));
        upper = mix(upper, uTopColor, smoothstep(0.38, 0.92, h));
        vec3 lower = mix(horizonBand * 0.78, uBottomColor, smoothstep(0.0, 0.35, -h));
        vec3 col = h >= 0.0 ? upper : lower;

        // Clean warm horizon belt (stronger toward the sun azimuth)
        float horizonGlow = exp(-abs(h) * 10.5);
        col += uSunColor * horizonGlow * (0.12 + 0.24 * pow(sunCos, 2.5));

        // Mie forward scattering halo + crisp bright solar disc
        col += uSunColor * pow(sunCos, 8.0) * 0.18;
        col += uSunColor * pow(sunCos, 120.0) * 0.75;
        col += vec3(1.0, 0.98, 0.93) * smoothstep(0.9989, 0.9996, sunCos) * 2.2;

        // Subtle crisp starfield for dusk / midnight skies
        float nightAmt = smoothstep(0.32, 0.02, sunD.y) * smoothstep(0.1, 0.45, h) * smoothstep(0.28, 0.08, length(uHorizonColor));
        if (nightAmt > 0.01) {
          vec2 starUv = floor(dir.xz / max(h, 0.05) * 140.0);
          float s = hash(starUv);
          float tw = step(0.9965, s) * (0.6 + 0.4 * sin(uTime * 2.1 + s * 90.0));
          col += vec3(0.85, 0.92, 1.0) * tw * 0.8;
        }

        // Sculpted high-altitude cumulus + wispy cirrus cloud decks
        if (h > 0.022) {
          vec2 cuv = dir.xz / (h + 0.16) * 0.85 + vec2(uTime * 0.0025, uTime * 0.0012);
          float cBase = fbm(cuv);
          float cDetail = fbm(cuv * 2.1 - vec2(uTime * 0.001, 0.0));
          float cloudDensity = smoothstep(0.47, 0.82, cBase * 0.78 + cDetail * 0.26);
          float horizonFade = smoothstep(0.022, 0.15, h) * (1.0 - smoothstep(0.72, 0.98, h));

          // Clean cloud lighting (cool periwinkle shadow side, sunlit cream-gold rims)
          float litShift = fbm(cuv + sunD.xz * 0.12);
          float lit = smoothstep(0.0, 0.65, (cBase - litShift) * 2.2 + 0.45 + pow(sunCos, 3.0) * 0.55);
          vec3 cloudShadow = mix(clearMid * 0.75, vec3(0.42, 0.48, 0.62), 0.5);
          vec3 cloudBright = mix(vec3(0.98, 0.86, 0.78), uSunColor * 1.15, 0.5);
          vec3 cloudCol = mix(cloudShadow, cloudBright, lit);
          col = mix(col, cloudCol, cloudDensity * horizonFade * 0.62);
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Custom GLSL animated Mediterranean coastal ocean shader with Fresnel sky reflections,
 * golden sun-glitter path, and seamless horizon fog blend.
 */
export function createOceanMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.64, 0.34, -0.69).normalize() },
      uSunColor: { value: new THREE.Color('#ffe0b0') },
      uSkyTop: { value: new THREE.Color('#184480') },
      uSkyHorizon: { value: new THREE.Color('#f5b882') },
      uDeepColor: { value: new THREE.Color('#0a243d') },
      uShallowColor: { value: new THREE.Color('#16546d') },
      uFogColor: { value: new THREE.Color('#b49e96') },
      uFogDensity: { value: 0.00048 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSkyTop;
      uniform vec3 uSkyHorizon;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec3 vWorldPos;

      float wave(vec2 p, vec2 d, float freq, float speed) {
        return sin(dot(p, d) * freq + uTime * speed);
      }

      void main() {
        vec2 p = vWorldPos.xz;
        float t = uTime;

        // Multi-directional swell height gradient for shimmering water normal
        float hx = 0.0;
        float hz = 0.0;
        hx += 0.055 * cos(dot(p, vec2(0.82, 0.57)) * 0.08 + t * 0.9) * 0.82;
        hz += 0.055 * cos(dot(p, vec2(0.82, 0.57)) * 0.08 + t * 0.9) * 0.57;
        hx += 0.038 * cos(dot(p, vec2(-0.52, 0.85)) * 0.14 + t * 1.35) * -0.52;
        hz += 0.038 * cos(dot(p, vec2(-0.52, 0.85)) * 0.14 + t * 1.35) * 0.85;
        hx += 0.024 * cos(dot(p, vec2(0.28, -0.96)) * 0.29 + t * 1.8) * 0.28;
        hz += 0.024 * cos(dot(p, vec2(0.28, -0.96)) * 0.29 + t * 1.8) * -0.96;
        hx += 0.014 * cos(p.x * 0.58 + p.y * 0.34 - t * 2.4);
        hz += 0.014 * cos(p.y * 0.62 - p.x * 0.27 + t * 2.1);

        vec3 N = normalize(vec3(-hx * 1.6, 1.0, -hz * 1.6));
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);

        float ndotv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = 0.06 + 0.94 * pow(1.0 - ndotv, 4.2);

        // Reflect sky gradient smoothly
        vec3 R = reflect(-V, N);
        vec3 reflCol = mix(uSkyHorizon, uSkyTop, pow(clamp(R.y, 0.0, 1.0), 0.55));

        // Coastal shallow turquoise sheen closer to center cliffs
        float shoreProx = exp(-length(p - vec2(220.0, 20.0)) * 0.0014);
        vec3 waterBody = mix(uDeepColor, uShallowColor, shoreProx * 0.65);

        vec3 col = mix(waterBody, reflCol, fresnel * 0.85);

        // Sparkling golden sun specular glitter path
        vec3 H = normalize(L + V);
        float specTight = pow(max(dot(N, H), 0.0), 190.0) * 1.65;
        float specBroad = pow(max(dot(N, H), 0.0), 22.0) * 0.22;
        col += uSunColor * (specTight + specBroad);

        // Soft aerial horizon fog blend
        float dist = length(cameraPosition - vWorldPos);
        float fogAmt = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
        col = mix(col, mix(uFogColor, uSkyHorizon, 0.45), clamp(fogAmt, 0.0, 1.0));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Volumetric scattering light-cone shader for headlights and overhead track gantries.
 */
export function createVolumetricConeMaterial(colorHex: string, opacity = 0.24): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vNormalView = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      void main() {
        vec3 viewDir = normalize(vViewPos);
        // Soft grazing fade so cone edges never look like hard geometry
        float fresnel = pow(abs(dot(vNormalView, viewDir)), 1.75);
        // vUv.y = 1 near emitter apex, 0 at wide far end
        float along = smoothstep(0.0, 0.88, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
        float mist = 0.82 + 0.18 * sin(vUv.y * 18.0 - uTime * 2.2 + vUv.x * 12.0);
        float alpha = fresnel * along * mist * uOpacity;
        gl_FragColor = vec4(uColor * alpha * 1.4, alpha);
      }
    `,
  });
}

/**
 * Custom GLSL speed-reactive radial motion blur + subtle chromatic fringe + vignette pass.
 */
export const SpeedMotionBlurShader = {
  uniforms: {
    tDiffuse: { value: null },
    uStrength: { value: 0.0 },
    uChromatic: { value: 0.0 },
    uVignette: { value: 0.28 },
    uCenter: { value: new THREE.Vector2(0.5, 0.5) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uStrength;
    uniform float uChromatic;
    uniform float uVignette;
    uniform vec2 uCenter;
    varying vec2 vUv;

    void main() {
      vec2 toCenter = vUv - uCenter;
      float dist = length(toCenter);
      vec2 dir = dist > 0.0001 ? toCenter / dist : vec2(0.0);

      // Keep car center razor-sharp; ramp radial blur strongly near screen edges
      float edgeMask = smoothstep(0.18, 0.72, dist);
      float blurAmt = uStrength * edgeMask;

      vec3 accum = vec3(0.0);
      if (blurAmt > 0.0005) {
        const int SAMPLES = 7;
        for (int i = 0; i < SAMPLES; i++) {
          float fi = float(i) / float(SAMPLES - 1) - 0.5;
          vec2 offset = dir * blurAmt * fi * 0.045;
          accum += texture2D(tDiffuse, clamp(vUv + offset, 0.001, 0.999)).rgb;
        }
        accum /= float(SAMPLES);
      } else {
        accum = texture2D(tDiffuse, vUv).rgb;
      }

      // Subtle high-speed optical chromatic fringe at outer edges
      float ca = uChromatic * edgeMask * 0.0045;
      if (ca > 0.0001) {
        float r = texture2D(tDiffuse, clamp(vUv + dir * ca, 0.001, 0.999)).r;
        float b = texture2D(tDiffuse, clamp(vUv - dir * ca, 0.001, 0.999)).b;
        accum.r = mix(accum.r, r, 0.55);
        accum.b = mix(accum.b, b, 0.55);
      }

      // Gentle filmic corner vignette
      float vig = smoothstep(0.95, 0.34, dist * 1.15);
      accum *= mix(1.0 - uVignette, 1.0, vig);

      gl_FragColor = vec4(accum, 1.0);
    }
  `,
};

/**
 * GPU-driven atmospheric rain streak system (all physics evaluated in vertex shader!).
 */
export function createGpuRainSystem(count: number): {
  points: THREE.LineSegments;
  update: (time: number, carX: number, carY: number, carZ: number, carVx: number, carVz: number, density: number) => void;
  dispose: () => void;
} {
  // Each raindrop is a 2-vertex line segment streaking past the car
  const positions = new Float32Array(count * 2 * 3);
  const seeds = new Float32Array(count * 2 * 3);
  const ends = new Float32Array(count * 2);

  for (let i = 0; i < count; i++) {
    const sx = (Math.random() - 0.5) * 62;
    const sy = Math.random() * 28;
    const sz = (Math.random() - 0.5) * 62;
    for (let v = 0; v < 2; v++) {
      const idx = (i * 2 + v) * 3;
      positions[idx] = sx;
      positions[idx + 1] = sy;
      positions[idx + 2] = sz;
      seeds[idx] = Math.random();
      seeds[idx + 1] = 0.7 + Math.random() * 0.9;
      seeds[idx + 2] = Math.random() * Math.PI * 2;
      ends[i * 2 + v] = v;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
  geo.setAttribute('aEnd', new THREE.BufferAttribute(ends, 1));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uOrigin: { value: new THREE.Vector3() },
      uVel: { value: new THREE.Vector3() },
      uDensity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      attribute float aEnd;
      uniform float uTime;
      uniform vec3 uOrigin;
      uniform vec3 uVel;
      uniform float uDensity;
      varying float vAlpha;

      void main() {
        vec3 box = vec3(62.0, 26.0, 62.0);
        float fallSpeed = 24.0 * aSeed.y;
        vec3 p = position;
        p.y -= uTime * fallSpeed;
        p.x -= uOrigin.x;
        p.z -= uOrigin.z;
        // Wrap seamlessly around camera/car origin
        p = mod(p + box * 0.5, box) - box * 0.5;
        p += uOrigin;
        p.y += 6.0;

        // Streak vector combines vertical fall + car forward velocity for realistic high-speed slant
        vec3 streak = vec3(uVel.x * 0.032, 0.95 + aSeed.y * 0.55, uVel.z * 0.032);
        vec3 finalPos = p + streak * aEnd;

        float dist = length(p - uOrigin);
        vAlpha = smoothstep(32.0, 8.0, dist) * (1.0 - aEnd * 0.55) * uDensity * step(aSeed.x, uDensity);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(finalPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      void main() {
        if (vAlpha <= 0.01) discard;
        gl_FragColor = vec4(0.76, 0.85, 0.96, vAlpha * 0.34);
      }
    `,
  });

  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false;
  lines.renderOrder = 10;

  return {
    points: lines,
    update: (time, carX, carY, carZ, carVx, carVz, density) => {
      mat.uniforms.uTime.value = time;
      mat.uniforms.uOrigin.value.set(carX, carY, carZ);
      mat.uniforms.uVel.value.set(carVx, 0, carVz);
      mat.uniforms.uDensity.value = density;
      lines.visible = density > 0.02;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

/**
 * Pooled GPU particle emitter for tire wet spray, titanium drift sparks, and exhaust embers.
 */
export function createGpuBurstParticles(maxCount = 480): {
  points: THREE.Points;
  spawn: (
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    size: number,
    r: number,
    g: number,
    b: number
  ) => void;
  update: (dt: number) => void;
  dispose: () => void;
} {
  const pos = new Float32Array(maxCount * 3);
  const vel = new Float32Array(maxCount * 3);
  const color = new Float32Array(maxCount * 3);
  const meta = new Float32Array(maxCount * 3); // age, maxLife, size

  for (let i = 0; i < maxCount; i++) {
    meta[i * 3] = 999;
    meta[i * 3 + 1] = 1;
    meta[i * 3 + 2] = 1;
  }

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(pos, 3);
  const colorAttr = new THREE.BufferAttribute(color, 3);
  const metaAttr = new THREE.BufferAttribute(meta, 3);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('aColor', colorAttr);
  geo.setAttribute('aMeta', metaAttr);

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute vec3 aMeta;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vLife;
      void main() {
        float lifeRatio = clamp(1.0 - aMeta.x / max(aMeta.y, 0.001), 0.0, 1.0);
        vLife = lifeRatio;
        vColor = aColor;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aMeta.z * lifeRatio * uPixelRatio * (180.0 / max(-mvPos.z, 1.0));
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vLife;
      void main() {
        if (vLife <= 0.01) discard;
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c);
        if (d > 0.5) discard;
        float alpha = smoothstep(0.5, 0.06, d) * vLife;
        gl_FragColor = vec4(vColor * (1.2 + alpha * 0.6), alpha * 0.82);
      }
    `,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 9;

  let cursor = 0;

  return {
    points,
    spawn: (x, y, z, vx, vy, vz, life, size, r, g, b) => {
      const i = cursor;
      cursor = (cursor + 1) % maxCount;
      const i3 = i * 3;
      pos[i3] = x;
      pos[i3 + 1] = y;
      pos[i3 + 2] = z;
      vel[i3] = vx;
      vel[i3 + 1] = vy;
      vel[i3 + 2] = vz;
      color[i3] = r;
      color[i3 + 1] = g;
      color[i3 + 2] = b;
      meta[i3] = 0;
      meta[i3 + 1] = life;
      meta[i3 + 2] = size;
    },
    update: (dt) => {
      let dirty = false;
      for (let i = 0; i < maxCount; i++) {
        const i3 = i * 3;
        if (meta[i3] < meta[i3 + 1]) {
          meta[i3] += dt;
          pos[i3] += vel[i3] * dt;
          pos[i3 + 1] += vel[i3 + 1] * dt;
          pos[i3 + 2] += vel[i3 + 2] * dt;
          vel[i3 + 1] -= 4.2 * dt; // subtle gravity
          vel[i3] *= 1 - Math.min(0.4, dt * 1.4);
          vel[i3 + 2] *= 1 - Math.min(0.4, dt * 1.4);
          dirty = true;
        }
      }
      if (dirty) {
        posAttr.needsUpdate = true;
        colorAttr.needsUpdate = true;
        metaAttr.needsUpdate = true;
      }
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
