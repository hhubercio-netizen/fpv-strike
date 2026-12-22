import type { WarheadId } from '../core/settings';
import type { DroneSpec } from '../drone/Drone';

export interface WarheadSpec {
  id: WarheadId;
  name: string;
  shortName: string;
  description: string;
  /** Masa głowicy w kg (obniża TWR drona). */
  mass: number;
  /** Bazowe obrażenia przy trafieniu bezpośrednim. */
  directDamage: number;
  /** Obrażenia odłamkowe / podmuchowe w promieniu splashRadius. */
  splashDamage: number;
  /** Promień rażenia odłamków (metry). */
  splashRadius: number;
  /** Przebijalność pancerza (0..1): 1 = ignoruje ciężki pancerz, 0.2 = słaba na pancerz. */
  armorPen: number;
  /** Czy ignoruje klatki przeciwdronowe (np. głowica tandemowa). */
  ignoresCage: boolean;
  /** Skala wizualna wybuchu. */
  blastScale: number;
}

export const WARHEADS: Record<WarheadId, WarheadSpec> = {
  heat: {
    id: 'heat',
    name: 'Kumulacyjna (HEAT)',
    shortName: 'HEAT',
    description: 'Przebija pancerz czołgów i BWP; słabsza przeciw klatkom z góry.',
    mass: 0.75,
    directDamage: 140,
    splashDamage: 35,
    splashRadius: 3.5,
    armorPen: 0.95,
    ignoresCage: false,
    blastScale: 1.0,
  },
  frag: {
    id: 'frag',
    name: 'Odłamkowa (FRAG)',
    shortName: 'FRAG',
    description: 'Duży promień rażenia – idealna na motocykle, auta i ciężarówki.',
    mass: 0.5,
    directDamage: 95,
    splashDamage: 80,
    splashRadius: 9.0,
    armorPen: 0.25,
    ignoresCage: false,
    blastScale: 0.95,
  },
  thermo: {
    id: 'thermo',
    name: 'Termobaryczna (THERMO)',
    shortName: 'THERMO',
    description: 'Silny podmuch i pożar – skuteczna na lekkie i średnie cele.',
    mass: 0.85,
    directDamage: 125,
    splashDamage: 70,
    splashRadius: 6.5,
    armorPen: 0.55,
    ignoresCage: false,
    blastScale: 1.35,
  },
  tandem: {
    id: 'tandem',
    name: 'Tandemowa (TANDEM)',
    shortName: 'TANDEM',
    description: 'Przebija klatki przeciwdronowe na czołgach bez kary; cięższa.',
    mass: 1.15,
    directDamage: 165,
    splashDamage: 30,
    splashRadius: 3.0,
    armorPen: 1.0,
    ignoresCage: true,
    blastScale: 1.15,
  },
};

export const WARHEAD_ORDER: WarheadId[] = ['heat', 'frag', 'thermo', 'tandem'];

/** Zwraca parametry drona z doczepioną głowicą (stały ciąg silników, większa masa). */
export function specWithWarhead(base: DroneSpec, w: WarheadSpec): DroneSpec {
  const totalMass = base.mass + w.mass;
  // Lekko łagodzimy spadek TWR jak w 7" dronie bojowym, żeby 5"/7" z ładunkiem nadal był sterowny
  const maxThrust = base.mass * base.twr * 1.35;
  const twr = Math.max(2.6, maxThrust / totalMass);
  return {
    ...base,
    name: `${base.name} + ${w.shortName}`,
    mass: totalMass,
    twr,
  };
}
