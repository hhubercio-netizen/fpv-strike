import * as THREE from 'three';
import type { Vehicle } from '../entities/Vehicle';
import type { EnemyDrone } from '../entities/EnemyDrone';

export interface OsdData {
  state: 'disarmed' | 'armed' | 'crashed';
  mode: string;
  throttle: number;
  voltage: number;
  cellVoltage: number;
  mah: number;
  speedKmh: number;
  altitude: number;
  homeDist: number;
  homeAngle: number; // rad, 0 = dom na wprost
  signal: number;
  jam: number;
  windSpeed: number;
  windRelAngle: number; // kierunek wiatru względem dziobu drona
  flightTime: number;
  timeRemaining: number; // <= 0 jeśli brak limitu
  fps: number;
  input: string;
  view: string;
  tilt: number;
  frame: string;
  warhead: string;
  inCover: boolean;
  spotted: boolean;
  visionMode: 'normal' | 'thermal' | 'nvg';
  dropCam: boolean;
  fiberUsed: number;
  fiberMax: number;
  bombsLeft: number;
  bombsMax: number;
  gatesPassed: number;
  gatesTotal: number;
  targetsDestroyed: number;
  targetsTotal: number;
  dronesLeft: number; // -1 = bez limitu
  replayTitle: string;
  replaySub: string;
}

const ARROWS = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];
const _proj = new THREE.Vector3();

