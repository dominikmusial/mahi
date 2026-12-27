import {
  LOCATIONS,
  SPECIES,
  LURES,
  RODS,
  REELS,
  LINES,
  BOATS,
  CHUM_PACK,
  MISSION_TEMPLATES,
  getGearById,
  getSceneById,
} from '../data/catalog.js';
import { sound } from '../audio/sound.js';

const STORAGE_KEY = 'mahi_indian_ocean_save_v1';

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function randRange(min, max) {
  return min + Math.random() * (max - min);
}

function pickWeighted(weightsObj) {
  const entries = Object.entries(weightsObj);
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  let r = Math.random() * total;
  for (const [id, w] of entries) {
    r -= w;
    if (r <= 0) return id;
  }
  return entries[0][0];
}

export function getTrophyTier(spec, weight) {
  if (weight >= spec.diamondWeight) return 'diamond';
  if (weight >= spec.goldWeight) return 'gold';
  if (weight >= spec.silverWeight) return 'silver';
  return 'bronze';
}

export const TROPHY_LABELS = {
  bronze: 'Brązowy',
  silver: 'Srebrny',
  gold: 'Złoty',
  diamond: 'Diamentowy Rekord',
};

export class GameEngine {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.state = this.loadState();

    this.elapsed = 0;
    this.timeOfDay = 0.28;

    this.location = LOCATIONS.find((l) => l.id === this.state.locationId) || LOCATIONS[0];
    this.boatX = 0;
    this.boatZ = 0;
    this.boatYaw = 0; // 0 faces +Z; +yaw turns left (+X), -yaw turns right (-X)
    this.boatSpeed = 0;
    this.boatVelX = 0;
    this.boatVelZ = 0;
    this.turnInput = 0;
    this.rodLean = 0;
    this.cameraMode = 'angler';
    this.cameraShake = 0;
    this.wadeTimer = 0;
    this.walkPhase = 0;
    this.lastStepFoot = 0;
    this.wakeTimer = 0;
    this.deepWaterWarned = false;

    this.phase = 'idle'; // 'idle' | 'casting' | 'waiting' | 'bite' | 'fighting' | 'caught'
    this.castCharging = false;
    this.castPower = 0.55;
    this.castChargeDir = 1;
    this.castAimTarget = { x: 0, z: 24 };

    this.lure = {
      x: 0,
      z: 18,
      depthM: 0,
      vx: 0,
      vz: 0,
      vy: 0,
      wobblePhase: 0,
      castStartX: 0,
      castStartZ: 3,
      castTargetX: 0,
      castTargetZ: 24,
      castFlightT: 0,
      castFlightDuration: 0.65,
      twitchCooldown: 0,
    };

    this.fishes = [];
    this.structures = [];
    this.baitballs = [];
    this.chums = [];
    this.particles = [];

    this.bitingFish = null;
    this.biteTimer = 0;

    this.hookedFish = null;
    this.tension = 0;
    this.maxTension = 24;
    this.overTensionTimer = 0;
    this.jumpFailTimer = 0;
    this.lastCatchResult = null;

    this.input = {
      left: false,
      right: false,
      forward: false,
      backward: false,
      reeling: false,
      sink: false,
    };

