import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { applyDeadzone, bfRate, mapThrottleStick } from './rates';
import { Drone, SPEC_5INCH, type CollisionHit, type Environment } from './Drone';
import { cloneSettings, defaultSettings } from '../core/settings';

const flat: Environment = {
  heightAt: () => 0,
  normalAt: (_x, _z, out) => out.set(0, 1, 0),
  collide: (_p: THREE.Vector3, _r: number, _o: CollisionHit) => false,
};

describe('rates', () => {
  it('Betaflight defaults give ~667 deg/s at full stick', () => {
    expect(bfRate(1, 1, 0.7, 0)).toBeCloseTo(666.67, 1);
    expect(bfRate(0, 1, 0.7, 0)).toBe(0);
    expect(bfRate(-1, 1, 0.7, 0)).toBeCloseTo(-666.67, 1);
  });
  it('expo softens center', () => {
    expect(Math.abs(bfRate(0.3, 1, 0.7, 0.5))).toBeLessThan(Math.abs(bfRate(0.3, 1, 0.7, 0)));
  });
  it('deadzone', () => {
    expect(applyDeadzone(0.03, 0.05)).toBe(0);
    expect(applyDeadzone(1, 0.05)).toBeCloseTo(1);
    expect(applyDeadzone(-0.525, 0.05)).toBeCloseTo(-0.5);
  });
  it('maps throttle stick with custom midpoint', () => {
    expect(mapThrottleStick(-1, 30)).toBeCloseTo(0);
    expect(mapThrottleStick(0, 30)).toBeCloseTo(0.3);
    expect(mapThrottleStick(1, 30)).toBeCloseTo(1);
    expect(mapThrottleStick(-0.5, 30)).toBeCloseTo(0.15);
    expect(mapThrottleStick(0.5, 30)).toBeCloseTo(0.65);
  });
});

describe('drone physics', () => {
  const settings = cloneSettings(defaultSettings);
  const sticks = { throttle: 0, yaw: 0, pitch: 0, roll: 0 };

  it('needs zero throttle to arm', () => {
    const d = new Drone(SPEC_5INCH, flat);
    d.reset(new THREE.Vector3(0, 0.06, 0), 0);
    d.step(1 / 240, { ...sticks, throttle: 0.5 }, settings);
    expect(d.tryArm()).toBe('throttle');
    d.step(1 / 240, sticks, settings);
    expect(d.tryArm()).toBeNull();
  });

  it('hovers near sqrt(1/twr) throttle', () => {
    const d = new Drone(SPEC_5INCH, flat);
    d.reset(new THREE.Vector3(0, 20, 0), 0);
    d.step(1 / 240, sticks, settings);
    d.tryArm();
    const hover = Math.sqrt(1 / SPEC_5INCH.twr);
    for (let i = 0; i < 240; i++) d.step(1 / 240, { ...sticks, throttle: hover }, settings);
    expect(Math.abs(d.vel.y)).toBeLessThan(0.5);
  });

  it('full roll stick reaches set rate', () => {
    const d = new Drone(SPEC_5INCH, flat);
    d.reset(new THREE.Vector3(0, 50, 0), 0);
    d.step(1 / 240, sticks, settings);
    d.tryArm();
    for (let i = 0; i < 120; i++) d.step(1 / 240, { ...sticks, throttle: 0.5, roll: 1 }, settings);
    expect((-d.angVel.z * 180) / Math.PI).toBeCloseTo(666.67, -1);
  });

  it('crashes on hard ground impact', () => {
    const d = new Drone(SPEC_5INCH, flat);
    d.reset(new THREE.Vector3(0, 30, 0), 0);
    d.step(1 / 240, sticks, settings);
    d.tryArm();
    d.vel.set(0, -20, 0);
    for (let i = 0; i < 1500 && d.state !== 'crashed'; i++) d.step(1 / 240, sticks, settings);
    expect(d.state).toBe('crashed');
  });
});
