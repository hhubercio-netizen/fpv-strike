import { cloneSettings, defaultSettings, type Settings } from '../core/settings';
import type { Sticks } from '../input/Input';
import { bfRate } from '../drone/rates';
import { WARHEADS, WARHEAD_ORDER, buildDroneSpec } from '../combat/warheads';
import { DRONE_FRAMES, FRAME_ORDER } from '../drone/frames';
import { MAPS, MAP_ORDER, type MapId } from '../maps/maps';
import { MISSIONS, loadProgress } from '../missions/MissionManager';
import type { MissionDef, MissionOutcome } from '../missions/types';
import {
  UPGRADES,
  UPGRADE_ORDER,
  buyUpgrade,
  getUpgradeBonuses,
  nextUpgradeCost,
  type UpgradeId,
  type WorkshopState,
} from '../save/workshop';

export interface PauseContext {
  missionTitle: string;
  objectivesDone: number;
  objectivesTotal: number;
  dronesLeft: number;
  reason?: string;
}

interface MenuHandlers {
  onStart(mission: MissionDef, overrideMapId?: MapId): void;
  onResume(): void;
  onRestart(): void;
  onDeploy(): void;
  onExitToMenu(): void;
  onChange(s: Settings): void;
  onWorkshopChange(): void;
}

type Page = 'main' | 'pause' | 'deploy' | 'workshop' | 'settings' | 'controls' | 'result';

const CHANNELS = [
  ['throttle', 'Gaz'],
  ['yaw', 'Yaw (obrót)'],
  ['pitch', 'Pitch (przód/tył)'],
  ['roll', 'Roll (przechył)'],
] as const;

export class Menu {
  readonly root: HTMLDivElement;
  visible = true;
  page: Page = 'main';
  private returnTo: 'main' | 'pause' = 'main';
  private pauseCtx: PauseContext | null = null;
  private selectedMissionId = MISSIONS[1]?.id ?? MISSIONS[0].id;
  private sandboxMapId: MapId = 'steppe';
  private lastOutcome: { mission: MissionDef; outcome: MissionOutcome; earnedCredits: number } | null = null;
  private axisBars: HTMLDivElement[] = [];
  private chanBars: Record<string, HTMLDivElement> = {};
  private padLabel: HTMLDivElement | null = null;

  constructor(
    parent: HTMLElement,
    private settings: Settings,
    private workshop: WorkshopState,
    private h: MenuHandlers,
  ) {
    this.root = document.createElement('div');
    this.root.className = 'menu';
    parent.appendChild(this.root);
    this.render();
  }

  showMain(): void {
    this.visible = true;
    this.returnTo = 'main';
    this.page = 'main';
    this.root.style.display = '';
    this.render();
  }

  showPause(ctx: PauseContext): void {
    this.visible = true;
    this.returnTo = 'pause';
    this.pauseCtx = ctx;
    this.page = 'pause';
    this.root.style.display = '';
    this.render();
  }

  showDeploy(ctx: PauseContext): void {
    this.visible = true;
    this.returnTo = 'pause';
    this.pauseCtx = ctx;
    this.page = 'deploy';
    this.root.style.display = '';
    this.render();
  }

  showResult(mission: MissionDef, outcome: MissionOutcome, earnedCredits = 0): void {
    this.visible = true;
    this.returnTo = 'main';
    this.lastOutcome = { mission, outcome, earnedCredits };
    this.page = 'result';
    this.root.style.display = '';
    this.render();
  }

  hide(): void {
    this.visible = false;
    this.root.style.display = 'none';
  }

  private go(p: Page): void {
    this.page = p;
    this.render();
  }

  private changed(): void {
    this.h.onChange(this.settings);
    const mr = this.root.querySelector<HTMLElement>('#maxrate');
    if (mr) mr.textContent = this.maxRateText();
  }

  private maxRateText(): string {
    const s = this.settings;
    const rp = Math.round(bfRate(1, s.rcRate, s.superRate, s.expo));
    const ry = Math.round(bfRate(1, s.yawRcRate, s.yawSuperRate, s.yawExpo));
    return `Maks. obrót: roll/pitch ${rp}°/s, yaw ${ry}°/s`;
  }

