import { SCENES, BOATS, MISSION_TEMPLATES, SPECIES, getLuresForBiome, getSceneById, getGearById } from './data/catalog.js';
import { GameEngine } from './game/engine.js';
import { OceanRenderer3D, getSkyState, drawSceneCardPreview } from './game/renderer3d.js';
import { ModalController, setupDialogPolyfillFallbacks } from './ui/modals.js';
import { sound } from './audio/sound.js';

setupDialogPolyfillFallbacks();

const canvas = document.getElementById('game-canvas');
const radarCanvas = document.getElementById('radar-canvas');
const renderer = new OceanRenderer3D(canvas, radarCanvas);

const hudSceneTitle = document.getElementById('hud-scene-title');
const hudCredits = document.getElementById('hud-credits');
const hudRep = document.getElementById('hud-rep');
const hudLocation = document.getElementById('hud-location-label');
const hudTime = document.getElementById('hud-time-label');
const hudTemp = document.getElementById('hud-temp-label');
const hudMission = document.getElementById('hud-mission-text');
const hudChum = document.getElementById('hud-chum-count');
const chumBtnLabel = document.getElementById('chum-btn-label');
const radarTitle = document.getElementById('radar-title');
const radarRange = document.getElementById('radar-range');
const statusHint = document.getElementById('status-hint');
const biteAlert = document.getElementById('bite-alert');

const fightHud = document.getElementById('fight-hud');
const fightFishName = document.getElementById('fight-fish-name');
const fightJumpBadge = document.getElementById('fight-jump-badge');
const fightDist = document.getElementById('fight-dist');
const fightDepth = document.getElementById('fight-depth');
const fightStaminaBar = document.getElementById('fight-stamina-bar');
const fightTensionBar = document.getElementById('fight-tension-bar');
const fightTensionPct = document.getElementById('fight-tension-pct');

const primaryActionBtn = document.getElementById('primary-action-btn');
const twitchBtn = document.getElementById('twitch-btn');
const stowBtn = document.getElementById('stow-btn');
const cameraToggleBtn = document.getElementById('camera-toggle-btn');
const cameraModeLabel = document.getElementById('camera-mode-label');
const lureBar = document.getElementById('lure-bar');
const toastStack = document.getElementById('toast-stack');

const sceneMenu = document.getElementById('scene-menu');
const sceneGrid = document.getElementById('scene-grid');
const sceneMenuCloseBtn = document.getElementById('scene-menu-close-btn');

let hasEnteredOnce = false;

// Initialize engine cleanly first (no callbacks during constructor -> zero TDZ hazard)
const engine = new GameEngine();
const modals = new ModalController(engine, () => {
  sceneMenu.hidden = true;
  hasEnteredOnce = true;
});

engine.callbacks = {
  onStateChange: () => syncHud(),
  onPhaseChange: () => syncActionControls(),
  onCatch: (result) => modals.openCatchModal(result),
  onNotify: (msg, tone) => pushToast(msg, tone),
};

function isMenuOpen() {
  return !sceneMenu.hidden;
}

function openSceneMenu() {
  renderSceneMenu();
  sceneMenu.hidden = false;
  sceneMenuCloseBtn.hidden = !hasEnteredOnce;
}

function selectScene(sceneId) {
  sound.unlockAndStartAmbient();
  engine.enterScene(sceneId);
  sceneMenu.hidden = true;
  hasEnteredOnce = true;
  primaryActionBtn.focus();
}

