import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const hasBrowserFetch =
  typeof window !== 'undefined' &&
  typeof document !== 'undefined' &&
  Boolean(window.location?.protocol?.startsWith('http'));

const gltfLoader = new GLTFLoader();
const hdrLoader = new HDRLoader();
const texLoader = new THREE.TextureLoader();

const pbrCache = new Map();
const hdriCache = new Map();
const modelCache = new Map();
let waterNormalPromise = null;
let riggedAnglerPromise = null;

function configureTiledTex(tex, repeatX, repeatY, isColor) {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function loadWaterNormalsAsync() {
  if (!hasBrowserFetch) return Promise.resolve(null);
  if (waterNormalPromise) return waterNormalPromise;

  waterNormalPromise = new Promise((resolve) => {
    try {
      texLoader.load(
        '/assets/textures/waternormals.jpg',
        (tex) => {
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.anisotropy = 8;
          tex.needsUpdate = true;
          resolve(tex);
        },
        undefined,
        () => resolve(null)
      );
    } catch {
      resolve(null);
    }
  });
  return waterNormalPromise;
}

export function loadPbrTextureSet(name, repeatX = 1, repeatY = 1) {
  const key = `${name}_${repeatX}_${repeatY}`;
  if (!hasBrowserFetch) return Promise.resolve(null);
  if (pbrCache.has(key)) return pbrCache.get(key);

  const loadOne = (file, isColor) =>
    new Promise((resolve) => {
      try {
        texLoader.load(
          `/assets/textures/${name}/${file}`,
          (t) => resolve(configureTiledTex(t, repeatX, repeatY, isColor)),
          undefined,
          () => resolve(null)
        );
      } catch {
        resolve(null);
      }
    });

  const p = Promise.all([
    loadOne('diff.jpg', true),
    loadOne('nor.jpg', false),
    loadOne('arm.jpg', false),
  ]).then(([map, normalMap, armMap]) => {
    if (!map) return null;
    return { map, normalMap, roughnessMap: armMap, aoMap: armMap };
  });

  pbrCache.set(key, p);
  return p;
}

export function applyPbrToMaterial(material, texSet, options = {}) {
  if (!texSet || !material) return;
  if (texSet.map) material.map = texSet.map;
  if (texSet.normalMap) {
    material.normalMap = texSet.normalMap;
    material.normalScale = new THREE.Vector2(options.normalScale ?? 1.0, options.normalScale ?? 1.0);
  }
  if (texSet.roughnessMap) {
    material.roughnessMap = texSet.roughnessMap;
    material.roughness = options.roughness ?? 0.92;
  }
  if (texSet.aoMap) {
    material.aoMap = texSet.aoMap;
    material.aoMapIntensity = options.aoIntensity ?? 0.72;
  }
  if (options.color) material.color.set(options.color);
  material.needsUpdate = true;
}

export function loadHdriEnvironment(sceneKey, pmremGenerator) {
  if (!hasBrowserFetch || !pmremGenerator) return Promise.resolve(null);
  if (hdriCache.has(sceneKey)) return hdriCache.get(sceneKey);

  const p = new Promise((resolve) => {
    try {
      hdrLoader.load(
        `/assets/hdris/${sceneKey}.hdr`,
        (hdrTex) => {
          try {
            hdrTex.mapping = THREE.EquirectangularReflectionMapping;
            const rt = pmremGenerator.fromEquirectangular(hdrTex);
            resolve({
              backgroundTex: hdrTex,
              envTex: rt.texture,
              rt,
            });
          } catch {
            resolve(null);
          }
        },
        undefined,
        () => resolve(null)
      );
    } catch {
      resolve(null);
    }
  });

  hdriCache.set(sceneKey, p);
  return p;
}

function normalizeAndExtractVariants(sceneRoot) {
  const variants = [];
  sceneRoot.updateMatrixWorld(true);

  const directMeshes = [];
  sceneRoot.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      directMeshes.push(obj);
    }
  });

  if (directMeshes.length <= 1) {
    const wrap = new THREE.Group();
    const box = new THREE.Box3().setFromObject(sceneRoot);
    const center = box.getCenter(new THREE.Vector3());
    sceneRoot.position.sub(new THREE.Vector3(center.x, box.min.y, center.z));
    wrap.add(sceneRoot);
    variants.push(wrap);
    return variants;
  }

  for (const child of [...sceneRoot.children]) {
    const wrap = new THREE.Group();
    child.position.set(0, 0, 0);
    wrap.add(child);
    wrap.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(wrap);
    if (!box.isEmpty()) {
      const center = box.getCenter(new THREE.Vector3());
      child.position.set(-center.x, -box.min.y, -center.z);
    }
    variants.push(wrap);
  }
  return variants.length ? variants : [sceneRoot];
}

