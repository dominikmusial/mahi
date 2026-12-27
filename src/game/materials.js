import * as THREE from 'three';

function hash2D(ix, iy) {
  const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

export function valueNoise2D(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2D(ix, iy);
  const b = hash2D(ix + 1, iy);
  const c = hash2D(ix, iy + 1);
  const d = hash2D(ix + 1, iy + 1);
  return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy;
}

export function fbm2D(x, y, octaves = 4) {
  let val = 0;
  let amp = 0.5;
  let freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    val += amp * valueNoise2D(x * freq, y * freq);
    freq *= 2.02;
    amp *= 0.5;
  }
  return val;
}

export function ridged2D(x, y, octaves = 4) {
  let val = 0;
  let amp = 0.55;
  let freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    const n = valueNoise2D(x * freq, y * freq);
    const r = 1.0 - Math.abs(n * 2.0 - 1.0);
    val += amp * r * r;
    freq *= 2.05;
    amp *= 0.5;
  }
  return val;
}

const cache = new Map();

export function getSeamlessWaterNormals(size = 512) {
  const key = `waterNormals_${size}`;
  if (cache.has(key)) return cache.get(key);

  const waves = [
    { fx: 2, fy: 3, amp: 0.44, phase: 0.4 },
    { fx: -4, fy: 5, amp: 0.30, phase: 1.7 },
    { fx: 7, fy: -4, amp: 0.22, phase: 2.3 },
    { fx: 11, fy: 9, amp: 0.14, phase: 0.9 },
    { fx: -16, fy: 13, amp: 0.09, phase: 3.1 },
    { fx: 24, fy: -21, amp: 0.055, phase: 1.1 },
    { fx: -34, fy: 29, amp: 0.032, phase: 2.4 },
  ];

  const data = new Uint8Array(size * size * 4);
  const twoPi = Math.PI * 2;

  for (let y = 0; y < size; y++) {
    const v = (y / size) * twoPi;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * twoPi;
      let dhdx = 0;
      let dhdy = 0;
      for (const w of waves) {
        const arg = w.fx * u + w.fy * v + w.phase;
        const c = Math.cos(arg) * w.amp;
        dhdx += c * w.fx * 0.082;
        dhdy += c * w.fy * 0.082;
      }
      const nx = -dhdx;
      const ny = -dhdy;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  cache.set(key, tex);
  return tex;
}

export function getNeutralTerrainDetailTexture() {
  if (cache.has('terrain_detail')) return cache.get('terrain_detail');
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(512, 512);

  // Neutral bright range (205..255) so vertexColors stay vivid & sunlit!
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const n = fbm2D(x * 0.08, y * 0.08, 4);
      const fine = hash2D(x, y) * 0.08;
      const val = Math.min(255, Math.round(198 + (n * 0.45 + fine) * 65));
      const idx = (y * 512 + x) * 4;
      img.data[idx] = val;
      img.data[idx + 1] = val;
      img.data[idx + 2] = val;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(42, 24);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set('terrain_detail', tex);
  return tex;
}

export function getTerrainBumpMap() {
  if (cache.has('terrain_bump')) return cache.get('terrain_bump');
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const n = fbm2D(x * 0.12, y * 0.12, 3);
      const v = Math.min(255, Math.round(80 + n * 160));
      const idx = (y * 256 + x) * 4;
      img.data[idx] = v;
      img.data[idx + 1] = v;
      img.data[idx + 2] = v;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(42, 24);
  cache.set('terrain_bump', tex);
  return tex;
}

export function getBarkTexture() {
  if (cache.has('bark')) return cache.get('bark');
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#5c4433';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 320; i++) {
    const x = (i * 47) % 256;
    const y = (i * 83) % 256;
    const h = 24 + (i % 6) * 14;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(40, 28, 18, 0.55)' : 'rgba(138, 108, 82, 0.45)';
    ctx.fillRect(x, y, 2 + (i % 4), h);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set('bark', tex);
  return tex;
}

export function getRockTexture(tone = 'gray') {
  const key = `rock_${tone}`;
  if (cache.has(key)) return cache.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(256, 256);

  const base =
    tone === 'limestone'
      ? [164, 170, 176]
      : tone === 'basalt'
        ? [78, 84, 92]
        : [128, 122, 114];

  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const n = fbm2D(x * 0.06, y * 0.06, 4);
      const strata = Math.sin(y * 0.16 + n * 5.0) * 0.5 + 0.5;
      const shade = 0.72 + n * 0.36 + strata * 0.14;
      const idx = (y * 256 + x) * 4;
      img.data[idx] = Math.min(255, Math.round(base[0] * shade));
      img.data[idx + 1] = Math.min(255, Math.round(base[1] * shade));
      img.data[idx + 2] = Math.min(255, Math.round(base[2] * shade));
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

export function getFoliageVolumeTexture(kind = 'broadleaf') {
  const key = `foliage_vol_${kind}`;
  if (cache.has(key)) return cache.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  // Bright neutral-tinted foliage map so vertexColors control hue cleanly without double-darkening
  ctx.fillStyle = kind === 'pine' ? '#b8ccb8' : '#c6dab8';
  ctx.fillRect(0, 0, 256, 256);

  const palette =
    kind === 'pine'
      ? ['#7f9982', '#9fb8a0', '#bfd4be', '#e2efe0']
      : ['#88a384', '#a8c29e', '#c6dcba', '#dcecd0', '#eff7e4'];

  for (let i = 0; i < 420; i++) {
    const x = (i * 97) % 256;
    const y = (i * 151) % 256;
    const ang = (i * 1.17) % Math.PI;
    ctx.fillStyle = palette[i % palette.length];
    ctx.beginPath();
    if (kind === 'pine') {
      ctx.ellipse(x, y, 10, 2.6, ang, 0, Math.PI * 2);
    } else {
      ctx.ellipse(x, y, 11, 6.2, ang, 0, Math.PI * 2);
    }
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

export function getPalmFrondTexture() {
  if (cache.has('palm_frond')) return cache.get('palm_frond');
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);

  ctx.strokeStyle = '#4d7c0f';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(14, 128);
  ctx.quadraticCurveTo(130, 108, 246, 134);
  ctx.stroke();

  for (let x = 24; x < 242; x += 7) {
    const t = (x - 24) / 218;
    const len = Math.sin(t * Math.PI) * 80 + 14;
    const spineY = 128 - Math.sin(t * Math.PI) * 14;
    for (const side of [-1, 1]) {
      ctx.fillStyle = x % 14 === 0 ? '#3f6212' : '#65a30d';
      ctx.beginPath();
      ctx.moveTo(x, spineY);
      ctx.quadraticCurveTo(x + 12, spineY + side * len * 0.55, x + 22, spineY + side * len);
      ctx.quadraticCurveTo(x + 6, spineY + side * len * 0.45, x - 3, spineY);
      ctx.closePath();
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set('palm_frond', tex);
  return tex;
}

export function getTeakDeckTexture() {
  if (cache.has('teak')) return cache.get('teak');
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#b48756';
  ctx.fillRect(0, 0, 256, 256);

  for (let x = 0; x < 256; x += 24) {
    ctx.fillStyle = x % 48 === 0 ? '#a47748' : '#bf9261';
    ctx.fillRect(x, 0, 21, 256);
    ctx.fillStyle = '#292524';
    ctx.fillRect(x + 21, 0, 3, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set('teak', tex);
  return tex;
}

export function getCausticsSandTexture(biome = 'ocean', isSoca = false) {
  const key = `seabed_${biome}_${isSoca}`;
  if (cache.has(key)) return cache.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  if (isSoca) {
    ctx.fillStyle = '#94a3b8';
  } else if (biome === 'river') {
    ctx.fillStyle = '#78716c';
  } else {
    ctx.fillStyle = '#0ea5e9';
  }
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 650; i++) {
    const px = (i * 197) % 512;
    const py = (i * 313) % 512;
    const rx = 4 + (i % 7) * 2.8;
    const ry = 2.5 + (i % 5) * 2.2;
    if (isSoca) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(248, 250, 252, 0.5)' : 'rgba(203, 213, 225, 0.42)';
    } else if (biome === 'river') {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(168, 162, 158, 0.52)' : 'rgba(120, 113, 108, 0.48)';
    } else {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(254, 243, 199, 0.28)' : 'rgba(125, 211, 252, 0.22)';
    }
    ctx.beginPath();
    ctx.ellipse(px, py, rx, ry, i * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < 95; i++) {
    const x = (i * 113) % 512;
    const y = (i * 227) % 512;
    const rad = 28 + (i % 6) * 14;
    const g = ctx.createRadialGradient(x, y, 2, x, y, rad);
    g.addColorStop(0, 'rgba(224, 242, 254, 0.35)');
    g.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(42, 24);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

export function getClothTexture(tone = 'shirt') {
  const key = `cloth_${tone}`;
  if (cache.has(key)) return cache.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  const palettes = {
    shirt: ['#1875a8', '#1f88c2', '#13608c'],
    waders: ['#3f4b38', '#4a5742', '#333d2d'],
    vest: ['#6d644a', '#7c7256', '#5e563f'],
    shorts: ['#243b55', '#2d4866', '#1b2e42'],
  };
  const pal = palettes[tone] || palettes.shirt;
  ctx.fillStyle = pal[0];
  ctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 4) {
    ctx.fillStyle = y % 8 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.07)';
    ctx.fillRect(0, y, 256, 1.5);
  }
  for (let x = 0; x < 256; x += 4) {
    ctx.fillStyle = x % 8 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';
    ctx.fillRect(x, 0, 1.5, 256);
  }
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.05)';
    ctx.fillRect((i * 53) % 256, (i * 37) % 256, 28, 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

export function getAlphaLeafClusterTexture(kind = 'broadleaf') {
  const key = `leaf_cluster_${kind}`;
  if (cache.has(key)) return cache.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 512, 512);

  if (kind === 'pine') {
    // Organic woody twig core + fanned dark-to-sunlit spruce needles
    ctx.strokeStyle = '#3e2c1c';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(256, 480);
    ctx.quadraticCurveTo(250, 260, 256, 44);
    ctx.stroke();

    for (let i = 0; i < 420; i++) {
      const t = (i % 105) / 105;
      const side = i % 2 === 0 ? -1 : 1;
      const cy = 54 + t * 400;
      const branchW = (1 - Math.abs(t - 0.52) * 1.15) * 195;
      const cx = 256 + side * (Math.sin(i * 1.7) * 0.5 + 0.5) * branchW;
      const ang = side * (0.45 + (i % 5) * 0.14);
      const colors = ['#15381b', '#215226', '#2e6931', '#427f3b'];
      ctx.strokeStyle = colors[i % colors.length];
      ctx.lineWidth = 3.6;
      ctx.beginPath();
      ctx.moveTo(256 + side * t * 18, cy);
      ctx.lineTo(cx, cy - 18 - (i % 4) * 5);
      ctx.stroke();

      // Secondary needle tuft
      ctx.beginPath();
      ctx.moveTo(cx * 0.5 + 128, cy - 6);
      ctx.lineTo(cx * 0.5 + 128 + Math.cos(ang) * 24, cy - 22);
      ctx.stroke();
    }
  } else {
    // Delicate branching twigs + natural oval alder/willow leaf sprays
    ctx.strokeStyle = '#4a3525';
    ctx.lineWidth = 6;
    for (let b = 0; b < 5; b++) {
      const ang = -Math.PI * 0.5 + (b - 2) * 0.42;
      ctx.beginPath();
      ctx.moveTo(256, 468);
      ctx.quadraticCurveTo(256 + Math.cos(ang) * 110, 320, 256 + Math.cos(ang) * 195, 220 + Math.sin(ang) * 140);
      ctx.stroke();
    }

    const leafPalette = ['#204c20', '#2d6628', '#3c7a2f', '#528f37', '#67a340'];
    for (let i = 0; i < 240; i++) {
      const r = 45 + Math.sqrt((i + 1) / 240) * 182;
      const ang = i * 2.39996;
      const x = 256 + Math.cos(ang) * r * (0.9 + (i % 3) * 0.06);
      const y = 250 + Math.sin(ang) * r * 0.88;
      if (x < 24 || x > 488 || y < 24 || y > 488) continue;
      ctx.fillStyle = leafPalette[i % leafPalette.length];
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ang + (i % 5) * 0.35);
      ctx.beginPath();
      ctx.ellipse(0, 0, 18 + (i % 4) * 4, 9.5 + (i % 3) * 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

export function getGrassBladeTexture() {
  if (cache.has('grass_blade')) return cache.get('grass_blade');
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 128, 256);

  const colors = ['#2b541e', '#3d7025', '#4f852d', '#629936'];
  for (let i = 0; i < 9; i++) {
    const bx = 22 + i * 10;
    const tipX = bx + Math.sin(i * 1.4) * 18;
    const topY = 18 + (i % 3) * 26;
    ctx.fillStyle = colors[i % colors.length];
    ctx.beginPath();
    ctx.moveTo(bx - 5.5, 256);
    ctx.quadraticCurveTo(bx - 2, 140, tipX, topY);
    ctx.quadraticCurveTo(bx + 3, 140, bx + 5.5, 256);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set('grass_blade', tex);
  return tex;
}

export function getFoamTexture() {
  if (cache.has('soft_foam')) return cache.get('soft_foam');
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 128);

  const g = ctx.createRadialGradient(128, 64, 8, 128, 64, 118);
  g.addColorStop(0, 'rgba(241, 248, 255, 0.72)');
  g.addColorStop(0.45, 'rgba(224, 242, 254, 0.35)');
  g.addColorStop(1, 'rgba(224, 242, 254, 0)');
  ctx.save();
  ctx.scale(1, 0.5);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(128, 128, 122, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  for (let i = 0; i < 95; i++) {
    const t = (i * 0.6180339) % 1;
    const ang = i * 2.39996;
    const rx = 128 + Math.cos(ang) * t * 105;
    const ry = 64 + Math.sin(ang) * t * 42;
    const r = 4 + (i % 7) * 2.2;
    ctx.fillStyle = `rgba(255, 255, 255, ${(1 - t) * 0.38})`;
    ctx.beginPath();
    ctx.arc(rx, ry, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set('soft_foam', tex);
  return tex;
}
