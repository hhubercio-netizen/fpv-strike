import { describe, expect, it } from 'vitest';
import { computeDirectDamage, computeSplashDamage, stateFromHp } from './damage';
import { WARHEADS, specWithWarhead } from './warheads';
import { VEHICLE_DEFS } from '../entities/VehicleDefs';
import { SPEC_5INCH } from '../drone/Drone';

describe('combat damage model', () => {
  const tank = VEHICLE_DEFS.tank;
  const front = tank.zones.find((z) => z.id === 'front')!;
  const rear = tank.zones.find((z) => z.id === 'engine_rear')!;
  const cage = tank.zones.find((z) => z.id === 'cage_top')!;

  it('HEAT destroys tank on rear engine hit but barely dents front armor', () => {
    const frontHit = computeDirectDamage(WARHEADS.heat, front, tank.maxHp, tank.maxHp);
    expect(frontHit.nextState).toBe('intact');
    expect(frontHit.damage).toBeLessThan(50);

    const rearHit = computeDirectDamage(WARHEADS.heat, rear, tank.maxHp, tank.maxHp);
    expect(rearHit.nextState).toBe('destroyed');
    expect(rearHit.hpAfter).toBe(0);
  });

  it('cope cage reduces HEAT damage, while TANDEM bypasses cage', () => {
    const heatCage = computeDirectDamage(WARHEADS.heat, cage, tank.maxHp, tank.maxHp);
    const tandemCage = computeDirectDamage(WARHEADS.tandem, cage, tank.maxHp, tank.maxHp);
    expect(heatCage.cageBlocked).toBe(true);
    expect(tandemCage.cageBlocked).toBe(false);
    expect(tandemCage.damage).toBeGreaterThan(heatCage.damage * 2);
    expect(tandemCage.nextState).toBe('destroyed');
  });

  it('FRAG splash destroys nearby soft targets like motorcycle', () => {
    const moto = VEHICLE_DEFS.moto;
    const hit = computeSplashDamage(WARHEADS.frag, 2.0, moto.armored, moto.maxHp, moto.maxHp);
    expect(hit).not.toBeNull();
    expect(hit!.nextState).toBe('destroyed');
  });

  it('truck ammo cargo triggers secondary explosion when destroyed', () => {
    const truck = VEHICLE_DEFS.truck;
    const cargo = truck.zones.find((z) => z.id === 'cargo')!;
    const hit = computeDirectDamage(WARHEADS.heat, cargo, truck.maxHp, truck.maxHp);
    expect(hit.nextState).toBe('destroyed');
    expect(hit.secondaryExplosion).toBe(true);
  });

  it('state transitions intact -> damaged -> immobilized -> destroyed', () => {
    expect(stateFromHp(100, 100)).toBe('intact');
    expect(stateFromHp(60, 100)).toBe('damaged');
    expect(stateFromHp(25, 100)).toBe('immobilized');
    expect(stateFromHp(0, 100)).toBe('destroyed');
  });

  it('heavier warhead reduces drone TWR', () => {
    const fragDrone = specWithWarhead(SPEC_5INCH, WARHEADS.frag);
    const tandemDrone = specWithWarhead(SPEC_5INCH, WARHEADS.tandem);
    expect(tandemDrone.mass).toBeGreaterThan(fragDrone.mass);
    expect(tandemDrone.twr).toBeLessThan(fragDrone.twr);
  });
});
