import * as THREE from 'three';
import { SPECIES } from '../data/catalog.js';

const textureCache = new Map();
const bodyGeometryCache = new Map();
let sharedScaleBumpMap = null;

function getScaleBumpMap() {
  if (sharedScaleBumpMap) return sharedScaleBumpMap;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 128);

  // Subtle overlapping scale bump pattern
  ctx.strokeStyle = 'rgba(220, 220, 220, 0.45)';
  ctx.lineWidth = 1.2;
  for (let row = 0; row < 16; row++) {
    const y = row * 8;
    const off = (row % 2) * 5;
    for (let col = 0; col < 28; col++) {
      ctx.beginPath();
      ctx.arc(col * 10 + off, y, 5.5, -0.8, 0.8);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  sharedScaleBumpMap = tex;
  return tex;
}

function getSpeciesTexture(speciesId) {
  if (textureCache.has(speciesId)) return textureCache.get(speciesId);
  const spec = SPECIES[speciesId];
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  // Vertical gradient from dorsal top (y=0) to belly bottom (y=256)
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, spec.colors.top);
  grad.addColorStop(0.42, spec.colors.mid);
  grad.addColorStop(0.84, spec.colors.bottom);
  grad.addColorStop(1.0, spec.colors.bottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Fine scale diamond sheen across flanks
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1;
  for (let row = 4; row < 28; row++) {
    const y = row * 8;
    const off = (row % 2) * 6;
    for (let col = 4; col < 40; col++) {
      ctx.beginPath();
      ctx.arc(col * 12 + off, y, 5.5, -0.7, 0.7);
      ctx.stroke();
    }
  }

  // Subtle lateral line
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(75, 118);
  ctx.quadraticCurveTo(250, 106, 405, 122);
  ctx.stroke();

  // Gill plate (operculum) curve near head (+X is right -> x ~ 395..440)
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(402, 128, 36, -0.85, 0.85);
  ctx.stroke();

  if (spec.isMahi) {
    ctx.fillStyle = spec.colors.spots;
    for (let i = 0; i < 28; i++) {
      const x = 90 + i * 11;
      const y = 62 + Math.sin(i * 1.4) * 24 + ((i * 7) % 14);
      ctx.beginPath();
      ctx.arc(x, y, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (spec.isMarble) {
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.62)';
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    for (let x = 44; x < 430; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, 22);
      ctx.bezierCurveTo(x + 18, 72, x - 18, 132, x + 12, 188);
      ctx.stroke();
    }
    if (spec.id === 'marble_hybrid') {
      ctx.fillStyle = '#dc2626';
      for (let i = 0; i < 8; i++) {
        ctx.beginPath();
        ctx.arc(110 + i * 36, 112 + (i % 2) * 22, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (spec.isTrout) {
    if (spec.id.includes('rainbow')) {
      const band = ctx.createLinearGradient(0, 102, 0, 148);
      band.addColorStop(0, 'rgba(244, 114, 182, 0)');
      band.addColorStop(0.5, 'rgba(244, 114, 182, 0.68)');
      band.addColorStop(1, 'rgba(244, 114, 182, 0)');
      ctx.fillStyle = band;
      ctx.fillRect(0, 102, 512, 46);
    }
    for (let i = 0; i < 32; i++) {
      const x = 68 + i * 11;
      const y = 58 + ((i * 31) % 95);
      if (!spec.id.includes('rainbow')) {
        ctx.fillStyle = 'rgba(254, 240, 138, 0.8)';
        ctx.beginPath();
        ctx.arc(x, y, 6.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = spec.colors.spots;
      ctx.beginPath();
      ctx.arc(x, y, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (spec.shape === 'wahoo' || spec.shape === 'barracuda') {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
    for (let x = 80; x < 410; x += 22) {
      ctx.fillRect(x, 20, 6, 128);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  textureCache.set(speciesId, tex);
  return tex;
}

function getFishBodyGeometry(shape) {
  if (bodyGeometryCache.has(shape)) return bodyGeometryCache.get(shape);

  const slices = 26;
  const rings = 18;
  const positions = [];
  const uvs = [];
  const indices = [];

  const isBull = shape === 'mahi_bull';
  const isMahi = isBull || shape === 'mahi_cow';
  const isTuna = shape === 'tuna';
  const isSlender = shape === 'wahoo' || shape === 'barracuda' || shape === 'sailfish' || shape === 'flying';

  for (let i = 0; i <= slices; i++) {
    const t = i / slices;
    const x = (t - 0.5) * (isSlender ? 1.35 : 1.15);

    let ry;
    let rz;
    let yOffset = 0;

    if (isMahi) {
      if (isBull && t > 0.78) {
        const ft = (1 - t) / 0.22;
        ry = Math.pow(ft, 0.36) * 0.22;
        rz = Math.pow(ft, 0.45) * 0.085;
        yOffset = 0.03 * (1 - ft);
      } else {
        const env = Math.sin(Math.pow(t, 0.75) * Math.PI);
        ry = 0.035 + env * 0.205;
        rz = 0.02 + env * 0.085;
      }
    } else if (isTuna) {
      const env = Math.sin(Math.pow(t, 0.88) * Math.PI);
      ry = 0.03 + env * 0.22;
      rz = 0.025 + env * 0.16;
    } else if (isSlender) {
      const env = Math.sin(Math.pow(t, 0.82) * Math.PI);
      ry = 0.022 + env * 0.115;
      rz = 0.018 + env * 0.085;
    } else {
      const env = Math.sin(Math.pow(t, 0.78) * Math.PI);
      ry = 0.032 + env * 0.165;
      rz = 0.022 + env * 0.105;
    }

    for (let j = 0; j <= rings; j++) {
      const theta = (j / rings) * Math.PI * 2;
      const y = yOffset + Math.cos(theta) * ry;
      const z = Math.sin(theta) * rz;
      positions.push(x, y, z);
      const v = 0.5 + 0.5 * Math.cos(theta);
      uvs.push(t, v);
    }
  }

  for (let i = 0; i < slices; i++) {
    for (let j = 0; j < rings; j++) {
      const a = i * (rings + 1) + j;
      const b = (i + 1) * (rings + 1) + j;
      const c = (i + 1) * (rings + 1) + (j + 1);
      const d = i * (rings + 1) + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  bodyGeometryCache.set(shape, geo);
  return geo;
}

function buildFinMesh(points, colorHex) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    shape.lineTo(points[i][0], points[i][1]);
  }
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape);
  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: 0.3,
    metalness: 0.25,
    transparent: true,
    opacity: 0.88,
    side: THREE.DoubleSide,
  });
  return new THREE.Mesh(geo, mat);
}

export function createFishMesh3D(speciesId) {
  const spec = SPECIES[speciesId];
  const root = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    map: getSpeciesTexture(speciesId),
    bumpMap: getScaleBumpMap(),
    bumpScale: 0.015,
    roughness: 0.18,
    metalness: 0.38,
  });
  const bodyMesh = new THREE.Mesh(getFishBodyGeometry(spec.shape), bodyMat);
  bodyMesh.castShadow = true;
  root.add(bodyMesh);

  if (spec.isMahi) {
    const dorsal = buildFinMesh(
      [
        [-0.42, 0.08],
        [-0.25, 0.27],
        [0.08, 0.33],
        [0.34, 0.27],
        [0.38, 0.14],
      ],
      spec.colors.fin
    );
    root.add(dorsal);
  } else if (spec.shape === 'sailfish') {
    const sail = buildFinMesh(
      [
        [-0.45, 0.07],
        [-0.28, 0.36],
        [-0.02, 0.56],
        [0.24, 0.42],
        [0.32, 0.09],
      ],
      spec.colors.fin
    );
    root.add(sail);

    const billGeo = new THREE.ConeGeometry(0.025, 0.42, 8);
    billGeo.rotateZ(-Math.PI / 2);
    const bill = new THREE.Mesh(
      billGeo,
      new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.25, metalness: 0.4 })
    );
    bill.position.set(0.84, 0.01, 0);
    root.add(bill);
  } else if (spec.shape === 'grayling') {
    const sail = buildFinMesh(
      [
        [-0.24, 0.12],
        [-0.18, 0.34],
        [0.04, 0.32],
        [0.12, 0.14],
      ],
      spec.colors.fin
    );
    root.add(sail);
  } else {
    const dorsal = buildFinMesh(
      [
        [-0.14, 0.11],
        [-0.06, 0.26],
        [0.08, 0.24],
        [0.12, 0.12],
      ],
      spec.colors.fin
    );
    root.add(dorsal);

    if (spec.isTrout) {
      const adipose = buildFinMesh(
        [
          [-0.36, 0.07],
          [-0.34, 0.14],
          [-0.28, 0.09],
        ],
        spec.colors.fin
      );
      root.add(adipose);
    }
  }

  const tailPivot = new THREE.Group();
  const tailX = spec.shape === 'wahoo' || spec.shape === 'barracuda' || spec.shape === 'sailfish' ? -0.64 : -0.54;
  tailPivot.position.set(tailX, 0, 0);
  const tailMesh = buildFinMesh(
    [
      [0.04, 0.03],
      [-0.24, 0.22],
      [-0.13, 0],
      [-0.24, -0.22],
      [0.04, -0.03],
    ],
    spec.colors.tail
  );
  tailPivot.add(tailMesh);
  root.add(tailPivot);

  const pecSpread = spec.shape === 'flying' ? 0.32 : 0.16;
  for (const side of [-1, 1]) {
    const pec = buildFinMesh(
      [
        [0, 0],
        [-pecSpread, -0.04],
        [-pecSpread * 0.7, -0.09],
      ],
      spec.shape === 'flying' ? '#bae6fd' : spec.colors.fin
    );
    pec.position.set(0.22, -0.04, side * 0.07);
    pec.rotation.y = side * (spec.shape === 'flying' ? 1.15 : 0.55);
    pec.rotation.x = side * 0.3;
    root.add(pec);
  }

  const eyeGeo = new THREE.SphereGeometry(0.028, 10, 10);
  const eyeMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.08, metalness: 0.6 });
  const rimGeo = new THREE.SphereGeometry(0.034, 10, 10);
  const rimMat = new THREE.MeshStandardMaterial({ color: '#fef08a', roughness: 0.25, metalness: 0.3 });
  const eyeX = spec.shape === 'mahi_bull' ? 0.42 : 0.38;
  for (const side of [-1, 1]) {
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.position.set(eyeX, 0.04, side * 0.062);
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(eyeX + 0.008, 0.04, side * 0.068);
    root.add(rim, eye);
  }

  const baseMeters =
    spec.shape === 'flying'
      ? 0.75
      : spec.biome === 'river'
        ? 0.95
        : spec.shape === 'sailfish'
          ? 2.25
          : 1.45;
  root.scale.setScalar(baseMeters);

  return {
    root,
    bodyMat,
    tailPivot,
    spec,
  };
}

export function animateFishMesh3D(entry, elapsed, phaseOffset, speedNorm, excited) {
  const rate = 6 + speedNorm * 11;
  const amp = 0.28 + speedNorm * 0.25;
  entry.tailPivot.rotation.y = Math.sin(elapsed * rate + phaseOffset) * amp;
  entry.root.children[0].rotation.y = Math.sin(elapsed * rate + phaseOffset - 0.8) * (amp * 0.22);

  if (entry.spec.isMahi && excited) {
    entry.bodyMat.emissive.set('#06b6d4');
    entry.bodyMat.emissiveIntensity = 0.22 + 0.14 * Math.sin(elapsed * 8);
  } else if (entry.spec.isMarble && excited) {
    entry.bodyMat.emissive.set('#10b981');
    entry.bodyMat.emissiveIntensity = 0.14;
  } else {
    entry.bodyMat.emissiveIntensity = 0;
  }
}