  private render(): void {
    this.axisBars = [];
    this.chanBars = {};
    this.padLabel = null;
    if (this.page === 'main') this.renderMain();
    else if (this.page === 'pause') this.renderPause();
    else if (this.page === 'deploy') this.renderDeploy();
    else if (this.page === 'workshop') this.renderWorkshop();
    else if (this.page === 'settings') this.renderSettings();
    else if (this.page === 'result') this.renderResult();
    else this.renderControls();
  }

  private currentMission(): MissionDef {
    return MISSIONS.find((m) => m.id === this.selectedMissionId) ?? MISSIONS[0];
  }

  private renderTopBar(active: 'main' | 'workshop' | 'settings' | 'controls'): string {
    const prog = loadProgress();
    const totalStars = Object.values(prog).reduce((s, p) => s + (p.stars ?? 0), 0);
    const maxStars = MISSIONS.length * 3;
    return `
      <div class="topbar">
        <div class="brand">
          <span class="brand-dot"></span>
          <span class="brand-name">FPV STRIKE</span>
          <span class="brand-ver">${MAP_ORDER.length} MAP &bull; ${MISSIONS.length} MISJI</span>
        </div>
        <div class="nav-tabs">
          <button class="tab ${active === 'main' ? 'active' : ''}" data-act="main">KAMPANIA</button>
          <button class="tab shop-tab ${active === 'workshop' ? 'active' : ''}" data-act="workshop">WARSZTAT</button>
          <button class="tab ${active === 'settings' ? 'active' : ''}" data-act="settings">USTAWIENIA</button>
          <button class="tab ${active === 'controls' ? 'active' : ''}" data-act="controls">STEROWANIE</button>
        </div>
        <div class="badges">
          <span class="badge star-badge">★ ${totalStars}/${maxStars}</span>
          <span class="badge cr-badge">${this.workshop.credits} CR</span>
        </div>
      </div>`;
  }

  private renderStatsBlock(): string {
    const f = DRONE_FRAMES[this.settings.frame] ?? DRONE_FRAMES.fpv7;
    const w = WARHEADS[this.settings.warhead];
    const bon = getUpgradeBonuses(this.workshop.levels);
    const sp = buildDroneSpec(f, w, bon);
    const twrPct = Math.min(100, Math.round((sp.twr / 9) * 100));
    const batPct = Math.min(100, Math.round((sp.capacityMah / 6500) * 100));
    const dmgPct = Math.min(100, Math.round((w.directDamage / 170) * 100));
    return `
      <div class="stat-bars" id="loadout-stats">
        <div class="sbar"><span>Ciąg (TWR)</span><div class="track"><div class="fill" style="width:${twrPct}%"></div></div><b>${sp.twr.toFixed(1)}</b></div>
        <div class="sbar"><span>Bateria</span><div class="track"><div class="fill" style="width:${batPct}%"></div></div><b>${sp.capacityMah} mAh</b></div>
        <div class="sbar"><span>Siła głowicy</span><div class="track"><div class="fill warn" style="width:${dmgPct}%"></div></div><b>${w.shortName} (${sp.mass.toFixed(2)} kg)</b></div>
      </div>`;
  }

