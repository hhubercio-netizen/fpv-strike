import type { WarheadSpec } from './warheads';

export type VehicleState = 'intact' | 'damaged' | 'immobilized' | 'destroyed';

export interface HitZoneDef {
  id: string;
  label: string;
  /** Środek w lokalnym układzie pojazdu (przód = -Z, góra = +Y). */
  cx: number;
  cy: number;
  cz: number;
  /** Połowy wymiarów (half-extents). */
  hx: number;
  hy: number;
  hz: number;
  /** Mnożnik obrażeń w tej strefie (np. 1.8 = tył silnika, 0.3 = przód pancerza). */
  multiplier: number;
  /** Czy strefa ma ciężki pancerz (redukuje obrażenia głowic o niskim armorPen). */
  armored?: boolean;
  /** Czy strefę chroni klatka przeciwdronowa (redukuje obrażenia jeśli !warhead.ignoresCage). */
  caged?: boolean;
  /** Czy trafienie może wywołać wtórną eksplozję (np. amunicja na ciężarówce). */
  ammoRack?: boolean;
}

export interface DamageResult {
  damage: number;
  zoneLabel: string;
  prevState: VehicleState;
  nextState: VehicleState;
  hpAfter: number;
  maxHp: number;
  secondaryExplosion: boolean;
  cageBlocked: boolean;
}

export function stateFromHp(hp: number, maxHp: number): VehicleState {
  if (hp <= 0) return 'destroyed';
  const frac = hp / maxHp;
  if (frac <= 0.3) return 'immobilized';
  if (frac <= 0.65) return 'damaged';
  return 'intact';
}

/**
 * Oblicza obrażenia przy bezpośrednim trafieniu w strefę pojazdu.
 */
export function computeDirectDamage(
  warhead: WarheadSpec,
  zone: HitZoneDef,
  currentHp: number,
  maxHp: number,
): DamageResult {
  let dmg = warhead.directDamage * zone.multiplier;
  if (zone.armored) {
    dmg *= 0.25 + 0.75 * warhead.armorPen;
  }
  let cageBlocked = false;
  if (zone.caged && !warhead.ignoresCage) {
    dmg *= 0.42;
    cageBlocked = true;
  }
  const finalDmg = Math.max(5, Math.round(dmg));
  const prevState = stateFromHp(currentHp, maxHp);
  const hpAfter = Math.max(0, currentHp - finalDmg);
  const nextState = stateFromHp(hpAfter, maxHp);
  const secondaryExplosion = Boolean(zone.ammoRack && nextState === 'destroyed' && prevState !== 'destroyed');

  return {
    damage: finalDmg,
    zoneLabel: zone.label,
    prevState,
    nextState,
    hpAfter,
    maxHp,
    secondaryExplosion,
    cageBlocked,
  };
}

/**
 * Oblicza obrażenia odłamkowe/podmuchowe w odległości `dist` od punktu detonacji.
 */
export function computeSplashDamage(
  warhead: WarheadSpec,
  dist: number,
  armoredVehicle: boolean,
  currentHp: number,
  maxHp: number,
): DamageResult | null {
  if (dist > warhead.splashRadius) return null;
  const falloff = Math.max(0, 1 - dist / warhead.splashRadius);
  let dmg = warhead.splashDamage * falloff * falloff;
  if (armoredVehicle) {
    dmg *= 0.15 + 0.55 * warhead.armorPen;
  }
  const finalDmg = Math.round(dmg);
  if (finalDmg < 4) return null;

  const prevState = stateFromHp(currentHp, maxHp);
  const hpAfter = Math.max(0, currentHp - finalDmg);
  const nextState = stateFromHp(hpAfter, maxHp);
  return {
    damage: finalDmg,
    zoneLabel: 'ODŁAMKI',
    prevState,
    nextState,
    hpAfter,
    maxHp,
    secondaryExplosion: false,
    cageBlocked: false,
  };
}