function renderSceneMenu() {
  document.getElementById('menu-credits').textContent = engine.state.credits;
  document.getElementById('menu-rep').textContent = engine.state.reputation;
  document.getElementById('menu-caught').textContent = engine.state.stats.totalCaught;

  sceneGrid.replaceChildren();
  for (const scene of SCENES) {
    const isActive = hasEnteredOnce && engine.location.sceneId === scene.id;
    const card = document.createElement('article');
    card.className = `scene-card${isActive ? ' is-active-scene' : ''}`;
    card.style.setProperty('--scene-accent', scene.accent);

    const preview = document.createElement('canvas');
    preview.className = 'scene-preview-canvas';
    preview.width = 340;
    preview.height = 140;
    preview.setAttribute('aria-hidden', 'true');
    drawSceneCardPreview(preview, scene.id);

    const body = document.createElement('div');
    body.innerHTML = `
      <span class="scene-badge">${scene.badge}</span>
      <h2>${scene.title}</h2>
      <p class="scene-subtitle">${scene.subtitle}</p>
      <p class="scene-desc">${scene.description}</p>
    `;

    const enterBtn = document.createElement('button');
    enterBtn.type = 'button';
    enterBtn.className = isActive ? 'btn-secondary' : 'btn-primary';
    enterBtn.textContent =
      scene.biome === 'ocean'
        ? isActive ? 'Kontynuuj na Oceanie' : 'Wypłyń na Ocean Indyjski'
        : isActive ? `Kontynuuj nad ${scene.title}` : `Łów na: ${scene.title}`;
    enterBtn.addEventListener('click', () => selectScene(scene.id));

    card.append(preview, body, enterBtn);
    sceneGrid.appendChild(card);
  }
}

function pushToast(message, tone = 'info') {
  const el = document.createElement('div');
  el.className = `toast toast--${tone}`;
  el.textContent = message;
  toastStack.appendChild(el);
  while (toastStack.children.length > 4) {
    toastStack.firstElementChild.remove();
  }
  setTimeout(() => {
    el.remove();
  }, 4200);
}

function syncHud() {
  const s = engine.state;
  const scene = getSceneById(engine.location.sceneId);
  const boat = getGearById(BOATS, s.equipped.boat);

  hudSceneTitle.textContent = scene.title;
  hudCredits.textContent = s.credits;
  hudRep.textContent = s.reputation;
  hudLocation.textContent = `${engine.location.name} • ${engine.location.region}`;
  hudTemp.textContent = engine.location.waterTemp;
  hudChum.textContent = s.chumCount;
  chumBtnLabel.innerHTML = `<span class="chum-icon" aria-hidden="true">${scene.chumIcon}</span> <span class="chum-text">${scene.chumActionLabel}</span>`;
  radarTitle.textContent = scene.radarTitle;
  radarRange.textContent = `${Math.round(boat.sonarRange / 8.5)} m`;

  const tpl = MISSION_TEMPLATES.find((m) => m.id === s.mission.templateId) || MISSION_TEMPLATES[0];
  hudMission.textContent = `${tpl.title} (${s.mission.progress}/${tpl.target})`;

  const camLabels = {
    angler: 'Wędkarz',
    fpp: 'Z oczu (FPP)',
    lure: 'Przynęta',
  };
  cameraToggleBtn.setAttribute('aria-pressed', String(engine.cameraMode !== 'angler'));
  cameraModeLabel.textContent = camLabels[engine.cameraMode] || 'Wędkarz';

  renderLureBar();
  syncActionControls();
}

function renderLureBar() {
  lureBar.replaceChildren();
  const biomeLures = getLuresForBiome(engine.location.biome);
  const activeId = engine.getActiveLureId();

  biomeLures.forEach((lure, idx) => {
    const owned = engine.state.owned.lures.includes(lure.id);
    const active = activeId === lure.id;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `lure-slot${active ? ' is-active' : ''}${!owned ? ' is-locked' : ''}`;
    btn.style.setProperty('--lure-color', lure.color);
    btn.style.setProperty('--lure-accent', lure.accent);
    btn.disabled = !owned;
    btn.setAttribute('aria-pressed', String(active));
    btn.innerHTML = `
      <span class="lure-dot" aria-hidden="true"></span>
      <span>${lure.shortName}</span>
      <span class="btn-sub">[${idx + 1}]</span>
    `;
    btn.addEventListener('click', () => {
      if (!owned) {
        modals.openShop();
        return;
      }
      engine.buyOrEquipGear('lures', lure.id);
      pushToast(`Założono przynętę: ${lure.name}`, 'info');
    });
    lureBar.appendChild(btn);
  });
}

