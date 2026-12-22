import type { AxisBinding, Settings } from '../core/settings';
import { applyDeadzone, mapThrottleStick } from '../drone/rates';

export interface Sticks {
  throttle: number; // 0..1
  yaw: number; // -1..1, + = w prawo
  pitch: number; // -1..1, + = do przodu (nos w dół)
  roll: number; // -1..1, + = w prawo
}

export interface Actions {
  arm: boolean;
  respawn: boolean;
  mode: boolean;
  view: boolean;
  tiltUp: boolean;
  tiltDown: boolean;
  menu: boolean;
  frame: boolean;
  warhead: boolean;
  markers: boolean;
  dropBomb: boolean;
  dropCam: boolean;
  thermal: boolean;
}

/** Indeksy przycisków w standardowym mapowaniu (PS4/Xbox). */
export const BTN = {
  cross: 0,
  circle: 1,
  square: 2,
  triangle: 3,
  l1: 4,
  r1: 5,
  l2: 6,
  r2: 7,
  options: 9,
  l3: 10,
  r3: 11,
  dpadUp: 12,
  dpadLeft: 14,
  dpadRight: 15,
};

const PREVENT = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

function approach(cur: number, target: number, step: number): number {
  if (cur < target) return Math.min(target, cur + step);
  return Math.max(target, cur - step);
}

export class Input {
  source: 'keyboard' | 'gamepad' = 'keyboard';
  gamepadName = '';
  readonly sticks: Sticks = { throttle: 0, yaw: 0, pitch: 0, roll: 0 };

  private keys = new Set<string>();
  private keyEdges = new Set<string>();
  private prevButtons: boolean[] = [];
  private kb = { throttle: 0, yaw: 0, pitch: 0, roll: 0 };

  constructor(private settings: Settings) {
    window.addEventListener('keydown', (e) => {
      if (PREVENT.has(e.code)) e.preventDefault();
      if (!this.keys.has(e.code)) this.keyEdges.add(e.code);
      this.keys.add(e.code);
      if (e.code !== 'Escape') this.source = 'keyboard';
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  setSettings(s: Settings): void {
    this.settings = s;
  }

  getGamepad(): Gamepad | null {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) if (p && p.connected) return p;
    return null;
  }

  private readAxis(gp: Gamepad, b: AxisBinding): number {
    const v = gp.axes[b.axis] ?? 0;
    return b.invert ? -v : v;
  }

  update(dt: number): Actions {
    const a: Actions = {
      arm: false,
      respawn: false,
      mode: false,
      view: false,
      tiltUp: false,
      tiltDown: false,
      menu: false,
      frame: false,
      warhead: false,
      markers: false,
      dropBomb: false,
      dropCam: false,
      thermal: false,
    };
    const s = this.settings;

    const gp = this.getGamepad();
    if (gp) {
      this.gamepadName = gp.id;
      const pressed = gp.buttons.map((b) => b.pressed);
      const edge = (i: number) => !!pressed[i] && !this.prevButtons[i];
      if (pressed.some(Boolean) || gp.axes.some((v) => Math.abs(v) > 0.5)) this.source = 'gamepad';

      if (this.source === 'gamepad') {
        const ax = s.axes;
        const t =
          s.throttleSource === 'r2'
            ? (gp.buttons[BTN.r2]?.value ?? 0)
            : mapThrottleStick(this.readAxis(gp, ax.throttle), s.throttleMid);
        this.sticks.throttle = t < 0.02 ? 0 : Math.min(1, t);
        this.sticks.yaw = applyDeadzone(this.readAxis(gp, ax.yaw), s.deadzone);
        this.sticks.pitch = applyDeadzone(this.readAxis(gp, ax.pitch), s.deadzone);
        this.sticks.roll = applyDeadzone(this.readAxis(gp, ax.roll), s.deadzone);
      }
      a.arm = edge(BTN.cross);
      a.respawn = edge(BTN.circle);
      a.view = edge(BTN.square);
      a.mode = edge(BTN.triangle);
      a.tiltDown = edge(BTN.l1);
      a.tiltUp = edge(BTN.r1);
      a.menu = edge(BTN.options);
      a.markers = edge(BTN.dpadUp);
      a.frame = edge(BTN.dpadLeft);
      a.warhead = edge(BTN.dpadRight);
      a.dropBomb = edge(BTN.l2);
      a.thermal = edge(BTN.l3);
      a.dropCam = edge(BTN.r3);
      this.prevButtons = pressed;
    } else {
      this.gamepadName = '';
      if (this.source === 'gamepad') this.source = 'keyboard';
    }

    if (this.source === 'keyboard') {
      const k = this.keys;
      const kb = this.kb;
      if (k.has('KeyW')) kb.throttle += dt * 0.35;
      if (k.has('KeyS')) kb.throttle -= dt * 0.35;
      if (k.has('KeyX')) kb.throttle = 0;
      kb.throttle = Math.max(0, Math.min(1, kb.throttle));
      const dir = (pos: string, neg: string) => (k.has(pos) ? 1 : 0) - (k.has(neg) ? 1 : 0);
      const rate = dt * 5;
      kb.yaw = approach(kb.yaw, dir('KeyD', 'KeyA'), rate);
      kb.pitch = approach(kb.pitch, dir('ArrowUp', 'ArrowDown'), rate);
      kb.roll = approach(kb.roll, dir('ArrowRight', 'ArrowLeft'), rate);
      this.sticks.throttle = kb.throttle;
      this.sticks.yaw = kb.yaw;
      this.sticks.pitch = kb.pitch;
      this.sticks.roll = kb.roll;
    }

    const e = this.keyEdges;
    a.arm ||= e.has('Space');
    a.respawn ||= e.has('KeyR');
    a.mode ||= e.has('KeyM');
    a.view ||= e.has('KeyC');
    a.tiltUp ||= e.has('KeyE');
    a.tiltDown ||= e.has('KeyQ');
    a.menu ||= e.has('Escape') || e.has('KeyP');
    a.frame ||= e.has('KeyF');
    a.warhead ||= e.has('KeyG');
    a.markers ||= e.has('KeyH');
    a.dropBomb ||= e.has('KeyB');
    a.dropCam ||= e.has('KeyV');
    a.thermal ||= e.has('KeyT');
    e.clear();
    return a;
  }

  /** Gaz klawiatury zeruje się przy respawnie. */
  resetKeyboardThrottle(): void {
    this.kb.throttle = 0;
  }
}
