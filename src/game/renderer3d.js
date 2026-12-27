import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water.js';
import { Sky } from 'three/addons/objects/Sky.js';
import {
  EffectComposer,
  RenderPass,
  EffectPass,
  BloomEffect,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { SPECIES, getGearById, BOATS, LURES, getSceneById } from '../data/catalog.js';
import { createFishMesh3D, animateFishMesh3D } from './fish3d.js';
import { drawSpeciesVector } from './fishArt.js';
import { createAngler3D, setAnglerBiomeLook, updateAngler3D } from './angler3d.js';
import {
  loadWaterNormalsAsync,
  loadPbrTextureSet,
  applyPbrToMaterial,
  loadHdriEnvironment,
  loadPropModel,
  clonePropVariant,
} from './assets.js';
import {
  fbm2D,
  ridged2D,
  getSeamlessWaterNormals,
  getNeutralTerrainDetailTexture,
  getTerrainBumpMap,
  getBarkTexture,
  getRockTexture,
  getFoliageVolumeTexture,
  getPalmFrondTexture,
  getTeakDeckTexture,
  getCausticsSandTexture,
  getAlphaLeafClusterTexture,
  getGrassBladeTexture,
  getFoamTexture,
} from './materials.js';

function lerp(a, b, t) {
  return a + (b - a) * t;
}

const OCEAN_SKY_PHASES = [
  { name: 'Poranny Blask', elevDeg: 26, azimuthDeg: 158, rayleigh: 1.4, mieCoeff: 0.0032, fog: '#8ec5fc', light: 2.3 },
  { name: 'Tropikalne Słońce', elevDeg: 40, azimuthDeg: 170, rayleigh: 1.15, mieCoeff: 0.0025, fog: '#7ec8f2', light: 2.55 },
  { name: 'Złota Godzina', elevDeg: 16, azimuthDeg: 192, rayleigh: 2.0, mieCoeff: 0.0055, fog: '#e6b892', light: 2.05 },
  { name: 'Lekki Szkwał', elevDeg: 30, azimuthDeg: 165, rayleigh: 1.5, mieCoeff: 0.006, fog: '#94a3b8', light: 1.9 },
];

const RIVER_SKY_PHASES = [
  { name: 'Poranne Słońce', elevDeg: 32, azimuthDeg: 152, rayleigh: 1.35, mieCoeff: 0.003, fog: '#93c5fd', light: 2.35 },
  { name: 'Górskie Południe', elevDeg: 44, azimuthDeg: 168, rayleigh: 1.1, mieCoeff: 0.0024, fog: '#8ec5fc', light: 2.6 },
  { name: 'Złoty Zmierzch', elevDeg: 22, azimuthDeg: 195, rayleigh: 1.85, mieCoeff: 0.005, fog: '#e2bd8c', light: 2.1 },
  { name: 'Przelotna Chmura', elevDeg: 34, azimuthDeg: 160, rayleigh: 1.45, mieCoeff: 0.0058, fog: '#9db1c7', light: 1.95 },
];

export function getSkyState(timeOfDay, biome = 'ocean') {
  const phases = biome === 'river' ? RIVER_SKY_PHASES : OCEAN_SKY_PHASES;
  const total = phases.length;
  const scaled = (((timeOfDay % 1) + 1) % 1) * total;
  const i0 = Math.floor(scaled) % total;
  const i1 = (i0 + 1) % total;
  const t = scaled - Math.floor(scaled);
  const p0 = phases[i0];
  const p1 = phases[i1];
  return {
    label: t < 0.5 ? p0.name : p1.name,
    elevDeg: lerp(p0.elevDeg, p1.elevDeg, t),
    azimuthDeg: lerp(p0.azimuthDeg, p1.azimuthDeg, t),
    rayleigh: lerp(p0.rayleigh, p1.rayleigh, t),
    mieCoeff: lerp(p0.mieCoeff, p1.mieCoeff, t),
    fog: new THREE.Color(p0.fog).lerp(new THREE.Color(p1.fog), t),
    light: lerp(p0.light, p1.light, t),
  };
}

function createDisplacedBoulder(radius, tone = 'gray', seed = 1) {
  const geo = new THREE.SphereGeometry(radius, 24, 18);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const dryC = new THREE.Color('#eef2f6');
  const wetC = new THREE.Color('#7c858e');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const n = fbm2D(vx * 0.95 + seed * 7.1, vz * 0.95 + vy * 0.65 + seed * 3.3, 4);
    const ridge = ridged2D(vx * 0.6 + seed * 2.1, vz * 0.6 + seed * 4.7, 2);
    const scale = 0.72 + n * 0.36 + ridge * 0.14;
    const ny = vy * scale * 0.72;
    pos.setXYZ(i, vx * scale * 1.24, ny, vz * scale);

    // Subtle waterline wet-stone darkening near the base
    const wetT = THREE.MathUtils.clamp((ny / Math.max(0.2, radius) + 0.35) / 0.85, 0, 1);
    tmp.copy(wetC).lerp(dryC, wetT);
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: getRockTexture(tone),
    bumpMap: getTerrainBumpMap(),
    bumpScale: 0.18,
    roughness: 0.84,
    metalness: 0.04,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function createVolumetricFoliageLobe(radius, kind, seed) {
  const geo = new THREE.IcosahedronGeometry(radius, 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  const topC = new THREE.Color(kind === 'pine' ? '#4a8f49' : '#6cb344');
  const midC = new THREE.Color(kind === 'pine' ? '#2c612f' : '#3d7d2c');
  const botC = new THREE.Color(kind === 'pine' ? '#173b1d' : '#1f4a1d');
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const n = fbm2D(vx * 1.1 + seed * 5.2, vz * 1.1 + vy * 0.7 + seed * 2.7, 3);
    const bump = 0.72 + n * 0.56;
    const ny = vy * bump * (kind === 'pine' ? 0.78 : 0.74);
    pos.setXYZ(i, vx * bump, ny, vz * bump);

    const hNorm = THREE.MathUtils.clamp((vy / radius + 1) * 0.5, 0, 1);
    if (hNorm > 0.55) {
      c.copy(midC).lerp(topC, (hNorm - 0.55) / 0.45);
    } else {
      c.copy(botC).lerp(midC, hNorm / 0.55);
    }
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: getFoliageVolumeTexture(kind),
    bumpMap: getTerrainBumpMap(),
    bumpScale: 0.16,
    roughness: 0.88,
    metalness: 0.01,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function createSpruceSkirt(radius, height, seed) {
  const geo = new THREE.ConeGeometry(radius, height, 11, 2, false);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const tipC = new THREE.Color('#3f7d41');
  const innerC = new THREE.Color('#1a4522');
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const r = Math.hypot(vx, vz);
    const ang = Math.atan2(vz, vx);
    const tooth = 0.78 + 0.34 * Math.sin(ang * 5 + seed * 3.1) + 0.18 * Math.cos(ang * 8 - seed);
    const droop = r > 0.05 ? -(r / radius) * height * 0.24 : 0;
    pos.setXYZ(i, vx * tooth, vy + droop, vz * tooth);

    const out = THREE.MathUtils.clamp(r / Math.max(0.1, radius), 0, 1);
    c.copy(innerC).lerp(tipC, out * 0.75 + (vy > 0 ? 0.25 : 0));
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: getFoliageVolumeTexture('pine'),
    roughness: 0.9,
    metalness: 0.01,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function sampleRiverTerrainY(vx, wz, isSoca) {
  if (wz <= 36.5) return wz > 32.5 ? -0.98 + ((wz - 32.5) / 7.5) * 2.6 : -2.0;
  const distFromShore = Math.max(0, wz - 37.5);
  const slopeT = Math.min(1, distFromShore / 26);
  const ridge = ridged2D(vx * 0.018 + 3.7, wz * 0.018 + 1.2, 4);
  const roll = fbm2D(vx * 0.025 + 8.1, wz * 0.022, 4);
  if (isSoca) {
    const mtnFactor = Math.max(0, (wz - 62) / 140);
    return 1.4 + slopeT * 6.5 + Math.pow(mtnFactor, 1.35) * (24 + ridge * 78);
  }
  const hillFactor = Math.max(0, (wz - 56) / 130);
  return 0.9 + slopeT * 3.6 + hillFactor * (4 + roll * 14);
}

function createVolumetricTree(kind = 'broadleaf', height = 10, seed = 1, barkPbr = null) {
  const group = new THREE.Group();
  const barkMat = new THREE.MeshStandardMaterial({
    map: getBarkTexture(),
    roughness: 0.92,
  });
  if (barkPbr) {
    applyPbrToMaterial(barkMat, barkPbr, { normalScale: 1.0, roughness: 0.92 });
  }
  const leafCardMat = new THREE.MeshStandardMaterial({
    map: getAlphaLeafClusterTexture(kind),
    alphaTest: 0.3,
    roughness: 0.86,
    side: THREE.DoubleSide,
  });

  const trunkH = kind === 'pine' ? height * 0.72 : height * 0.48;
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(height * 0.016, height * 0.052, trunkH, 9),
    barkMat
  );
  trunk.position.y = trunkH * 0.5;
  trunk.rotation.z = Math.sin(seed * 2.1) * 0.05;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  group.add(trunk);

  const canopy = new THREE.Group();
  if (kind === 'pine') {
    // Airy Alpine Spruce: layered radiating spruce-needle bough spray planes (no faceted plastic cones!)
    const coreMat = new THREE.MeshStandardMaterial({
      color: '#1b3b1e',
      roughness: 0.95,
      side: THREE.DoubleSide,
    });
    const core = new THREE.Mesh(new THREE.ConeGeometry(height * 0.08, height * 0.74, 8), coreMat);
    core.position.y = height * 0.54;
    core.castShadow = true;
    canopy.add(core);

    const tiers = 9;
    for (let t = 0; t < tiers; t++) {
      const frac = t / (tiers - 1);
      const y = height * (0.20 + frac * 0.72);
      const tierR = height * (0.24 - frac * 0.16);
      const sprayCount = t === tiers - 1 ? 3 : 5;
      const sprayW = Math.max(1.25, tierR * 1.9);
      for (let s = 0; s < sprayCount; s++) {
        const ang = (s / sprayCount) * Math.PI * 2 + t * 0.92 + seed;
        const card = new THREE.Mesh(new THREE.PlaneGeometry(sprayW, sprayW * 0.92), leafCardMat);
        card.position.set(Math.cos(ang) * tierR * 0.52, y, Math.sin(ang) * tierR * 0.52);
        card.rotation.y = -ang + Math.PI * 0.5;
        card.rotation.x = 0.54 - frac * 0.12;
        card.castShadow = true;
        card.receiveShadow = true;
        canopy.add(card);
      }
    }
  } else {
    // Natural European Alder / Willow broadleaf: wooden limb forks + feathery layered foliage sprays
    const forkCount = 4;
    for (let b = 0; b < forkCount; b++) {
      const bLen = height * 0.36;
      const branch = new THREE.Mesh(
        new THREE.CylinderGeometry(height * 0.011, height * 0.026, bLen, 7),
        barkMat
      );
      const ang = (b / forkCount) * Math.PI * 2 + seed * 0.7;
      branch.position.set(Math.cos(ang) * bLen * 0.3, trunkH * 0.84, Math.sin(ang) * bLen * 0.3);
      branch.rotation.z = -Math.cos(ang) * 0.58;
      branch.rotation.x = Math.sin(ang) * 0.58;
      branch.castShadow = true;
      group.add(branch);
    }

    const sprayCount = 18;
    const cardSize = height * 0.38;
    for (let s = 0; s < sprayCount; s++) {
      const ring = s < 4 ? 0.08 : s < 11 ? 0.17 : 0.24;
      const ang = s * 2.39996 + seed * 1.3;
      const rad = height * ring;
      const cy = height * (0.46 + (s / sprayCount) * 0.42);
      const card = new THREE.Mesh(new THREE.PlaneGeometry(cardSize, cardSize * 0.92), leafCardMat);
      card.position.set(Math.cos(ang) * rad, cy, Math.sin(ang) * rad);
      card.rotation.y = ang + (s % 4) * 0.52;
      card.rotation.x = (s % 2 === 0 ? 1 : -1) * 0.36;
      card.rotation.z = ((s % 3) - 1) * 0.28;
      card.castShadow = true;
      card.receiveShadow = true;
      canopy.add(card);
    }
  }
  group.add(canopy);
  group.userData = { canopy, seed };
  return group;
}

function createRiverBush(height = 3.0, seed = 1) {
  const group = new THREE.Group();
  const leafCardMat = new THREE.MeshStandardMaterial({
    map: getAlphaLeafClusterTexture('broadleaf'),
    alphaTest: 0.3,
    roughness: 0.88,
    side: THREE.DoubleSide,
  });
  const count = 9;
  const size = height * 0.65;
  for (let i = 0; i < count; i++) {
    const ang = i * 2.39996 + seed * 1.3;
    const rad = i < 2 ? 0.1 * height : height * 0.25;
    const card = new THREE.Mesh(new THREE.PlaneGeometry(size, size * 0.82), leafCardMat);
    card.position.set(Math.cos(ang) * rad, height * (0.28 + (i % 3) * 0.12), Math.sin(ang) * rad * 0.85);
    card.rotation.y = ang + (i % 3) * 0.65;
    card.rotation.x = ((i % 2) * 2 - 1) * 0.32;
    card.castShadow = true;
    card.receiveShadow = true;
    group.add(card);
  }
  return group;
}

function createRealisticPalm(height = 9, lean = 0.22, seed = 1) {
  const group = new THREE.Group();
  const barkMat = new THREE.MeshStandardMaterial({
    map: getBarkTexture(),
    color: '#a38262',
    roughness: 0.88,
  });

  const segs = 7;
  const segH = height / segs;
  let curX = 0;
  let curY = 0;
  for (let i = 0; i < segs; i++) {
    const t = i / segs;
    const seg = new THREE.Mesh(
      new THREE.CylinderGeometry(lerp(0.24, 0.12, (i + 1) / segs), lerp(0.26, 0.14, i / segs), segH * 1.08, 9),
      barkMat
    );
    const angle = lean * t;
    seg.position.set(curX + Math.sin(angle) * segH * 0.5, curY + Math.cos(angle) * segH * 0.5, 0);
    seg.rotation.z = -angle;
    seg.castShadow = true;
    group.add(seg);
    curX += Math.sin(angle) * segH;
    curY += Math.cos(angle) * segH;
  }

  const frondTex = getPalmFrondTexture();
  const frondMat = new THREE.MeshStandardMaterial({
    map: frondTex,
    alphaTest: 0.3,
    roughness: 0.7,
    side: THREE.DoubleSide,
  });
  for (let f = 0; f < 9; f++) {
    const yaw = (f / 9) * Math.PI * 2 + seed;
    const frondLen = 3.8 + (f % 2) * 0.6;
    const frondGeo = new THREE.PlaneGeometry(frondLen, 1.9, 6, 1);
    const pos = frondGeo.attributes.position;
    for (let k = 0; k < pos.count; k++) {
      const px = pos.getX(k) + frondLen * 0.5;
      const droop = -Math.pow(px / frondLen, 1.8) * 1.15 + Math.sin((px / frondLen) * Math.PI) * 0.35;
      pos.setX(k, px);
      pos.setY(k, droop);
    }
    frondGeo.computeVertexNormals();
    const frond = new THREE.Mesh(frondGeo, frondMat);
    frond.position.set(curX, curY, 0);
    frond.rotation.y = yaw;
    frond.rotation.x = 0.24;
    frond.castShadow = true;
    group.add(frond);
  }
  return group;
}

function createReedClump(seed = 1) {
  const group = new THREE.Group();
  const bladeMat = new THREE.MeshStandardMaterial({ color: '#65a30d', roughness: 0.8, side: THREE.DoubleSide });
  const tipMat = new THREE.MeshStandardMaterial({ color: '#5c2d16', roughness: 0.88 });
  for (let i = 0; i < 8; i++) {
    const h = 1.25 + (i % 3) * 0.45;
    const blade = new THREE.Mesh(new THREE.PlaneGeometry(0.10, h), bladeMat);
    blade.position.set((i - 3.5) * 0.13, h * 0.45, Math.sin(i + seed) * 0.2);
    blade.rotation.z = (i - 3.5) * 0.08;
    blade.rotation.y = i * 0.7 + seed;
    group.add(blade);
    if (i % 3 === 0) {
      const cattail = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.26, 6), tipMat);
      cattail.position.set(blade.position.x, h * 0.82, blade.position.z);
      group.add(cattail);
    }
  }
  return group;
}

export class OceanRenderer3D {
  constructor(canvas, radarCanvas) {
    this.canvas = canvas;
    this.radarCanvas = radarCanvas;
    this.radarCtx = radarCanvas ? radarCanvas.getContext('2d') : null;
    this.width = 1280;
    this.height = 720;
    this.webglSupported = true;

    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: false,
        powerPreference: 'high-performance',
      });
    } catch (err) {
      this.webglSupported = false;
      console.error('WebGL unavailable:', err);
      return;
    }

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.84;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2('#8ec5fc', 0.0011);
    this.scene.environmentIntensity = 0.65;

    this.camera = new THREE.PerspectiveCamera(54, 16 / 9, 0.2, 1800);
    this.camera.position.set(-1.35, 2.85, -3.4);
    this.camLookAt = new THREE.Vector3(0.4, 0.7, 22);

    this.raycaster = new THREE.Raycaster();
    this.waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.ndcPointer = new THREE.Vector2();

    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.envRT = null;

    this.setupLighting();
    this.setupSkyAndWater();
    this.setupBoatAndAngler();
    this.setupFishingRig();
    this.setupAimAndEffects();
    this.setupPostProcessing();

    this.envGroup = new THREE.Group();
    this.scene.add(this.envGroup);
    this.structureGroup = new THREE.Group();
    this.scene.add(this.structureGroup);
    this.fishGroup = new THREE.Group();
    this.scene.add(this.fishGroup);
    this.birdGroup = new THREE.Group();
    this.scene.add(this.birdGroup);

    this.fishMeshes = new Map();
    this.builtLocationId = null;
    this.particleMeshes = [];
    this.ringMeshes = [];
    this.chumMeshes = [];
    this.birdEntries = [];
    this.animatedTrees = [];
    this.foamEntries = [];
    this.sunbeams = [];
    this.currentLureVisualId = null;

    this.lastEngine = null;
    this.loadedAssets = {
      hdris: {},
      pbr: {},
      models: {},
      waterNormals: null,
    };
    this.preloadRealisticAssets();
  }

  setupLighting() {
    this.hemiLight = new THREE.HemisphereLight('#d6ecff', '#3a5c24', 0.92);
    this.scene.add(this.hemiLight);

    // Primary sunlight casting soft shadows
    this.sunLight = new THREE.DirectionalLight('#fff5db', 2.4);
    this.sunLight.position.set(45, 70, 85);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 260;
    const d = 65;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.04;
    this.sunLight.shadow.radius = 2.5;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Soft sky bounce fill light so shadows retain cool outdoor detail
    this.fillLight = new THREE.DirectionalLight('#93c5fd', 0.48);
    this.fillLight.position.set(-40, 25, -35);
    this.scene.add(this.fillLight);
  }

  setupSkyAndWater() {
    this.sky = new Sky();
    this.sky.scale.setScalar(2500);
    const skyU = this.sky.material.uniforms;
    skyU.rayleigh.value = 1.4;
    skyU.mieCoefficient.value = 0.0032;
    skyU.mieDirectionalG.value = 0.78;
    skyU.cloudScale.value = 0.00024;
    skyU.cloudSpeed.value = 0.000028;
    skyU.cloudCoverage.value = 0.38;
    skyU.cloudDensity.value = 0.46;
    skyU.cloudElevation.value = 0.54;
    this.scene.add(this.sky);

    this.sunVec = new THREE.Vector3();

    const waterGeo = new THREE.PlaneGeometry(640, 420);
    this.water = new Water(waterGeo, {
      textureWidth: 1024,
      textureHeight: 1024,
      waterNormals: getSeamlessWaterNormals(512),
      sunDirection: new THREE.Vector3(0.3, 0.5, 0.8).normalize(),
      sunColor: 0xffeec9,
      waterColor: 0x035978,
      distortionScale: 1.05,
      alpha: 0.9,
      fog: true,
    });
    this.water.rotation.x = -Math.PI / 2;
    this.water.position.set(0, 0, 125);
    this.scene.add(this.water);

    this.causticsTex = getCausticsSandTexture('ocean', false);
    const bedGeo = new THREE.PlaneGeometry(460, 260);
    bedGeo.rotateX(-Math.PI / 2);
    this.bedMat = new THREE.MeshStandardMaterial({
      map: this.causticsTex,
      roughness: 0.9,
      metalness: 0.02,
    });
    this.bedMesh = new THREE.Mesh(bedGeo, this.bedMat);
    this.bedMesh.position.set(0, -14, 70);
    this.bedMesh.receiveShadow = true;
    this.scene.add(this.bedMesh);
  }

  setupPostProcessing() {
    this.composer = null;
    try {
      const composer = new EffectComposer(this.renderer, {
        frameBufferType: THREE.HalfFloatType,
      });
      composer.addPass(new RenderPass(this.scene, this.camera));

      this.n8aoPass = new N8AOPostPass(this.scene, this.camera, this.width, this.height);
      this.n8aoPass.setQualityMode('Medium');
      this.n8aoPass.autoDetectTransparency = false;
      this.n8aoPass.configuration.transparencyAware = false;
      this.n8aoPass.configuration.halfRes = true;
      this.n8aoPass.configuration.aoRadius = 1.65;
      this.n8aoPass.configuration.distanceFalloff = 0.8;
      this.n8aoPass.configuration.intensity = 2.0;
      composer.addPass(this.n8aoPass);

      this.smaaEffect = new SMAAEffect({ preset: SMAAPreset.HIGH });
      this.bloomEffect = new BloomEffect({
        mipmapBlur: true,
        luminanceThreshold: 1.25,
        luminanceSmoothing: 0.16,
        intensity: 0.22,
        radius: 0.65,
      });
      this.toneMappingEffect = new ToneMappingEffect({
        mode: ToneMappingMode.ACES_FILMIC,
      });
      this.vignetteEffect = new VignetteEffect({
        eskil: false,
        offset: 0.28,
        darkness: 0.34,
      });

      this.effectPass = new EffectPass(
        this.camera,
        this.smaaEffect,
        this.bloomEffect,
        this.toneMappingEffect,
        this.vignetteEffect
      );
      composer.addPass(this.effectPass);

      this.composer = composer;
      this.renderer.toneMapping = THREE.NoToneMapping;
      this.renderer.toneMappingExposure = 0.84;
    } catch {
      this.composer = null;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    }
  }

  getHdriKey(locationId) {
    const id = String(locationId || '');
    if (id.startsWith('soca')) return 'soca';
    if (id.startsWith('mierzawa')) return 'mierzawa';
    return 'ocean';
  }

  applySceneHdri(locationId) {
    const key = this.getHdriKey(locationId);
    const hdri = this.loadedAssets?.hdris?.[key];
    if (hdri) {
      this.scene.background = hdri.backgroundTex;
      this.scene.environment = hdri.envTex;
      this.scene.backgroundIntensity = key === 'ocean' ? 0.78 : key === 'soca' ? 0.84 : 0.86;
      this.scene.environmentIntensity = key === 'ocean' ? 0.72 : 0.66;
      if (this.sky) this.sky.visible = false;
      return true;
    }
    loadHdriEnvironment(key, this.pmremGenerator).then((loaded) => {
      if (!loaded) return;
      this.loadedAssets.hdris[key] = loaded;
      if (this.builtLocationId && this.getHdriKey(this.builtLocationId) === key) {
        this.applySceneHdri(this.builtLocationId);
      }
      this.markAssetsReady();
    });
    this.scene.background = null;
    if (this.sky) this.sky.visible = true;
    return false;
  }

  markAssetsReady() {
    if (typeof document === 'undefined' || !document.documentElement) return;
    const activeKey = this.builtLocationId ? this.getHdriKey(this.builtLocationId) : 'ocean';
    const hasHdri = Boolean(this.loadedAssets?.hdris?.[activeKey]);
    const hasPbr = Object.keys(this.loadedAssets?.pbr || {}).length >= 6;
    const hasModels = Object.keys(this.loadedAssets?.models || {}).length >= 8;
    const hasRig = Boolean(this.angler?.rigged);
    if (hasHdri && hasPbr && hasModels && hasRig) {
      document.documentElement.dataset.assetsReady = '1';
    }
  }

  preloadRealisticAssets() {
    loadWaterNormalsAsync().then((tex) => {
      if (!tex || !this.water?.material?.uniforms?.normalSampler) return;
      this.loadedAssets.waterNormals = tex;
      this.water.material.uniforms.normalSampler.value = tex;
    });

    const urlScene = typeof window !== 'undefined' ? new URLSearchParams(window.location?.search || '').get('scene') : '';
    const firstKey = this.getHdriKey(urlScene || 'ocean');
    const otherKeys = ['ocean', 'mierzawa', 'soca'].filter((k) => k !== firstKey);

    loadHdriEnvironment(firstKey, this.pmremGenerator).then((hdri) => {
      if (hdri) {
        this.loadedAssets.hdris[firstKey] = hdri;
        if (this.builtLocationId && this.getHdriKey(this.builtLocationId) === firstKey) {
          this.applySceneHdri(this.builtLocationId);
        }
      }
      this.markAssetsReady();
      for (const k of otherKeys) {
        loadHdriEnvironment(k, this.pmremGenerator).then((other) => {
          if (!other) return;
          this.loadedAssets.hdris[k] = other;
          if (this.builtLocationId && this.getHdriKey(this.builtLocationId) === k) {
            this.applySceneHdri(this.builtLocationId);
          }
          this.markAssetsReady();
        });
      }
    });

    const pbrSpecs = [
      ['river_small_rocks', 20, 6],
      ['dry_riverbed_rock', 18, 8],
      ['grass_path_2', 24, 14],
      ['forrest_ground_01', 20, 12],
      ['cliff_side', 14, 7],
      ['weathered_planks', 3, 6],
      ['chinese_cedar_bark', 2, 4],
      ['coast_sand_01', 14, 10],
    ];
    Promise.all(
      pbrSpecs.map(([name, rx, ry]) =>
        loadPbrTextureSet(name, rx, ry).then((set) => {
          if (set) this.loadedAssets.pbr[name] = set;
        })
      )
    ).then(() => {
      if (this.loadedAssets.pbr.weathered_planks && this.boatDeckMat) {
        applyPbrToMaterial(this.boatDeckMat, this.loadedAssets.pbr.weathered_planks, {
          normalScale: 0.9,
          roughness: 0.86,
          color: '#d8c8b2',
        });
      }
      if (this.lastEngine && this.builtLocationId === this.lastEngine.location.id) {
        this.buildLocationEnvironment(this.lastEngine, false);
      }
      this.markAssetsReady();
    });

    const modelNames = [
      'rock_moss_set_01',
      'rock_moss_set_02',
      'boulder_01',
      'rock_face_01',
      'dead_tree_trunk',
      'tree_stump_01',
      'fern_02',
      'shrub_02',
      'shrub_03',
      'ocean_buoy',
    ];
    Promise.all(
      modelNames.map((name) =>
        loadPropModel(name).then((variants) => {
          if (variants) this.loadedAssets.models[name] = variants;
        })
      )
    ).then(() => {
      if (this.lastEngine && this.builtLocationId === this.lastEngine.location.id) {
        this.buildLocationEnvironment(this.lastEngine, false);
      }
      this.markAssetsReady();
    });

    if (this.angler?.rigPromise) {
      this.angler.rigPromise.then(() => this.markAssetsReady());
    }
  }

  setupBoatAndAngler() {
    this.vesselGroup = new THREE.Group();
    this.scene.add(this.vesselGroup);

    this.boatGroup = new THREE.Group();
    this.vesselGroup.add(this.boatGroup);

    const hullMat = new THREE.MeshStandardMaterial({ color: '#d8e2ec', roughness: 0.24, metalness: 0.1 });
    const innerMat = new THREE.MeshStandardMaterial({ color: '#cfd9e3', roughness: 0.38 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: '#0369a1', roughness: 0.3, metalness: 0.24 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: '#163554', roughness: 0.78, metalness: 0.05 });
    const teakMat = new THREE.MeshStandardMaterial({ map: getTeakDeckTexture(), roughness: 0.72 });
    const steelMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.16, metalness: 0.92 });
    const glassMat = new THREE.MeshPhysicalMaterial({ color: '#0f172a', roughness: 0.08, metalness: 0.22, transparent: true, opacity: 0.72 });
    const cushionMat = new THREE.MeshStandardMaterial({ color: '#d5dde6', roughness: 0.65 });
    const darkMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.42, metalness: 0.45 });

    // Curved Swept Sportfishing V-Hull (continuous flared bow & chine lines)
    const hullShape = new THREE.Shape();
    hullShape.moveTo(-1.66, -3.1);
    hullShape.bezierCurveTo(-1.82, -0.4, -1.82, 2.3, -1.42, 3.85);
    hullShape.quadraticCurveTo(-0.85, 5.15, 0, 5.85);
    hullShape.quadraticCurveTo(0.85, 5.15, 1.42, 3.85);
    hullShape.bezierCurveTo(1.82, 2.3, 1.82, -0.4, 1.66, -3.1);
    hullShape.closePath();

    const mainHullGeo = new THREE.ExtrudeGeometry(hullShape, {
      depth: 0.72,
      bevelEnabled: true,
      bevelThickness: 0.24,
      bevelSize: 0.14,
      bevelSegments: 5,
      curveSegments: 16,
    });
    mainHullGeo.rotateX(Math.PI / 2);
    mainHullGeo.computeVertexNormals();
    const hull = new THREE.Mesh(mainHullGeo, hullMat);
    hull.position.set(0, 0.56, 0);
    hull.castShadow = true;
    hull.receiveShadow = true;
    this.boatGroup.add(hull);

    // Lower V-keel flare under waterline
    const keelGeo = new THREE.ExtrudeGeometry(hullShape, {
      depth: 0.35,
      bevelEnabled: true,
      bevelThickness: 0.18,
      bevelSize: -0.25,
      bevelSegments: 3,
      curveSegments: 12,
    });
    keelGeo.rotateX(Math.PI / 2);
    const keel = new THREE.Mesh(keelGeo, stripeMat);
    keel.position.set(0, 0.22, 0);
    keel.scale.set(0.92, 1.0, 0.96);
    this.boatGroup.add(keel);
    this.boatStripeMat = stripeMat;

    // Contoured Teak Cockpit Deck matching hull outline
    const deckShape = new THREE.Shape();
    deckShape.moveTo(-1.42, -2.85);
    deckShape.bezierCurveTo(-1.55, -0.3, -1.54, 2.1, -1.16, 3.55);
    deckShape.quadraticCurveTo(-0.68, 4.75, 0, 5.35);
    deckShape.quadraticCurveTo(0.68, 4.75, 1.16, 3.55);
    deckShape.bezierCurveTo(1.54, 2.1, 1.55, -0.3, 1.42, -2.85);
    deckShape.closePath();

    const deckGeoFlat = new THREE.ExtrudeGeometry(deckShape, { depth: 0.04, bevelEnabled: false, curveSegments: 14 });
    deckGeoFlat.rotateX(Math.PI / 2);
    const deck = new THREE.Mesh(deckGeoFlat, teakMat);
    deck.position.set(0, 0.82, 0);
    deck.receiveShadow = true;
    this.boatDeckMat = teakMat;
    this.boatGroup.add(deck);

    // Raised Curved Gunwale Coaming Rim (hollow center!)
    const gunwaleOuter = new THREE.Shape();
    gunwaleOuter.moveTo(-1.74, -3.12);
    gunwaleOuter.bezierCurveTo(-1.90, -0.4, -1.88, 2.3, -1.48, 3.9);
    gunwaleOuter.quadraticCurveTo(-0.9, 5.2, 0, 5.95);
    gunwaleOuter.quadraticCurveTo(0.9, 5.2, 1.48, 3.9);
    gunwaleOuter.bezierCurveTo(1.88, 2.3, 1.90, -0.4, 1.74, -3.12);
    gunwaleOuter.closePath();

    const coamingHole = new THREE.Path();
    coamingHole.moveTo(-1.42, -2.8);
    coamingHole.bezierCurveTo(-1.54, -0.3, -1.52, 2.1, -1.16, 3.5);
    coamingHole.quadraticCurveTo(-0.68, 4.65, 0, 5.15);
    coamingHole.quadraticCurveTo(0.68, 4.65, 1.16, 3.5);
    coamingHole.bezierCurveTo(1.52, 2.1, 1.54, -0.3, 1.42, -2.8);
    coamingHole.closePath();
    gunwaleOuter.holes.push(coamingHole);

    const gunwaleGeo = new THREE.ExtrudeGeometry(gunwaleOuter, {
      depth: 0.34,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.04,
      bevelSegments: 3,
      curveSegments: 16,
    });
    gunwaleGeo.rotateX(Math.PI / 2);
    const gunwale = new THREE.Mesh(gunwaleGeo, innerMat);
    gunwale.position.set(0, 1.04, 0);
    gunwale.castShadow = true;
    gunwale.receiveShadow = true;
    this.boatGroup.add(gunwale);

    // Swept Tubular Stainless Bow Rail (continuous curve!)
    const railCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.62, 1.24, 0.2),
      new THREE.Vector3(-1.58, 1.28, 2.4),
      new THREE.Vector3(-1.20, 1.32, 4.1),
      new THREE.Vector3(0, 1.38, 5.75),
      new THREE.Vector3(1.20, 1.32, 4.1),
      new THREE.Vector3(1.58, 1.28, 2.4),
      new THREE.Vector3(1.62, 1.24, 0.2),
    ]);
    const bowRail = new THREE.Mesh(new THREE.TubeGeometry(railCurve, 36, 0.026, 8, false), steelMat);
    this.boatGroup.add(bowRail);
    for (const [sx, pz] of [[-1.62, 0.4], [1.62, 0.4], [-1.52, 2.4], [1.52, 2.4], [-1.15, 4.1], [1.15, 4.1], [0, 5.7]]) {
      const stanchion = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.36, 8), steelMat);
      stanchion.position.set(sx, 1.12, pz);
      this.boatGroup.add(stanchion);
    }

    // Gunwale Trolling Rod Holders with Spare Offshore Rods
    for (const sx of [-1.58, 1.58]) {
      const holder = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.22, 8), steelMat);
      holder.position.set(sx, 0.98, -1.6);
      holder.rotation.x = -0.35;
      holder.rotation.z = sx > 0 ? -0.22 : 0.22;
      const spareRod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.018, 2.1, 6), darkMat);
      spareRod.position.set(0, 1.0, 0);
      holder.add(spareRod);
      this.boatGroup.add(holder);
    }

    // Beveled Center Console + Steering Wheel + Contoured T-Top (Port Offset)
    const consoleShape = new THREE.Shape();
    consoleShape.moveTo(-0.46, -0.52);
    consoleShape.lineTo(0.46, -0.52);
    consoleShape.quadraticCurveTo(0.54, 0, 0.42, 0.54);
    consoleShape.lineTo(-0.42, 0.54);
    consoleShape.quadraticCurveTo(-0.54, 0, -0.46, -0.52);
    const consoleGeo = new THREE.ExtrudeGeometry(consoleShape, {
      depth: 1.02,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 3,
    });
    consoleGeo.rotateX(Math.PI / 2);
    const consoleBox = new THREE.Mesh(consoleGeo, hullMat);
    consoleBox.position.set(-0.85, 1.62, 1.55);
    consoleBox.castShadow = true;
    this.boatGroup.add(consoleBox);

    const windshield = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.56, 0.48, 14, 1, true, -0.95, 1.9), glassMat);
    windshield.position.set(-0.85, 1.84, 1.58);
    windshield.rotation.x = -0.22;
    this.boatGroup.add(windshield);

    const chartplotter = new THREE.Mesh(
      new THREE.PlaneGeometry(0.42, 0.25),
      new THREE.MeshStandardMaterial({ color: '#0284c7', emissive: '#0369a1', emissiveIntensity: 0.45, roughness: 0.3 })
    );
    chartplotter.position.set(-0.85, 1.44, 0.94);
    chartplotter.rotation.y = Math.PI;
    this.boatGroup.add(chartplotter);

    // Stainless Helm Steering Wheel
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.018, 8, 20), steelMat);
    wheel.position.set(-0.85, 1.32, 0.88);
    wheel.rotation.x = 0.42;
    this.boatGroup.add(wheel);

    // Rounded Padded Leaning Post
    const seatGeo = new THREE.CapsuleGeometry(0.22, 0.68, 8, 12);
    seatGeo.rotateZ(Math.PI / 2);
    const helmSeat = new THREE.Mesh(seatGeo, cushionMat);
    helmSeat.position.set(-0.85, 1.16, 0.38);
    helmSeat.castShadow = true;
    const seatFrame = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.58, 8), steelMat);
    seatFrame.position.set(-1.18, 0.86, 0.38);
    const seatFrame2 = seatFrame.clone();
    seatFrame2.position.x = -0.52;
    this.boatGroup.add(helmSeat, seatFrame, seatFrame2);

    // Contoured Dark-Navy T-Top Canvas & Support Arch
    const ttopGeo = new THREE.CylinderGeometry(1.12, 1.18, 0.08, 16);
    ttopGeo.scale(0.84, 1.0, 1.08);
    const ttop = new THREE.Mesh(ttopGeo, canopyMat);
    ttop.position.set(-0.85, 2.75, 1.32);
    ttop.castShadow = true;
    this.boatGroup.add(ttop);
    for (const px of [-1.32, -0.38]) {
      for (const pz of [0.7, 1.95]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 2.18, 8), steelMat);
        post.position.set(px, 1.66, pz);
        this.boatGroup.add(post);
      }
    }

    // Twin Sculpted Offshore Outboard Engines (tapered cowling + lower unit)
    for (const sx of [-0.62, 0.62]) {
      const cowl = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.44, 8, 14), darkMat);
      cowl.scale.set(0.92, 1.0, 1.25);
      cowl.position.set(sx, 0.96, -3.32);
      cowl.castShadow = true;
      const accent = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.035, 6, 16), stripeMat);
      accent.rotation.x = Math.PI / 2;
      accent.scale.set(0.94, 1.24, 1.0);
      accent.position.set(sx, 1.04, -3.32);
      const legUnit = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.05, 0.72, 10), darkMat);
      legUnit.position.set(sx, 0.38, -3.32);
      this.boatGroup.add(cowl, accent, legUnit);
    }

    // Hidden legacy shore prop retained harmlessly for shoreMat cache compatibility
    this.shoreGroup = new THREE.Group();
    this.shoreGroup.visible = false;
    this.shoreMat = new THREE.MeshStandardMaterial({ map: getRockTexture('gray'), roughness: 0.9 });

    // Sculpted 3D Human Angler (unobstructed on starboard casting deck!)
    this.angler = createAngler3D();
    this.angler.root.position.set(0.55, 0.57, 0.65);
    this.vesselGroup.add(this.angler.root);
  }

  setupFishingRig() {
    this.rodRoot = new THREE.Group();
    this.angler.rodSocket.add(this.rodRoot);

    const cork = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.028, 0.48, 10),
      new THREE.MeshStandardMaterial({ color: '#b45309', roughness: 0.76 })
    );
    cork.rotation.x = Math.PI / 2;
    cork.position.z = 0.08;
    this.rodRoot.add(cork);

    const reelBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.068, 0.068, 0.11, 14),
      new THREE.MeshStandardMaterial({ color: '#eab308', roughness: 0.2, metalness: 0.85 })
    );
    reelBody.rotation.z = Math.PI / 2;
    reelBody.position.set(0, -0.09, 0.16);
    this.rodRoot.add(reelBody);

    this.rodSegments = [];
    this.rodMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.24, metalness: 0.68 });
    const guideMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.15, metalness: 0.92 });
    const segCount = 8;
    for (let i = 0; i < segCount; i++) {
      const rBot = lerp(0.022, 0.007, i / segCount);
      const rTop = lerp(0.022, 0.007, (i + 1) / segCount);
      const geo = new THREE.CylinderGeometry(rTop, rBot, 1, 8);
      geo.translate(0, 0.5, 0);
      const seg = new THREE.Mesh(geo, this.rodMat);
      seg.castShadow = true;
      if (i >= 2) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.016 - i * 0.001, 0.0025, 6, 12), guideMat);
        ring.position.set(0, 0.92, 0.015);
        seg.add(ring);
      }
      this.rodRoot.add(seg);
      this.rodSegments.push(seg);
    }

    this.rodTipWorld = new THREE.Vector3();

    const linePts = new Array(20).fill(0).map(() => new THREE.Vector3());
    this.lineGeo = new THREE.BufferGeometry().setFromPoints(linePts);
    this.lineMat = new THREE.LineBasicMaterial({ color: '#f1f5f9', transparent: true, opacity: 0.9 });
    this.fishingLine = new THREE.Line(this.lineGeo, this.lineMat);
    this.fishingLine.frustumCulled = false;
    this.scene.add(this.fishingLine);

    this.lureGroup = new THREE.Group();
    this.scene.add(this.lureGroup);
    this.rebuildLureMesh('feather');
  }

  rebuildLureMesh(lureId) {
    if (this.currentLureVisualId === lureId) return;
    this.currentLureVisualId = lureId;
    while (this.lureGroup.children.length) {
      this.lureGroup.remove(this.lureGroup.children[0]);
    }
    const def = getGearById(LURES, lureId);
    const mainMat = new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.2, metalness: 0.45 });
    const accentMat = new THREE.MeshStandardMaterial({ color: def.accent, roughness: 0.16, metalness: 0.7 });

    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.32, 6, 10), mainMat);
    body.rotation.x = Math.PI / 2;
    this.lureGroup.add(body);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 10), accentMat);
    head.position.set(0, 0, 0.18);
    this.lureGroup.add(head);

    if (lureId === 'spinner' || lureId === 'jig') {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.28, 0.14), accentMat);
      blade.position.set(0, 0.12, 0);
      this.lureGroup.add(blade);
      this.lureSpinnerBlade = blade;
    } else {
      this.lureSpinnerBlade = null;
    }
  }

  setupAimAndEffects() {
    const ringGeo = new THREE.RingGeometry(0.5, 0.78, 32);
    ringGeo.rotateX(-Math.PI / 2);
    this.aimRingMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    this.aimRing = new THREE.Mesh(ringGeo, this.aimRingMat);
    this.scene.add(this.aimRing);

    const arcPts = new Array(24).fill(0).map(() => new THREE.Vector3());
    this.arcGeo = new THREE.BufferGeometry().setFromPoints(arcPts);
    this.arcMat = new THREE.LineDashedMaterial({
      color: '#fde047',
      dashSize: 0.9,
      gapSize: 0.5,
      transparent: true,
      opacity: 0.9,
    });
    this.castArcLine = new THREE.Line(this.arcGeo, this.arcMat);
    this.castArcLine.frustumCulled = false;
    this.scene.add(this.castArcLine);

    this.dropGeo = new THREE.SphereGeometry(0.09, 6, 6);
    this.dropMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.92 });
    this.rippleGeo = new THREE.RingGeometry(0.35, 0.52, 24);
    this.rippleGeo.rotateX(-Math.PI / 2);
    this.rippleMat = new THREE.MeshBasicMaterial({
      color: '#f0fdfa',
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
    });
    this.chumGeo = new THREE.BoxGeometry(0.2, 0.08, 0.12);
  }

  resize() {
    if (!this.webglSupported) return;
    const rect = this.canvas.getBoundingClientRect();
    this.width = Math.max(320, rect.width);
    this.height = Math.max(320, rect.height);
    this.camera.aspect = this.width / this.height;
    const portraitBoost = this.camera.aspect < 1
      ? Math.min(1.45, Math.pow(1 / Math.max(0.5, this.camera.aspect), 0.55))
      : 1;
    this.camera.fov = Math.round(54 * portraitBoost);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.width, this.height, false);
    if (this.composer) {
      this.composer.setSize(this.width, this.height, false);
    }
  }

  raycastWater(clientX, clientY) {
    if (!this.webglSupported) return null;
    const rect = this.canvas.getBoundingClientRect();
    this.ndcPointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.ndcPointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.ndcPointer, this.camera);
    const hit = new THREE.Vector3();
    const ok = this.raycaster.ray.intersectPlane(this.waterPlane, hit);
    if (!ok) return null;
    const bx = this.vesselGroup.position.x;
    const bz = this.vesselGroup.position.z;
    const dist = Math.hypot(hit.x - bx, hit.z - bz);
    if (dist < 2.2 || dist > 120) return null;
    if (!this.boatGroup.visible && hit.z < 1.0) return null;
    return { x: hit.x, z: hit.z };
  }

  refreshEnvironmentIBL() {
    if (!this.pmremGenerator || !this.renderer?.render) return;
    try {
      // Safe finite gradient sphere IBL (never passes HDR Sky shader directly -> zero NaN risk!)
      const envScene = new THREE.Scene();
      const domeGeo = new THREE.SphereGeometry(32, 24, 16);
      const pos = domeGeo.attributes.position;
      const cols = new Float32Array(pos.count * 3);
      const zenith = new THREE.Color('#3b82f6');
      const horizon = new THREE.Color('#bae6fd');
      const ground = new THREE.Color('#0c4a6e');
      const c = new THREE.Color();
      for (let i = 0; i < pos.count; i++) {
        const ny = pos.getY(i) / 32;
        if (ny >= 0) c.copy(horizon).lerp(zenith, Math.pow(ny, 0.65));
        else c.copy(horizon).lerp(ground, Math.min(1, -ny * 1.4));
        cols[i * 3] = c.r;
        cols[i * 3 + 1] = c.g;
        cols[i * 3 + 2] = c.b;
      }
      domeGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      const dome = new THREE.Mesh(
        domeGeo,
        new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })
      );
      envScene.add(dome);
      if (this.envRT) this.envRT.dispose();
      this.envRT = this.pmremGenerator.fromScene(envScene, 0.04);
      this.scene.environment = this.envRT.texture;
      domeGeo.dispose();
      dome.material.dispose();
    } catch {
      // Skip IBL in mocked environments
    }
  }

  buildLocationEnvironment(engine, resetCamera = true) {
    const loc = engine.location;
    this.builtLocationId = loc.id;
    this.lastEngine = engine;

    while (this.envGroup.children.length) this.envGroup.remove(this.envGroup.children[0]);
    while (this.structureGroup.children.length) this.structureGroup.remove(this.structureGroup.children[0]);
    while (this.birdGroup.children.length) this.birdGroup.remove(this.birdGroup.children[0]);
    this.birdEntries = [];
    this.animatedTrees = [];
    this.foamEntries = [];
    this.sunbeams = [];

    const isRiver = loc.biome === 'river';
    const isSoca = loc.id.startsWith('soca');
    this.boatGroup.visible = !isRiver;
    this.shoreGroup.visible = false;

    setAnglerBiomeLook(this.angler, loc.biome);
    const anglerY = isRiver ? engine.getRiverBedHeight(engine.boatZ) : 0.80;
    this.angler.root.position.set(isRiver ? 0 : 0.55, anglerY, isRiver ? 0 : 0.65);

    this.hemiLight.groundColor.set(isRiver ? '#3f6226' : '#086788');
    const hasHdri = this.applySceneHdri(loc.id);
    if (!hasHdri) {
      this.scene.environmentIntensity = isRiver ? 0.52 : 0.6;
    }

    // Realistic water reflection & crystal clarity per biome
    const wu = this.water.material.uniforms;
    wu.waterColor.value.set(isSoca ? '#0b8f7e' : isRiver ? '#166e5e' : '#056e8f');
    wu.alpha.value = isSoca ? 0.48 : isRiver ? 0.52 : 0.88;
    wu.distortionScale.value = isRiver ? 0.95 : 1.55;
    wu.size.value = isRiver ? 2.2 : 1.35;

    this.bedMesh.visible = !isRiver;
    this.bedMesh.position.y = -loc.visualBottomM;
    const sandPbr = this.loadedAssets?.pbr?.coast_sand_01;
    if (!isRiver && sandPbr) {
      applyPbrToMaterial(this.bedMat, sandPbr, { normalScale: 0.75, roughness: 0.9, color: '#e6dec8' });
    } else {
      this.bedMat.normalMap = null;
      this.bedMat.roughnessMap = null;
      this.bedMat.aoMap = null;
      this.bedMat.color.set('#ffffff');
      this.bedMat.map = getCausticsSandTexture(loc.biome, isSoca);
      this.bedMat.needsUpdate = true;
    }
    this.causticsTex = this.bedMat.map;

    this.shoreMat.map = getRockTexture(isSoca ? 'limestone' : 'gray');
    this.shoreMat.needsUpdate = true;

    const boatId = engine.state.equipped.boat;
    this.boatStripeMat.color.set(
      boatId === 'gold_sail' ? '#eab308' : boatId === 'monsoon' ? '#f97316' : '#0284c7'
    );

    if (isRiver) {
      this.buildRiverScenery(loc, engine);
    } else {
      this.buildOceanScenery(loc);
    }

    const models = this.loadedAssets?.models || {};
    for (const s of engine.structures) {
      if (s.type === 'fad') {
        const buoyModel = clonePropVariant(models.ocean_buoy, Math.round(s.x));
        if (buoyModel) {
          buoyModel.scale.setScalar(1.18);
          buoyModel.position.set(s.x, -0.35, s.z);
          buoyModel.rotation.y = (s.x * 0.7) % (Math.PI * 2);
          buoyModel.userData = { struct: s };
          this.structureGroup.add(buoyModel);
          continue;
        }
        const g = new THREE.Group();
        const buoy = new THREE.Mesh(
          new THREE.CylinderGeometry(0.85, 1.0, 0.9, 16),
          new THREE.MeshStandardMaterial({ color: '#ea580c', roughness: 0.38 })
        );
        buoy.position.y = 0.2;
        buoy.castShadow = true;
        const band = new THREE.Mesh(
          new THREE.CylinderGeometry(0.88, 0.88, 0.24, 16),
          new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.35 })
        );
        band.position.y = 0.3;
        const mast = new THREE.Mesh(
          new THREE.CylinderGeometry(0.05, 0.05, 2.7, 8),
          new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.75, roughness: 0.22 })
        );
        mast.position.y = 1.65;
        const flag = new THREE.Mesh(
          new THREE.BoxGeometry(0.95, 0.55, 0.04),
          new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.68 })
        );
        flag.position.set(0.48, 2.65, 0);
        g.add(buoy, band, mast, flag);
        g.position.set(s.x, 0, s.z);
        g.userData = { struct: s };
        this.structureGroup.add(g);
      } else if (s.type === 'weedline') {
        const g = new THREE.Group();
        const mat = new THREE.MeshStandardMaterial({ color: '#6b8e23', roughness: 0.88 });
        for (let k = -3; k <= 3; k++) {
          const clump = createDisplacedBoulder(0.75 + (Math.abs(k) % 2) * 0.35, 'gray', k + 9);
          clump.material = mat;
          clump.scale.set(1.5, 0.16, 0.95);
          clump.position.set(k * 1.15, 0.04, (k % 2) * 0.55);
          g.add(clump);
        }
        g.position.set(s.x, 0, s.z);
        g.userData = { struct: s };
        this.structureGroup.add(g);
      } else if (s.type === 'boulder') {
        const rockModel = clonePropVariant(models.rock_moss_set_01 || models.boulder_01, Math.round(Math.abs(s.x * 3)));
        if (rockModel) {
          const sc = models.rock_moss_set_01 ? s.radiusM / 1.15 : s.radiusM / 0.72;
          rockModel.scale.set(sc, sc * 0.9, sc);
          rockModel.position.set(s.x, -0.35, s.z);
          rockModel.rotation.y = (s.x * 1.37) % (Math.PI * 2);
          this.structureGroup.add(rockModel);
        } else {
          const rock = createDisplacedBoulder(s.radiusM, isSoca ? 'limestone' : 'gray', s.x);
          rock.position.set(s.x, -0.3, s.z);
          this.structureGroup.add(rock);
        }

        const foam = new THREE.Mesh(
          new THREE.PlaneGeometry(s.radiusM * 3.8, s.radiusM * 2.6),
          new THREE.MeshBasicMaterial({
            map: getFoamTexture(),
            transparent: true,
            opacity: 0.44,
            depthWrite: false,
          })
        );
        foam.rotation.x = -Math.PI / 2;
        foam.position.set(s.x - 0.65, 0.05, s.z);
        this.structureGroup.add(foam);
      } else if (s.type === 'log') {
        const logModel = clonePropVariant(models.dead_tree_trunk, Math.round(Math.abs(s.x)));
        if (logModel) {
          logModel.scale.set(s.radiusM * 1.15, s.radiusM * 1.4, s.radiusM * 1.4);
          logModel.position.set(s.x, -0.05, s.z);
          logModel.rotation.y = 0.28 + (s.x % 0.45);
          logModel.rotation.z = -0.06;
          this.structureGroup.add(logModel);
        } else {
          const barkMat = new THREE.MeshStandardMaterial({ map: getBarkTexture(), roughness: 0.9 });
          if (this.loadedAssets?.pbr?.chinese_cedar_bark) {
            applyPbrToMaterial(barkMat, this.loadedAssets.pbr.chinese_cedar_bark, { normalScale: 1.0, roughness: 0.9 });
          }
          const log = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.52, s.radiusM * 3.2, 10), barkMat);
          log.rotation.z = Math.PI / 2 - 0.15;
          log.rotation.y = 0.28;
          log.position.set(s.x, 0.12, s.z);
          log.castShadow = true;
          this.structureGroup.add(log);
        }
      }
    }

    for (const b of engine.baitballs) {
      if (isRiver) {
        const swarm = new THREE.Group();
        const flyMat = new THREE.MeshBasicMaterial({ color: '#fef08a' });
        for (let i = 0; i < 8; i++) {
          const fly = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), flyMat);
          fly.position.set((i - 4) * 0.45, 0.4 + (i % 3) * 0.3, ((i * 7) % 5) - 2);
          swarm.add(fly);
        }
        swarm.position.set(b.x, 0, b.z);
        this.birdGroup.add(swarm);
        this.birdEntries.push({ group: swarm, ball: b, isRiver: true });
      } else {
        for (let i = 0; i < 3; i++) {
          const bird = new THREE.Group();
          const wingMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', side: THREE.DoubleSide });
          const leftW = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.26), wingMat);
          leftW.position.x = -0.45;
          const rightW = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.26), wingMat);
          rightW.position.x = 0.45;
          bird.add(leftW, rightW);
          this.birdGroup.add(bird);
          this.birdEntries.push({ group: bird, leftW, rightW, ball: b, idx: i, isRiver: false });
        }
      }
    }

    if (resetCamera) {
      const sinY = Math.sin(engine.boatYaw || 0);
      const cosY = Math.cos(engine.boatYaw || 0);
      const camH = isRiver ? 2.68 : 3.1;
      this.camera.position.set(
        engine.boatX - 1.35 * cosY - 3.55 * sinY,
        camH,
        engine.boatZ + 1.35 * sinY - 3.55 * cosY
      );
      this.camLookAt.set(
        engine.boatX + 0.45 * cosY + 22 * sinY,
        isRiver ? 1.18 : 0.65,
        engine.boatZ - 0.45 * sinY + 22 * cosY
      );
      this.camera.lookAt(this.camLookAt);
      if (!hasHdri) this.refreshEnvironmentIBL();
    }
  }

  buildOceanScenery(loc) {
    const pbr = this.loadedAssets?.pbr || {};
    const models = this.loadedAssets?.models || {};

    if (loc.silhouette === 'lemorne' || loc.silhouette === 'seychelles') {
      const geo = new THREE.PlaneGeometry(340, 140, 80, 40);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      const hasCliff = Boolean(pbr.cliff_side);
      const rockC = new THREE.Color(hasCliff ? '#c6ced8' : '#474f5c');
      const greenC = new THREE.Color(hasCliff ? '#7ea858' : '#2c5e21');
      const sandC = new THREE.Color(hasCliff ? '#f5e4bd' : '#d2bc8e');
      const c = new THREE.Color();

      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vz = pos.getZ(i);
        const env = Math.max(0, 1 - Math.hypot(vx * 0.0085, vz * 0.017));
        const r = ridged2D(vx * 0.025 + 4.1, vz * 0.025 + 2.3, 4);
        const h = env > 0.05 ? Math.pow(env, 1.3) * (loc.silhouette === 'lemorne' ? 68 : 48) * (0.45 + r * 0.75) - 2 : -4;
        pos.setY(i, h);

        if (h < 2.2) c.copy(sandC);
        else if (h < 26) c.copy(greenC).lerp(rockC, (h - 2.2) / 30);
        else c.copy(rockC);
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geo.computeVertexNormals();
      const islandMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        map: getNeutralTerrainDetailTexture(),
        bumpMap: getTerrainBumpMap(),
        bumpScale: 0.35,
        roughness: 0.88,
      });
      if (hasCliff) {
        applyPbrToMaterial(islandMat, pbr.cliff_side, { normalScale: 1.05, roughness: 0.88 });
      }
      const island = new THREE.Mesh(geo, islandMat);
      island.position.set(loc.silhouette === 'lemorne' ? -30 : 10, 0, 185);
      this.envGroup.add(island);

      const ix = loc.silhouette === 'lemorne' ? -30 : 10;
      for (let i = -4; i <= 4; i++) {
        const cliffProp = clonePropVariant(models.rock_face_01 || models.rock_moss_set_01, i + 10);
        if (cliffProp) {
          const sc = models.rock_face_01 ? 2.4 + (Math.abs(i) % 3) * 0.65 : 2.8;
          cliffProp.scale.setScalar(sc);
          cliffProp.position.set(ix + i * 24, -0.5, 134 + Math.abs(i) * 4);
          cliffProp.rotation.y = (i * 0.9) % (Math.PI * 2);
          this.envGroup.add(cliffProp);
        }
        const bush = clonePropVariant(models.shrub_02, i + 8);
        if (bush) {
          bush.scale.setScalar(2.4);
          bush.position.set(ix + i * 18 + 6, 1.2, 144 + Math.abs(i) * 3);
          this.envGroup.add(bush);
        }
      }
    } else {
      const atollGeo = new THREE.CylinderGeometry(38, 52, 3.2, 28);
      const atollMat = new THREE.MeshStandardMaterial({ color: '#ebd5a7', roughness: 0.85 });
      if (pbr.coast_sand_01) {
        applyPbrToMaterial(atollMat, pbr.coast_sand_01, { normalScale: 0.9, roughness: 0.88, color: '#f3e5c4' });
      }
      const atoll = new THREE.Mesh(atollGeo, atollMat);
      atoll.position.set(20, 0.2, 155);
      this.envGroup.add(atoll);

      for (let i = -3; i <= 3; i++) {
        const palm = createRealisticPalm(9 + (Math.abs(i) % 2) * 2.5, 0.22 + i * 0.04, i + 4);
        palm.position.set(20 + i * 7.5, 1.4, 152 + (i % 2) * 6);
        this.envGroup.add(palm);

        const rock = clonePropVariant(models.rock_moss_set_02 || models.boulder_01, i + 5);
        if (rock) {
          rock.scale.setScalar(1.45);
          rock.position.set(20 + i * 8.5, 0.2, 128 + (i % 2) * 4);
          this.envGroup.add(rock);
        }
        const bush = clonePropVariant(models.shrub_02, i + 3);
        if (bush) {
          bush.scale.setScalar(1.65);
          bush.position.set(20 + i * 7.5 + 3.2, 1.6, 149 + (i % 2) * 5);
          this.envGroup.add(bush);
        }
      }
    }
  }

  buildRiverScenery(loc, engine) {
    const isSoca = loc.id.startsWith('soca');
    const pbr = this.loadedAssets?.pbr || {};
    const models = this.loadedAssets?.models || {};
    const terrainPbr = isSoca ? (pbr.cliff_side || pbr.forrest_ground_01) : (pbr.forrest_ground_01 || pbr.grass_path_2);
    const bankPbr = pbr.river_small_rocks || pbr.dry_riverbed_rock;
    const barkPbr = pbr.chinese_cedar_bark || null;

    // Sunlit Displaced Terrain (real PBR ground/cliff texture + bright elevation tinting)
    const terrainGeo = new THREE.PlaneGeometry(380, 185, 110, 56);
    terrainGeo.rotateX(-Math.PI / 2);
    const pos = terrainGeo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const tmpC = new THREE.Color();

    const bankC = new THREE.Color(terrainPbr ? (isSoca ? '#e2e8f0' : '#d6d1c7') : (isSoca ? '#9aa3ad' : '#8c867c'));
    const meadowC = new THREE.Color(terrainPbr ? (isSoca ? '#8eb87a' : '#8bb364') : (isSoca ? '#2d613b' : '#406b26'));
    const screeC = new THREE.Color(terrainPbr ? (isSoca ? '#cfd7e0' : '#96a86e') : (isSoca ? '#7a8694' : '#4b612a'));
    const peakC = new THREE.Color(terrainPbr ? '#dce3ec' : '#9ca7b4');
    const snowC = new THREE.Color('#f4f8fc');

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vzLocal = pos.getZ(i);
      const wz = vzLocal + 128;
      const h = sampleRiverTerrainY(vx, wz, isSoca);
      pos.setY(i, h);

      if (h < 1.8) tmpC.copy(bankC);
      else if (isSoca && h > 42) tmpC.copy(peakC).lerp(snowC, Math.min(1, (h - 42) / 28));
      else if (isSoca && h > 16) tmpC.copy(meadowC).lerp(screeC, Math.min(1, (h - 16) / 18));
      else tmpC.copy(meadowC).lerp(screeC, Math.min(0.45, h / 35));

      colors[i * 3] = tmpC.r;
      colors[i * 3 + 1] = tmpC.g;
      colors[i * 3 + 2] = tmpC.b;
    }
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    terrainGeo.computeVertexNormals();

    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: getNeutralTerrainDetailTexture(),
      bumpMap: getTerrainBumpMap(),
      bumpScale: 0.35,
      roughness: 0.88,
    });
    if (terrainPbr) {
      applyPbrToMaterial(terrainMat, terrainPbr, { normalScale: 1.05, roughness: 0.9, aoIntensity: 0.68 });
    }
    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.position.set(0, 0, 128);
    terrainMesh.receiveShadow = true;
    this.envGroup.add(terrainMesh);

    // Continuous seamless river cross-section (-28..+40) with PBR river cobblestones underneath
    const nearGeo = new THREE.PlaneGeometry(340, 68, 84, 52);
    nearGeo.rotateX(-Math.PI / 2);
    const nPos = nearGeo.attributes.position;
    const nColors = new Float32Array(nPos.count * 3);
    const meadowNearC = new THREE.Color(bankPbr ? (isSoca ? '#8bb576' : '#89ae66') : (isSoca ? '#37663e' : '#426b26'));
    const pebbleC = new THREE.Color(bankPbr ? (isSoca ? '#eaedf2' : '#ded8ce') : (isSoca ? '#9ea8b3' : '#8b857b'));
    const wetBedC = new THREE.Color(bankPbr ? (isSoca ? '#6ea2a0' : '#737d6b') : (isSoca ? '#475e6b' : '#4a473f'));
    const cTmp = new THREE.Color();

    for (let i = 0; i < nPos.count; i++) {
      const vx = nPos.getX(i);
      const wz = nPos.getZ(i) + 6;
      const bedRipple = (fbm2D(vx * 0.14, wz * 0.14, 3) - 0.5) * 0.24;
      let h;
      if (wz <= 12) {
        h = engine.getRiverBedHeight(wz) + (wz <= 0 ? bedRipple * 0.65 : bedRipple * 0.45);
      } else if (wz <= 32.5) {
        const tCh = Math.sin(((wz - 12) / 20.5) * Math.PI);
        h = -0.98 - tCh * Math.min(2.6, Math.max(1.2, loc.visualBottomM * 0.4)) + bedRipple;
      } else {
        const tFar = (wz - 32.5) / 7.5;
        h = -0.98 + tFar * 2.6 + bedRipple * 0.5;
      }
      nPos.setY(i, h);

      if (wz < -2.6 || wz > 36) {
        cTmp.copy(meadowNearC).lerp(pebbleC, wz > 36 ? 0.25 : Math.max(0, (wz + 6) / 3.4) * 0.45);
      } else if (wz < 1.2 || wz > 33.5) {
        cTmp.copy(pebbleC);
      } else {
        cTmp.copy(wetBedC);
      }
      nColors[i * 3] = cTmp.r;
      nColors[i * 3 + 1] = cTmp.g;
      nColors[i * 3 + 2] = cTmp.b;
    }
    nearGeo.setAttribute('color', new THREE.BufferAttribute(nColors, 3));
    nearGeo.computeVertexNormals();
    const nearMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: getNeutralTerrainDetailTexture(),
      bumpMap: getTerrainBumpMap(),
      bumpScale: 0.32,
      roughness: 0.92,
    });
    if (bankPbr) {
      applyPbrToMaterial(nearMat, bankPbr, { normalScale: 1.15, roughness: 0.84, aoIntensity: 0.72 });
    }
    const nearBank = new THREE.Mesh(nearGeo, nearMat);
    nearBank.position.set(0, 0, 6);
    nearBank.receiveShadow = true;
    this.envGroup.add(nearBank);

    // Photoscanned shoreline cobbles & near-bank ferns/sedges (clear gravel access in center)
    const cobbleTone = isSoca ? 'limestone' : 'gray';
    for (let x = -48; x <= 48; x += 4.5) {
      if (Math.abs(x) < 5.5) continue;
      const z = -1.2 + Math.sin(x * 1.7) * 1.8;
      const cobbleModel = clonePropVariant(models.rock_moss_set_02, Math.round(Math.abs(x)));
      if (cobbleModel) {
        const sc = 0.55 + (Math.abs(x) % 3) * 0.14;
        cobbleModel.scale.set(sc * 1.1, sc * 0.65, sc);
        cobbleModel.position.set(x, engine.getRiverBedHeight(z) - 0.08, z);
        cobbleModel.rotation.y = (x * 1.1) % (Math.PI * 2);
        this.envGroup.add(cobbleModel);
      } else {
        const cobble = createDisplacedBoulder(0.45 + (Math.abs(x) % 3) * 0.14, cobbleTone, x + 13);
        cobble.scale.set(1.2, 0.38, 1.0);
        cobble.position.set(x, engine.getRiverBedHeight(z) - 0.04, z);
        this.envGroup.add(cobble);
      }

      if (models.fern_02 && Math.abs(x) > 7) {
        const fern = clonePropVariant(models.fern_02, Math.round(Math.abs(x * 2)));
        const fz = -4.2 + (x % 3) * 1.1;
        fern.scale.setScalar(1.45 + (Math.abs(x) % 2) * 0.35);
        fern.position.set(x + 1.2, engine.getRiverBedHeight(fz) - 0.02, fz);
        fern.rotation.y = (x * 0.85) % (Math.PI * 2);
        this.envGroup.add(fern);
      }
    }

    // Photoscanned far-bank shrubs, mossy boulders, limestone cliff faces & forest canopy
    for (let x = -126; x <= 126; x += 8.0) {
      const bx = x + Math.sin(x) * 1.5;
      const bzBush = 37.2 + Math.cos(x) * 1.4;
      const byBush = sampleRiverTerrainY(bx, bzBush, isSoca) - 0.14;
      const bushModel = clonePropVariant(models.shrub_02, Math.round(Math.abs(x)));
      if (bushModel) {
        const bScale = 1.35 + (Math.abs(x * 3) % 3) * 0.25;
        bushModel.scale.setScalar(bScale);
        bushModel.position.set(bx, byBush, bzBush);
        bushModel.rotation.y = (x * 0.73) % (Math.PI * 2);
        this.envGroup.add(bushModel);
      } else {
        const bush = createRiverBush(2.6 + (Math.abs(x * 3) % 3) * 0.7, x * 0.91);
        bush.position.set(bx, byBush + 0.15, bzBush);
        this.envGroup.add(bush);
      }

      if (models.fern_02) {
        const fx = x + 2.6;
        const fz = 36.8 + Math.sin(x * 1.3) * 0.7;
        const fy = sampleRiverTerrainY(fx, fz, isSoca) - 0.12;
        const farFern = clonePropVariant(models.fern_02, Math.round(Math.abs(x + 5)));
        farFern.scale.setScalar(1.75 + (Math.abs(x) % 3) * 0.3);
        farFern.position.set(fx, fy, fz);
        farFern.rotation.y = (x * 1.4) % (Math.PI * 2);
        this.envGroup.add(farFern);
      }

      const treeKind = isSoca ? (Math.abs(x) % 4 === 0 ? 'broadleaf' : 'pine') : (Math.abs(x) % 3 === 0 ? 'pine' : 'broadleaf');
      const h = 10.5 + (Math.abs(x * 7) % 8);
      const z = 40.5 + (Math.abs(x * 5) % 14);
      const ty = sampleRiverTerrainY(x, z, isSoca) - 0.22;
      const tree = createVolumetricTree(treeKind, h, x * 0.37, barkPbr);
      tree.position.set(x, ty, z);
      this.envGroup.add(tree);
      this.animatedTrees.push(tree);

      // Second deeper ridge forest layer seated flush on sampled terrain height
      if (Math.abs(x) % 16 < 9) {
        const bx2 = x + 4.2;
        const bz = 54 + (Math.abs(x * 11) % 20);
        const ty2 = sampleRiverTerrainY(bx2, bz, isSoca) - 0.25;
        const backTree = createVolumetricTree(treeKind, h * 1.25, x * 0.71 + 4, barkPbr);
        backTree.position.set(bx2, ty2, bz);
        this.envGroup.add(backTree);
        this.animatedTrees.push(backTree);
      }

      if (models.shrub_03 && Math.abs(x) % 2 === 0) {
        const sedge = clonePropVariant(models.shrub_03, Math.round(Math.abs(x)));
        sedge.scale.setScalar(2.6 + (Math.abs(x) % 2) * 0.6);
        sedge.position.set(x + 1.5, 0.02, 34.7);
        sedge.rotation.y = x * 0.5;
        this.envGroup.add(sedge);
      } else if (Math.abs(x) % 2 === 0) {
        const reeds = createReedClump(x);
        reeds.position.set(x + 1.5, 0.02, 34.8);
        this.envGroup.add(reeds);
      }
    }

    for (let x = -95; x <= 95; x += 9) {
      if (Math.abs(x) < 16) continue;
      if (models.shrub_03) {
        const nearSedge = clonePropVariant(models.shrub_03, Math.round(Math.abs(x + 7)));
        nearSedge.scale.setScalar(2.4);
        nearSedge.position.set(x, -0.04, 1.2);
        this.envGroup.add(nearSedge);
      } else {
        const reeds = createReedClump(x + 10);
        reeds.position.set(x, -0.05, 1.2);
        this.envGroup.add(reeds);
      }
    }

    if (isSoca) {
      for (let x = -115; x <= 115; x += 9.5) {
        const shoreRock = clonePropVariant(models.rock_moss_set_01 || models.boulder_01, Math.round(Math.abs(x)));
        if (shoreRock) {
          const sc = 0.95 + (Math.abs(x) % 2) * 0.55;
          shoreRock.scale.set(sc * 1.15, sc * 0.85, sc);
          shoreRock.position.set(x, 0.15, 36.2 + (x % 2) * 1.1);
          shoreRock.rotation.y = (x * 0.9) % (Math.PI * 2);
          this.envGroup.add(shoreRock);
        } else {
          const rock = createDisplacedBoulder(1.8 + (Math.abs(x) % 2.1), 'limestone', x);
          rock.scale.set(1.3, 0.78, 1.0);
          rock.position.set(x, 0.45, 36.2 + (x % 2) * 1.1);
          this.envGroup.add(rock);
        }

        if (models.rock_face_01 && Math.abs(Math.round(x)) % 3 === 0) {
          const cz = 46 + Math.abs(x % 6);
          const cliffWall = clonePropVariant(models.rock_face_01, Math.round(Math.abs(x)));
          cliffWall.scale.setScalar(2.8 + (Math.abs(x) % 2) * 1.1);
          cliffWall.position.set(x + 3.2, sampleRiverTerrainY(x + 3.2, cz, isSoca) - 0.85, cz);
          cliffWall.rotation.y = ((x * 0.4) % 0.8) - 0.4;
          this.envGroup.add(cliffWall);
        }
      }
    } else {
      const timberMat = new THREE.MeshStandardMaterial({ map: getBarkTexture(), color: '#8f6948', roughness: 0.9 });
      if (pbr.weathered_planks) {
        applyPbrToMaterial(timberMat, pbr.weathered_planks, { normalScale: 1.0, roughness: 0.88, color: '#bfa588' });
      }
      const bridge = new THREE.Group();
      for (let p = 0; p < 24; p++) {
        const plank = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.14, 1.35), timberMat);
        plank.position.set(0, 2.35, 3 + p * 1.5);
        plank.castShadow = true;
        bridge.add(plank);
      }
      for (const railX of [-1.28, 1.28]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 36), timberMat);
        rail.position.set(railX, 3.25, 20.5);
        bridge.add(rail);
        for (let bz = 4; bz <= 36; bz += 8) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 4.2, 8), timberMat);
          post.position.set(railX, 1.25, bz);
          bridge.add(post);
        }
      }
      bridge.position.set(52, 0, 0);
      this.envGroup.add(bridge);

      for (let x = -72; x <= 72; x += 24) {
        const stump = clonePropVariant(models.tree_stump_01, Math.round(Math.abs(x)));
        if (stump) {
          stump.scale.setScalar(1.1);
          stump.position.set(x + 3.5, sampleRiverTerrainY(x + 3.5, 37.2, isSoca) - 0.14, 37.2);
          this.envGroup.add(stump);
        }
        const shoreBoulder = clonePropVariant(models.rock_moss_set_01, Math.round(Math.abs(x + 9)));
        if (shoreBoulder) {
          shoreBoulder.scale.setScalar(0.82);
          shoreBoulder.position.set(x - 6, 0.05, 36.2);
          this.envGroup.add(shoreBoulder);
        }
      }
    }

    // 1,600 Instanced Wind-Swaying Bank Grass Tufts in 1 GPU draw call!
    const grassCount = 1600;
    const grassGeo = new THREE.PlaneGeometry(0.55, 0.85);
    grassGeo.translate(0, 0.4, 0);
    const grassMat = new THREE.MeshStandardMaterial({
      map: getGrassBladeTexture(),
      alphaTest: 0.32,
      roughness: 0.86,
      side: THREE.DoubleSide,
    });
    const grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, grassCount);
    const dummy = new THREE.Object3D();
    const gColor = new THREE.Color();
    let placed = 0;

    for (let i = 0; i < grassCount; i++) {
      const isNear = i < 480;
      const gx = ((i * 7919) % 2400) / 10 - 120;
      let gz;
      let gy;
      if (isNear) {
        gz = -18 + ((i * 104729) % 170) / 10;
        if (Math.abs(gx) < 3.5 && gz > -3.5) {
          gz -= 5.0; // Keep gravel wading path open cleanly around spawn
        }
        gy = engine.getRiverBedHeight(gz) - 0.04;
      } else {
        gz = 35.5 + ((i * 15485863) % 180) / 10;
        gy = sampleRiverTerrainY(gx, gz, isSoca) - 0.08;
      }
      const sc = 0.72 + (i % 7) * 0.14;
      dummy.position.set(gx, gy, gz);
      dummy.rotation.set((i % 5 - 2) * 0.06, (i * 1.17) % (Math.PI * 2), (i % 3 - 1) * 0.05);
      dummy.scale.set(sc, sc * (0.9 + (i % 4) * 0.12), sc);
      dummy.updateMatrix();
      grassMesh.setMatrixAt(placed, dummy.matrix);

      gColor.set(isSoca ? '#8ea88a' : '#94b384').offsetHSL(((i % 9) - 4) * 0.012, 0, ((i % 5) - 2) * 0.04);
      grassMesh.setColorAt(placed, gColor);
      placed++;
    }
    grassMesh.instanceMatrix.needsUpdate = true;
    if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
    this.envGroup.add(grassMesh);

    // Soft Feathered Current Surface Riffle Froth drifting downstream
    const foamMat = new THREE.MeshBasicMaterial({
      map: getFoamTexture(),
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    for (let f = 0; f < 28; f++) {
      const foam = new THREE.Mesh(new THREE.PlaneGeometry(2.4 + (f % 3) * 1.1, 0.9 + (f % 2) * 0.35), foamMat);
      foam.rotation.x = -Math.PI / 2;
      const fx = -75 + (f * 5.4);
      const fz = 6.5 + (f % 7) * 3.6;
      foam.position.set(fx, 0.025, fz);
      this.envGroup.add(foam);
      this.foamEntries.push({ mesh: foam, speed: loc.currentSpeed * (0.85 + (f % 4) * 0.15) });
    }
  }

  render(engine, pointer, dt = 0.016) {
    if (!this.webglSupported) return;

    const loc = engine.location;
    if (this.builtLocationId !== loc.id) {
      this.buildLocationEnvironment(engine);
    }

    const skyState = getSkyState(engine.timeOfDay, loc.biome);
    const phi = THREE.MathUtils.degToRad(90 - skyState.elevDeg);
    const theta = THREE.MathUtils.degToRad(skyState.azimuthDeg);
    this.sunVec.setFromSphericalCoords(1, phi, theta);

    const skyU = this.sky.material.uniforms;
    skyU.sunPosition.value.copy(this.sunVec);
    skyU.rayleigh.value = skyState.rayleigh;
    skyU.mieCoefficient.value = skyState.mieCoeff;
    skyU.time.value = engine.elapsed;
    this.sky.position.set(engine.boatX, 0, engine.boatZ + 10);

    this.scene.fog.color.copy(skyState.fog);
    this.scene.fog.density = loc.biome === 'river' ? 0.0012 : 0.0011;

    this.sunLight.position.copy(this.sunVec).multiplyScalar(110).add(new THREE.Vector3(engine.boatX, 0, engine.boatZ + 20));
    this.sunLight.target.position.set(engine.boatX, 0, engine.boatZ + 16);
    this.sunLight.target.updateMatrixWorld();
    this.sunLight.intensity = skyState.light;

    // Gentle wind sway on forest canopies & flowing river foam streaks
    for (const tree of this.animatedTrees) {
      const c = tree.userData?.canopy;
      if (c) {
        c.rotation.z = Math.sin(engine.elapsed * 1.1 + tree.userData.seed) * 0.022;
      }
    }
    for (const f of this.foamEntries || []) {
      f.mesh.position.x -= f.speed * dt;
      if (f.mesh.position.x < -82) f.mesh.position.x = 82;
    }

    const wu = this.water.material.uniforms;
    wu.time.value += dt * (loc.biome === 'river' ? 1.5 : 0.55);
    wu.sunDirection.value.copy(this.sunVec).normalize();
    this.water.position.set(engine.boatX, 0, loc.biome === 'river' ? 159 : engine.boatZ + 20);
    this.bedMesh.position.set(engine.boatX, -loc.visualBottomM, loc.biome === 'river' ? 40 : engine.boatZ + 20);

    this.causticsTex.offset.x = (engine.elapsed * (loc.biome === 'river' ? 0.09 : 0.03)) % 1;
    this.causticsTex.offset.y = (engine.elapsed * 0.025) % 1;

    const boatY = loc.biome === 'ocean' ? engine.getWaveOffset3D(engine.boatX, engine.boatZ) * 0.45 : 0;
    const waveRoll = loc.biome === 'ocean' ? Math.sin(engine.elapsed * 1.9 + engine.boatX * 0.1 + engine.boatZ * 0.08) * 0.022 : 0;
    const speedRatio = THREE.MathUtils.clamp(engine.boatSpeed / 12, -1, 1);
    const turnBank = loc.biome === 'ocean' ? -engine.turnInput * 0.036 * speedRatio : 0;
    const throttlePitch = loc.biome === 'ocean' ? -engine.boatSpeed * 0.004 : 0;
    this.vesselGroup.position.set(engine.boatX, boatY, engine.boatZ);
    this.vesselGroup.rotation.order = 'YXZ';
    this.vesselGroup.rotation.set(throttlePitch, engine.boatYaw, waveRoll + turnBank);
    if (loc.biome === 'river') {
      this.angler.root.position.y = engine.getRiverBedHeight(engine.boatZ);
    }

    updateAngler3D(this.angler, engine, dt, pointer);
    this.updateCamera(engine, pointer);
    this.updateRodAndLine(engine, pointer);
    this.syncFishes(engine);
    this.updateBirdsAndParticles(engine);
    this.updateAimPreview(engine, pointer);

    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    this.drawRadarOverlay(engine);
  }

  updateCamera(engine, pointer) {
    const bx = engine.boatX;
    const bz = engine.boatZ;
    const yaw = engine.boatYaw || 0;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const isRiver = engine.location.biome === 'river';
    const shake = engine.cameraShake;
    const sx = shake > 0 ? Math.sin(engine.elapsed * 45) * shake * 0.35 : 0;
    const sy = shake > 0 ? Math.cos(engine.elapsed * 52) * shake * 0.25 : 0;

    const isFpp = engine.cameraMode === 'fpp';
    this.angler.headPivot.visible = !isFpp;

    const isPortrait = (this.camera?.aspect || 1.77) < 0.85;
    const sideShift = isPortrait ? 0.72 : 1.28;
    const backDist = (isRiver ? 3.25 : 3.65) + (isPortrait ? 0.9 : 0);
    let targetCamX = bx - sideShift * cosY - backDist * sinY;
    let targetCamY = (isRiver ? 2.58 : 3.05) + (isPortrait ? 0.35 : 0);
    let targetCamZ = bz + sideShift * sinY - backDist * cosY;

    const aimShift = pointer.hasMoved ? -(pointer.ndcX || 0) * 4.5 : 0;
    const lookRightBias = isPortrait ? 0.2 : 0.45;
    const baseLookX = bx + (lookRightBias + aimShift) * cosY + 22 * sinY;
    const baseLookZ = bz - (lookRightBias + aimShift) * sinY + 22 * cosY;
    let lookX = baseLookX;
    let lookY = isRiver ? 1.18 : 0.65;
    let lookZ = baseLookZ;

    const useLureCam =
      engine.cameraMode === 'lure' &&
      (engine.phase === 'waiting' || engine.phase === 'bite' || (engine.phase === 'fighting' && !engine.hookedFish?.isJumping));

    let lerpPos = 0.11;
    let lerpLook = 0.13;

    if (useLureCam) {
      const depthScale = engine.location.visualBottomM / engine.location.maxDepthM;
      const ly = -engine.lure.depthM * depthScale;
      targetCamX = engine.lure.x - 1.8 * cosY - 4.4 * sinY;
      targetCamY = Math.max(-engine.location.visualBottomM + 1.2, ly + 1.15);
      targetCamZ = engine.lure.z + 1.8 * sinY - 4.4 * cosY;
      lookX = engine.lure.x;
      lookY = ly;
      lookZ = engine.lure.z + 2.5 * cosY;
    } else if (isFpp) {
      // Pro Fishing Simulator style First-Person Eye Camera framing rigged right hand & rod on the right
      const localEyeX = isRiver ? 0.03 : 0.58;
      const localEyeZ = isRiver ? 0.12 : 0.75;
      const strideBob = isRiver && engine.boatSpeed > 0.25 ? Math.abs(Math.sin(engine.walkPhase || 0)) * 0.038 : 0;
      const eyeBaseY = isRiver ? engine.getRiverBedHeight(bz) + 1.68 + strideBob : this.vesselGroup.position.y + 0.80 + 1.68;

      targetCamX = bx + localEyeX * cosY + localEyeZ * sinY;
      targetCamY = eyeBaseY;
      targetCamZ = bz - localEyeX * sinY + localEyeZ * cosY;

      const fppLookAhead = 18;
      lookX = targetCamX + aimShift * 0.85 * cosY + fppLookAhead * sinY;
      lookY = Math.max(-0.5, eyeBaseY - 2.35);
      lookZ = targetCamZ - aimShift * 0.85 * sinY + fppLookAhead * cosY;
      if ((engine.phase === 'waiting' || engine.phase === 'bite') && engine.lure) {
        lookX = lerp(lookX, engine.lure.x, 0.35);
        lookZ = lerp(lookZ, engine.lure.z, 0.35);
      } else if (engine.phase === 'fighting' && engine.hookedFish) {
        lookX = lerp(lookX, engine.hookedFish.x, 0.52);
        lookZ = lerp(lookZ, engine.hookedFish.z, 0.52);
      }
      lerpPos = 0.42;
      lerpLook = 0.25;
    } else if (engine.phase === 'waiting' || engine.phase === 'bite') {
      lookX = lerp(baseLookX, engine.lure.x, 0.45);
      lookZ = lerp(baseLookZ, engine.lure.z, 0.45);
    } else if (engine.phase === 'fighting' && engine.hookedFish) {
      const f = engine.hookedFish;
      targetCamX = lerp(targetCamX, f.x - cosY - 3.6 * sinY, 0.14);
      targetCamY = f.isJumping ? 3.55 : isRiver ? 2.95 : 3.25;
      targetCamZ = lerp(targetCamZ, f.z + sinY - 3.6 * cosY, 0.14);
      lookX = lerp(bx + 0.3 * cosY, f.x, 0.58);
      lookY = f.isJumping ? Math.max(0.8, -f.depthM * 0.55) : 0.1;
      lookZ = lerp(bz - 0.3 * sinY, f.z, 0.58);
    }

    this.camera.position.lerp(new THREE.Vector3(targetCamX + sx, targetCamY + sy, targetCamZ), lerpPos);
    this.camLookAt.lerp(new THREE.Vector3(lookX, lookY, lookZ), lerpLook);
    this.camera.lookAt(this.camLookAt);
  }

  updateRodAndLine(engine, pointer) {
    const activeLureId = engine.getActiveLureId();
    this.rebuildLureMesh(activeLureId);

    const isFighting = engine.phase === 'fighting';
    const tensionRatio = isFighting ? Math.min(1, engine.tension / engine.maxTension) : 0;
    const chargeBend = engine.castCharging ? engine.castPower * 0.55 : 0;
    const lean = engine.rodLean * 0.75;
    const headshake = isFighting && engine.hookedFish?.runBurst ? Math.sin(engine.elapsed * 32) * 0.08 * tensionRatio : 0;

    const p0 = new THREE.Vector3(0, 0.0, 0.05);
    const p1 = new THREE.Vector3(lean * 0.3, 0.65 - chargeBend * 0.2, 0.95 - chargeBend * 0.25);
    const p2 = new THREE.Vector3(lean * 0.75, 1.3 - tensionRatio * 0.65 - chargeBend * 0.35, 1.85 - chargeBend * 0.35);

    const cosY = Math.cos(engine.boatYaw || 0);
    const sinY = Math.sin(engine.boatYaw || 0);
    let tipTarget = new THREE.Vector3(lean * 1.15 + headshake, 1.85 - tensionRatio * 1.15 - chargeBend * 0.45 + headshake, 2.75 - chargeBend * 0.45);
    if (isFighting && engine.hookedFish) {
      const f = engine.hookedFish;
      const localX = (f.x - engine.boatX) * cosY - (f.z - engine.boatZ) * sinY;
      const dx = THREE.MathUtils.clamp(localX * 0.035, -1.1, 1.1);
      tipTarget.x = dx + lean * 0.5 + headshake;
      tipTarget.y = 1.65 - tensionRatio * 1.0 + (f.isJumping ? 0.45 : 0) + headshake * 0.7;
    } else if (engine.phase === 'idle' && pointer.hasMoved) {
      const localX = (pointer.worldX - engine.boatX) * cosY - (pointer.worldZ - engine.boatZ) * sinY;
      tipTarget.x = THREE.MathUtils.clamp(localX * 0.03, -0.9, 0.9);
    }

    const curve = new THREE.CubicBezierCurve3(p0, p1, p2, tipTarget);
    const count = this.rodSegments.length;
    const up = new THREE.Vector3(0, 1, 0);

    for (let i = 0; i < count; i++) {
      const a = curve.getPoint(i / count);
      const b = curve.getPoint((i + 1) / count);
      const dir = b.clone().sub(a);
      const len = dir.length();
      const seg = this.rodSegments[i];
      seg.position.copy(a);
      seg.scale.set(1, len, 1);
      seg.quaternion.setFromUnitVectors(up, dir.normalize());
    }

    this.vesselGroup.updateMatrixWorld(true);
    this.rodTipWorld.copy(tipTarget).applyMatrix4(this.rodRoot.matrixWorld);

    const showLure = engine.phase !== 'idle' && engine.phase !== 'caught';
    this.fishingLine.visible = showLure;
    this.lureGroup.visible = showLure;
    if (!showLure) return;

    const lureY = -engine.lure.depthM * (engine.location.visualBottomM / engine.location.maxDepthM);
    const lurePos = new THREE.Vector3(engine.lure.x, lureY, engine.lure.z);
    this.lureGroup.position.copy(lurePos);

    // Lure wobble & swimming roll!
    if (engine.phase === 'waiting' && engine.input.reeling) {
      this.lureGroup.rotation.z = Math.sin(engine.lure.wobblePhase) * 0.35;
      this.lureGroup.rotation.y = Math.sin(engine.lure.wobblePhase * 0.5) * 0.25;
    } else {
      this.lureGroup.rotation.set(0, 0, 0);
    }
    if (this.lureSpinnerBlade) {
      this.lureSpinnerBlade.rotation.z = engine.elapsed * 22;
    }

    // Physical catenary + river current belly bow on fishing line!
    const linePts = this.lineGeo.attributes.position;
    const slack = isFighting ? Math.max(0.03, (1 - tensionRatio) * 0.6) : engine.phase === 'casting' ? 0.35 : 0.72;
    const currentBelly = engine.location.biome === 'river' && !isFighting ? 1.15 : 0;
    const vib = isFighting && tensionRatio > 0.72 ? Math.sin(engine.elapsed * 55) * 0.04 : 0;

    for (let i = 0; i < linePts.count; i++) {
      const t = i / (linePts.count - 1);
      const px = lerp(this.rodTipWorld.x, lurePos.x, t) + Math.sin(t * Math.PI) * currentBelly + vib;
      const pz = lerp(this.rodTipWorld.z, lurePos.z, t);
      const sag = Math.sin(t * Math.PI) * slack;
      const py = lerp(this.rodTipWorld.y, lurePos.y, t) - sag + vib;
      linePts.setXYZ(i, px, py, pz);
    }
    linePts.needsUpdate = true;

    if (tensionRatio > 0.78) this.lineMat.color.set('#f87171');
    else if (tensionRatio > 0.5) this.lineMat.color.set('#facc15');
    else this.lineMat.color.set('#f1f5f9');
  }

  syncFishes(engine) {
    const activeIds = new Set();
    const depthScale = engine.location.visualBottomM / engine.location.maxDepthM;

    const allFishes = [...engine.fishes];
    if (engine.hookedFish) allFishes.push(engine.hookedFish);

    for (const f of allFishes) {
      activeIds.add(f.uid);
      let entry = this.fishMeshes.get(f.uid);
      if (!entry || entry.spec.id !== f.speciesId) {
        if (entry) this.fishGroup.remove(entry.root);
        entry = createFishMesh3D(f.speciesId);
        this.fishMeshes.set(f.uid, entry);
        this.fishGroup.add(entry.root);
      }

      const wy = f.depthM < 0 ? -f.depthM : -f.depthM * depthScale;
      entry.root.position.set(f.x, wy, f.z);

      const yaw = Math.atan2(-f.vz, f.vx || 0.01);
      entry.root.rotation.y = yaw;
      if (f.isJumping) {
        entry.root.rotation.z = THREE.MathUtils.clamp(-f.vy * 0.08, -0.8, 0.8);
        entry.root.rotation.x = Math.sin(engine.elapsed * 14) * 0.35;
      } else {
        entry.root.rotation.z = THREE.MathUtils.clamp(-f.vy * 0.08, -0.45, 0.45);
        entry.root.rotation.x = 0;
      }

      const scaleBoost = f.visualScale || 1;
      const baseM = entry.spec.shape === 'flying' ? 0.75 : entry.spec.biome === 'river' ? 0.95 : entry.spec.shape === 'sailfish' ? 2.25 : 1.45;
      entry.root.scale.setScalar(baseM * scaleBoost);

      const speedNorm = Math.min(1, Math.hypot(f.vx, f.vz) / 14);
      const excited = f.state === 'curious' || f.state === 'stalk' || f.state === 'fighting' || f.excitedTimer > 0;
      animateFishMesh3D(entry, engine.elapsed, f.animPhase, speedNorm, excited);
    }

    for (const [uid, entry] of this.fishMeshes.entries()) {
      if (!activeIds.has(uid)) {
        this.fishGroup.remove(entry.root);
        this.fishMeshes.delete(uid);
      }
    }
  }

  updateBirdsAndParticles(engine) {
    for (const b of this.birdEntries) {
      if (b.isRiver) {
        b.group.position.set(b.ball.x, 0.35 + Math.sin(engine.elapsed * 3) * 0.25, b.ball.z);
      } else {
        const t = engine.elapsed * (0.9 + b.idx * 0.2) + b.idx * 2.1;
        const bx = b.ball.x + Math.cos(t) * (4 + b.idx * 1.5);
        const bz = b.ball.z + Math.sin(t) * (4 + b.idx * 1.5);
        const dive = Math.sin(t * 2.2) > 0.88 ? -2.8 : 0;
        b.group.position.set(bx, 6.5 + b.idx * 1.1 + dive, bz);
        b.group.rotation.y = -t;
        const flap = Math.sin(engine.elapsed * 12 + b.idx) * 0.45;
        b.leftW.rotation.z = flap;
        b.rightW.rotation.z = -flap;
      }
    }

    for (const child of this.structureGroup.children) {
      const s = child.userData?.struct;
      if (!s) continue;
      child.position.y = engine.getWaveOffset3D(s.x, s.z) * 0.6;
      if (s.type === 'fad') {
        child.rotation.z = Math.sin(engine.elapsed * 2 + s.x) * 0.12;
      }
    }

    const drops = engine.particles.filter((p) => p.kind === 'drop');
    while (this.particleMeshes.length < drops.length) {
      const m = new THREE.Mesh(this.dropGeo, this.dropMat);
      this.scene.add(m);
      this.particleMeshes.push(m);
    }
    this.particleMeshes.forEach((m, idx) => {
      if (idx < drops.length) {
        const p = drops[idx];
        m.visible = true;
        m.position.set(p.x, -p.yM, p.z);
        m.scale.setScalar(p.size || 1);
      } else {
        m.visible = false;
      }
    });

    const rings = engine.particles.filter((p) => p.kind === 'ring');
    while (this.ringMeshes.length < rings.length) {
      const m = new THREE.Mesh(this.rippleGeo, this.rippleMat);
      this.scene.add(m);
      this.ringMeshes.push(m);
    }
    this.ringMeshes.forEach((m, idx) => {
      if (idx < rings.length) {
        const r = rings[idx];
        m.visible = true;
        m.position.set(r.x, 0.08, r.z);
        m.scale.setScalar(Math.max(0.4, r.radius));
      } else {
        m.visible = false;
      }
    });

    while (this.chumMeshes.length < engine.chums.length) {
      const mat = new THREE.MeshBasicMaterial({
        color: engine.location.biome === 'river' ? '#fef08a' : '#e2e8f0',
      });
      const m = new THREE.Mesh(this.chumGeo, mat);
      this.scene.add(m);
      this.chumMeshes.push(m);
    }
    const depthScale = engine.location.visualBottomM / engine.location.maxDepthM;
    this.chumMeshes.forEach((m, idx) => {
      if (idx < engine.chums.length) {
        const c = engine.chums[idx];
        m.visible = true;
        m.material.color.set(engine.location.biome === 'river' ? '#fef08a' : '#e2e8f0');
        m.position.set(c.x, -c.depthM * depthScale, c.z);
        m.rotation.y = c.rot;
      } else {
        m.visible = false;
      }
    });
  }

  updateAimPreview(engine, pointer) {
    const showAim = engine.phase === 'idle' && (engine.castCharging || pointer.hoverOnWater);
    this.aimRing.visible = showAim;
    this.castArcLine.visible = showAim && engine.castCharging;
    if (!showAim) return;

    const target = engine.getAimWorldTarget(pointer);
    const wy = engine.getWaveOffset3D(target.x, target.z) * 0.2;
    this.aimRing.position.set(target.x, wy + 0.12, target.z);
    this.aimRingMat.color.set(engine.castCharging ? '#facc15' : '#38bdf8');
    const pulse = engine.castCharging ? 1.0 + Math.sin(engine.elapsed * 10) * 0.15 : 1.0;
    this.aimRing.scale.setScalar(pulse);

    if (engine.castCharging) {
      const posAttr = this.arcGeo.attributes.position;
      const start = this.rodTipWorld;
      const peakH = 2.8 + engine.castPower * 5.2;
      for (let i = 0; i < posAttr.count; i++) {
        const t = i / (posAttr.count - 1);
        const px = lerp(start.x, target.x, t);
        const pz = lerp(start.z, target.z, t);
        const py = lerp(start.y, wy + 0.1, t) + Math.sin(t * Math.PI) * peakH;
        posAttr.setXYZ(i, px, py, pz);
      }
      posAttr.needsUpdate = true;
      this.castArcLine.computeLineDistances();
    }
  }

  drawRadarOverlay(engine) {
    const ctx = this.radarCtx;
    if (!ctx || !this.radarCanvas) return;
    const w = this.radarCanvas.width;
    const h = this.radarCanvas.height;
    ctx.clearRect(0, 0, w, h);

    const boat = getGearById(BOATS, engine.state.equipped.boat);
    const rangeM = boat.sonarRange / 8.5;

    ctx.fillStyle = 'rgba(3, 18, 38, 0.85)';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.lineWidth = 1;
    const ox = w * 0.5;
    const oy = h - 12;
    for (const frac of [0.35, 0.7, 1.0]) {
      ctx.beginPath();
      ctx.arc(ox, oy, (h - 22) * frac, Math.PI, 0);
      ctx.stroke();
    }

    const sinY = Math.sin(engine.boatYaw || 0);
    const cosY = Math.cos(engine.boatYaw || 0);
    const toRadar = (wx, wz) => {
      const dx = wx - engine.boatX;
      const dz = wz - engine.boatZ;
      const localLeft = dx * cosY - dz * sinY;
      const localFwd = dx * sinY + dz * cosY;
      const scale = (h - 22) / rangeM;
      return { rx: ox - localLeft * scale, ry: oy - localFwd * scale };
    };

    for (const s of engine.structures) {
      const p = toRadar(s.x, s.z);
      if (p.rx < 4 || p.rx > w - 4 || p.ry < 4 || p.ry > h - 4) continue;
      ctx.fillStyle = s.type === 'fad' || s.type === 'boulder' ? '#fb923c' : '#a3e635';
      ctx.fillRect(p.rx - 2.5, p.ry - 2.5, 5, 5);
    }

    for (const f of engine.fishes) {
      const p = toRadar(f.x, f.z);
      if (p.rx < 4 || p.rx > w - 4 || p.ry < 4 || p.ry > h - 4) continue;
      const spec = SPECIES[f.speciesId];
      ctx.fillStyle = spec.isMahi || spec.isMarble ? '#2dd4bf' : spec.rare ? '#facc15' : '#94a3b8';
      ctx.beginPath();
      ctx.arc(p.rx, p.ry, spec.rare ? 3.2 : 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    if (engine.phase !== 'idle' && engine.phase !== 'caught') {
      const lp = toRadar(engine.lure.x, engine.lure.z);
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(lp.rx, lp.ry, 3.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(ox, oy - 5);
    ctx.lineTo(ox - 5, oy + 4);
    ctx.lineTo(ox + 5, oy + 4);
    ctx.closePath();
    ctx.fill();
  }
}

export function drawSceneCardPreview(canvas, sceneId) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const skyGrad = ctx.createLinearGradient(0, 0, 0, h * 0.42);
  const waterGrad = ctx.createLinearGradient(0, h * 0.42, 0, h);

  if (sceneId === 'ocean') {
    skyGrad.addColorStop(0, '#0284c7');
    skyGrad.addColorStop(1, '#fde68a');
    waterGrad.addColorStop(0, '#16a3b8');
    waterGrad.addColorStop(1, '#02193b');
  } else if (sceneId === 'mierzawa') {
    skyGrad.addColorStop(0, '#0ea5e9');
    skyGrad.addColorStop(1, '#fef9c3');
    waterGrad.addColorStop(0, '#2dd4bf');
    waterGrad.addColorStop(1, '#0f524a');
  } else {
    skyGrad.addColorStop(0, '#0284c7');
    skyGrad.addColorStop(1, '#e0f2fe');
    waterGrad.addColorStop(0, '#22d3ee');
    waterGrad.addColorStop(1, '#05445e');
  }

  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, h * 0.42);
  ctx.fillStyle = waterGrad;
  ctx.fillRect(0, h * 0.42, w, h * 0.58);

  ctx.save();
  if (sceneId === 'soca') {
    ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.beginPath();
    ctx.moveTo(0, h * 0.43);
    ctx.lineTo(w * 0.22, h * 0.14);
    ctx.lineTo(w * 0.45, h * 0.3);
    ctx.lineTo(w * 0.72, h * 0.1);
    ctx.lineTo(w, h * 0.38);
    ctx.lineTo(w, h * 0.43);
    ctx.closePath();
    ctx.fill();
  } else if (sceneId === 'mierzawa') {
    ctx.fillStyle = 'rgba(77, 124, 15, 0.65)';
    ctx.beginPath();
    ctx.moveTo(0, h * 0.43);
    ctx.quadraticCurveTo(w * 0.3, h * 0.22, w * 0.65, h * 0.34);
    ctx.quadraticCurveTo(w * 0.85, h * 0.24, w, h * 0.4);
    ctx.lineTo(w, h * 0.43);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.fillStyle = 'rgba(15, 42, 68, 0.45)';
    ctx.beginPath();
    ctx.moveTo(w * 0.08, h * 0.43);
    ctx.quadraticCurveTo(w * 0.25, h * 0.18, w * 0.42, h * 0.43);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  ctx.strokeStyle = 'rgba(240, 253, 250, 0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.42);
  ctx.quadraticCurveTo(w * 0.25, h * 0.39, w * 0.5, h * 0.42);
  ctx.quadraticCurveTo(w * 0.75, h * 0.45, w, h * 0.42);
  ctx.stroke();

  const speciesId = sceneId === 'ocean' ? 'mahi_bull' : sceneId === 'mierzawa' ? 'brown_trout' : 'marble_trout';
  ctx.save();
  ctx.translate(w * 0.52, h * 0.71);
  ctx.scale(2.1, 2.1);
  drawSpeciesVector(ctx, speciesId, 0.25, true);
  ctx.restore();
}