function syncActionControls() {
  const phase = engine.phase;
  const isRiver = engine.location.biome === 'river';
  primaryActionBtn.classList.remove('is-bite', 'is-fighting');
  biteAlert.hidden = phase !== 'bite';

  if (phase === 'idle') {
    primaryActionBtn.innerHTML = 'Zarzuć <kbd>Spacja</kbd>';
    twitchBtn.hidden = true;
    stowBtn.hidden = true;
    fightHud.hidden = true;
    statusHint.innerHTML = isRiver
      ? 'Chodź brzegiem <kbd>A</kbd>/<kbd>D</kbd> i brodź do rzeki <kbd>W</kbd>/<kbd>S</kbd>, wskaż wodę i przytrzymaj <kbd>LPM</kbd>/<kbd>Spację</kbd>!'
      : 'Płyń łodzią <kbd>W</kbd>/<kbd>S</kbd> i skręcaj <kbd>A</kbd>/<kbd>D</kbd> pod wodorosty lub boje FAD, wskaż cel i rzuć (<kbd>LPM</kbd>/<kbd>Spacja</kbd>)!';
  } else if (phase === 'casting') {
    primaryActionBtn.innerHTML = 'Rzut w locie…';
    twitchBtn.hidden = true;
    stowBtn.hidden = true;
    fightHud.hidden = true;
  } else if (phase === 'waiting') {
    primaryActionBtn.innerHTML = 'Zwijaj (trzymaj)';
    twitchBtn.hidden = false;
    stowBtn.hidden = false;
    fightHud.hidden = true;
    statusHint.innerHTML = isRiver
      ? 'Nurt niesie przynętę! Przytrzymaj <kbd>LPM</kbd>/<kbd>Spację</kbd> żeby prowadzić w bystrzu, albo kliknij <kbd>F</kbd>!'
      : 'Przytrzymaj <kbd>LPM</kbd>/<kbd>Spację</kbd> żeby zwijać, kliknij <kbd>F</kbd> dla chlapnięcia, lub troluj płynąc <kbd>W</kbd>/<kbd>S</kbd>!';
  } else if (phase === 'bite') {
    primaryActionBtn.innerHTML = '⚡ ZACINAJ! <kbd>Spacja</kbd>';
    primaryActionBtn.classList.add('is-bite');
    twitchBtn.hidden = true;
    stowBtn.hidden = true;
    fightHud.hidden = true;
    statusHint.textContent = 'BRANIE! Kliknij lub naciśnij Spację natychmiast, aby zaciąć rybę!';
  } else if (phase === 'fighting') {
    primaryActionBtn.innerHTML = 'Ciągnij (trzymaj)';
    primaryActionBtn.classList.add('is-fighting');
    twitchBtn.hidden = true;
    stowBtn.hidden = true;
    fightHud.hidden = false;
    statusHint.innerHTML =
      'Trzymaj <kbd>LPM</kbd>/<kbd>Spację</kbd> żeby męczyć rybę. Gdy ryba wyskoczy nad wodę — PUŚĆ żyłkę!';
  } else if (phase === 'caught') {
    fightHud.hidden = true;
  }
}

function updateFightHud() {
  if (engine.phase !== 'fighting' || !engine.hookedFish) return;
  const fish = engine.hookedFish;
  const spec = SPECIES[fish.speciesId];
  fightFishName.textContent = spec ? spec.shortName : 'Ryba';
  fightJumpBadge.hidden = !fish.isJumping;

  const distM = Math.max(
    0,
    Math.round(Math.hypot(fish.x - engine.boatX, fish.z - engine.boatZ, Math.max(0, fish.depthM)))
  );
  fightDist.textContent = `${distM} m`;
  fightDepth.textContent = fish.depthM < 0 ? 'W POWIETRZU!' : `${fish.depthM.toFixed(1)} m`;

  const staminaPct = Math.max(0, Math.min(100, (fish.stamina / fish.maxStamina) * 100));
  fightStaminaBar.style.setProperty('--stamina-pct', `${staminaPct.toFixed(1)}%`);

  const tensionRatio = Math.max(0, Math.min(1, engine.tension / engine.maxTension));
  const tensionPct = Math.round(tensionRatio * 100);
  const hue = Math.round(145 - tensionRatio * 140);
  fightTensionBar.style.setProperty('--tension-pct', `${tensionPct}%`);
  fightTensionBar.style.setProperty('--tension-hue', String(hue));
  fightTensionPct.textContent = `${tensionPct}%`;
}

