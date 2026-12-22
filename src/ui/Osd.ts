import * as THREE from 'three';
import type { Vehicle } from '../entities/Vehicle';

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
  flightTime: number;
  fps: number;
  input: string;
  view: string;
  tilt: number;
  warhead: string;
  targetsDestroyed: number;
  targetsTotal: number;
  replayTitle: string;
  replaySub: string;
}

const ARROWS = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];
const _proj = new THREE.Vector3();

/** OSD w stylu Betaflight + opcjonalne znaczniki celów i baner powtórki uderzenia. */
export class Osd {
  readonly root: HTMLDivElement;
  private el: Record<string, HTMLDivElement> = {};
  private markersLayer: HTMLDivElement;
  private markerEls = new Map<number, HTMLDivElement>();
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
      'bat',
      'mah',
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

    const rssi = Math.round(d.signal * 99);
    this.el.rssi.textContent = `RSSI ${String(rssi).padStart(2, '0')}  LQ ${d.signal > 0.08 ? 100 : Math.round(d.signal * 1000)}`;
    this.el.rssi.classList.toggle('blink', d.signal < 0.25);
    this.el.targets.textContent = `CELE ${d.targetsDestroyed}/${d.targetsTotal}`;
    this.el.warhead.textContent = `GŁOWICA ${d.warhead}`;
    this.el.bat.textContent = `${d.voltage.toFixed(1)}V  ${d.cellVoltage.toFixed(2)}V/C`;
    this.el.bat.classList.toggle('blink', d.cellVoltage < 3.4);
    this.el.mah.textContent = `${Math.round(d.mah)} MAH`;
    const t = Math.floor(d.flightTime);
    this.el.timer.textContent = `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
    this.el.thr.textContent = `THR ${String(Math.round(d.throttle * 100)).padStart(3, ' ')}%`;
    this.el.mode.textContent = d.mode;
    this.el.speed.textContent = `${Math.round(d.speedKmh)} KM/H`;
    this.el.alt.textContent = `ALT ${d.altitude.toFixed(1)} M`;
    const sector = Math.round((((d.homeAngle % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) / (Math.PI / 4)) % 8;
    this.el.home.textContent = `${ARROWS[sector]} ${Math.round(d.homeDist)} M`;

    let warn = '';
    if (d.replayTitle) warn = '';
    else if (d.state === 'disarmed') warn = 'DISARMED';
    else if (d.state === 'crashed') warn = 'ROZBITY';
    else if (d.cellVoltage < 3.3) warn = 'LOW BATTERY';
    else if (d.signal < 0.2) warn = 'SLABY SYGNAL';
    this.el.warn.textContent = warn;

    this.el.info.textContent = `${d.view} | KAM ${d.tilt}° | ${d.input} | ${d.fps} FPS`;
  }

  /** Rysuje znaczniki 2D nad żywymi celami (można wyłączyć klawiszem H). */
  updateMarkers(camera: THREE.Camera, vehicles: Vehicle[], dronePos: THREE.Vector3, enabled: boolean): void {
    if (!enabled) {
      this.markersLayer.style.display = 'none';
      return;
    }
    this.markersLayer.style.display = '';
    const w = window.innerWidth;
    const h = window.innerHeight;

    for (const v of vehicles) {
      let el = this.markerEls.get(v.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'marker';
        this.markersLayer.appendChild(el);
        this.markerEls.set(v.id, el);
      }
      if (v.state === 'destroyed') {
        el.style.display = 'none';
        continue;
      }
      v.getWorldCenter(_proj);
      _proj.y += v.def.centerY + 1.0;
      const dist = _proj.distanceTo(dronePos);
      _proj.project(camera);
      if (_proj.z > 1 || _proj.x < -1.05 || _proj.x > 1.05 || _proj.y < -1.05 || _proj.y > 1.05) {
        el.style.display = 'none';
        continue;
      }
      const sx = (_proj.x * 0.5 + 0.5) * w;
      const sy = (-_proj.y * 0.5 + 0.5) * h;
      el.style.display = '';
      el.style.transform = `translate(${Math.round(sx)}px, ${Math.round(sy)}px) translate(-50%, -100%)`;
      const hpPct = Math.round((v.hp / v.def.maxHp) * 100);
      el.classList.toggle('damaged', v.state !== 'intact');
      el.textContent =
        v.state === 'intact'
          ? `◇ ${v.def.name} ${Math.round(dist)}m`
          : `◇ ${v.def.name} ${hpPct}% ${Math.round(dist)}m`;
    }
  }
}