  private renderMain(): void {
    const m = this.currentMission();
    const prog = loadProgress();
    const f = DRONE_FRAMES[this.settings.frame] ?? DRONE_FRAMES.fpv7;
    const w = WARHEADS[this.settings.warhead];
    const fOpts = FRAME_ORDER.map(
      (id) =>
        `<option value="${id}" ${id === f.id ? 'selected' : ''}>${DRONE_FRAMES[id].name} (${DRONE_FRAMES[id].spec.capacityMah} mAh)</option>`,
    ).join('');
    const wOpts = WARHEAD_ORDER.map(
      (id) =>
        `<option value="${id}" ${id === this.settings.warhead ? 'selected' : ''}>${WARHEADS[id].name} (+${WARHEADS[id].mass} kg)</option>`,
    ).join('');
    const mapOpts = MAP_ORDER.map(
      (id) => `<option value="${id}" ${id === this.sandboxMapId ? 'selected' : ''}>${MAPS[id].name}</option>`,
    ).join('');

    const missionCards = MISSIONS.map((mis) => {
      const p = prog[mis.id];
      const stars = p ? '★'.repeat(p.stars) + '☆'.repeat(3 - p.stars) : '☆☆☆';
      const active = mis.id === m.id ? 'active' : '';
      const mapName = MAPS[mis.mapId]?.name ?? mis.mapId;
      return `<div class="mcard ${active}" data-mission="${mis.id}">
        <div class="mcard-top"><strong>${mis.title}</strong><span class="stars">${stars}</span></div>
        <div class="mcard-meta">
          <span class="pill">${mapName}</span>
          <span>Wiatr ${mis.windSpeed} m/s</span>
          <span>${mis.droneStock > 0 ? `${mis.droneStock} dronów` : '∞ dronów'}</span>
        </div>
      </div>`;
    }).join('');

    const mapInfo = m.type === 'free_hunt' ? MAPS[this.sandboxMapId] : MAPS[m.mapId];

    this.root.innerHTML = `
      <div class="shell">
        ${this.renderTopBar('main')}
        <div class="dashboard">
          <div class="pane left-pane">
            <div class="pane-title">OPERACJE I MISJE (${MISSIONS.length})</div>
            <div class="mlist">${missionCards}</div>
          </div>
          <div class="pane right-pane">
            <div class="pane-title">ODPRAWA TAKTYCZNA</div>
            <h2 class="mission-h">${m.title}</h2>
            <div class="map-banner">
              <span class="pill accent">${mapInfo.name}</span>
              <span class="map-sub">${mapInfo.subtitle}</span>
            </div>
            <p class="desc">${m.description}</p>

            <div class="loadout-box">
              <div class="box-title">KONFIGURACJA DRONA</div>
              ${
                m.type === 'free_hunt'
                  ? `<label class="fld"><span>Mapa</span><select id="sandbox-map">${mapOpts}</select></label>`
                  : ''
              }
              <label class="fld"><span>Rama drona</span><select data-key="frame">${fOpts}</select></label>
              <label class="fld"><span>Głowica</span><select data-key="warhead">${wOpts}</select></label>
              <p class="hint" id="wh-desc">${f.description} ${w.description}</p>
              ${this.renderStatsBlock()}
            </div>

            <button data-act="start" class="cta">ROZPOCZNIJ MISJĘ</button>
            <div class="pad-status"></div>
          </div>
        </div>
      </div>`;

    this.padLabel = this.root.querySelector('.pad-status');
    this.root.querySelectorAll<HTMLElement>('[data-mission]').forEach((card) => {
      card.addEventListener('click', () => {
        this.selectedMissionId = card.dataset.mission!;
        const selM = this.currentMission();
        this.settings.warhead = selM.recommendedWarhead;
        this.settings.frame = selM.recommendedFrame;
        this.changed();
        this.render();
      });
    });
    const mapSel = this.root.querySelector<HTMLSelectElement>('#sandbox-map');
    mapSel?.addEventListener('input', () => {
      this.sandboxMapId = mapSel.value as MapId;
      this.render();
    });
    const refreshLoadout = () => {
      const cf = DRONE_FRAMES[this.settings.frame] ?? DRONE_FRAMES.fpv7;
      const cw = WARHEADS[this.settings.warhead];
      const desc = this.root.querySelector('#wh-desc');
      if (desc) desc.textContent = `${cf.description} ${cw.description}`;
      const stats = this.root.querySelector('#loadout-stats');
      if (stats) stats.outerHTML = this.renderStatsBlock();
    };
    const fsel = this.root.querySelector<HTMLSelectElement>('[data-key="frame"]');
    fsel?.addEventListener('input', () => {
      this.settings.frame = fsel.value as Settings['frame'];
      refreshLoadout();
      this.changed();
    });
    const sel = this.root.querySelector<HTMLSelectElement>('[data-key="warhead"]');
    sel?.addEventListener('input', () => {
      this.settings.warhead = sel.value as Settings['warhead'];
      refreshLoadout();
      this.changed();
    });
    this.bindNav();
  }