// --- Input Wiring ---

const pointer = {
  worldX: 0,
  worldZ: 24,
  ndcX: 0,
  hasMoved: false,
  hoverOnWater: false,
  downOnCanvas: false,
  downTime: 0,
};

function updatePointerCoords(e) {
  const rect = canvas.getBoundingClientRect();
  pointer.ndcX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
  pointer.hasMoved = true;
  const hit = renderer.raycastWater(e.clientX, e.clientY);
  if (hit) {
    pointer.worldX = hit.x;
    pointer.worldZ = hit.z;
    pointer.hoverOnWater = true;
  } else {
    pointer.hoverOnWater = false;
  }
}

canvas.addEventListener('pointermove', updatePointerCoords);
canvas.addEventListener('pointerleave', () => {
  pointer.hoverOnWater = false;
});

canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || e.isPrimary === false || modals.isAnyModalOpen() || isMenuOpen()) return;
  try {
    canvas.setPointerCapture?.(e.pointerId);
  } catch {
    // Ignore unsupported capture
  }
  updatePointerCoords(e);
  sound.unlockAndStartAmbient();
  pointer.downOnCanvas = true;
  pointer.downTime = performance.now();

  if (engine.phase === 'idle') {
    engine.beginCastCharge(pointer);
  } else if (engine.phase === 'bite') {
    engine.attemptHookset();
  } else if (engine.phase === 'waiting' || engine.phase === 'fighting') {
    engine.input.reeling = true;
  }
});

function handleCanvasPointerRelease(e) {
  if (!pointer.downOnCanvas) return;
  pointer.downOnCanvas = false;
  updatePointerCoords(e);
  const heldMs = performance.now() - pointer.downTime;

  if (engine.phase === 'idle' && engine.castCharging) {
    engine.releaseCast(pointer);
  } else if (engine.phase === 'waiting' && heldMs < 210) {
    engine.twitchLure();
  }
  engine.input.reeling = false;
}

window.addEventListener('pointerup', handleCanvasPointerRelease);
window.addEventListener('pointercancel', handleCanvasPointerRelease);

window.addEventListener('blur', () => {
  engine.input.left = false;
  engine.input.right = false;
  engine.input.forward = false;
  engine.input.backward = false;
  engine.input.reeling = false;
  engine.input.sink = false;
});

function bindHoldButton(btn, onDown, onUp) {
  let activePointerId = null;
  btn.addEventListener('pointerdown', (e) => {
    if (e.isPrimary === false) return;
    e.preventDefault();
    activePointerId = e.pointerId;
    try {
      btn.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore unsupported capture
    }
    sound.unlockAndStartAmbient();
    onDown();
  });
  const end = (e) => {
    if (activePointerId !== null && e?.pointerId !== undefined && e.pointerId !== activePointerId) return;
    activePointerId = null;
    onUp();
  };
  btn.addEventListener('pointerup', end);
  btn.addEventListener('pointercancel', end);
  btn.addEventListener('lostpointercapture', end);
}

bindHoldButton(
  document.getElementById('boat-left-btn'),
  () => { engine.input.left = true; },
  () => { engine.input.left = false; }
);
bindHoldButton(
  document.getElementById('boat-fwd-btn'),
  () => { engine.input.forward = true; },
  () => { engine.input.forward = false; }
);
bindHoldButton(
  document.getElementById('boat-back-btn'),
  () => { engine.input.backward = true; },
  () => { engine.input.backward = false; }
);
bindHoldButton(
  document.getElementById('boat-right-btn'),
  () => { engine.input.right = true; },
  () => { engine.input.right = false; }
);
bindHoldButton(
  primaryActionBtn,
  () => {
    if (engine.phase === 'idle') engine.beginCastCharge(null);
    else if (engine.phase === 'bite') engine.attemptHookset();
    else if (engine.phase === 'waiting' || engine.phase === 'fighting') engine.input.reeling = true;
  },
  () => {
    if (engine.phase === 'idle' && engine.castCharging) engine.releaseCast(null);
    engine.input.reeling = false;
  }
);

