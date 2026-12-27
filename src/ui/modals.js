import {
  SCENES,
  LOCATIONS,
  SPECIES,
  LURES,
  RODS,
  REELS,
  LINES,
  BOATS,
  CHUM_PACK,
  getGearById,
  getSceneById,
} from '../data/catalog.js';
import { TROPHY_LABELS } from '../game/engine.js';
import { drawSpeciesVector } from '../game/fishArt.js';

export function setupDialogPolyfillFallbacks() {
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
      let pressedOutside = false;
      const outside = (e) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = outside(e);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && outside(e)) dialog.close();
      });
    }
  }
}

export function drawSpeciesPortrait(canvas, speciesId) {
  const ctx = canvas.getContext('2d');
  const spec = SPECIES[speciesId];
  if (!ctx || !spec) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  ctx.save();
  ctx.translate(w * 0.52, h * 0.53);
  const scale = spec.shape === 'sailfish' ? 1.85 : spec.shape === 'flying' ? 2.4 : 2.35;
  ctx.scale(scale, scale);
  drawSpeciesVector(ctx, speciesId, 0.15, true);
  ctx.restore();
}

export class ModalController {
  constructor(engine, onSceneSelected) {
    this.engine = engine;
    this.onSceneSelected = onSceneSelected;
    this.activeShopTab = 'lures';

    this.catchDialog = document.getElementById('catch-dialog');
    this.shopDialog = document.getElementById('shop-dialog');
    this.atlasDialog = document.getElementById('atlas-dialog');
    this.mapDialog = document.getElementById('map-dialog');
    this.helpDialog = document.getElementById('help-dialog');
    this.catchOpenedAt = 0;

    this.bindEvents();
  }

  isAnyModalOpen() {
    return (
      this.catchDialog.open ||
      this.shopDialog.open ||
      this.atlasDialog.open ||
      this.mapDialog.open ||
      this.helpDialog.open
    );
  }

  bindEvents() {
    document.getElementById('catch-sell-btn').addEventListener('click', () => {
      this.catchDialog.close();
      this.engine.resolveCatch('sell');
    });
    document.getElementById('catch-release-btn').addEventListener('click', () => {
      this.catchDialog.close();
      this.engine.resolveCatch('release');
    });
    this.catchDialog.addEventListener('cancel', (e) => {
      e.preventDefault();
    });

    // Block Spacebar from accidentally activating buttons right after reeling in a fish
    const blockSpaceInCatch = (e) => {
      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    this.catchDialog.addEventListener('keydown', (e) => {
      blockSpaceInCatch(e);
      if (e.key === 'Enter' && this.catchDialog.open) {
        if (performance.now() - this.catchOpenedAt < 350) {
          e.preventDefault();
          return;
        }
        if (!(e.target instanceof HTMLButtonElement)) {
          e.preventDefault();
          document.getElementById('catch-sell-btn').click();
        }
      }
    });
    this.catchDialog.addEventListener('keyup', blockSpaceInCatch);

    document.getElementById('shop-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-tab]');
      if (!btn) return;
      this.activeShopTab = btn.dataset.tab;
      this.renderShop();
    });

    document.getElementById('reset-save-btn').addEventListener('click', () => {
      if (window.confirm('Czy na pewno chcesz zresetować cały postęp wyprawy?')) {
        this.helpDialog.close();
        this.engine.resetProgress();
      }
    });