  /** Kompaktowe menu pauzy — nie zastępuje ekranu kampanii! */
  private renderPause(): void {
    const c = this.pauseCtx;
    const stockTxt = !c ? '' : c.dronesLeft < 0 ? 'Drony: ∞' : `Drony w zapasie: ${c.dronesLeft}`;
    this.root.innerHTML = `
      <div class="modal compact">
        <div class="modal-tag">PAUZA OPERACYJNA</div>
        <h2>${c?.missionTitle ?? 'MISJA W TOKU'}</h2>
        ${
          c
            ? `<div class="pause-meta"><span>Cele: <b>${c.objectivesDone}/${c.objectivesTotal}</b></span><span>${stockTxt}</span></div>`
            : ''
        }
        <div class="vbtns">
          <button data-act="resume" class="cta">WZNÓW LOT</button>
          <button data-act="deploy-open">ZMIEŃ DRONA / GŁOWICĘ</button>
          <button data-act="restart">RESTART MISJI</button>
          <button data-act="settings">USTAWIENIA</button>
          <button data-act="controls">STEROWANIE</button>
          <button data-act="exit" class="danger">WYJDŹ DO MENU GŁÓWNEGO</button>
        </div>
        <div class="pad-status"></div>
      </div>`;
    this.padLabel = this.root.querySelector('.pad-status');
    this.bindNav();
  }