twitchBtn.addEventListener('click', () => engine.twitchLure());
stowBtn.addEventListener('click', () => engine.reelInImmediately());
cameraToggleBtn.addEventListener('click', () => {
  const mode = engine.toggleCameraMode();
  const msg =
    mode === 'fpp'
      ? 'Kamera: Z oczu wędkarza (FPP)'
      : mode === 'lure'
        ? 'Kamera: Podążanie za przynętą'
        : 'Kamera: Zza wędkarza (TPP)';
  pushToast(msg, 'info');
});
document.getElementById('chum-btn').addEventListener('click', () => engine.dropChum());

document.getElementById('open-scenes-btn').addEventListener('click', () => openSceneMenu());
sceneMenuCloseBtn.addEventListener('click', () => {
  sceneMenu.hidden = true;
});
document.getElementById('open-shop-btn').addEventListener('click', () => modals.openShop());
document.getElementById('open-atlas-btn').addEventListener('click', () => modals.openAtlas());
document.getElementById('open-map-btn').addEventListener('click', () => modals.openMap());
document.getElementById('open-help-btn').addEventListener('click', () => modals.openHelp());
document.getElementById('mission-pill').addEventListener('click', () => {
  const tpl = MISSION_TEMPLATES.find((m) => m.id === engine.state.mission.templateId) || MISSION_TEMPLATES[0];
  pushToast(`Zlecenie: ${tpl.description} (Nagroda: ${tpl.rewardCredits} Cr, ${tpl.rewardRep} Rep)`, 'info');
});

const audioMenuBtn = document.getElementById('audio-menu-btn');
const audioPopover = document.getElementById('audio-popover');
const muteToggleBtn = document.getElementById('mute-toggle-btn');
const audioIcon = document.getElementById('audio-icon');
const volumeSlider = document.getElementById('volume-slider');

if (!Object.hasOwn(HTMLElement.prototype, 'popover')) {
  audioMenuBtn.addEventListener('click', () => {
    audioPopover.classList.toggle('is-open');
  });
}

volumeSlider.addEventListener('input', (e) => {
  const val = Number(e.target.value);
  e.target.style.setProperty('--progress', `${val}%`);
  sound.setVolume(val / 100);
  if (val === 0) {
    sound.setMuted(true);
    audioIcon.textContent = '🔇';
    muteToggleBtn.setAttribute('aria-pressed', 'true');
  } else if (sound.muted) {
    sound.setMuted(false);
    audioIcon.textContent = '🔊';
    muteToggleBtn.setAttribute('aria-pressed', 'false');
  }
});

muteToggleBtn.addEventListener('click', () => {
  const nextMuted = !sound.muted;
  sound.setMuted(nextMuted);
  muteToggleBtn.setAttribute('aria-pressed', String(nextMuted));
  muteToggleBtn.textContent = nextMuted ? 'Włącz dźwięk' : 'Wycisz';
  audioIcon.textContent = nextMuted ? '🔇' : '🔊';
});