    this.loadLocation(this.location.id, false, true);
  }

  defaultState() {
    return {
      credits: 120,
      reputation: 0,
      sceneId: 'ocean',
      locationId: 'mauritius',
      unlockedLocations: ['mauritius', 'mierzawa_upper', 'soca_trenta'],
      owned: {
        rods: ['bamboo_sea'],
        reels: ['basic_spin'],
        lines: ['mono_14'],
        lures: ['feather', 'dryfly'],
        boats: ['catamaran'],
      },
      equipped: {
        rod: 'bamboo_sea',
        reel: 'basic_spin',
        line: 'mono_14',
        oceanLure: 'feather',
        riverLure: 'dryfly',
        boat: 'catamaran',
      },
      chumCount: 5,
      atlas: {},
      stats: {
        totalCaught: 0,
        totalMahi: 0,
        totalTrout: 0,
        totalReleased: 0,
        totalWeightKg: 0,
        biggestMahiKg: 0,
        biggestTroutKg: 0,
        snaps: 0,
      },
      mission: {
        templateId: MISSION_TEMPLATES[0].id,
        progress: 0,
        completedCount: 0,
      },
    };
  }

  loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return this.defaultState();
      const parsed = JSON.parse(raw);
      const def = this.defaultState();
      const merged = {
        ...def,
        ...parsed,
        owned: { ...def.owned, ...(parsed.owned || {}) },
        equipped: { ...def.equipped, ...(parsed.equipped || {}) },
        stats: { ...def.stats, ...(parsed.stats || {}) },
        atlas: parsed.atlas || {},
        mission: { ...def.mission, ...(parsed.mission || {}) },
      };

      for (const starterLoc of ['mauritius', 'mierzawa_upper', 'soca_trenta']) {
        if (!merged.unlockedLocations.includes(starterLoc)) {
          merged.unlockedLocations.push(starterLoc);
        }
      }
      if (!merged.owned.lures.includes('dryfly')) merged.owned.lures.push('dryfly');
      if (!merged.owned.lures.includes('feather')) merged.owned.lures.push('feather');
      if (merged.equipped.lure && !parsed.equipped?.oceanLure) {
        merged.equipped.oceanLure = merged.equipped.lure;
      }
      if (!MISSION_TEMPLATES.some((t) => t.id === merged.mission.templateId)) {
        merged.mission.templateId = MISSION_TEMPLATES[0].id;
        merged.mission.progress = 0;
      }
      return merged;
    } catch {
      return this.defaultState();
    }
  }

  saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore storage quota errors
    }
  }

  resetProgress() {
    const currentScene = this.state.sceneId;
    this.state = this.defaultState();
    this.saveState();
    this.enterScene(currentScene);
    this.notify('Rozpoczęto nową wyprawę!', 'info');
    this.callbacks.onStateChange?.();
  }

  toggleCameraMode() {
    const order = ['angler', 'fpp', 'lure'];
    const idx = order.indexOf(this.cameraMode);
    this.cameraMode = order[(idx + 1) % order.length];
    this.callbacks.onStateChange?.();
    return this.cameraMode;
  }

  getActiveLureId() {
    return this.location.biome === 'river'
      ? this.state.equipped.riverLure
      : this.state.equipped.oceanLure;
  }

  getRod() {
    return getGearById(RODS, this.state.equipped.rod);
  }
  getReel() {
    return getGearById(REELS, this.state.equipped.reel);
  }
  getLine() {
    return getGearById(LINES, this.state.equipped.line);
  }
  getLure() {
    return getGearById(LURES, this.getActiveLureId());
  }
  getBoat() {
    return getGearById(BOATS, this.state.equipped.boat);
  }

  getEffectiveMaxTension() {
    const rod = this.getRod();
    const line = this.getLine();
    return Math.round((rod.maxTension * 0.55 + line.maxKg * 0.85) * 10) / 10;
  }

  getMaxCastDistanceM() {
    const rod = this.getRod();
    const lure = this.getLure();
    const cap = this.location.maxCastM || 56;
    return Math.min(cap, (24 + rod.castPower * 18) * lure.castWeight);
  }

  getRiverBedHeight(z) {
    if (z <= 0) {
      return Math.min(1.5, -z * 0.14);
    }
    if (z <= 12) {
      return -z * 0.082; // Gentle shallow wading shelf down to ~0.98m waist-deep!
    }
    return Math.max(-(this.location.visualBottomM || 6.5), -0.98 - (z - 12) * 0.55);
  }

  getWaveOffset3D(x, z) {
    if (this.location.biome === 'river') {
      return (
        Math.sin(x * 0.42 - this.elapsed * 4.2 + z * 0.28) * 0.12 +
        Math.cos(z * 0.55 - this.elapsed * 2.6) * 0.08
      );
    }
    const squallBoost = this.timeOfDay > 0.7 ? 1.35 : 1.0;
    return (
      (Math.sin(x * 0.14 + z * 0.11 + this.elapsed * 2.0) * 0.26 +
        Math.cos(x * 0.08 - z * 0.19 + this.elapsed * 1.4) * 0.16) *
      squallBoost
    );
  }

  getAimWorldTarget(pointer) {
    const maxD = this.getMaxCastDistanceM();
    const isRiver = this.location.biome === 'river';
    if (pointer?.hoverOnWater && typeof pointer.worldX === 'number' && typeof pointer.worldZ === 'number') {
      const dx = pointer.worldX - this.boatX;
      const dz = pointer.worldZ - this.boatZ;
      const dist = Math.hypot(dx, dz);
      const minDist = 4.5;
      const scale = dist > maxD ? maxD / dist : dist < minDist ? minDist / Math.max(0.1, dist) : 1;
      const tx = clamp(this.boatX + dx * scale, -this.location.worldHalfWidth + 4, this.location.worldHalfWidth - 4);
      const tz = isRiver
        ? clamp(this.boatZ + dz * scale, 2.5, 35)
        : clamp(this.boatZ + dz * scale, -60, 120);
      return { x: tx, z: tz };
    }

    const power = this.castCharging ? this.castPower : 0.6;
    const dist = 8 + power * (maxD - 8);
    const castYaw = this.boatYaw + this.rodLean * 0.25;
    const tx = clamp(this.boatX + Math.sin(castYaw) * dist, -this.location.worldHalfWidth + 4, this.location.worldHalfWidth - 4);
    const tz = isRiver
      ? clamp(this.boatZ + Math.cos(castYaw) * dist, 3.0, 35)
      : clamp(this.boatZ + Math.cos(castYaw) * dist, -60, 120);
    return { x: tx, z: tz };
  }

  enterScene(sceneId) {
    const scene = getSceneById(sceneId);
    this.state.sceneId = scene.id;
    const sameSceneLoc = LOCATIONS.find(
      (l) => l.sceneId === scene.id && l.id === this.state.locationId
    );
    const targetLocId = sameSceneLoc ? sameSceneLoc.id : scene.defaultLocationId;
    this.loadLocation(targetLocId, true, false);
    this.notify(`Wybrano łowisko: ${scene.title}`, 'info');
  }

  loadLocation(locationId, resetPhase = true, silent = false) {
    const loc = LOCATIONS.find((l) => l.id === locationId) || LOCATIONS[0];
    this.location = loc;
    this.state.locationId = loc.id;
    this.state.sceneId = loc.sceneId;
    this.boatX = 0;
    this.boatZ = loc.biome === 'river' ? -0.6 : 0; // Start at gravel water's edge on rivers!
    this.boatYaw = 0;
    this.boatSpeed = 0;
    this.boatVelX = 0;
    this.boatVelZ = 0;
    this.deepWaterWarned = false;

    if (resetPhase) {
      this.phase = 'idle';
      this.hookedFish = null;
      this.bitingFish = null;
      this.tension = 0;
      this.castCharging = false;
      this.cameraMode = 'angler';
    }

    this.structures = [];
    const halfW = loc.worldHalfWidth;
    const minStructZ = loc.biome === 'river' ? 12 : 16;
    const maxStructZ = loc.biome === 'river' ? 32 : Math.min(64, loc.maxCastM * 0.95);
    const cfg = loc.structuresConfig || {};

    if (loc.biome === 'ocean') {
      const weedCount = cfg.weedlines || 5;
      const fadCount = cfg.fads || 2;
      const total = weedCount + fadCount;
      const span = (halfW * 1.65) / Math.max(1, total);
      let fadsLeft = fadCount;
      for (let i = 0; i < total; i++) {
        const bx = -halfW * 0.82 + span * (i + 0.5) + randRange(-8, 8);
        const bz = randRange(minStructZ, maxStructZ);
        const isFad = fadsLeft > 0 && (i % 2 === 1 || i >= weedCount);
        if (isFad) {
          fadsLeft--;
          this.structures.push({ type: 'fad', x: bx, z: bz, radiusM: 2.2 });
        } else {
          this.structures.push({ type: 'weedline', x: bx, z: bz, radiusM: 4.5 });
        }
      }
    } else {
      const logCount = cfg.logs || 4;
      const boulderCount = cfg.boulders || 5;
      const total = logCount + boulderCount;
      const span = (halfW * 1.65) / Math.max(1, total);
      let bouldersLeft = boulderCount;
      for (let i = 0; i < total; i++) {
        const bx = -halfW * 0.82 + span * (i + 0.5) + randRange(-6, 6);
        const bz = randRange(minStructZ, maxStructZ);
        const isBoulder = bouldersLeft > 0 && (i % 2 === 0 || i >= logCount);
        if (isBoulder) {
          bouldersLeft--;
          this.structures.push({ type: 'boulder', x: bx, z: bz, radiusM: randRange(1.4, 2.3) });
        } else {
          this.structures.push({ type: 'log', x: bx, z: bz, radiusM: randRange(1.8, 2.6) });
        }
      }
    }

    this.baitballs = [];
    const ballCount = loc.baitballCount || 3;
    for (let i = 0; i < ballCount; i++) {
      this.baitballs.push({
        x: randRange(-halfW * 0.7, halfW * 0.7),
        z: randRange(minStructZ, maxStructZ),
        depthM: loc.biome === 'river' ? 0.5 : randRange(2, 8),
        vx: loc.biome === 'river' ? randRange(-0.8, 0.8) : randRange(-1.4, 1.4),
      });
    }

    this.fishes = [];
    this.chums = [];
    this.particles = [];

    for (let i = 0; i < loc.maxFish; i++) {
      this.fishes.push(this.spawnFish(false));
    }

    if (!silent) {
      this.saveState();
      this.callbacks.onStateChange?.();
      this.callbacks.onPhaseChange?.(this.phase);
    }
  }

  spawnFish(awayFromBoat = true) {
    const loc = this.location;
    const speciesId = pickWeighted(loc.spawnWeights);
    const spec = SPECIES[speciesId];

    const u = Math.pow(Math.random(), 1.35);
    const weight = Math.round((spec.minWeight + (spec.maxWeight - spec.minWeight) * u) * 100) / 100;
    const length = Math.round(spec.minLength + (spec.maxLength - spec.minLength) * u);

    const halfW = loc.worldHalfWidth;
    const minZ = loc.biome === 'river' ? 9 : 8;
    const maxZ = loc.biome === 'river' ? 34 : Math.min(72, loc.maxCastM * 1.1);

    let x = randRange(-halfW + 8, halfW - 8);
    let z = randRange(minZ, maxZ);

    if ((spec.isMahi || spec.isTrout) && Math.random() < 0.74 && this.structures.length > 0) {
      const s = this.structures[Math.floor(Math.random() * this.structures.length)];
      x = clamp(s.x + (loc.biome === 'river' ? randRange(1.5, 8) : randRange(-8, 10)), -halfW + 6, halfW - 6);
      z = clamp(s.z + randRange(-5, 5), minZ, maxZ);
    } else if (spec.preferredStructures.includes('baitball') && this.baitballs.length > 0 && Math.random() < 0.6) {
      const b = this.baitballs[Math.floor(Math.random() * this.baitballs.length)];
      x = clamp(b.x + randRange(-8, 8), -halfW + 6, halfW - 6);
      z = clamp(b.z + randRange(-5, 5), minZ, maxZ);
    }

    if (awayFromBoat && Math.hypot(x - this.boatX, z - this.boatZ) < 16) {
      x = clamp(this.boatX + (this.boatX < 0 ? 28 : -28), -halfW + 6, halfW - 6);
    }

    const maxAllowedDepth = Math.max(1.2, loc.maxDepthM - 0.8);
    const depthM = clamp(randRange(spec.depthMin, Math.min(spec.depthMax, maxAllowedDepth)), 0.6, maxAllowedDepth);
    const sizeNorm = (weight - spec.minWeight) / Math.max(0.1, spec.maxWeight - spec.minWeight);
    const baseScale =
      spec.shape === 'flying'
        ? 0.75
        : spec.biome === 'river'
          ? 0.68 + sizeNorm * 0.42
          : 0.78 + sizeNorm * 0.45;

    return {
      uid: Math.random().toString(36).slice(2, 9),
      speciesId,
      weight,
      length,
      visualScale: baseScale,
      x,
      z,
      homeX: x,
      homeZ: z,
      depthM,
      vx: loc.biome === 'river' ? -randRange(0.8, 1.8) : (Math.random() < 0.5 ? -1 : 1) * randRange(1.8, 3.6),
      vz: randRange(-1.0, 1.0),
      vy: 0,
      state: 'patrol',
      animPhase: Math.random() * Math.PI * 2,
      excitedTimer: 0,
      cooldown: 0,
      isJumping: false,
      jumpCooldown: randRange(2.2, 4.5),
      runTimer: randRange(0.8, 2.0),
      runBurst: false,
      stamina: spec.staminaBase * (0.85 + sizeNorm * 0.45),
      maxStamina: spec.staminaBase * (0.85 + sizeNorm * 0.45),
    };
  }

  // --- Player Actions ---

  beginCastCharge(pointer) {
    if (this.phase !== 'idle') return;
    sound.unlockAndStartAmbient();
    this.castCharging = true;
    this.castPower = 0.28;
    this.castChargeDir = 1;
    this.castAimTarget = this.getAimWorldTarget(pointer);
  }

  releaseCast(pointer) {
    if (!this.castCharging || this.phase !== 'idle') return;
    this.castCharging = false;

    const target = pointer?.hoverOnWater ? this.getAimWorldTarget(pointer) : this.getAimWorldTarget(null);
    const startX = this.boatX + Math.sin(this.boatYaw) * 2.0;
    const startZ = this.boatZ + Math.cos(this.boatYaw) * 2.0;

    const dist = Math.hypot(target.x - startX, target.z - startZ);
    this.lure = {
      x: startX,
      z: startZ,
      depthM: -2.0,
      vx: 0,
      vz: 0,
      vy: 0,
      wobblePhase: 0,
      castStartX: startX,
      castStartZ: startZ,
      castTargetX: target.x,
      castTargetZ: target.z,
      castFlightT: 0,
      castFlightDuration: clamp(0.36 + dist / 88, 0.4, 0.88),
      twitchCooldown: 0,
    };

    this.phase = 'casting';
    sound.playCast();
    this.callbacks.onPhaseChange?.(this.phase);
  }

  twitchLure() {
    if (this.phase !== 'waiting') return;
    if (this.lure.twitchCooldown > 0) return;

    this.lure.twitchCooldown = 0.40;
    const dx = this.boatX - this.lure.x;
    const dz = this.boatZ - this.lure.z;
    const dist = Math.max(0.1, Math.hypot(dx, dz));
    const lureDef = this.getLure();

    this.lure.vx += (dx / dist) * 5.6;
    this.lure.vz += (dz / dist) * 5.6;
    this.lure.vy -= lureDef.id === 'jig' || lureDef.id === 'nymph' ? 3.8 : 2.2;

    if (this.lure.depthM < 1.5 || lureDef.surfaceBias > 0.7) {
      sound.playPopper();
      this.spawnRing(this.lure.x, this.lure.z, 2.5);
      this.spawnSplash(this.lure.x, this.lure.z, 0, 7);
    } else {
      sound.playTone(340, 520, 0.06, 'sine', 0.06);
    }

    const pulseRadiusM = (lureDef.attractRadius / 10) * 1.5;
    for (const f of this.fishes) {
      if (f.cooldown > 0) continue;
      const d = Math.hypot(f.x - this.lure.x, f.z - this.lure.z, f.depthM - this.lure.depthM);
      if (d <= pulseRadiusM) {
        const spec = SPECIES[f.speciesId];
        const affinity = spec.lureAffinity[lureDef.id] || 1.0;
        if (Math.random() < 0.8 * affinity) {
          f.state = 'curious';
          f.excitedTimer = Math.max(f.excitedTimer, 4.8);
        }
      }
    }
  }

  reelInImmediately() {
    if (this.phase === 'waiting' || this.phase === 'casting') {
      this.phase = 'idle';
      this.notify('Zestaw zwinięty.', 'info');
      this.callbacks.onPhaseChange?.(this.phase);
    }
  }

  attemptHookset() {
    if (this.phase !== 'bite' || !this.bitingFish) return false;
    const perfect = this.biteTimer > 0.55;
    const fish = this.bitingFish;
    this.bitingFish = null;

    const idx = this.fishes.indexOf(fish);
    if (idx !== -1) this.fishes.splice(idx, 1);

    fish.state = 'fighting';
    fish.isJumping = false;
    fish.jumpCooldown = randRange(0.65, 1.35);
    fish.runTimer = randRange(0.7, 1.5);
    fish.runBurst = true;
    if (perfect) {
      fish.stamina = Math.max(12, fish.stamina * 0.82);
    }

    this.hookedFish = fish;
    this.maxTension = this.getEffectiveMaxTension();
    this.tension = this.maxTension * (perfect ? 0.36 : 0.44);
    this.overTensionTimer = 0;
    this.jumpFailTimer = 0;
    this.cameraShake = 0.25;
    this.phase = 'fighting';

    sound.playHookset(perfect);
    this.spawnSplash(fish.x, fish.z, Math.max(0, fish.depthM), 14);
    this.spawnRing(fish.x, fish.z, 2.8);
    this.notify(perfect ? 'PERFEKCYJNE ZACIĘCIE!' : 'Ryba zacięta! Uważaj na wyskoki!', perfect ? 'trophy' : 'info');

    this.callbacks.onPhaseChange?.(this.phase);
    return true;
  }

  dropChum() {
    const scene = getSceneById(this.location.sceneId);
    if (this.state.chumCount <= 0) {
      this.notify(`Brak zanęty (${scene.chumName})! Uzupełnij w Sklepie.`, 'warn');
      return false;
    }
    sound.unlockAndStartAmbient();
    this.state.chumCount -= 1;
    sound.playChum();

    const isRiver = this.location.biome === 'river';
    const baseZ = this.phase === 'waiting' ? this.lure.z : this.boatZ + Math.cos(this.boatYaw) * 12;
    const baseX = this.phase === 'waiting' ? this.lure.x : this.boatX + Math.sin(this.boatYaw) * 12;

    for (let i = 0; i < 16; i++) {
      this.chums.push({
        x: baseX + randRange(-5, 5),
        z: clamp(baseZ + randRange(-4, 4), 4, 65),
        depthM: isRiver ? randRange(0.1, 0.5) : randRange(0.2, 1.4),
        vx: isRiver ? randRange(1.2, 2.4) : randRange(-0.8, 0.8),
        vz: randRange(-0.6, 0.6),
        vy: isRiver ? randRange(0.05, 0.25) : randRange(0.8, 1.6),
        rot: randRange(0, Math.PI),
        life: randRange(9, 14),
      });
    }
    this.spawnSplash(baseX, baseZ, 0, 7);
    this.notify(`${scene.chumIcon} ${isRiver ? 'Wypuszczono rój jętek nad wodę!' : 'Zanęcono sardynkami!'}`, 'info');

    for (const f of this.fishes) {
      const dist = Math.hypot(f.x - baseX, f.z - baseZ);
      if (dist < 40) {
        f.excitedTimer = 11.0;
        const spec = SPECIES[f.speciesId];
        if ((spec.isMahi || spec.isTrout) && dist > 10) {
          f.homeX = clamp(baseX + randRange(-10, 10), -this.location.worldHalfWidth + 6, this.location.worldHalfWidth - 6);
          f.homeZ = clamp(baseZ + randRange(-6, 6), 6, 56);
        }
      }
    }

    this.saveState();
    this.callbacks.onStateChange?.();
    return true;
  }

  resolveCatch(action) {
    if (this.phase !== 'caught' || !this.lastCatchResult) return;
    const { spec, creditsEarned, repEarned, tier } = this.lastCatchResult;

    if (action === 'sell') {
      this.state.credits += creditsEarned;
      this.state.reputation += repEarned;
      this.notify(`Zachowano / sprzedano: ${spec.shortName} (+${creditsEarned} Cr, +${repEarned} Rep)`, 'success');
    } else {
      const ecoRep = Math.round(repEarned * 1.8 + 8);
      const ecoCredits = Math.round(creditsEarned * 0.25);
      this.state.credits += ecoCredits;
      this.state.reputation += ecoRep;
      this.state.stats.totalReleased += 1;

      const entry = this.state.atlas[spec.id];
      if (entry) entry.releasedCount = (entry.releasedCount || 0) + 1;

      if (spec.id === 'flying_fish' || spec.isMahi || spec.isTrout) {
        for (const f of this.fishes) {
          if (Math.hypot(f.x - this.boatX, f.z - this.boatZ) < 30) f.excitedTimer = 8;
        }
      }

      this.updateMission('release_any', 1);
      this.notify(`Wypuszczono ${spec.shortName} (No-Kill)! (+${ecoRep} Rep, +${ecoCredits} Cr)`, 'success');
    }

    this.updateMission('catch_any', 1);
    if (spec.isMahi || spec.id === 'marble_trout' || spec.id === 'marble_royal' || spec.id === 'brown_trout' || spec.id === 'brown_trophy') {
      this.updateMission('catch_star', 1);
    }
    if (['silver', 'gold', 'diamond'].includes(tier)) {
      this.updateMission('catch_silver_plus', 1);
    }
    const activeLureId = this.getActiveLureId();
    if (activeLureId === 'popper' || activeLureId === 'feather' || activeLureId === 'dryfly') {
      this.updateMission('catch_surface', 1);
    }

    this.lastCatchResult = null;
    this.hookedFish = null;
    this.phase = 'idle';
    this.saveState();
    this.callbacks.onStateChange?.();
    this.callbacks.onPhaseChange?.(this.phase);
  }

  updateMission(type, amount) {
    const m = this.state.mission;
    const tpl = MISSION_TEMPLATES.find((t) => t.id === m.templateId);
    if (!tpl || tpl.type !== type) return;
    m.progress += amount;
    if (m.progress >= tpl.target) {
      this.state.credits += tpl.rewardCredits;
      this.state.reputation += tpl.rewardRep;
      m.completedCount = (m.completedCount || 0) + 1;
      const nextIdx = (MISSION_TEMPLATES.indexOf(tpl) + 1) % MISSION_TEMPLATES.length;
      m.templateId = MISSION_TEMPLATES[nextIdx].id;
      m.progress = 0;
      this.notify(
        `Zlecenie ukończone: "${tpl.title}"! Nagroda: +${tpl.rewardCredits} Cr, +${tpl.rewardRep} Rep`,
        'trophy'
      );
    }
  }

  // --- Store & Equipment ---

  buyOrEquipGear(category, id) {
    const lists = { rods: RODS, reels: REELS, lines: LINES, lures: LURES, boats: BOATS };
    const equippedKeys = { rods: 'rod', reels: 'reel', lines: 'line', boats: 'boat' };
    const list = lists[category];
    const item = list?.find((x) => x.id === id);
    if (!item) return { ok: false, reason: 'Nieznany przedmiot' };

    const eqKey =
      category === 'lures'
        ? item.biome === 'river'
          ? 'riverLure'
          : 'oceanLure'
        : equippedKeys[category];

    const owned = this.state.owned[category];
    if (owned.includes(id)) {
      this.state.equipped[eqKey] = id;
      this.saveState();
      this.callbacks.onStateChange?.();
      return { ok: true, equipped: true };
    }

    if (this.state.reputation < item.minRep) {
      return { ok: false, reason: `Wymaga ${item.minRep} Rep` };
    }
    if (this.state.credits < item.cost) {
      return { ok: false, reason: `Brakuje ${item.cost - this.state.credits} Cr` };
    }

    this.state.credits -= item.cost;
    owned.push(id);
    this.state.equipped[eqKey] = id;
    if (category === 'boats') {
      this.state.chumCount = Math.max(this.state.chumCount, item.maxChum);
    }
    this.saveState();
    this.callbacks.onStateChange?.();
    return { ok: true, bought: true };
  }

  buyChum() {
    const boat = this.getBoat();
    if (this.state.chumCount >= boat.maxChum) {
      return { ok: false, reason: 'Zapas zanęty jest pełny' };
    }
    if (this.state.credits < CHUM_PACK.cost) {
      return { ok: false, reason: `Potrzeba ${CHUM_PACK.cost} Cr` };
    }
    this.state.credits -= CHUM_PACK.cost;
    this.state.chumCount = Math.min(boat.maxChum, this.state.chumCount + CHUM_PACK.amount);
    this.saveState();
    this.callbacks.onStateChange?.();
    return { ok: true };
  }

  unlockOrTravelLocation(locationId) {
    const loc = LOCATIONS.find((l) => l.id === locationId);
    if (!loc) return { ok: false };
    if (this.state.unlockedLocations.includes(locationId)) {
      this.loadLocation(locationId, true, false);
      this.notify(`Przeniesiono na łowisko: ${loc.name} (${loc.region})`, 'info');
      return { ok: true };
    }
    if (this.state.reputation < loc.minRep) {
      return { ok: false, reason: `Wymaga ${loc.minRep} Rep` };
    }
    if (this.state.credits < loc.unlockCost) {
      return { ok: false, reason: `Potrzeba ${loc.unlockCost} Cr` };
    }
    this.state.credits -= loc.unlockCost;
    this.state.unlockedLocations.push(locationId);
    this.loadLocation(locationId, true, false);
    this.notify(`Odblokowano nowe łowisko: ${loc.name}!`, 'trophy');
    return { ok: true };
  }

  // --- Main Frame Update ---

  update(dt) {
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));
    this.elapsed += clampedDt;
    this.timeOfDay = (this.timeOfDay + clampedDt / 260) % 1;
    this.cameraShake = Math.max(0, this.cameraShake - clampedDt * 1.4);

    this.updateVesselOrWading(clampedDt);
    this.updateCharge(clampedDt);
    this.updateBaitballsAndChum(clampedDt);
    this.updateParticles(clampedDt);

    if (this.phase === 'casting') {
      this.updateCasting(clampedDt);
    } else if (this.phase === 'waiting') {
      this.updateWaitingLure(clampedDt);
    } else if (this.phase === 'bite') {
      this.updateBite(clampedDt);
    } else if (this.phase === 'fighting') {
      this.updateFight(clampedDt);
    }

    this.updateFishes(clampedDt);
    this.maintainFishPopulation();
  }

  updateVesselOrWading(dt) {
    const boat = this.getBoat();
    const isRiver = this.location.biome === 'river';
    const halfW = this.location.worldHalfWidth;

    const steer = (this.input.left ? 1 : 0) - (this.input.right ? 1 : 0); // +1 = screen left, -1 = screen right
    const throttle = (this.input.forward ? 1 : 0) - (this.input.backward ? 1 : 0);

    if (this.phase === 'fighting') {
      this.rodLean = this.rodLean + (steer - this.rodLean) * Math.min(1, dt * 8);
      this.boatSpeed *= Math.pow(0.04, dt);
      this.boatVelX *= Math.pow(0.04, dt);
      this.boatVelZ *= Math.pow(0.04, dt);
      this.turnInput = 0;
      return;
    }

    this.rodLean *= Math.pow(0.08, dt);

    if (isRiver) {
      // Natural river locomotion: hydrodynamic water drag + smooth turn-into-stride + step splashes!
      const waterDepth = Math.max(0, -this.getRiverBedHeight(this.boatZ));
      const depthDrag = clamp(1 - waterDepth * 0.56, 0.42, 1.0); // Waist-deep wading is ~2.3x heavier than dry bank!
      const baseWalk = (4.35 + (boat.speed - 175) * 0.01) * depthDrag;

      // Normalize diagonal movement so diagonal speed isn't sqrt(2) faster
      const mag = Math.hypot(steer, throttle) || 1;
      const targetVx = (steer / mag) * (steer || throttle ? baseWalk : 0);
      const targetVz = (throttle / mag) * (steer || throttle ? baseWalk : 0);
      const accelRate = waterDepth > 0.15 ? 6.2 : 10.5;
      this.boatVelX += (targetVx - this.boatVelX) * Math.min(1, dt * accelRate);
      this.boatVelZ += (targetVz - this.boatVelZ) * Math.min(1, dt * accelRate);

      this.boatSpeed = Math.hypot(this.boatVelX, this.boatVelZ);
      if (this.boatSpeed > 0.25) {
        // Subtle natural body turn toward walk direction while keeping stream visibility
        const moveYaw = clamp(Math.atan2(this.boatVelX, Math.max(0.8, Math.abs(this.boatVelZ) + 1.4)), -0.78, 0.78);
        this.boatYaw += (moveYaw - this.boatYaw) * Math.min(1, dt * 6.5);
        this.walkPhase += dt * (3.6 + this.boatSpeed * 1.15);

        const stepIdx = Math.floor(this.walkPhase / Math.PI);
        if (stepIdx !== this.lastStepFoot) {
          this.lastStepFoot = stepIdx;
          if (this.boatZ > 0.1) {
            const footSide = stepIdx % 2 === 0 ? -0.14 : 0.14;
            this.spawnRing(this.boatX + footSide, this.boatZ, 1.25 + waterDepth * 0.5);
            this.spawnSplash(this.boatX + footSide, this.boatZ, 0, Math.round(3 + waterDepth * 4));
            sound.playTone(170 - waterDepth * 45, 95, 0.08, 'triangle', 0.045);
          }
        }
      } else {
        this.boatYaw *= Math.pow(0.08, dt);
      }

      this.boatX = clamp(this.boatX + this.boatVelX * dt, -halfW + 8, halfW - 8);
      const nextZ = this.boatZ + this.boatVelZ * dt;
      if (nextZ > 11.0 && !this.deepWaterWarned) {
        this.deepWaterWarned = true;
        this.notify('Głębszy nurt! Dalej brodzić nie można.', 'info');
      } else if (nextZ < 9.0) {
        this.deepWaterWarned = false;
      }
      this.boatZ = clamp(nextZ, -4.5, 11.0);
    } else {
      // Ocean 360° Sportfishing Boat! W/S forward/reverse, A/D steer heading!
      const maxBoatSpeed = boat.speed / 10; // ~17.5 to 31.5 m/s
      const targetSpeed = throttle > 0 ? maxBoatSpeed : throttle < 0 ? -maxBoatSpeed * 0.55 : 0;
      this.boatSpeed += (targetSpeed - this.boatSpeed) * Math.min(1, dt * 3.4);

      const turnRate = 1.15;
      this.turnInput = steer;
      this.boatYaw += steer * turnRate * dt;

      this.boatVelX = Math.sin(this.boatYaw) * this.boatSpeed;
      this.boatVelZ = Math.cos(this.boatYaw) * this.boatSpeed;

      this.boatX = clamp(this.boatX + this.boatVelX * dt, -halfW + 10, halfW - 10);
      this.boatZ = clamp(this.boatZ + this.boatVelZ * dt, -22, 72);

      // Twin outboard wake foam behind stern!
      if (Math.abs(this.boatSpeed) > 1.8) {
        this.wakeTimer -= dt;
        if (this.wakeTimer <= 0) {
          this.wakeTimer = 0.09;
          const sternX = this.boatX - Math.sin(this.boatYaw) * 3.8;
          const sternZ = this.boatZ - Math.cos(this.boatYaw) * 3.8;
          this.spawnRing(sternX, sternZ, 1.8);
          this.spawnSplash(sternX, sternZ, 0, 2);
        }
      }
    }
  }

  updateCharge(dt) {
    if (!this.castCharging) return;
    this.castPower += this.castChargeDir * dt * 0.95;
    if (this.castPower >= 1) {
      this.castPower = 1;
      this.castChargeDir = -1;
    } else if (this.castPower <= 0.25) {
      this.castPower = 0.25;
      this.castChargeDir = 1;
    }
  }

  updateBaitballsAndChum(dt) {
    const halfW = this.location.worldHalfWidth;
    for (const b of this.baitballs) {
      b.x += b.vx * dt;
      if (b.x < -halfW + 14 || b.x > halfW - 14) b.vx *= -1;
    }

    for (let i = this.chums.length - 1; i >= 0; i--) {
      const c = this.chums[i];
      c.life -= dt;
      c.x += (c.vx + this.location.currentSpeed * 0.45) * dt;
      c.z += c.vz * dt;
      c.depthM = Math.min(this.location.maxDepthM - 0.8, c.depthM + c.vy * dt);
      c.rot += dt * 1.6;
      if (c.life <= 0) this.chums.splice(i, 1);
    }
  }

  updateCasting(dt) {
    const L = this.lure;
    L.castFlightT += dt / L.castFlightDuration;
    if (L.castFlightT >= 1) {
      L.x = L.castTargetX;
      L.z = L.castTargetZ;
      L.depthM = this.getLure().surfaceBias > 0.85 ? 0.16 : 0.35;
      L.vx = 0;
      L.vz = 0;
      L.vy = 0.8;
      this.phase = 'waiting';
      sound.playSplash(this.location.biome === 'river' ? 0.55 : 0.95);
      this.spawnSplash(L.x, L.z, 0, this.location.biome === 'river' ? 8 : 14);
      this.spawnRing(L.x, L.z, 2.5);
      this.callbacks.onPhaseChange?.(this.phase);
      return;
    }
    const t = L.castFlightT;
    L.x = L.castStartX + (L.castTargetX - L.castStartX) * t;
    L.z = L.castStartZ + (L.castTargetZ - L.castStartZ) * t;
    L.depthM = -4.8 * Math.sin(t * Math.PI) - (1 - t) * 1.6;
  }

  updateWaitingLure(dt) {
    const L = this.lure;
    const lureDef = this.getLure();
    const reel = this.getReel();
    const line = this.getLine();
    const isRiver = this.location.biome === 'river';
    L.twitchCooldown = Math.max(0, L.twitchCooldown - dt);

    const dxToBoat = this.boatX - L.x;
    const dzToBoat = this.boatZ - L.z;
    const distXZ = Math.hypot(dxToBoat, dzToBoat);

    const currentDrift = this.location.currentSpeed * (isRiver ? 0.65 : 0.15);
    L.vx += (currentDrift - L.vx) * Math.min(1, dt * 2.4);
    L.vz *= Math.pow(0.18, dt);

    const isDiver = lureDef.id === 'wobbler' || lureDef.id === 'spinner' || lureDef.id === 'squid';
    const isFloater = lureDef.id === 'dryfly' || lureDef.id === 'popper';

    if (this.input.reeling) {
      const pullSpeed = (reel.reelSpeed / 12) * (isRiver ? 0.88 : 1.08);
      const dirX = dxToBoat / Math.max(0.1, distXZ);
      const dirZ = dzToBoat / Math.max(0.1, distXZ);
      L.vx += (dirX * pullSpeed - L.vx) * Math.min(1, dt * 6);
      L.vz += (dirZ * pullSpeed - L.vz) * Math.min(1, dt * 6);
      L.wobblePhase += dt * 18;

      if (isFloater) {
        L.vy += (-3.5 - L.vy) * Math.min(1, dt * 6);
        if (L.depthM < 0.7 && Math.random() < dt * 5.0) {
          this.spawnRing(L.x, L.z, 1.6);
        }
      } else if (isDiver) {
        const targetDive = lureDef.id === 'squid' ? 3.2 : 1.8;
        L.vy += ((targetDive - L.depthM) * 2.2 - L.vy) * Math.min(1, dt * 4);
      } else {
        L.vy += (-1.8 - L.vy) * Math.min(1, dt * 5);
      }

      if (distXZ < 4.2 && L.depthM < 2.2) {
        this.phase = 'idle';
        this.callbacks.onPhaseChange?.(this.phase);
        return;
      }
    } else {
      const sinkBoost = this.input.sink ? 12 : 0;
      if (isFloater) {
        L.vy += ((0.16 + sinkBoost * 0.1 - L.depthM) * 4.5 - L.vy) * Math.min(1, dt * 5);
      } else if (isDiver) {
        const suspendD = lureDef.id === 'squid' ? 2.2 : 0.9;
        L.vy += ((suspendD + sinkBoost - L.depthM) * 0.8 - L.vy) * Math.min(1, dt * 3);
      } else {
        const naturalTargetSink = lureDef.sinkRate * (isRiver ? 0.14 : 0.22);
        L.vy += ((naturalTargetSink + sinkBoost) * 0.25 - L.vy) * Math.min(1, dt * 3);
      }
    }

    // Trolling behind moving boat!
    if (Math.hypot(this.boatVelX, this.boatVelZ) > 1.5 && distXZ > 8) {
      L.vx += (this.boatVelX * 0.75 - L.vx) * Math.min(1, dt * 2.5);
      L.vz += (this.boatVelZ * 0.75 - L.vz) * Math.min(1, dt * 2.5);
    }

    const halfW = this.location.worldHalfWidth;
    const minZ = isRiver ? Math.max(2, this.boatZ + 2) : -70;
    const maxZ = isRiver ? 35.5 : 130;
    L.x = clamp(L.x + L.vx * dt, -halfW + 3, halfW - 3);
    L.z = clamp(L.z + L.vz * dt, minZ, maxZ);

    const newDist = Math.hypot(L.x - this.boatX, L.z - this.boatZ);
    if (newDist > line.lengthM) {
      const ratio = line.lengthM / newDist;
      L.x = this.boatX + (L.x - this.boatX) * ratio;
      L.z = this.boatZ + (L.z - this.boatZ) * ratio;
    }

    const minDepth = isFloater ? 0.14 : 0.4;
    L.depthM = clamp(L.depthM + L.vy * dt, minDepth, Math.max(1.0, this.location.maxDepthM - 0.8));
  }

  updateBite(dt) {
    this.biteTimer -= dt;
    if (this.bitingFish) {
      this.bitingFish.x = this.lure.x;
      this.bitingFish.z = this.lure.z;
      this.bitingFish.depthM = this.lure.depthM;
    }
    if (this.biteTimer <= 0) {
      if (this.bitingFish) {
        this.bitingFish.state = 'patrol';
        this.bitingFish.cooldown = 6;
        this.bitingFish.vx = (Math.random() < 0.5 ? -1 : 1) * 7;
      }
      this.bitingFish = null;
      this.phase = 'waiting';
      this.notify('Ryba wypluła przynętę! Kliknij lub naciśnij Spację zaraz po braniu.', 'warn');
      this.callbacks.onPhaseChange?.(this.phase);
    }
  }

  updateFight(dt) {
    const fish = this.hookedFish;
    if (!fish) {
      this.phase = 'idle';
      this.callbacks.onPhaseChange?.(this.phase);
      return;
    }
    const spec = SPECIES[fish.speciesId];
    const rod = this.getRod();
    const reel = this.getReel();
    const line = this.getLine();
    const boat = this.getBoat();
    const isRiver = this.location.biome === 'river';
    const speedM = spec.speed / 13;

    fish.runTimer -= dt;
    if (fish.stamina <= 0) {
      fish.runBurst = false;
    } else if (fish.runTimer <= 0) {
      fish.runBurst = !fish.runBurst;
      fish.runTimer = fish.runBurst ? randRange(1.0, 2.2) : randRange(1.1, 2.0);
      if (fish.runBurst && Math.random() < 0.65) {
        const dx = fish.x - this.boatX;
        const dz = fish.z - this.boatZ;
        const angleJitter = randRange(-0.6, 0.6);
        const dirAngle = Math.atan2(dz, dx) + angleJitter;
        fish.vx = Math.cos(dirAngle) * speedM * randRange(0.7, 1.1);
        fish.vz = Math.sin(dirAngle) * speedM * randRange(0.6, 1.0);
        this.cameraShake = Math.max(this.cameraShake, 0.14);
      }
    }

    fish.jumpCooldown -= dt;
    const maxJumpDepth = isRiver ? 4.5 : 8.5;
    if (!fish.isJumping && fish.jumpCooldown <= 0 && fish.depthM < maxJumpDepth && fish.stamina > 8) {
      if (Math.random() < spec.jumpChance) {
        fish.isJumping = true;
        fish.vy = isRiver ? -8.5 - Math.random() * 2.5 : -11.0 - Math.random() * 3.5;
        fish.depthM = Math.min(fish.depthM, 0.9);
        fish.jumpCooldown = randRange(3.5, 6.8);
        this.jumpFailTimer = 0;
        this.cameraShake = 0.22;
        sound.playJumpWarning();
        this.spawnSplash(fish.x, fish.z, 0, isRiver ? 14 : 20);
        this.spawnRing(fish.x, fish.z, 3.0);
      } else {
        fish.jumpCooldown = 2.6;
      }
    }

    const dxToBoat = this.boatX - fish.x;
    const dzToBoat = this.boatZ - fish.z;
    const distXZ = Math.max(0.1, Math.hypot(dxToBoat, dzToBoat));
    const towardX = dxToBoat / distXZ;
    const towardZ = dzToBoat / distXZ;
    const leanCounter = this.rodLean !== 0 && Math.sign(this.rodLean) !== Math.sign(fish.vx) ? 1.28 : 1.0;
    const halfW = this.location.worldHalfWidth;
    const minZ = isRiver ? 2.5 : -65;
    const maxZ = isRiver ? 35.5 : 130;

    if (fish.isJumping) {
      fish.vy += 20 * dt;
      fish.depthM += fish.vy * dt;
      fish.x = clamp(fish.x + fish.vx * 0.45 * dt, -halfW + 3, halfW - 3);
      fish.z = clamp(fish.z + fish.vz * 0.45 * dt, minZ, maxZ);

      const tensionRatio = this.tension / this.maxTension;
      if (this.input.reeling && tensionRatio > 0.66) {
        this.jumpFailTimer += dt;
        if (this.jumpFailTimer > 0.72) {
          this.loseHookedFish('Ryba zrzuciła hak podczas wyskoku! Puszczaj żyłkę w powietrzu.');
          return;
        }
      }

      if (fish.depthM >= 0.4 && fish.vy > 0) {
        fish.isJumping = false;
        fish.vy = 1.6;
        this.cameraShake = 0.18;
        sound.playSplash(isRiver ? 1.0 : 1.45);
        this.spawnSplash(fish.x, fish.z, 0, 16);
        this.spawnRing(fish.x, fish.z, 2.8);
        if (this.jumpFailTimer < 0.12) {
          fish.stamina = Math.max(0, fish.stamina - 9);
          this.notify('Świetny luz przy wyskoku! Ryba opada z sił.', 'success');
        }
      }
    } else {
      const staminaRatio = clamp(fish.stamina / fish.maxStamina, 0.1, 1);
      const fishForce = spec.pullStrength * (fish.runBurst ? 1.35 : 0.65) * (0.45 + 0.55 * staminaRatio);
      const diveBias = spec.shape === 'tuna' || spec.id === 'barbel' ? 3.2 : 1.3;
      const maxD = Math.max(1.2, this.location.maxDepthM - 0.8);

      if (fish.runBurst) {
        fish.vx += (-towardX * speedM * (0.5 + staminaRatio * 0.45) - fish.vx) * Math.min(1, dt * 3.5);
        fish.vz += (-towardZ * speedM * 0.55 - fish.vz) * Math.min(1, dt * 3.5);
        fish.vy += (diveBias * (fish.depthM < maxD - 1.5 ? 1 : -0.5) - fish.vy) * Math.min(1, dt * 2.5);
      } else {
        fish.vx += (Math.sin(this.elapsed * 2.4) * speedM * 0.45 - fish.vx) * Math.min(1, dt * 2.5);
        fish.vz += (Math.cos(this.elapsed * 2.0) * speedM * 0.25 - fish.vz) * Math.min(1, dt * 2.5);
        fish.vy += (Math.cos(this.elapsed * 1.9) * 1.3 - fish.vy) * Math.min(1, dt * 2.5);
      }

      const exhausted = fish.stamina <= 0;
      if (this.input.reeling) {
        const pullPower = (reel.reelSpeed * 0.055 + rod.hookPower * 2.1) * leanCounter;
        const resist = exhausted ? 0.8 : fishForce * (fish.runBurst ? 5.2 : 2.0);
        const netSpeed = exhausted ? Math.max(6.5, pullPower - resist) : clamp(pullPower - resist, -3.2, 8.5);
        if (netSpeed > 0) {
          const step = Math.min(distXZ, netSpeed * dt);
          fish.x += towardX * step;
          fish.z += towardZ * step;
        } else {
          fish.x += towardX * netSpeed * dt;
          fish.z += towardZ * netSpeed * dt;
        }
        const verticalPull = exhausted ? -3.0 : fish.runBurst ? -1.1 + fishForce * 0.4 : -2.0;
        fish.depthM += verticalPull * dt;
      } else {
        fish.x += fish.vx * dt * (exhausted ? 0.08 : 0.5);
        fish.z += fish.vz * dt * (exhausted ? 0.08 : 0.5);
        fish.depthM += fish.vy * dt * (exhausted ? 0.08 : 0.5);
      }

      if (fish.depthM < 1.3 && Math.hypot(fish.vx, fish.vz) > 4.5 && Math.random() < dt * 8) {
        this.spawnRing(fish.x, fish.z, 1.4);
        this.spawnSplash(fish.x, fish.z, 0, 2);
      }

      fish.x = clamp(fish.x, -halfW + 3, halfW - 3);
      fish.z = clamp(fish.z, minZ, maxZ);
      fish.depthM = clamp(fish.depthM, 0.5, maxD);
    }

    const staminaRatio = clamp(fish.stamina / fish.maxStamina, 0.1, 1);
    const exhausted = fish.stamina <= 0;
    const fishTensionPush = spec.pullStrength * (fish.runBurst ? 11.5 : 4.2) * (0.4 + 0.6 * staminaRatio);
    if (this.input.reeling) {
      if (exhausted) {
        const target = this.maxTension * Math.min(0.52, 0.22 + spec.pullStrength * 0.14);
        this.tension += (target - this.tension) * Math.min(1, dt * 4);
      } else {
        const climb = (13.5 + fishTensionPush) / reel.dragControl;
        this.tension = Math.min(this.maxTension * 1.12, this.tension + climb * dt);
      }
      sound.playDragTick(clamp(this.tension / this.maxTension, 0, 1));
    } else {
      const drop = (24 * reel.dragControl) - (fish.runBurst ? fishTensionPush * 0.35 : 0);
      this.tension = Math.max(this.maxTension * 0.08, this.tension - Math.max(6, drop) * dt);
      if (fish.runBurst) {
        sound.playDragTick(0.28);
      }
    }

    const tensionRatio = this.tension / this.maxTension;

    if (this.input.reeling && !fish.isJumping) {
      const sweetMult = tensionRatio >= 0.35 && tensionRatio <= 0.86 ? 1.45 : 0.9;
      const drain = (4.8 + reel.staminaDrain * 3.6) * sweetMult * leanCounter;
      fish.stamina = Math.max(0, fish.stamina - drain * dt);
    } else {
      fish.stamina = Math.max(0, fish.stamina - 1.2 * dt);
    }

    const distM = Math.hypot(fish.x - this.boatX, fish.z - this.boatZ, Math.max(0, fish.depthM));
    if (distM > line.lengthM) {
      this.loseHookedFish(`Ryba wyciągnęła całą żyłkę (${line.lengthM} m)!`);
      return;
    }

    if (tensionRatio >= 0.98) {
      this.overTensionTimer += dt;
      if (this.overTensionTimer >= 0.92) {
        this.loseHookedFish('Żyłka pękła! Zwalniaj przycisk w czerwonym polu.');
        return;
      }
    } else {
      this.overTensionTimer = Math.max(0, this.overTensionTimer - dt * 1.8);
    }

    this.lure.x = fish.x + Math.sign(fish.vx || 1) * 0.7;
    this.lure.z = fish.z;
    this.lure.depthM = fish.depthM;

    const closeXZ = Math.hypot(fish.x - this.boatX, fish.z - this.boatZ) < 5.8;
    const closeY = fish.depthM < (isRiver ? 2.4 : 3.2);
    if (closeXZ && closeY && (fish.stamina <= 0 || (distM < 6.2 && fish.stamina <= fish.maxStamina * 0.2))) {
      this.completeCatch(fish, boat);
    }
  }

  loseHookedFish(reason) {
    sound.playSnap();
    this.state.stats.snaps += 1;
    if (this.hookedFish) {
      this.spawnSplash(this.hookedFish.x, this.hookedFish.z, Math.max(0, this.hookedFish.depthM), 10);
    }
    this.hookedFish = null;
    this.tension = 0;
    this.input.reeling = false;
    this.phase = 'idle';
    this.saveState();
    this.notify(reason, 'danger');
    this.callbacks.onStateChange?.();
    this.callbacks.onPhaseChange?.(this.phase);
  }

  completeCatch(fish, boat) {
    const spec = SPECIES[fish.speciesId];
    const tier = getTrophyTier(spec, fish.weight);
    const tierMult = tier === 'diamond' ? 1.5 : tier === 'gold' ? 1.25 : tier === 'silver' ? 1.1 : 1.0;
    const creditsEarned = Math.round(fish.weight * spec.valuePerKg * tierMult * boat.valueMult);
    const repEarned = Math.round(fish.weight * spec.repPerKg * tierMult);

    const prevEntry = this.state.atlas[spec.id];
    const isNewSpecies = !prevEntry;
    const isPersonalRecord = !prevEntry || fish.weight > prevEntry.maxWeight;

    const tierRank = { bronze: 1, silver: 2, gold: 3, diamond: 4 };
    this.state.atlas[spec.id] = {
      count: (prevEntry?.count || 0) + 1,
      maxWeight: Math.max(prevEntry?.maxWeight || 0, fish.weight),
      maxLength: Math.max(prevEntry?.maxLength || 0, fish.length),
      bestTier:
        !prevEntry || tierRank[tier] > tierRank[prevEntry.bestTier]
          ? tier
          : prevEntry.bestTier,
      releasedCount: prevEntry?.releasedCount || 0,
    };

    this.state.stats.totalCaught += 1;
    this.state.stats.totalWeightKg = Math.round((this.state.stats.totalWeightKg + fish.weight) * 10) / 10;
    if (spec.isMahi) {
      this.state.stats.totalMahi += 1;
      if (fish.weight > this.state.stats.biggestMahiKg) {
        this.state.stats.biggestMahiKg = fish.weight;
      }
    }
    if (spec.isTrout) {
      this.state.stats.totalTrout = (this.state.stats.totalTrout || 0) + 1;
      if (fish.weight > (this.state.stats.biggestTroutKg || 0)) {
        this.state.stats.biggestTroutKg = fish.weight;
      }
    }

    this.lastCatchResult = {
      fish,
      spec,
      tier,
      creditsEarned,
      repEarned,
      isNewSpecies,
      isPersonalRecord,
    };

    this.phase = 'caught';
    this.tension = 0;
    this.input.reeling = false;
    this.input.left = false;
    this.input.right = false;
    this.input.forward = false;
    this.input.backward = false;

    sound.playCatch(tier === 'gold' || tier === 'diamond' || spec.rare);
    this.spawnSplash(this.boatX, this.boatZ + 2, 0, 14);
    this.saveState();
    this.callbacks.onStateChange?.();
    this.callbacks.onPhaseChange?.(this.phase);
    this.callbacks.onCatch?.(this.lastCatchResult);
  }

  updateFishes(dt) {
    const lure = this.lure;
    const lureDef = this.getLure();
    const lureActive = this.phase === 'waiting';
    const isDawnOrGolden = this.timeOfDay < 0.22 || (this.timeOfDay > 0.48 && this.timeOfDay < 0.72);
    const trollingBoost = Math.hypot(this.boatVelX, this.boatVelZ) > 1.5 ? lureDef.trollBonus : 1.0;
    const isRiver = this.location.biome === 'river';
    const halfW = this.location.worldHalfWidth;
    const minZ = isRiver ? 7 : -55;
    const maxZ = isRiver ? 34 : 115;
    const maxD = Math.max(1.2, this.location.maxDepthM - 0.8);

    for (const f of this.fishes) {
      const spec = SPECIES[f.speciesId];
      const speedM = spec.speed / 13;
      f.cooldown = Math.max(0, f.cooldown - dt);
      f.excitedTimer = Math.max(0, f.excitedTimer - dt);

      if (this.chums.length > 0 && f.excitedTimer <= 0) {
        for (const c of this.chums) {
          if (Math.hypot(c.x - f.x, c.z - f.z) < 16) {
            f.excitedTimer = 6.0;
            break;
          }
        }
      }

      if (lureActive && f.cooldown <= 0 && !this.bitingFish) {
        const dx = lure.x - f.x;
        const dz = lure.z - f.z;
        const dy = lure.depthM - f.depthM;
        const dist = Math.hypot(dx, dz, dy);
        const affinity = spec.lureAffinity[lureDef.id] || 1.0;
        const dayBonus = (spec.isMahi || spec.isTrout) && isDawnOrGolden ? 1.25 : 1.0;
        const chumBonus = f.excitedTimer > 0 ? 1.4 : 1.0;
        const detectRangeM = (lureDef.attractRadius / 10) * affinity * trollingBoost * dayBonus * chumBonus;

        if (f.state === 'patrol' && dist < detectRangeM) {
          if (Math.random() < dt * 1.5 * affinity * chumBonus) {
            f.state = 'curious';
            f.excitedTimer = Math.max(f.excitedTimer, 4.5);
          }
        } else if (f.state === 'curious') {
          const d = Math.max(0.1, dist);
          const chase = speedM * 0.65;
          f.vx += ((dx / d) * chase - f.vx) * Math.min(1, dt * 4);
          f.vz += ((dz / d) * chase - f.vz) * Math.min(1, dt * 4);
          f.vy += (dy * 1.8 - f.vy) * Math.min(1, dt * 4);
          if (dist < 8.5) {
            f.state = 'stalk';
          } else if (dist > detectRangeM * 1.6) {
            f.state = 'patrol';
          }
        } else if (f.state === 'stalk') {
          const d = Math.max(0.1, dist);
          const strike = speedM * 0.95;
          f.vx = (dx / d) * strike;
          f.vz = (dz / d) * strike;
          f.vy = dy * 3.5;

          if (f.depthM < 1.1 && Math.random() < dt * 6) {
            this.spawnRing(f.x, f.z, 1.1);
          }

          if (dist < 2.2) {
            this.bitingFish = f;
            this.biteTimer = 1.65;
            this.phase = 'bite';
            this.cameraShake = 0.15;
            sound.playBite();
            this.spawnSplash(lure.x, lure.z, lure.depthM, 10);
            this.spawnRing(lure.x, lure.z, 2.2);
            this.callbacks.onPhaseChange?.(this.phase);
            continue;
          } else if (dist > detectRangeM * 1.8) {
            f.state = 'patrol';
          }
        }
      } else if (f.state === 'curious' || f.state === 'stalk') {
        f.state = 'patrol';
      }

      if (f.state === 'patrol') {
        if (Math.abs(f.x - f.homeX) > 16) f.vx += Math.sign(f.homeX - f.x) * 2.5 * dt;
        if (Math.abs(f.z - f.homeZ) > 9) f.vz += Math.sign(f.homeZ - f.z) * 2.0 * dt;
        const midDepth = clamp((spec.depthMin + Math.min(spec.depthMax, maxD)) * 0.5, spec.depthMin, maxD);
        const targetDepth = clamp(midDepth + Math.sin(this.elapsed * 0.6 + f.animPhase) * (isRiver ? 0.9 : 2.2), spec.depthMin, maxD);
        f.vy += (targetDepth - f.depthM) * 0.55 * dt;
        f.vx = clamp(f.vx, -speedM * 0.4, speedM * 0.4);
        f.vz = clamp(f.vz, -speedM * 0.25, speedM * 0.25);
        f.vy = clamp(f.vy, -2.5, 2.5);
      }

      f.x = clamp(f.x + f.vx * dt, -halfW + 4, halfW - 4);
      f.z = clamp(f.z + f.vz * dt, minZ, maxZ);
      if (f.x <= -halfW + 5 || f.x >= halfW - 5) f.vx *= -1;
      if (f.z <= minZ + 0.5 || f.z >= maxZ - 0.5) f.vz *= -1;
      const minFishDepth = f.state === 'stalk' ? 0.3 : 0.6;
      f.depthM = clamp(f.depthM + f.vy * dt, minFishDepth, maxD);
    }
  }

  maintainFishPopulation() {
    if (this.fishes.length < this.location.maxFish) {
      this.fishes.push(this.spawnFish(true));
    }
  }

  spawnSplash(x, z, depthM, count) {
    for (let i = 0; i < count; i++) {
      this.particles.push({
        kind: 'drop',
        x: x + randRange(-0.8, 0.8),
        z: z + randRange(-0.8, 0.8),
        yM: depthM,
        vx: randRange(-3.5, 3.5),
        vz: randRange(-3.5, 3.5),
        vyM: randRange(-5.5, -2.0),
        size: randRange(0.7, 1.4),
        life: randRange(0.4, 0.75),
      });
    }
  }

  spawnRing(x, z, maxRadius) {
    this.particles.push({
      kind: 'ring',
      x,
      z,
      radius: 0.4,
      maxRadius,
      life: 0.65,
    });
  }

  updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.kind === 'ring') {
        p.radius += (p.maxRadius - p.radius) * Math.min(1, dt * 6);
      } else {
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        p.vyM += 14 * dt;
        p.yM += p.vyM * dt;
      }
      if (p.life <= 0) this.particles.splice(i, 1);
    }
  }

  notify(message, tone = 'info') {
    this.callbacks.onNotify?.(message, tone);
  }
}