function arrowFor(angle: number): string {
  const sector = Math.round((((angle % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) / (Math.PI / 4)) % 8;
  return ARROWS[sector];
}

/** OSD w stylu Betaflight + opcjonalne znaczniki celów i baner powtórki uderzenia. */
export class Osd {
  readonly root: HTMLDivElement;
  private el: Record<string, HTMLDivElement> = {};
  private markersLayer: HTMLDivElement;
  private markerEls = new Map<string, HTMLDivElement>();
  private flashUntil = 0;
  private lastUpdate = 0;

  constructor(parent: HTMLElement) {
    this.markersLayer = document.createElement('div');
    this.markersLayer.className = 'markers';
    parent.appendChild(this.markersLayer);

    this.root = document.createElement('div');
    this.root.className = 'osd';
    const names = [
      'rssi',
      'targets',
      'warhead',
      'wind',
      'bat',
      'mah',
      'drones',
      'timer',
      'thr',
      'mode',
      'speed',
      'alt',
      'home',
      'warn',
      'flash',
      'replay',
      'info',
      'cross',
    ];
    for (const n of names) {
      const d = document.createElement('div');
      d.className = `osd-${n}`;
      this.root.appendChild(d);
      this.el[n] = d;
    }
    this.el.cross.textContent = '+';
    parent.appendChild(this.root);
  }

  flash(text: string, seconds = 2): void {
    this.el.flash.textContent = text;
    this.flashUntil = performance.now() + seconds * 1000;
  }

  setVisible(v: boolean): void {
    this.root.style.display = v ? '' : 'none';
    this.markersLayer.style.display = v ? '' : 'none';
  }

  clearMarkers(): void {
    this.markersLayer.innerHTML = '';
    this.markerEls.clear();
  }

  update(d: OsdData): void {
    const now = performance.now();
    this.el.flash.style.display = now < this.flashUntil ? '' : 'none';

    if (d.replayTitle) {
      this.el.replay.style.display = '';
      this.el.replay.innerHTML = `<div class="rep-title">${d.replayTitle}</div><div class="rep-sub">${d.replaySub}</div>`;
    } else {
      this.el.replay.style.display = 'none';
    }

    if (now - this.lastUpdate < 50) return;
    this.lastUpdate = now;

    if (d.fiberMax > 0) {
      this.el.rssi.textContent = `KABEL ${Math.round(d.fiberUsed)}/${d.fiberMax} M  WRE: ODPORNY`;
      this.el.rssi.classList.toggle('blink', d.fiberUsed > d.fiberMax * 0.8);
    } else {
      const effSignal = Math.max(0, d.signal * (1 - d.jam * 0.85));
      const rssi = Math.round(effSignal * 99);
      this.el.rssi.textContent = `RSSI ${String(rssi).padStart(2, '0')}  LQ ${effSignal > 0.08 ? 100 : Math.round(effSignal * 1000)}`;
      this.el.rssi.classList.toggle('blink', effSignal < 0.25 || d.jam > 0.35);
    }

    const gateTxt = d.gatesTotal > 0 ? ` | BRAMKI ${d.gatesPassed}/${d.gatesTotal}` : '';
    this.el.targets.textContent = `CELE ${d.targetsDestroyed}/${d.targetsTotal}${gateTxt}`;

    const bombTxt = d.bombsMax > 0 ? ` | GRANATY ${d.bombsLeft}/${d.bombsMax}` : '';
    const visTxt = d.visionMode === 'thermal' ? ' | TERMO' : d.visionMode === 'nvg' ? ' | NOKTO (NVG)' : '';
    this.el.warhead.textContent = `${d.frame} | ${d.warhead}${bombTxt}${visTxt}`;
    this.el.wind.textContent =
      d.windSpeed > 0.4 ? `WIATR ${arrowFor(d.windRelAngle)} ${d.windSpeed.toFixed(1)} M/S` : 'WIATR 0 M/S';

    this.el.cross.textContent = d.dropCam ? '⊕' : '+';
    this.el.cross.classList.toggle('drop-reticle', d.dropCam);

    this.el.bat.textContent = `${d.voltage.toFixed(1)}V  ${d.cellVoltage.toFixed(2)}V/C`;
    this.el.bat.classList.toggle('blink', d.cellVoltage < 3.4);
    this.el.mah.textContent = `${Math.round(d.mah)} MAH`;
    this.el.drones.textContent = d.dronesLeft < 0 ? 'DRONY ∞' : `DRONY ${d.dronesLeft}`;
    this.el.drones.classList.toggle('blink', d.dronesLeft === 1);

    const t = Math.floor(d.timeRemaining > 0 ? d.timeRemaining : d.flightTime);
    const prefix = d.timeRemaining > 0 ? 'T-' : '';
    this.el.timer.textContent = `${prefix}${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
    this.el.thr.textContent = `THR ${String(Math.round(d.throttle * 100)).padStart(3, ' ')}%`;
    this.el.mode.textContent = d.mode;
    this.el.speed.textContent = `${Math.round(d.speedKmh)} KM/H`;
    this.el.alt.textContent = `ALT ${d.altitude.toFixed(1)} M`;
    this.el.home.textContent = `${arrowFor(d.homeAngle)} ${Math.round(d.homeDist)} M`;

    let warn = '';
    if (d.replayTitle) warn = '';
    else if (d.state === 'disarmed') warn = 'DISARMED';
    else if (d.state === 'crashed') warn = 'ROZBITY';
    else if (d.jam > 0.22) warn = 'ZAKŁÓCENIA WRE!';
    else if (d.spotted) warn = 'OSTRZAŁ KM! SZUKAJ OSŁONY';
    else if (d.inCover) warn = 'OSŁONA (UKRYTY)';
    else if (d.cellVoltage < 3.3) warn = 'LOW BATTERY';
    else if (d.signal < 0.2) warn = 'SŁABY SYGNAŁ';
    this.el.warn.textContent = warn;
    this.el.warn.classList.toggle('blink', d.jam > 0.22 || d.spotted);
    this.el.warn.classList.toggle('cover', d.inCover && !d.spotted && d.jam <= 0.22);

    this.el.info.textContent = `${d.view} | KAM ${d.tilt}° | ${d.input} | ${d.fps} FPS`;
  }

  /** Rysuje znaczniki 2D nad żywymi pojazdami i wrogimi dronami (klawisz H). */
  updateMarkers(
    camera: THREE.Camera,
    vehicles: Vehicle[],
    enemyDrones: EnemyDrone[],
    dronePos: THREE.Vector3,
    enabled: boolean,
    nextGate: { pos: THREE.Vector3; index: number } | null = null,
  ): void {
    if (!enabled) {
      this.markersLayer.style.display = 'none';
      return;
    }
    this.markersLayer.style.display = '';
    const w = window.innerWidth;
    const h = window.innerHeight;

    const place = (key: string, worldPos: THREE.Vector3, text: string, cls: string) => {
      let el = this.markerEls.get(key);
      if (!el) {
        el = document.createElement('div');
        this.markersLayer.appendChild(el);
        this.markerEls.set(key, el);
      }
      _proj.copy(worldPos).project(camera);
      if (_proj.z > 1 || _proj.x < -1.05 || _proj.x > 1.05 || _proj.y < -1.05 || _proj.y > 1.05) {
        el.style.display = 'none';
        return;
      }
      const sx = (_proj.x * 0.5 + 0.5) * w;
      const sy = (-_proj.y * 0.5 + 0.5) * h;
      el.className = `marker ${cls}`;
      el.style.display = '';
      el.style.transform = `translate(${Math.round(sx)}px, ${Math.round(sy)}px) translate(-50%, -100%)`;
      el.textContent = text;
    };

    const hide = (key: string) => {
      const el = this.markerEls.get(key);
      if (el) el.style.display = 'none';
    };

    for (const v of vehicles) {
      const key = `v-${v.id}`;
      if (v.state === 'destroyed' || v.escaped) {
        hide(key);
        continue;
      }
      const p = v.getWorldCenter(new THREE.Vector3());
      p.y += v.def.centerY + 1.0;
      const dist = p.distanceTo(dronePos);
      const hpPct = Math.round((v.hp / v.def.maxHp) * 100);
      const cls = v.def.kind === 'jammer' ? 'jammer' : v.state !== 'intact' ? 'damaged' : '';
      const txt =
        v.state === 'intact'
          ? `◇ ${v.def.name} ${Math.round(dist)}m`
          : `◇ ${v.def.name} ${hpPct}% ${Math.round(dist)}m`;
      place(key, p, txt, cls);
    }

    for (const d of enemyDrones) {
      const key = `d-${d.id}`;
      if (d.destroyed || d.reachedTarget) {
        hide(key);
        continue;
      }
      const p = d.pos.clone();
      p.y += 1.2;
      const dist = p.distanceTo(dronePos);
      place(key, p, `✦ ${d.name} ${Math.round(dist)}m`, 'air');
    }

    if (nextGate) {
      const dist = nextGate.pos.distanceTo(dronePos);
      place('next-gate', nextGate.pos, `◎ BRAMKA ${nextGate.index} (${Math.round(dist)}m)`, 'gate');
    } else {
      hide('next-gate');
    }
  }
}
