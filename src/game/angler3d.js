import * as THREE from 'three';
import { getClothTexture } from './materials.js';
import { loadRiggedAnglerAssets } from './assets.js';

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _qA = new THREE.Quaternion();
const _qB = new THREE.Quaternion();
const _upY = new THREE.Vector3(0, 1, 0);

function makeSculptedLimb(points, mat, segments = 16) {
  const vecs = points.map(([r, y]) => new THREE.Vector2(r, y));
  const geo = new THREE.LatheGeometry(vecs, segments);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function makeRoundedPackMesh(w, h, d, radius, mat) {
  const shape = new THREE.Shape();
  const hw = w * 0.5;
  const hh = h * 0.5;
  shape.moveTo(-hw + radius, -hh);
  shape.lineTo(hw - radius, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + radius);
  shape.lineTo(hw, hh - radius);
  shape.quadraticCurveTo(hw, hh, hw - radius, hh);
  shape.lineTo(-hw + radius, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - radius);
  shape.lineTo(-hw, -hh + radius);
  shape.quadraticCurveTo(-hw, -hh, -hw + radius, -hh);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: d,
    bevelEnabled: true,
    bevelThickness: 0.028,
    bevelSize: 0.024,
    bevelSegments: 4,
    curveSegments: 6,
  });
  geo.center();
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function aimBoneYToWorldPoint(bone, targetWorld) {
  if (!bone || !bone.parent) return;
  bone.getWorldPosition(_vA);
  _vB.subVectors(targetWorld, _vA);
  if (_vB.lengthSq() < 1e-6) return;
  _vB.normalize();

  bone.getWorldQuaternion(_qA);
  _vC.copy(_upY).applyQuaternion(_qA).normalize();
  _qB.setFromUnitVectors(_vC, _vB);
  _qA.premultiply(_qB);

  bone.parent.getWorldQuaternion(_qB).invert();
  bone.quaternion.copy(_qB.multiply(_qA)).normalize();
  bone.updateMatrixWorld(true);
}

function setupRiggedCharacterInstance(modelScene, clips) {
  const mixer = new THREE.AnimationMixer(modelScene);
  const actions = {};
  for (const [key, clip] of Object.entries(clips)) {
    if (clip) {
      const act = mixer.clipAction(clip);
      act.enabled = true;
      actions[key] = act;
    }
  }
  if (actions.idle) actions.idle.play();

  const headMeshes = [];
  modelScene.traverse((obj) => {
    if (obj.isMesh && /Head|Eye|Teeth|Hair|Beard|Glasses/i.test(obj.name)) {
      headMeshes.push(obj);
    }
  });

  const bones = {
    hips: modelScene.getObjectByName('Hips'),
    spine1: modelScene.getObjectByName('Spine1'),
    spine2: modelScene.getObjectByName('Spine2'),
    head: modelScene.getObjectByName('Head'),
    rShoulder: modelScene.getObjectByName('RightShoulder'),
    rArm: modelScene.getObjectByName('RightArm'),
    rForeArm: modelScene.getObjectByName('RightForeArm'),
    rHand: modelScene.getObjectByName('RightHand'),
    lArm: modelScene.getObjectByName('LeftArm'),
    lForeArm: modelScene.getObjectByName('LeftForeArm'),
    lHand: modelScene.getObjectByName('LeftHand'),
  };

  return {
    scene: modelScene,
    mixer,
    actions,
    activeKey: 'idle',
    headMeshes,
    bones,
  };
}