window.addEventListener('keydown', (e) => {
  if (modals.isAnyModalOpen()) return;
  if (isMenuOpen()) {
    if (e.key === 'Escape' && hasEnteredOnce) {
      sceneMenu.hidden = true;
    }
    return;
  }
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

  const k = e.key.toLowerCase();
  if (k === 'a' || e.key === 'ArrowLeft') {
    engine.input.left = true;
  } else if (k === 'd' || e.key === 'ArrowRight') {
    engine.input.right = true;
  } else if (k === 'w' || e.key === 'ArrowUp') {
    engine.input.forward = true;
  } else if (k === 's' || e.key === 'ArrowDown') {
    engine.input.backward = true;
  } else if (k === 'f' && !e.repeat) {
    engine.twitchLure();
  } else if (k === 'x') {
    engine.input.sink = true;
  } else if (e.code === 'Space' && !e.repeat) {
    e.preventDefault();
    sound.unlockAndStartAmbient();
    if (engine.phase === 'idle') engine.beginCastCharge(null);
    else if (engine.phase === 'bite') engine.attemptHookset();
    else if (engine.phase === 'waiting' || engine.phase === 'fighting') engine.input.reeling = true;
  } else if (k === 'e' && !e.repeat) {
    engine.dropChum();
  } else if (k === 'r' && !e.repeat) {
    engine.reelInImmediately();
  } else if (k === 'c' && !e.repeat) {
    const mode = engine.toggleCameraMode();
    const msg =
      mode === 'fpp'
        ? 'Kamera: Z oczu wędkarza (FPP)'
        : mode === 'lure'
          ? 'Kamera: Podążanie za przynętą'
          : 'Kamera: Zza wędkarza (TPP)';
    pushToast(msg, 'info');
  } else if (k === 'b' && !e.repeat) {
    modals.openShop();
  } else if (k === 'j' && !e.repeat) {
    modals.openAtlas();
  } else if (k === 'm' && !e.repeat) {
    modals.openMap();
  } else if (e.key === '?' && !e.repeat) {
    modals.openHelp();
  } else if (e.key === 'Escape' && !e.repeat) {
    openSceneMenu();
  } else if (['1', '2', '3', '4', '5'].includes(k) && !e.repeat) {
    const biomeLures = getLuresForBiome(engine.location.biome);
    const lure = biomeLures[Number(k) - 1];
    if (lure && engine.state.owned.lures.includes(lure.id)) {
      engine.buyOrEquipGear('lures', lure.id);
      pushToast(`Przynęta: ${lure.name}`, 'info');
    } else if (lure) {
      pushToast(`Odblokuj przynętę "${lure.shortName}" w Sklepie [B].`, 'warn');
    }
  }
});

window.addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'a' || e.key === 'ArrowLeft') {
    engine.input.left = false;
  } else if (k === 'd' || e.key === 'ArrowRight') {
    engine.input.right = false;
  } else if (k === 'w' || e.key === 'ArrowUp') {
    engine.input.forward = false;
  } else if (k === 's' || e.key === 'ArrowDown') {
    engine.input.backward = false;
  } else if (k === 'x') {
    engine.input.sink = false;
  } else if (e.code === 'Space') {
    if (engine.phase === 'idle' && engine.castCharging) {
      engine.releaseCast(null);
    }
    engine.input.reeling = false;
  }
});

if (!renderer.webglSupported) {
  pushToast('Twoja przeglądarka nie obsługuje WebGL 3D — włącz akcelerację sprzętową.', 'danger');
}

const resizeObserver = new ResizeObserver(() => renderer.resize());
resizeObserver.observe(canvas);
renderer.resize();
syncHud();
renderSceneMenu();

try {
  const params = new URLSearchParams(window.location?.search || '');
  const sceneParam = params.get('scene');
  if (sceneParam && SCENES.some((s) => s.id === sceneParam)) {
    engine.enterScene(sceneParam);
    sceneMenu.hidden = true;
    hasEnteredOnce = true;
  }
  const camParam = params.get('cam');
  if (camParam === 'fpp' || camParam === 'lure' || camParam === 'angler') {
    engine.cameraMode = camParam;
    syncHud();
  }
} catch {
  // Ignore invalid location/URL in mocked runs
}

let lastTs = performance.now();
let lastSkyCheck = 0;

function frame(now) {
  const dt = Math.min(0.05, (now - lastTs) / 1000);
  lastTs = now;

  if (!modals.isAnyModalOpen()) {
    engine.update(dt);
  }
  renderer.render(engine, pointer, dt);
  updateFightHud();

  if (now - lastSkyCheck > 1500) {
    lastSkyCheck = now;
    hudTime.textContent = getSkyState(engine.timeOfDay, engine.location.biome).label;
  }

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
