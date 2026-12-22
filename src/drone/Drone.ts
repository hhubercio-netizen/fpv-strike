import * as THREE from 'three';
import { bfRate } from './rates';
import type { Settings } from '../core/settings';
import type { Sticks } from '../input/Input';

export interface CollisionHit {
  normal: THREE.Vector3;
  depth: number;
}

/** Świat widziany przez fizykę drona. */
export interface Environment {
  heightAt(x: number, z: number): number;
  normalAt(x: number, z: number, out: THREE.Vector3): THREE.Vector3;
  collide(p: THREE.Vector3, r: number, out: CollisionHit): boolean;
}

export interface DroneSpec {
  name: string;
  mass: number; // kg
  twr: number; // stosunek ciągu do masy
  cells: number;
  capacityMah: number;
  maxCurrent: number; // A przy pełnym gazie
  cellResistance: number; // Ohm na celę
  drag: THREE.Vector3; // opór kwadratowy w osiach drona (na kg)
  linearDrag: number;
  radius: number; // m
  crashSpeed: number; // m/s
  rateResponse: number; // 1/s - jak szybko dron osiąga zadaną prędkość obrotu
}

export const SPEC_5INCH: DroneSpec = {
  name: '5" Freestyle',
  mass: 0.65,
  twr: 6,
  cells: 6,
  capacityMah: 1300,
  maxCurrent: 120,
  cellResistance: 0.004,
  drag: new THREE.Vector3(0.022, 0.06, 0.022),
  linearDrag: 0.04,
  radius: 0.12,
  crashSpeed: 8,
  rateResponse: 25,
};

export type DroneState = 'disarmed' | 'armed' | 'crashed';

const G = 9.81;
const DEG = Math.PI / 180;

const _up = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _acc = new THREE.Vector3();
const _vb = new THREE.Vector3();
const _vrel = new THREE.Vector3();
const _zero = new THREE.Vector3();
const _n = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _dq = new THREE.Quaternion();
const _qi = new THREE.Quaternion();
const _qt = new THREE.Quaternion();
const _eul = new THREE.Euler();
const _hit: CollisionHit = { normal: new THREE.Vector3(), depth: 0 };

export class Drone {
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  readonly quat = new THREE.Quaternion();
  /** Prędkość kątowa w układzie drona (rad/s). */
  readonly angVel = new THREE.Vector3();

  state: DroneState = 'disarmed';
  throttle = 0;
  motorOutput = 0; // 0..1 względem maks. ciągu
  usedMah = 0;
  cellVoltage = 4.2;
  current = 0;
  flightTime = 0;
  onGround = false;
  impactSpeed = 0;

  constructor(
    public spec: DroneSpec,
    private env: Environment,
  ) {}

  setEnvironment(env: Environment): void {
    this.env = env;
  }

  reset(p: THREE.Vector3, yaw: number): void {
    this.pos.copy(p);
    this.vel.set(0, 0, 0);
    this.angVel.set(0, 0, 0);
    this.quat.setFromEuler(_eul.set(0, yaw, 0));
    this.state = 'disarmed';
    this.usedMah = 0;
    this.cellVoltage = 4.2;
    this.current = 0;
    this.flightTime = 0;
    this.motorOutput = 0;
    this.impactSpeed = 0;
  }

  /** @returns null gdy uzbrojono, inaczej powód odmowy */
  tryArm(): 'throttle' | 'crashed' | null {
    if (this.state === 'crashed') return 'crashed';
    if (this.throttle > 0.08) return 'throttle';
    this.state = 'armed';
    return null;
  }

  disarm(): void {
    if (this.state === 'armed') this.state = 'disarmed';
  }

  get heading(): number {
    _fwd.set(0, 0, -1).applyQuaternion(this.quat);
    return Math.atan2(-_fwd.x, -_fwd.z);
  }

  private crash(speed: number): void {
    this.state = 'crashed';
    this.impactSpeed = speed;
    this.vel.set(0, 0, 0);
    this.angVel.set(0, 0, 0);
    this.motorOutput = 0;
  }

