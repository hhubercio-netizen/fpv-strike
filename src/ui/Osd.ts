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
}

const ARROWS = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];

/** OSD w stylu Betaflight. */
export class Osd {
  readonly root: HTMLDivElement;
  private el: Record<string, HTMLDivElement> = {};
  private flashUntil = 0;
  private lastUpdate = 0;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'osd';
    const names = [
      'rssi',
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
  }

  update(d: OsdData): void {
    const now = performance.now();
    if (now < this.flashUntil) this.el.flash.style.display = '';
    else this.el.flash.style.display = 'none';
    if (now - this.lastUpdate < 50) return;
    this.lastUpdate = now;

    const rssi = Math.round(d.signal * 99);
    this.el.rssi.textContent = `RSSI ${String(rssi).padStart(2, '0')}  LQ ${d.signal > 0.08 ? 100 : Math.round(d.signal * 1000)}`;
    this.el.rssi.classList.toggle('blink', d.signal < 0.25);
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
    if (d.state === 'disarmed') warn = 'DISARMED';
    else if (d.state === 'crashed') warn = 'ROZBITY';
    else if (d.cellVoltage < 3.3) warn = 'LOW BATTERY';
    else if (d.signal < 0.2) warn = 'SLABY SYGNAL';
    this.el.warn.textContent = warn;

    this.el.info.textContent = `${d.view} | KAM ${d.tilt}° | ${d.input} | ${d.fps} FPS`;
  }
}