  /** Szybki wybór drona i głowicy po śmierci / przed kolejnym startem! */
  private renderDeploy(): void {
    const c = this.pauseCtx;
    const stockTxt = !c ? '' : c.dronesLeft < 0 ? '∞' : `${c.dronesLeft}`;
    const frameBtns = FRAME_ORDER.map((id) => {
      const f = DRONE_FRAMES[id];
      const active = this.settings.frame === id ? 'selected' : '';
      return `<button class="pick-tile ${active}" data-pick-frame="${id}">
        <span class="pt-name">${f.name}</span>
        <span class="pt-sub">${f.spec.capacityMah} mAh</span>
      </button>`;
    }).join('');

    const whBtns = WARHEAD_ORDER.map((id) => {
      const w = WARHEADS[id];
      const active = this.settings.warhead === id ? 'selected' : '';
      return `<button class="pick-tile ${active}" data-pick-wh="${id}">
        <span class="pt-name">${w.shortName}</span>
        <span class="pt-sub">+${w.mass} kg</span>
      </button>`;
    }).join('');

    const curF = DRONE_FRAMES[this.settings.frame] ?? DRONE_FRAMES.fpv7;
    const curW = WARHEADS[this.settings.warhead];

    this.root.innerHTML = `
      <div class="modal deploy-modal">
        <div class="deploy-hdr">
          <div>
            <div class="modal-tag">WYBÓR KOLEJNEGO DRONA</div>
            <h2>${c?.reason ?? 'PRZYGOTUJ KOLEJNY WYLOT'}</h2>
          </div>
          <div class="badges">
            <span class="badge">CELE ${c?.objectivesDone ?? 0}/${c?.objectivesTotal ?? 0}</span>
            <span class="badge cr-badge">DRONY: ${stockTxt}</span>
          </div>
        </div>

        <div class="pick-section">
          <div class="pane-title">1. WYBIERZ RAMĘ DRONA</div>
          <div class="pick-grid frames">${frameBtns}</div>
        </div>

        <div class="pick-section">
          <div class="pane-title">2. WYBIERZ GŁOWICĘ (WIDOCZNĄ W KAMERZE FPV)</div>
          <div class="pick-grid warheads">${whBtns}</div>
        </div>

        <p class="hint" style="margin:6px 0 8px">${curF.description} ${curW.description}</p>
        ${this.renderStatsBlock()}

        <div class="deploy-actions">
          <button data-act="deploy-go" class="cta">WYLOT DRONA (✕ / SPACJA)</button>
          <button data-act="pause-back">PAUZA</button>
        </div>
      </div>`;

    this.root.querySelectorAll<HTMLButtonElement>('[data-pick-frame]').forEach((b) => {
      b.addEventListener('click', () => {
        this.settings.frame = b.dataset.pickFrame as Settings['frame'];
        this.changed();
        this.render();
      });
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-pick-wh]').forEach((b) => {
      b.addEventListener('click', () => {
        this.settings.warhead = b.dataset.pickWh as Settings['warhead'];
        this.changed();
        this.render();
      });
    });
    this.bindNav();
  }

  private renderWorkshop(): void {
    const cards = UPGRADE_ORDER.map((id) => {
      const u = UPGRADES[id];
      const lvl = this.workshop.levels[id] ?? 0;
      const cost = nextUpgradeCost(this.workshop, id);
      const pips = '■'.repeat(lvl) + '□'.repeat(3 - lvl);
      const canBuy = cost !== null && this.workshop.credits >= cost;
      const nextInfo = cost !== null ? `Następny: ${u.levelLabels[lvl + 1]}` : 'MAKS. POZIOM';
      return `<div class="ucard">
        <div class="ucard-top">
          <strong>${u.name}</strong>
          <span class="pips">${pips} (${lvl}/3)</span>
        </div>
        <p class="hint" style="margin:4px 0">${u.description}</p>
        <div class="ucard-bot">
          <span class="cur-lvl">Teraz: <strong>${u.levelLabels[lvl]}</strong> &bull; ${nextInfo}</span>
          ${
            cost !== null
              ? `<button data-buy="${id}" ${canBuy ? '' : 'disabled'}>KUP (${cost} CR)</button>`
              : `<button disabled>MAX</button>`
          }
        </div>
      </div>`;
    }).join('');

    this.root.innerHTML = `
      <div class="shell">
        ${this.renderTopBar('workshop')}
        <div class="pane single-pane">
          <div class="shop-hdr">
            <h2>Warsztat FPV</h2>
            <div class="cr big-cr">SALDO: ${this.workshop.credits} CR</div>
          </div>
          <p class="hint">Zarabiaj kredyty (CR) za niszczenie pojazdów, dronów wroga i kończenie misji. Ulepszenia działają we wszystkich dronach.</p>
          <div class="ulist">${cards}</div>
        </div>
      </div>`;

    this.root.querySelectorAll<HTMLButtonElement>('[data-buy]').forEach((b) => {
      b.addEventListener('click', () => {
        const id = b.dataset.buy as UpgradeId;
        if (buyUpgrade(this.workshop, id)) {
          this.h.onWorkshopChange();
          this.render();
        }
      });
    });
    this.bindNav();
  }

  private renderResult(): void {
    const res = this.lastOutcome;
    if (!res) {
      this.go('main');
      return;
    }
    const { mission, outcome, earnedCredits } = res;
    const won = outcome.status === 'won';
    const stars = won ? '★'.repeat(outcome.stars) + '☆'.repeat(3 - outcome.stars) : '☆☆☆';
    const nextIdx = MISSIONS.findIndex((x) => x.id === mission.id) + 1;
    const hasNext = won && nextIdx < MISSIONS.length;

    this.root.innerHTML = `
      <div class="modal compact">
        <div class="modal-tag">${won ? 'RAPORT KOŃCOWY' : 'KONIEC OPERACJI'}</div>
        <h1 class="${won ? 'win' : 'lose'}">${won ? 'MISJA WYKONANA' : 'MISJA NIEUDANA'}</h1>
        <p class="sub">${mission.title}</p>
        <div class="result-stars">${stars}</div>
        <p class="hint">${outcome.reason}</p>
        <p class="hint">Czas: ${Math.floor(outcome.timeSec)} s &bull; Zużyte drony: ${outcome.dronesUsed}</p>
        ${earnedCredits > 0 ? `<p class="cr big-cr">+${earnedCredits} CR (Saldo: ${this.workshop.credits} CR)</p>` : ''}
        <div class="vbtns">
          ${hasNext ? `<button data-act="next" class="cta">NASTĘPNA MISJA</button>` : ''}
          <button data-act="start" class="${hasNext ? '' : 'cta'}">POWTÓRZ MISJĘ</button>
          <button data-act="workshop" class="shop-btn">WARSZTAT</button>
          <button data-act="main">MENU GŁÓWNE</button>
        </div>
      </div>`;
    this.bindNav();
  }

  private renderControls(): void {
    const fromPause = this.returnTo === 'pause';
    const body = `
      <h2>Sterowanie</h2>
      <div class="cols">
        <div>
          <h3>Pad PS4 (Mode 2)</h3>
          <table>
            <tr><td>Lewa gałka góra/dół</td><td>Gaz (środek = ${this.settings.throttleMid}%)</td></tr>
            <tr><td>Lewa gałka lewo/prawo</td><td>Yaw</td></tr>
            <tr><td>Prawa gałka</td><td>Pitch / Roll</td></tr>
            <tr><td>✕ Krzyżyk</td><td>Uzbrój / rozbrój / szybki wylot</td></tr>
            <tr><td>○ Kółko</td><td>Powrót na start</td></tr>
            <tr><td>△ Trójkąt</td><td>Tryb ACRO / ANGLE</td></tr>
            <tr><td>□ Kwadrat</td><td>Kamera FPV / zza drona</td></tr>
            <tr><td>L1 / R1</td><td>Kąt kamery − / +</td></tr>
            <tr><td>D-pad ← / →</td><td>Zmiana drona / głowicy</td></tr>
            <tr><td>D-pad ↑</td><td>Znaczniki celów wł./wył.</td></tr>
            <tr><td>L2 / R3</td><td>Zrzut granatu (Bombowiec) / kamera w dół</td></tr>
            <tr><td>L3</td><td>Termowizja / Noktowizja</td></tr>
            <tr><td>Options</td><td>Pauza</td></tr>
          </table>
        </div>
        <div>
          <h3>Klawiatura</h3>
          <table>
            <tr><td>W / S</td><td>Gaz + / − (X = zero)</td></tr>
            <tr><td>A / D</td><td>Yaw</td></tr>
            <tr><td>Strzałki</td><td>Pitch / Roll</td></tr>
            <tr><td>Spacja</td><td>Uzbrój / rozbrój / szybki wylot</td></tr>
            <tr><td>R</td><td>Powrót na start</td></tr>
            <tr><td>M</td><td>Tryb ACRO / ANGLE</td></tr>
            <tr><td>C</td><td>Kamera</td></tr>
            <tr><td>Q / E</td><td>Kąt kamery</td></tr>
            <tr><td>F / G / H</td><td>Dron / głowica / znaczniki celów</td></tr>
            <tr><td>B / V / T</td><td>Zrzut granatu / kamera w dół / termo i nokto</td></tr>
            <tr><td>Esc</td><td>Pauza</td></tr>
          </table>
          <p class="hint">Na klawiaturze polecam tryb ANGLE.</p>
        </div>
      </div>
      <p class="hint">Uzbrajanie: gaz musi być na zero (lewa gałka w dół do oporu) i wciśnij ✕.
      Po puszczeniu gałki gaz wraca na ${this.settings.throttleMid}% (można zmienić w Ustawieniach). Pad musi wcisnąć dowolny przycisk, zanim przeglądarka go wykryje.</p>`;

    if (fromPause) {
      this.root.innerHTML = `<div class="modal wide-modal">${body}<div class="modal-foot"><button data-act="back">WRÓĆ DO PAUZY</button></div></div>`;
    } else {
      this.root.innerHTML = `<div class="shell">${this.renderTopBar('controls')}<div class="pane single-pane">${body}</div></div>`;
    }
    this.bindNav();
  }

  private slider(label: string, key: keyof Settings, min: number, max: number, step: number, unit = ''): string {
    const v = this.settings[key] as number;
    return `<label class="row"><span>${label}</span>
      <input type="range" min="${min}" max="${max}" step="${step}" value="${v}" data-key="${key}">
      <output>${v}${unit}</output></label>`;
  }

  private renderSettings(): void {
    const s = this.settings;
    const fromPause = this.returnTo === 'pause';
    const axisOpts = (sel: number) =>
      Array.from({ length: 8 }, (_, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>oś ${i}</option>`).join('');
    const chanRows = CHANNELS.map(
      ([k, label]) => `
      <div class="row chan">
        <span>${label}</span>
        <select data-axis="${k}">${axisOpts(s.axes[k].axis)}</select>
        <label class="inv"><input type="checkbox" data-inv="${k}" ${s.axes[k].invert ? 'checked' : ''}> odwróć</label>
        <div class="bar"><div class="fill" data-chan="${k}"></div></div>
      </div>`,
    ).join('');

    const content = `
      <h2>Ustawienia</h2>
      <div class="cols">
        <div>
          <h3>Lot</h3>
          <label class="row"><span>Tryb</span>
            <select data-key="mode">
              <option value="acro" ${s.mode === 'acro' ? 'selected' : ''}>ACRO (pełna kontrola)</option>
              <option value="angle" ${s.mode === 'angle' ? 'selected' : ''}>ANGLE (samopoziomowanie)</option>
            </select></label>
          ${this.slider('RC Rate', 'rcRate', 0.5, 2.5, 0.05)}
          ${this.slider('Super Rate', 'superRate', 0, 0.95, 0.01)}
          ${this.slider('Expo', 'expo', 0, 1, 0.01)}
          ${this.slider('Yaw RC Rate', 'yawRcRate', 0.5, 2.5, 0.05)}
          ${this.slider('Yaw Super Rate', 'yawSuperRate', 0, 0.95, 0.01)}
          ${this.slider('Yaw Expo', 'yawExpo', 0, 1, 0.01)}
          <p class="hint" id="maxrate">${this.maxRateText()}</p>
          ${this.slider('Maks. kąt (ANGLE)', 'angleLimit', 20, 80, 1, '°')}
          <h3>Kamera i grafika</h3>
          ${this.slider('Kąt kamery', 'cameraTilt', 0, 60, 1, '°')}
          ${this.slider('FOV (pionowy)', 'fov', 60, 120, 1, '°')}
          <label class="row"><span>Jakość grafiki</span>
            <select data-key="graphicsQuality">
              <option value="low" ${s.graphicsQuality === 'low' ? 'selected' : ''}>Niska (maks. FPS)</option>
              <option value="medium" ${s.graphicsQuality === 'medium' ? 'selected' : ''}>Średnia</option>
              <option value="high" ${s.graphicsQuality === 'high' ? 'selected' : ''}>Wysoka</option>
            </select></label>
          <label class="row"><span>Obraz FPV</span>
            <select data-key="fpvStyle">
              <option value="chunky" ${s.fpvStyle === 'chunky' ? 'selected' : ''}>Analogowy (chunky)</option>
              <option value="clean" ${s.fpvStyle === 'clean' ? 'selected' : ''}>Cyfrowy (ostry)</option>
            </select></label>
          <label class="row"><span>Cienie</span><input type="checkbox" data-key="shadows" ${s.shadows ? 'checked' : ''}></label>
          <label class="row"><span>Znaczniki celów</span><input type="checkbox" data-key="targetMarkers" ${s.targetMarkers ? 'checked' : ''}></label>
          ${this.slider('Głośność', 'volume', 0, 1, 0.05)}
        </div>
        <div>
          <h3>Pad / aparatura</h3>
          <div class="pad-status"></div>
          <label class="row"><span>Źródło gazu</span>
            <select data-key="throttleSource">
              <option value="stick" ${s.throttleSource === 'stick' ? 'selected' : ''}>Gałka</option>
              <option value="r2" ${s.throttleSource === 'r2' ? 'selected' : ''}>Spust R2</option>
            </select></label>
          ${this.slider('Gaz w środku (pad)', 'throttleMid', 10, 60, 1, '%')}
          ${this.slider('Martwa strefa', 'deadzone', 0, 0.2, 0.01)}
          <h3>Kanały</h3>
          ${chanRows}
          <h3>Surowe osie</h3>
          <div class="axes"></div>
          <p class="hint">Aparatura RC przez USB: poruszaj drążkami, sprawdź, która oś się rusza, i przypisz ją do kanału.</p>
        </div>
      </div>
      <div class="modal-foot">
        <button data-act="reset">PRZYWRÓĆ DOMYŚLNE</button>
        ${fromPause ? '<button data-act="back" class="cta-sm">WRÓĆ DO PAUZY</button>' : ''}
      </div>`;

    if (fromPause) {
      this.root.innerHTML = `<div class="modal wide-modal">${content}</div>`;
    } else {
      this.root.innerHTML = `<div class="shell">${this.renderTopBar('settings')}<div class="pane single-pane">${content}</div></div>`;
    }

    const axesDiv = this.root.querySelector('.axes')!;
    for (let i = 0; i < 8; i++) {
      const row = document.createElement('div');
      row.className = 'row axis';
      row.innerHTML = `<span>oś ${i}</span><div class="bar"><div class="fill"></div></div>`;
      axesDiv.appendChild(row);
      this.axisBars.push(row.querySelector('.fill') as HTMLDivElement);
    }
    this.root.querySelectorAll<HTMLDivElement>('[data-chan]').forEach((el) => (this.chanBars[el.dataset.chan!] = el));
    this.padLabel = this.root.querySelector('.pad-status');

    this.root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-key]').forEach((el) => {
      el.addEventListener('input', () => {
        const key = el.dataset.key as keyof Settings;
        const rec = this.settings as unknown as Record<string, unknown>;
        if (el instanceof HTMLInputElement && el.type === 'checkbox') rec[key] = el.checked;
        else if (el instanceof HTMLInputElement && el.type === 'range') {
          rec[key] = parseFloat(el.value);
          const out = el.parentElement?.querySelector('output');
          if (out) {
            const unit =
              key === 'cameraTilt' || key === 'fov' || key === 'angleLimit'
                ? '°'
                : key === 'throttleMid'
                  ? '%'
                  : '';
            out.textContent = el.value + unit;
          }
        } else rec[key] = el.value;
        this.changed();
      });
    });
    this.root.querySelectorAll<HTMLSelectElement>('[data-axis]').forEach((el) => {
      el.addEventListener('input', () => {
        this.settings.axes[el.dataset.axis as keyof Settings['axes']].axis = parseInt(el.value, 10);
        this.changed();
      });
    });
    this.root.querySelectorAll<HTMLInputElement>('[data-inv]').forEach((el) => {
      el.addEventListener('input', () => {
        this.settings.axes[el.dataset.inv as keyof Settings['axes']].invert = el.checked;
        this.changed();
      });
    });
    this.bindNav();
  }

  private bindNav(): void {
    this.root.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => {
      b.addEventListener('click', () => {
        const act = b.dataset.act;
        if (act === 'start') {
          const cur = this.currentMission();
          this.h.onStart(cur, cur.type === 'free_hunt' ? this.sandboxMapId : undefined);
        } else if (act === 'resume') this.h.onResume();
        else if (act === 'restart') this.h.onRestart();
        else if (act === 'deploy-open') this.go('deploy');
        else if (act === 'deploy-go') this.h.onDeploy();
        else if (act === 'pause-back') this.go('pause');
        else if (act === 'exit') this.h.onExitToMenu();
        else if (act === 'back') this.go(this.returnTo);
        else if (act === 'next') {
          const idx = MISSIONS.findIndex((x) => x.id === this.selectedMissionId);
          if (idx >= 0 && idx + 1 < MISSIONS.length) {
            this.selectedMissionId = MISSIONS[idx + 1].id;
            const nextM = this.currentMission();
            this.settings.warhead = nextM.recommendedWarhead;
            this.settings.frame = nextM.recommendedFrame;
            this.changed();
            this.h.onStart(nextM);
          }
        } else if (act === 'reset') {
          Object.assign(this.settings, cloneSettings(defaultSettings));
          this.changed();
          this.render();
        } else this.go(act as Page);
      });
    });
  }

  /** Podgląd na żywo osi pada i kanałów. */
  updateLive(gp: Gamepad | null, sticks: Sticks): void {
    if (!this.visible) return;
    if (this.padLabel) {
      this.padLabel.textContent = gp
        ? `PAD: ${gp.id.slice(0, 54)}`
        : 'Brak pada — podłącz i wciśnij dowolny przycisk';
      this.padLabel.classList.toggle('ok', !!gp);
    }
    if (gp) {
      this.axisBars.forEach((bar, i) => {
        const v = gp.axes[i];
        if (v === undefined) {
          bar.style.width = '0';
          return;
        }
        bar.style.left = `${50 + Math.min(0, v) * 50}%`;
        bar.style.width = `${Math.abs(v) * 50}%`;
      });
    }
    const set = (k: string, v: number, centered: boolean) => {
      const bar = this.chanBars[k];
      if (!bar) return;
      if (centered) {
        bar.style.left = `${50 + Math.min(0, v) * 50}%`;
        bar.style.width = `${Math.abs(v) * 50}%`;
      } else {
        bar.style.left = '0';
        bar.style.width = `${v * 100}%`;
      }
    };
    set('throttle', sticks.throttle, false);
    set('yaw', sticks.yaw, true);
    set('pitch', sticks.pitch, true);
    set('roll', sticks.roll, true);
  }
}