export function createAngler3D() {
  const root = new THREE.Group();
  const fallbackGroup = new THREE.Group();
  root.add(fallbackGroup);

  const skinMat = new THREE.MeshStandardMaterial({ color: '#d79e7a', roughness: 0.56 });
  const oceanShirtMat = new THREE.MeshStandardMaterial({ map: getClothTexture('shirt'), roughness: 0.84 });
  const riverVestMat = new THREE.MeshStandardMaterial({ map: getClothTexture('vest'), roughness: 0.88 });
  const wadersMat = new THREE.MeshStandardMaterial({ map: getClothTexture('waders'), roughness: 0.78 });
  const shortsMat = new THREE.MeshStandardMaterial({ map: getClothTexture('shorts'), roughness: 0.82 });
  const beltMat = new THREE.MeshStandardMaterial({ color: '#27272a', roughness: 0.65 });
  const bootMat = new THREE.MeshStandardMaterial({ color: '#292524', roughness: 0.76 });
  const bootSoleMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.92 });
  const hatMat = new THREE.MeshStandardMaterial({ color: '#1e3a5f', roughness: 0.82 });
  const lensMat = new THREE.MeshStandardMaterial({ color: '#09090b', roughness: 0.08, metalness: 0.88 });
  const hairMat = new THREE.MeshStandardMaterial({ color: '#3b281c', roughness: 0.86 });
  const strapMat = new THREE.MeshStandardMaterial({ color: '#1c1917', roughness: 0.75 });
  const gloveMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.82 });

  const hips = new THREE.Group();
  hips.position.set(0, 0.94, 0);
  fallbackGroup.add(hips);

  const pelvisMesh = makeSculptedLimb(
    [[0.01, -0.09], [0.125, -0.07], [0.165, 0], [0.16, 0.08], [0.145, 0.13], [0.01, 0.14]],
    wadersMat,
    18
  );
  pelvisMesh.scale.set(1.18, 1.0, 0.76);
  hips.add(pelvisMesh);

  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.018, 8, 22), beltMat);
  belt.rotation.x = Math.PI / 2;
  belt.scale.set(1.18, 0.76, 1.0);
  belt.position.y = 0.1;
  hips.add(belt);

  const legMeshes = [];
  const thighProfile = [[0.068, -0.43], [0.078, -0.32], [0.096, -0.14], [0.104, -0.02], [0.08, 0.05]];
  const shinProfile = [[0.052, -0.42], [0.062, -0.30], [0.078, -0.14], [0.072, -0.04], [0.066, 0.02]];

  for (const side of [-1, 1]) {
    const legGroup = new THREE.Group();
    legGroup.position.set(side * 0.115, -0.02, 0);
    const thighPivot = new THREE.Group();
    const thigh = makeSculptedLimb(thighProfile, wadersMat, 16);
    thigh.scale.set(0.95, 1.0, 1.04);
    thighPivot.add(thigh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.43, 0);
    const kneeJoint = new THREE.Mesh(new THREE.SphereGeometry(0.067, 12, 10), wadersMat);
    const shin = makeSculptedLimb(shinProfile, wadersMat, 16);
    knee.add(kneeJoint, shin);

    const ankle = new THREE.Group();
    ankle.position.set(0, -0.43, 0);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.072, 0.11, 14), bootMat);
    cuff.position.set(0, 0.02, 0);
    const footUpper = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.135, 8, 14), bootMat);
    footUpper.rotation.x = Math.PI / 2;
    footUpper.scale.set(1.06, 1.0, 0.78);
    footUpper.position.set(0, -0.03, 0.052);
    footUpper.castShadow = true;
    const sole = makeRoundedPackMesh(0.115, 0.024, 0.23, 0.02, bootSoleMat);
    sole.position.set(0, -0.066, 0.05);
    ankle.add(cuff, footUpper, sole);

    knee.add(ankle);
    thighPivot.add(knee);
    legGroup.add(thighPivot);
    hips.add(legGroup);
    legMeshes.push({ thigh: thighPivot, thighMesh: thigh, kneeJoint, shin, shinMesh: shin, ankle });
  }

  const torso = new THREE.Group();
  torso.position.set(0, 0.1, 0);
  hips.add(torso);

  const chestMesh = makeSculptedLimb(
    [[0.01, -0.02], [0.145, 0.02], [0.155, 0.11], [0.175, 0.22], [0.198, 0.34], [0.205, 0.43], [0.165, 0.49], [0.095, 0.525], [0.07, 0.555], [0.01, 0.555]],
    oceanShirtMat,
    22
  );
  chestMesh.scale.set(1.22, 1.0, 0.74);
  torso.add(chestMesh);

  const vestGroup = new THREE.Group();
  const vestShell = makeSculptedLimb(
    [[0.158, 0.04], [0.178, 0.18], [0.205, 0.33], [0.198, 0.43], [0.155, 0.49], [0.095, 0.515]],
    riverVestMat,
    20
  );
  vestShell.scale.set(1.25, 1.0, 0.78);
  const slingPack = makeRoundedPackMesh(0.24, 0.3, 0.095, 0.045, riverVestMat);
  slingPack.position.set(0, 0.27, -0.155);
  slingPack.rotation.x = 0.08;
  vestGroup.add(vestShell, slingPack);
  torso.add(vestGroup);

  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.545, 0.01);
  torso.add(headPivot);

  const neck = makeSculptedLimb([[0.064, 0], [0.054, 0.06], [0.052, 0.12]], skinMat, 14);
  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.108, 22, 18), skinMat);
  cranium.scale.set(0.88, 1.08, 0.98);
  cranium.position.set(0, 0.175, 0);
  cranium.castShadow = true;
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.111, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.6), hairMat);
  hair.scale.set(0.9, 1.05, 1.0);
  hair.position.set(0, 0.184, -0.015);
  hair.rotation.x = -0.32;
  headPivot.add(neck, cranium, hair);

  for (const lx of [-0.04, 0.04]) {
    const lens = makeRoundedPackMesh(0.058, 0.032, 0.024, 0.008, lensMat);
    lens.position.set(lx, 0.182, 0.095);
    lens.rotation.y = lx * -2.0;
    headPivot.add(lens);
  }

  const capGroup = new THREE.Group();
  const capCrown = new THREE.Mesh(new THREE.SphereGeometry(0.114, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.54), hatMat);
  capCrown.position.set(0, 0.192, -0.004);
  const capBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.12, 0.012, 20, 1, false, -0.92, 1.84), hatMat);
  capBrim.position.set(0, 0.205, 0.068);
  capBrim.rotation.x = 0.14;
  capGroup.add(capCrown, capBrim);
  headPivot.add(capGroup);

  const riverHatGroup = new THREE.Group();
  const rHatMat = new THREE.MeshStandardMaterial({ color: '#6b6346', roughness: 0.9 });
  const feltHat = makeSculptedLimb(
    [[0.215, 0.195], [0.145, 0.202], [0.106, 0.208], [0.098, 0.275], [0.072, 0.305], [0, 0.308]],
    rHatMat,
    24
  );
  const rBand = new THREE.Mesh(new THREE.TorusGeometry(0.104, 0.01, 8, 22), strapMat);
  rBand.rotation.x = Math.PI / 2;
  rBand.position.y = 0.218;
  riverHatGroup.add(feltHat, rBand);
  headPivot.add(riverHatGroup);

  const upperArmProfile = [[0.048, -0.28], [0.055, -0.15], [0.062, -0.02], [0.056, 0.03], [0.015, 0.055]];
  const forearmProfile = [[0.036, -0.26], [0.044, -0.14], [0.052, -0.02], [0.045, 0.025]];

  function createArm(side) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.178, 0.425, 0.01);
    torso.add(shoulder);
    const upper = makeSculptedLimb(upperArmProfile, oceanShirtMat, 16);
    const elbow = new THREE.Group();
    elbow.position.set(0, -0.28, 0);
    const elbowCap = new THREE.Mesh(new THREE.SphereGeometry(0.048, 12, 10), skinMat);
    const forearm = makeSculptedLimb(forearmProfile, skinMat, 14);
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.044, 12, 10), gloveMat);
    glove.position.set(0, -0.265, 0);
    elbow.add(elbowCap, forearm, glove);
    shoulder.add(upper, elbow);
    return { shoulder, elbow };
  }
  const rightArm = createArm(1);
  const leftArm = createArm(-1);

  const rodSocket = new THREE.Group();
  rodSocket.position.set(0.11, 1.31, 0.36);
  root.add(rodSocket);

  // Photorealistic Rigged Ready Player Me Characters container
  const riggedGroup = new THREE.Group();
  riggedGroup.visible = false;
  root.add(riggedGroup);

  const state = {
    root,
    fallbackGroup,
    riggedGroup,
    biome: 'ocean',
    rigged: null,
    hips,
    torso,
    headPivot,
    rightShoulder: rightArm.shoulder,
    rElbow: rightArm.elbow,
    leftShoulder: leftArm.shoulder,
    lElbow: leftArm.elbow,
    rodSocket,
    chestMesh,
    pelvisMesh,
    vestGroup,
    capGroup,
    riverHatGroup,
    legMeshes,
    materials: { oceanShirtMat, wadersMat, shortsMat, riverVestMat },
    crankAngle: 0,
    castWhipTimer: 0,
    lastPhase: 'idle',
    rigPromise: null,
  };

  state.rigPromise = loadRiggedAnglerAssets().then((assets) => {
    if (!assets) return null;
    const oceanRig = setupRiggedCharacterInstance(assets.oceanScene, assets.clips);
    const riverRig = setupRiggedCharacterInstance(assets.riverScene, assets.clips);
    riggedGroup.add(oceanRig.scene, riverRig.scene);

    state.rigged = { ocean: oceanRig, river: riverRig };
    oceanRig.scene.visible = state.biome !== 'river';
    riverRig.scene.visible = state.biome === 'river';
    fallbackGroup.visible = false;
    riggedGroup.visible = true;
    return state.rigged;
  });

  return state;
}