  step(dt: number, s: Sticks, set: Settings, wind: THREE.Vector3 = _zero): void {
    this.throttle = s.throttle;
    if (this.state === 'crashed') return;
    const armed = this.state === 'armed';
    const spec = this.spec;

    // --- zadane prędkości obrotu ---
    const yawRate = -bfRate(s.yaw, set.yawRcRate, set.yawSuperRate, set.yawExpo) * DEG;
    let dx: number;
    let dz: number;
    if (set.mode === 'acro') {
      dx = -bfRate(s.pitch, set.rcRate, set.superRate, set.expo) * DEG;
      dz = -bfRate(s.roll, set.rcRate, set.superRate, set.expo) * DEG;
    } else {
      const limit = set.angleLimit * DEG;
      _qt.setFromEuler(_eul.set(-s.pitch * limit, this.heading, -s.roll * limit, 'YXZ'));
      _qi.copy(this.quat).invert().multiply(_qt);
      if (_qi.w < 0) _qi.set(-_qi.x, -_qi.y, -_qi.z, -_qi.w);
      const gain = 16;
      dx = Math.max(-12, Math.min(12, 2 * _qi.x * gain));
      dz = Math.max(-12, Math.min(12, 2 * _qi.z * gain));
    }

    if (armed) {
      const k = 1 - Math.exp(-dt * spec.rateResponse);
      this.angVel.x += (dx - this.angVel.x) * k;
      this.angVel.y += (yawRate - this.angVel.y) * k;
      this.angVel.z += (dz - this.angVel.z) * k;
    } else if (this.onGround) {
      this.angVel.multiplyScalar(Math.exp(-dt * 10));
    }

    // --- orientacja ---
    const w = this.angVel.length();
    if (w > 1e-6) {
      _axis.copy(this.angVel).divideScalar(w);
      _dq.setFromAxisAngle(_axis, w * dt);
      this.quat.multiply(_dq).normalize();
    }

    // --- bateria ---
    const vf = Math.pow(Math.max(0.5, Math.min(1, this.cellVoltage / 4.15)), 1.5);
    this.motorOutput = armed ? s.throttle * s.throttle * vf : 0;
    this.current = armed ? 1.5 + spec.maxCurrent * Math.pow(this.motorOutput, 1.5) : 0.3;
    this.usedMah += (this.current * dt) / 3.6;
    const frac = Math.min(1, this.usedMah / spec.capacityMah);
    const rest = 4.2 - 0.75 * frac - 0.35 * Math.pow(frac, 4);
    this.cellVoltage = rest - this.current * spec.cellResistance;
    if (armed) this.flightTime += dt;

    // --- siły (opór względem powietrza z uwzględnieniem wiatru) ---
    _up.set(0, 1, 0).applyQuaternion(this.quat);
    _acc.copy(_up).multiplyScalar(spec.twr * G * this.motorOutput);
    _acc.y -= G;
    _qi.copy(this.quat).invert();
    _vrel.copy(this.vel).sub(wind);
    _vb.copy(_vrel).applyQuaternion(_qi);
    const d = spec.drag;
    _vb.set(
      -d.x * _vb.x * Math.abs(_vb.x) - spec.linearDrag * _vb.x,
      -d.y * _vb.y * Math.abs(_vb.y) - spec.linearDrag * _vb.y,
      -d.z * _vb.z * Math.abs(_vb.z) - spec.linearDrag * _vb.z,
    ).applyQuaternion(this.quat);
    // Wiatr lekko spycha drona nawet przy małej prędkości (dryf)
    if (!this.onGround && wind.lengthSq() > 0.01) {
      _acc.addScaledVector(wind, 0.14);
    }
    _acc.add(_vb);

    this.vel.addScaledVector(_acc, dt);
    this.pos.addScaledVector(this.vel, dt);

    // --- kolizja z terenem ---
    this.onGround = false;
    const gy = this.env.heightAt(this.pos.x, this.pos.z) + spec.radius * 0.5;
    if (this.pos.y < gy) {
      this.env.normalAt(this.pos.x, this.pos.z, _n);
      const vn = this.vel.dot(_n);
      const speed = this.vel.length();
      if (armed && (-vn > spec.crashSpeed * 0.8 || speed > spec.crashSpeed * 1.6)) {
        this.crash(speed);
        return;
      }
      this.pos.y = gy;
      if (vn < 0) this.vel.addScaledVector(_n, -vn);
      this.vel.multiplyScalar(Math.exp(-dt * 6));
      this.onGround = true;
    }

    // --- kolizje z obiektami ---
    if (this.env.collide(this.pos, spec.radius, _hit)) {
      const vn = this.vel.dot(_hit.normal);
      if (armed && -vn > spec.crashSpeed * 0.6) {
        this.crash(this.vel.length());
        return;
      }
      this.pos.addScaledVector(_hit.normal, _hit.depth);
      if (vn < 0) this.vel.addScaledVector(_hit.normal, -vn * 1.3);
      if (_hit.normal.y > 0.7) this.onGround = true;
    }
  }
}
