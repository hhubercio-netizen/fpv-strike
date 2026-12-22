import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MISSIONS, evaluateMission } from './MissionManager';
import { MAPS, MAP_ORDER } from '../maps/maps';
import { Wind } from '../world/Wind';
import { Colliders, boxCollider } from '../world/Colliders';
import { DRONE_FRAMES, FRAME_ORDER } from '../drone/frames';
import { WARHEADS, buildDroneSpec } from '../combat/warheads';
import { buyUpgrade, defaultWorkshop, getUpgradeBonuses } from '../save/workshop';
import { Drone, SPEC_5INCH, type CollisionHit, type Environment } from '../drone/Drone';
import { cloneSettings, defaultSettings } from '../core/settings';

const flat: Environment = {
  heightAt: () => 0,
  normalAt: (_x, _z, out) => out.set(0, 1, 0),
  collide: (_p: THREE.Vector3, _r: number, _o: CollisionHit) => false,
};

describe('missions', () => {
  it('loads 20 valid campaign/sandbox missions across all 10 maps', () => {
    expect(MISSIONS.length).toBe(20);
    expect(MAP_ORDER.length).toBe(10);
    const usedMaps = new Set<string>();
    for (const m of MISSIONS) {
      expect(m.id.length).toBeGreaterThan(0);
      expect(MAPS[m.mapId]).toBeDefined();
      expect(DRONE_FRAMES[m.recommendedFrame]).toBeDefined();
      expect(WARHEADS[m.recommendedWarhead]).toBeDefined();
      expect(m.vehicles.length + m.enemyDrones.length).toBeGreaterThan(0);
      usedMaps.add(m.mapId);
    }
    for (const mapId of MAP_ORDER) {
      expect(usedMaps.has(mapId)).toBe(true);
    }
  });

  it('awards 3 stars on fast, efficient win', () => {
    const convoy = MISSIONS.find((m) => m.id === 'convoy_ambush')!;
    const res = evaluateMission({
      mission: convoy,
      objectivesDone: 5,
      objectivesTotal: 5,
      dronesUsed: 5,
      elapsedSec: 90,
      escapedCount: 0,
      baseHitCount: 0,
    });
    expect(res.status).toBe('won');
    expect(res.stars).toBe(3);
  });

  it('loses if convoy escapes, base is hit, or drones run out', () => {
    const convoy = MISSIONS.find((m) => m.id === 'convoy_ambush')!;
    expect(
      evaluateMission({
        mission: convoy,
        objectivesDone: 2,
        objectivesTotal: 5,
        dronesUsed: 3,
        elapsedSec: 60,
        escapedCount: 1,
        baseHitCount: 0,
      }).status,
    ).toBe('lost');

    expect(
      evaluateMission({
        mission: convoy,
        objectivesDone: 2,
        objectivesTotal: 5,
        dronesUsed: 3,
        elapsedSec: 60,
        escapedCount: 0,
        baseHitCount: 1,
      }).status,
    ).toBe('lost');

    expect(
      evaluateMission({
        mission: convoy,
        objectivesDone: 2,
        objectivesTotal: 5,
        dronesUsed: convoy.droneStock,
        elapsedSec: 60,
        escapedCount: 0,
        baseHitCount: 0,
      }).status,
    ).toBe('lost');
  });
});

describe('wind physics', () => {
  it('wind pushes hovering drone laterally', () => {
    const wind = new Wind();
    wind.configure(8, 90); // wieje w osi -X
    const d = new Drone(SPEC_5INCH, flat);
    const s = cloneSettings(defaultSettings);
    d.reset(new THREE.Vector3(0, 30, 0), 0);
    const hover = Math.sqrt(1 / SPEC_5INCH.twr);
    d.step(1 / 240, { throttle: 0, yaw: 0, pitch: 0, roll: 0 }, s);
    d.tryArm();
    for (let i = 0; i < 240; i++) {
      d.step(1 / 240, { throttle: hover, yaw: 0, pitch: 0, roll: 0 }, s, wind.current);
    }
    expect(d.pos.x).toBeLessThan(-0.5);
  });
});

describe('drone frames and cover', () => {
  it('interceptor has higher TWR than heavy 10-inch with FRAG, while 10-inch carries TANDEM well', () => {
    const inter = buildDroneSpec(DRONE_FRAMES.interceptor, WARHEADS.frag);
    const heavy = buildDroneSpec(DRONE_FRAMES.fpv10, WARHEADS.tandem);
    const lightTandem = buildDroneSpec(DRONE_FRAMES.fpv5, WARHEADS.tandem);
    expect(inter.twr).toBeGreaterThan(5.5);
    expect(heavy.twr).toBeGreaterThan(lightTandem.twr);
    expect(FRAME_ORDER).toContain('fiber');
    expect(FRAME_ORDER).toContain('bomber');
    expect(DRONE_FRAMES.fiber.fiberMaxMeters).toBeGreaterThan(500);
    expect(DRONE_FRAMES.bomber.bombCount).toBe(4);
  });

  it('building collider blocks line-of-sight query along segment', () => {
    const col = new Colliders(16);
    col.add(boxCollider(0, 3, 0, 4, 3, 4, 0));
    const hit: CollisionHit = { normal: new THREE.Vector3(), depth: 0 };
    const from = new THREE.Vector3(-15, 2, 0);
    const to = new THREE.Vector3(15, 2, 0);
    let blocked = false;
    const p = new THREE.Vector3();
    for (let i = 1; i < 12; i++) {
      p.lerpVectors(from, to, i / 12);
      if (col.query(p, 0.35, hit)) {
        blocked = true;
        break;
      }
    }
    expect(blocked).toBe(true);
  });

  it('workshop upgrades deduct credits and improve drone specs', () => {
    const ws = defaultWorkshop();
    ws.credits = 2000;
    expect(buyUpgrade(ws, 'motors')).toBe(true);
    expect(buyUpgrade(ws, 'battery')).toBe(true);
    expect(ws.levels.motors).toBe(1);
    expect(ws.levels.battery).toBe(1);
    expect(ws.credits).toBe(2000 - 350 - 300);

    const baseSpec = buildDroneSpec(DRONE_FRAMES.fpv7, WARHEADS.heat);
    const upgSpec = buildDroneSpec(DRONE_FRAMES.fpv7, WARHEADS.heat, getUpgradeBonuses(ws.levels));
    expect(upgSpec.twr).toBeGreaterThan(baseSpec.twr);
    expect(upgSpec.capacityMah).toBeGreaterThan(baseSpec.capacityMah);
  });
});