    for (const dlg of [this.shopDialog, this.atlasDialog, this.mapDialog, this.helpDialog]) {
      dlg.addEventListener('close', () => {
        dlg.returnValue = '';
      });
    }
  }

  openCatchModal(result) {
    const { fish, spec, tier, creditsEarned, repEarned, isNewSpecies, isPersonalRecord } = result;
    document.getElementById('catch-tier-pill').textContent = `${TROPHY_LABELS[tier]} Okaz`;
    const recPill = document.getElementById('catch-record-pill');
    if (isNewSpecies || isPersonalRecord) {
      recPill.hidden = false;
      recPill.textContent = isNewSpecies ? 'NOWY GATUNEK W ATLASIE!' : 'REKORD ŻYCIOWY!';
    } else {
      recPill.hidden = true;
    }

    document.getElementById('catch-title').textContent = spec.name;
    document.getElementById('catch-latin').textContent = spec.latin;
    document.getElementById('catch-weight').textContent = `${fish.weight.toFixed(2)} kg`;
    document.getElementById('catch-length').textContent = `${fish.length} cm`;
    document.getElementById('catch-value').textContent = `+${creditsEarned} Cr`;
    document.getElementById('catch-rep').textContent = `+${repEarned} Rep`;
    document.getElementById('catch-desc').textContent = spec.description;

    drawSpeciesPortrait(document.getElementById('catch-preview-canvas'), spec.id);
    this.catchOpenedAt = performance.now();
    this.catchDialog.showModal();
    document.getElementById('catch-title').focus({ preventScroll: true });
  }

  openShop() {
    this.renderShop();
    this.shopDialog.showModal();
  }

  renderShop() {
    const state = this.engine.state;
    const currentBiome = this.engine.location.biome;
    const scene = getSceneById(this.engine.location.sceneId);
    document.getElementById('shop-credits').textContent = state.credits;
    document.getElementById('shop-rep').textContent = state.reputation;

    for (const btn of document.querySelectorAll('#shop-tabs button')) {
      btn.setAttribute('aria-selected', String(btn.dataset.tab === this.activeShopTab));
    }

    const container = document.getElementById('shop-content');
    container.replaceChildren();

    const tab = this.activeShopTab;
    if (tab === 'lures') {
      const firstBiome = currentBiome;
      const secondBiome = currentBiome === 'ocean' ? 'river' : 'ocean';
      this.appendShopSection(
        container,
        firstBiome === 'river' ? 'Przynęty rzeczne (Mierzawa & Soča)' : 'Przynęty morskie (Ocean Indyjski)',
        LURES.filter((l) => l.biome === firstBiome),
        'lures'
      );
      this.appendShopSection(
        container,
        secondBiome === 'river' ? 'Przynęty rzeczne (Mierzawa & Soča)' : 'Przynęty morskie (Ocean Indyjski)',
        LURES.filter((l) => l.biome === secondBiome),
        'lures'
      );
      return;
    }

    const grid = document.createElement('div');
    grid.className = 'card-grid';

    if (tab === 'boats') {
      const boat = getGearById(BOATS, state.equipped.boat);
      const chumCard = document.createElement('article');
      chumCard.className = 'item-card';
      chumCard.innerHTML = `
        <div>
          <div class="item-card-top">
            <h2>${scene.chumIcon} ${scene.chumName} (+${CHUM_PACK.amount} porcje)</h2>
            <span class="item-meta">${state.chumCount}/${boat.maxChum}</span>
          </div>
          <p class="item-desc">Wabi stada ryb na bieżącym łowisku i pobudza je do szaleńczych brań.</p>
        </div>
        <div class="item-stats">
          <span class="mini-stat">Cena: ${CHUM_PACK.cost} Cr</span>
        </div>
      `;
      const chumBtn = document.createElement('button');
      chumBtn.type = 'button';
      chumBtn.className = 'btn-primary';
      const full = state.chumCount >= boat.maxChum;
      chumBtn.disabled = full || state.credits < CHUM_PACK.cost;
      chumBtn.textContent = full ? 'Zapas pełny' : `Kup zanętę (${CHUM_PACK.cost} Cr)`;
      chumBtn.addEventListener('click', () => {
        const res = this.engine.buyChum();
        if (!res.ok) this.engine.notify(res.reason, 'warn');
        this.renderShop();
      });
      chumCard.appendChild(chumBtn);
      grid.appendChild(chumCard);
    }

    const lists = { rods: RODS, reels: REELS, lines: LINES, boats: BOATS };
    for (const item of lists[tab]) {
      grid.appendChild(this.createGearCard(tab, item));
    }
    container.appendChild(grid);
  }

  appendShopSection(container, title, items, category) {
    const h = document.createElement('h2');
    h.className = 'section-heading-inline';
    h.textContent = title;
    container.appendChild(h);

    const grid = document.createElement('div');
    grid.className = 'card-grid';
    for (const item of items) {
      grid.appendChild(this.createGearCard(category, item));
    }
    container.appendChild(grid);
  }

  createGearCard(tab, item) {
    const state = this.engine.state;
    const eqKey =
      tab === 'lures'
        ? item.biome === 'river'
          ? 'riverLure'
          : 'oceanLure'
        : { rods: 'rod', reels: 'reel', lines: 'line', boats: 'boat' }[tab];

    const owned = state.owned[tab].includes(item.id);
    const equipped = state.equipped[eqKey] === item.id;
    const card = document.createElement('article');
    card.className = `item-card${equipped ? ' is-equipped' : ''}`;

    const statsHtml = this.formatGearStats(tab, item)
      .map((s) => `<span class="mini-stat">${s}</span>`)
      .join('');

    card.innerHTML = `
      <div>
        <div class="item-card-top">
          <h2>${item.name}</h2>
          <span class="item-meta">${equipped ? 'Założono' : owned ? 'Posiadasz' : `${item.cost} Cr`}</span>
        </div>
        <p class="item-desc">${item.description}</p>
      </div>
      <div class="item-stats">${statsHtml}</div>
    `;

    const actionBtn = document.createElement('button');
    actionBtn.type = 'button';
    actionBtn.className = equipped ? 'btn-secondary' : 'btn-primary';
    if (equipped) {
      actionBtn.textContent = 'Aktualnie używane';
      actionBtn.disabled = true;
    } else if (owned) {
      actionBtn.textContent = 'Wyposaż';
    } else if (state.reputation < item.minRep) {
      actionBtn.textContent = `Wymaga ${item.minRep} Rep`;
      actionBtn.disabled = true;
    } else if (state.credits < item.cost) {
      actionBtn.textContent = `Kup za ${item.cost} Cr`;
      actionBtn.disabled = true;
    } else {
      actionBtn.textContent = `Kup i załóż (${item.cost} Cr)`;
    }

    actionBtn.addEventListener('click', () => {
      const res = this.engine.buyOrEquipGear(tab, item.id);
      if (!res.ok) {
        this.engine.notify(res.reason, 'warn');
      } else if (res.bought) {
        this.engine.notify(`Kupiono: ${item.name}!`, 'success');
      }
      this.renderShop();
    });

    card.appendChild(actionBtn);
    return card;
  }

  formatGearStats(tab, item) {
    if (tab === 'lures') {
      return [
        `Zasięg: ${item.attractRadius}`,
        item.surfaceBias > 0.7 ? 'Praca: Powierzchnia' : item.sinkRate > 30 ? 'Praca: Głęboko' : 'Praca: Średnia',
        `Trolling / Nurt ×${item.trollBonus}`,
      ];
    }
    if (tab === 'rods') {
      return [`Wytrzymałość: ${item.maxTension}`, `Rzut ×${item.castPower}`, `Zacięcie ×${item.hookPower}`];
    }
    if (tab === 'reels') {
      return [`Prędkość: ${item.reelSpeed}`, `Hamulec ×${item.dragControl}`, `Męczenie ryby ×${item.staminaDrain}`];
    }
    if (tab === 'lines') {
      return [`Udźwig: ${item.maxKg} kg`, `Długość: ${item.lengthM} m`];
    }
    return [
      `Prędkość: ${item.speed}`,
      `Zasięg skanera: ${item.sonarRange} m`,
      `Zanęta max: ${item.maxChum}`,
      `Cena połowu ×${item.valueMult}`,
    ];
  }

  openAtlas() {
    const state = this.engine.state;
    const allSpecies = Object.values(SPECIES);
    const caughtSpeciesCount = allSpecies.filter((s) => Boolean(state.atlas[s.id])).length;
    document.getElementById('atlas-summary').textContent =
      `Odkryto ${caughtSpeciesCount}/${allSpecies.length} gatunków • Mahi-Mahi: ${state.stats.totalMahi} (rekord ${state.stats.biggestMahiKg.toFixed(2)} kg) • Pstrągi: ${state.stats.totalTrout || 0} (rekord ${(state.stats.biggestTroutKg || 0).toFixed(2)} kg)`;

    const container = document.getElementById('atlas-content');
    container.replaceChildren();
    const grid = document.createElement('div');
    grid.className = 'card-grid';

    for (const spec of allSpecies) {
      const record = state.atlas[spec.id];
      const card = document.createElement('article');
      card.className = `item-card${spec.isMahi || spec.isMarble ? ' is-equipped' : ''}`;

      const thumb = document.createElement('canvas');
      thumb.width = 240;
      thumb.height = 84;
      thumb.style.inlineSize = '100%';
      thumb.style.blockSize = '72px';
      thumb.style.background = 'rgba(2, 18, 38, 0.55)';
      thumb.style.borderRadius = '10px';
      thumb.setAttribute('aria-hidden', 'true');
      drawSpeciesPortrait(thumb, spec.id);

      const biomeLabel = spec.biome === 'ocean' ? 'Ocean Indyjski' : spec.isMarble ? 'Soča (Słowenia)' : 'Mierzawa / Rzeki';
      const header = document.createElement('div');
      header.innerHTML = `
        <div class="item-card-top">
          <h2>${spec.name}</h2>
          <span class="item-meta">${spec.rarity}</span>
        </div>
        <div class="item-meta">${spec.latin} • ${biomeLabel}</div>
      `;

      const stats = document.createElement('div');
      stats.className = 'item-stats';
      if (record) {
        stats.innerHTML = `
          <span class="mini-stat">Złowiono: ${record.count}</span>
          <span class="mini-stat">Rekord: ${record.maxWeight.toFixed(2)} kg (${record.maxLength} cm)</span>
          <span class="mini-stat">Medal: ${TROPHY_LABELS[record.bestTier]}</span>
        `;
      } else {
        stats.innerHTML = `<span class="mini-stat">Jeszcze nie złowiono</span><span class="mini-stat">Głębokość: ${spec.depthMin}–${spec.depthMax} m</span>`;
      }

      const desc = document.createElement('p');
      desc.className = 'item-desc';
      desc.textContent = spec.description;

      card.append(thumb, header, stats, desc);
      grid.appendChild(card);
    }

    container.appendChild(grid);
    this.atlasDialog.showModal();
  }

  openMap() {
    const state = this.engine.state;
    const container = document.getElementById('map-content');
    container.replaceChildren();

    const orderedScenes = [
      SCENES.find((s) => s.id === state.sceneId),
      ...SCENES.filter((s) => s.id !== state.sceneId),
    ].filter(Boolean);

    for (const scene of orderedScenes) {
      const heading = document.createElement('h2');
      heading.className = 'section-heading-inline';
      heading.textContent = `${scene.title} (${scene.badge})`;
      container.appendChild(heading);

      const grid = document.createElement('div');
      grid.className = 'card-grid';

      for (const loc of LOCATIONS.filter((l) => l.sceneId === scene.id)) {
        const unlocked = state.unlockedLocations.includes(loc.id);
        const isCurrent = state.locationId === loc.id;
        const card = document.createElement('article');
        card.className = `item-card${isCurrent ? ' is-current' : ''}`;

        const topFish = Object.keys(loc.spawnWeights)
          .filter((id) => SPECIES[id].isMahi || SPECIES[id].isTrout || SPECIES[id].rare)
          .map((id) => SPECIES[id].shortName)
          .join(', ');

        card.innerHTML = `
          <div>
            <div class="item-card-top">
              <h2>${loc.name}</h2>
              <span class="item-meta">${loc.region}</span>
            </div>
            <p class="item-desc">${loc.description}</p>
          </div>
          <div class="item-stats">
            <span class="mini-stat">Głębokość: ${loc.maxDepthM} m</span>
            <span class="mini-stat">Temp: ${loc.waterTemp}</span>
            <span class="mini-stat">Ryby: ${topFish}</span>
          </div>
        `;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = isCurrent ? 'btn-secondary' : 'btn-primary';
        if (isCurrent) {
          btn.textContent = 'Aktualne łowisko';
          btn.disabled = true;
        } else if (unlocked) {
          btn.textContent = 'Przejdź na to łowisko';
        } else if (state.reputation < loc.minRep) {
          btn.textContent = `Wymaga ${loc.minRep} Rep`;
          btn.disabled = true;
        } else if (state.credits < loc.unlockCost) {
          btn.textContent = `Odblokuj za ${loc.unlockCost} Cr`;
          btn.disabled = true;
        } else {
          btn.textContent = `Odblokuj i przejdź (${loc.unlockCost} Cr)`;
        }

        btn.addEventListener('click', () => {
          const res = this.engine.unlockOrTravelLocation(loc.id);
          if (!res.ok) {
            this.engine.notify(res.reason || 'Brak uprawnień', 'warn');
          } else {
            this.mapDialog.close();
            this.onSceneSelected?.(loc.sceneId);
          }
        });

        card.appendChild(btn);
        grid.appendChild(card);
      }

      container.appendChild(grid);
    }

    this.mapDialog.showModal();
  }

  openHelp() {
    this.helpDialog.showModal();
  }
}