export function loadPropModel(name) {
  if (!hasBrowserFetch) return Promise.resolve(null);
  if (modelCache.has(name)) return modelCache.get(name);

  const p = new Promise((resolve) => {
    try {
      gltfLoader.load(
        `/assets/models/${name}/${name}.gltf`,
        (gltf) => {
          const variants = normalizeAndExtractVariants(gltf.scene);
          resolve(variants);
        },
        undefined,
        () => resolve(null)
      );
    } catch {
      resolve(null);
    }
  });

  modelCache.set(name, p);
  return p;
}

export function clonePropVariant(variants, index = 0) {
  if (!variants || !variants.length) return null;
  const proto = variants[Math.abs(index) % variants.length];
  const clone = proto.clone(true);
  clone.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  return clone;
}

function stripHorizontalRootMotion(clip) {
  const cloned = clip.clone();
  for (const track of cloned.tracks) {
    if (track.name.endsWith('Hips.position')) {
      const vals = track.values;
      for (let i = 0; i < vals.length; i += 3) {
        vals[i] = 0;
        vals[i + 2] = 0;
      }
    }
  }
  return cloned;
}

function prepareSkinnedAvatar(sceneRoot) {
  sceneRoot.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.frustumCulled = false;
      if (obj.material) {
        obj.material.roughness = Math.max(0.45, obj.material.roughness ?? 0.65);
      }
    }
  });
  return sceneRoot;
}

export function loadRiggedAnglerAssets() {
  if (!hasBrowserFetch) return Promise.resolve(null);
  if (riggedAnglerPromise) return riggedAnglerPromise;

  const loadG = (file) =>
    new Promise((resolve) => {
      try {
        gltfLoader.load(
          `/assets/characters/${file}`,
          (gltf) => resolve(gltf),
          undefined,
          () => resolve(null)
        );
      } catch {
        resolve(null);
      }
    });

  riggedAnglerPromise = Promise.all([
    loadG('angler_ocean.glb'),
    loadG('angler_river.glb'),
    loadG('anim_idle.glb'),
    loadG('anim_walk.glb'),
    loadG('anim_walk_back.glb'),
    loadG('anim_strafe_l.glb'),
    loadG('anim_strafe_r.glb'),
  ]).then(([oceanGltf, riverGltf, idleGltf, walkGltf, backGltf, leftGltf, rightGltf]) => {
    if (!oceanGltf || !riverGltf) return null;

    const clips = {
      idle: idleGltf?.animations?.[0] ? stripHorizontalRootMotion(idleGltf.animations[0]) : null,
      walk: walkGltf?.animations?.[0] ? stripHorizontalRootMotion(walkGltf.animations[0]) : null,
      walkBack: backGltf?.animations?.[0] ? stripHorizontalRootMotion(backGltf.animations[0]) : null,
      strafeL: leftGltf?.animations?.[0] ? stripHorizontalRootMotion(leftGltf.animations[0]) : null,
      strafeR: rightGltf?.animations?.[0] ? stripHorizontalRootMotion(rightGltf.animations[0]) : null,
    };

    const oceanScene = prepareSkinnedAvatar(SkeletonUtils.clone(oceanGltf.scene));
    const riverScene = prepareSkinnedAvatar(SkeletonUtils.clone(riverGltf.scene));
    return { oceanScene, riverScene, clips };
  });

  return riggedAnglerPromise;
}