export function setAnglerBiomeLook(angler, biome) {
  angler.biome = biome;
  const isRiver = biome === 'river';
  angler.vestGroup.visible = isRiver;
  angler.capGroup.visible = !isRiver;
  angler.riverHatGroup.visible = isRiver;

  const shirtMap = isRiver ? getClothTexture('waders') : getClothTexture('shirt');
  angler.materials.oceanShirtMat.map = shirtMap;
  angler.materials.oceanShirtMat.needsUpdate = true;

  const legMat = isRiver ? angler.materials.wadersMat : angler.materials.shortsMat;
  angler.pelvisMesh.material = legMat;
  for (const leg of angler.legMeshes) {
    leg.thighMesh.material = legMat;
    leg.kneeJoint.material = legMat;
    leg.shinMesh.material = legMat;
    leg.ankle.visible = isRiver;
  }

  if (angler.rigged) {
    angler.rigged.ocean.scene.visible = !isRiver;
    angler.rigged.river.scene.visible = isRiver;
  }
}

export function updateAngler3D(angler, engine, dt, pointer) {
  const isFighting = engine.phase === 'fighting';
  const tensionRatio = isFighting ? Math.min(1, engine.tension / engine.maxTension) : 0;
  const charge = engine.castCharging ? engine.castPower : 0;
  const isRiver = engine.location.biome === 'river';

  if (angler.lastPhase === 'idle' && engine.phase === 'casting') {
    angler.castWhipTimer = 0.35;
  }
  angler.lastPhase = engine.phase;
  angler.castWhipTimer = Math.max(0, angler.castWhipTimer - dt);

  const cosYaw = Math.cos(engine.boatYaw || 0);
  const sinYaw = Math.sin(engine.boatYaw || 0);
  let targetYaw = 0;
  if (isFighting && engine.hookedFish) {
    const localX = (engine.hookedFish.x - engine.boatX) * cosYaw - (engine.hookedFish.z - engine.boatZ) * sinYaw;
    targetYaw = THREE.MathUtils.clamp(-localX * 0.028, -0.55, 0.55);
  } else if (engine.phase === 'idle' && pointer?.hasMoved) {
    const localX = (pointer.worldX - engine.boatX) * cosYaw - (pointer.worldZ - engine.boatZ) * sinYaw;
    targetYaw = THREE.MathUtils.clamp(-localX * 0.02, -0.45, 0.45);
  }

  const rodPitch = isFighting
    ? -0.36 - tensionRatio * 0.3
    : charge
      ? -0.68 * charge
      : angler.castWhipTimer > 0
        ? 0.35 * (angler.castWhipTimer / 0.35)
        : 0;

  if (engine.input.reeling && (engine.phase === 'waiting' || engine.phase === 'fighting')) {
    angler.crankAngle += dt * 12.5;
  }

  // Update Real Rigged Skeleton + Motion-Captured Clips when loaded!
  if (angler.rigged) {
    const rig = isRiver ? angler.rigged.river : angler.rigged.ocean;
    const hideHead = !angler.headPivot.visible;
    for (const hm of rig.headMeshes) hm.visible = !hideHead;

    let clipKey = 'idle';
    if (isRiver && engine.boatSpeed > 0.25) {
      const localVx = (engine.boatVelX || 0) * cosYaw - (engine.boatVelZ || 0) * sinYaw;
      const localVz = (engine.boatVelX || 0) * sinYaw + (engine.boatVelZ || 0) * cosYaw;
      if (Math.abs(localVz) >= Math.abs(localVx) * 0.85) {
        clipKey = localVz >= 0 ? 'walk' : 'walkBack';
      } else {
        clipKey = localVx > 0 ? 'strafeL' : 'strafeR';
      }
    }
    if (!rig.actions[clipKey]) clipKey = 'idle';

    if (clipKey !== rig.activeKey && rig.actions[clipKey]) {
      const prev = rig.actions[rig.activeKey];
      const next = rig.actions[clipKey];
      next.reset();
      next.play();
      if (prev) next.crossFadeFrom(prev, 0.22, true);
      rig.activeKey = clipKey;
    }

    const activeAct = rig.actions[rig.activeKey];
    if (activeAct) {
      activeAct.timeScale =
        rig.activeKey === 'idle' ? 1.0 : THREE.MathUtils.clamp((engine.boatSpeed || 2.5) / 2.6, 0.55, 1.35);
    }

    rig.mixer.update(dt);
    angler.root.updateMatrixWorld(true);

    // Subtle upper-spine aim toward cast / fighting fish
    const whipLean = angler.castWhipTimer > 0 ? Math.sin((angler.castWhipTimer / 0.35) * Math.PI) * 0.24 : 0;
    const braceX = isFighting ? -0.22 * tensionRatio : charge ? -0.2 * charge : whipLean;
    if (rig.bones.spine2) {
      rig.bones.spine2.rotation.x += braceX;
      rig.bones.spine2.rotation.y += targetYaw * 0.65 + engine.rodLean * 0.24;
    }
    if (rig.bones.head) {
      rig.bones.head.rotation.y += targetYaw * 0.35;
    }
    angler.root.updateMatrixWorld(true);

    // 2-bone IK pose Right Arm holding rod & Left Arm cranking spinning reel!
    const rodHoldX = -0.14 + Math.sin(targetYaw) * 0.14 + engine.rodLean * 0.12;
    const rodHoldY = 1.24 - rodPitch * 0.26;
    const rodHoldZ = 0.36;

    const rElbowLocal = new THREE.Vector3(-0.24, 1.08 - rodPitch * 0.1, 0.14);
    const rHandLocal = new THREE.Vector3(rodHoldX, rodHoldY, rodHoldZ);
    const rElbowWorld = angler.root.localToWorld(rElbowLocal.clone());
    const rHandWorld = angler.root.localToWorld(rHandLocal.clone());
    aimBoneYToWorldPoint(rig.bones.rArm, rElbowWorld);
    aimBoneYToWorldPoint(rig.bones.rForeArm, rHandWorld);

    const crankOffset = engine.input.reeling && (engine.phase === 'waiting' || engine.phase === 'fighting')
      ? { y: Math.sin(angler.crankAngle) * 0.055, z: Math.cos(angler.crankAngle) * 0.055 }
      : { y: 0, z: 0 };
    const lElbowLocal = new THREE.Vector3(0.24, 1.06, 0.14);
    const lHandLocal = new THREE.Vector3(rodHoldX + 0.08, rodHoldY - 0.05 + crankOffset.y, rodHoldZ + 0.12 + crankOffset.z);
    aimBoneYToWorldPoint(rig.bones.lArm, angler.root.localToWorld(lElbowLocal));
    aimBoneYToWorldPoint(rig.bones.lForeArm, angler.root.localToWorld(lHandLocal));

    if (rig.bones.rHand) {
      rig.bones.rHand.getWorldPosition(_vA);
      angler.root.worldToLocal(_vA);
      angler.rodSocket.position.copy(_vA);
    } else {
      angler.rodSocket.position.copy(rHandLocal);
    }
    angler.rodSocket.rotation.set(rodPitch * 0.72, targetYaw * 0.45 + engine.rodLean * 0.28, 0);
    return;
  }

  // Fallback Procedural Sculpted Angler (instant pre-load & headless Node fallback)
  const isWadingMove = isRiver && engine.boatSpeed > 0.25;
  const walkPh = engine.walkPhase || 0;
  const strideAmp = isWadingMove ? THREE.MathUtils.clamp(engine.boatSpeed / 4.2, 0.35, 1.0) : 0;
  const waterDepth = isRiver ? Math.max(0, -engine.getRiverBedHeight(engine.boatZ)) : 0;
  const kneeSink = isWadingMove ? Math.abs(Math.sin(walkPh)) * 0.032 * strideAmp : 0;
  const breath = Math.sin(engine.elapsed * 2.2) * 0.01;
  angler.hips.position.y = 0.94 + breath + kneeSink;

  const targetHipRoll = isWadingMove ? Math.sin(walkPh) * 0.048 * strideAmp : 0;
  const targetHipTwist = isWadingMove ? Math.cos(walkPh) * 0.065 * strideAmp : 0;
  angler.hips.rotation.z += (targetHipRoll - angler.hips.rotation.z) * Math.min(1, dt * 10);
  angler.hips.rotation.y += (targetHipTwist - angler.hips.rotation.y) * Math.min(1, dt * 10);

  const legDecay = Math.pow(0.002, dt);
  for (let i = 0; i < angler.legMeshes.length; i++) {
    const leg = angler.legMeshes[i];
    if (isWadingMove) {
      const ph = walkPh + i * Math.PI;
      const hipPitch = Math.sin(ph) * (0.46 - waterDepth * 0.08) * strideAmp;
      const kneeFlex = Math.max(0, -Math.cos(ph)) * (0.64 + waterDepth * 0.14) * strideAmp;
      const ankleFlex = -hipPitch * 0.35 + kneeFlex * 0.25;
      leg.thigh.rotation.x += (hipPitch - leg.thigh.rotation.x) * Math.min(1, dt * 14);
      leg.thigh.rotation.z += ((i === 0 ? -1 : 1) * 0.03 - leg.thigh.rotation.z) * Math.min(1, dt * 10);
      leg.shin.rotation.x += (kneeFlex - leg.shin.rotation.x) * Math.min(1, dt * 14);
      leg.ankle.rotation.x += (ankleFlex - leg.ankle.rotation.x) * Math.min(1, dt * 12);
    } else {
      const deckKnee = !isRiver ? 0.08 + Math.sin(engine.elapsed * 1.9) * 0.03 : 0.05;
      leg.thigh.rotation.x += (-deckKnee * 0.5 - leg.thigh.rotation.x) * Math.min(1, dt * 8);
      leg.thigh.rotation.z *= legDecay;
      leg.shin.rotation.x += (deckKnee - leg.shin.rotation.x) * Math.min(1, dt * 8);
      leg.ankle.rotation.x *= legDecay;
    }
  }

  const whipLean = angler.castWhipTimer > 0 ? Math.sin((angler.castWhipTimer / 0.35) * Math.PI) * 0.28 : 0;
  const walkLean = isWadingMove ? (0.06 + waterDepth * 0.06) * strideAmp : 0;
  const targetLean = isFighting ? -0.24 * tensionRatio : charge ? -0.24 * charge : whipLean + walkLean;
  angler.torso.rotation.x += (targetLean - angler.torso.rotation.x) * Math.min(1, dt * 10);

  const chargeTwist = charge ? -0.35 * charge : 0;
  angler.torso.rotation.y += (targetYaw + chargeTwist + engine.rodLean * 0.28 - targetHipTwist * 0.7 - angler.torso.rotation.y) * Math.min(1, dt * 8);
  angler.headPivot.rotation.y = targetYaw * 0.45;

  angler.rightShoulder.rotation.set(-0.62 + rodPitch, 0.16, -0.1);
  angler.rElbow.rotation.set(-1.15, 0, 0.15);

  if (engine.input.reeling && (engine.phase === 'waiting' || engine.phase === 'fighting')) {
    angler.leftShoulder.rotation.set(-0.72 + Math.sin(angler.crankAngle) * 0.12, -0.35, 0.12);
    angler.lElbow.rotation.set(-1.12 + Math.cos(angler.crankAngle) * 0.18, 0.2, -0.1);
  } else {
    const armSwing = isWadingMove ? Math.sin(walkPh) * 0.08 * strideAmp : 0;
    angler.leftShoulder.rotation.set(-0.65 + armSwing, -0.38, 0.14);
    angler.lElbow.rotation.set(-1.05, 0.18, -0.12);
  }

  angler.rodSocket.position.set(0.11, 1.31 - rodPitch * 0.14, 0.36);
  angler.rodSocket.rotation.set(rodPitch * 0.72, angler.torso.rotation.y * 0.5, 0);
}
