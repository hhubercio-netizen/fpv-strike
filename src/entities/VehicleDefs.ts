import type { HitZoneDef } from '../combat/damage';

export type VehicleKind = 'car' | 'moto' | 'truck' | 'ifv' | 'tank';

export interface VehicleDef {
  kind: VehicleKind;
  name: string;
  maxHp: number;
  armored: boolean;
  /** Promień otaczającej sfery (szybki broadphase). */
  boundRadius: number;
  /** Wysokość środka pojazdu nad terenem (do markerów i kamery powtórki). */
  centerY: number;
  /** Skala wybuchu przy zniszczeniu pojazdu. */
  deathBlastScale: number;
  /** Lokalny punkt, z którego leci dym (silnik / środek). */
  smokeOffset: [number, number, number];
  /** Strefy trafień (przód pojazdu to -Z, tył to +Z, góra to +Y). */
  zones: HitZoneDef[];
}

export const VEHICLE_DEFS: Record<VehicleKind, VehicleDef> = {
  moto: {
    kind: 'moto',
    name: 'MOTOCYKL',
    maxHp: 35,
    armored: false,
    boundRadius: 1.6,
    centerY: 0.75,
    deathBlastScale: 0.7,
    smokeOffset: [0, 0.7, 0],
    zones: [
      { id: 'body', label: 'POJAZD', cx: 0, cy: 0.75, cz: 0, hx: 0.65, hy: 0.75, hz: 1.25, multiplier: 1.5 },
    ],
  },
  car: {
    kind: 'car',
    name: 'PICKUP',
    maxHp: 65,
    armored: false,
    boundRadius: 2.9,
    centerY: 0.9,
    deathBlastScale: 1.05,
    smokeOffset: [0, 1.0, -1.4],
    zones: [
      { id: 'engine', label: 'SILNIK / KABINA', cx: 0, cy: 0.95, cz: -0.95, hx: 1.0, hy: 0.85, hz: 1.35, multiplier: 1.35 },
      { id: 'bed', label: 'PAKA', cx: 0, cy: 0.8, cz: 1.25, hx: 1.0, hy: 0.65, hz: 1.05, multiplier: 1.0 },
    ],
  },
  truck: {
    kind: 'truck',
    name: 'CIĘŻARÓWKA',
    maxHp: 95,
    armored: false,
    boundRadius: 4.5,
    centerY: 1.55,
    deathBlastScale: 1.55,
    smokeOffset: [0, 1.8, -2.3],
    zones: [
      { id: 'cab', label: 'KABINA / SILNIK', cx: 0, cy: 1.45, cz: -2.4, hx: 1.3, hy: 1.2, hz: 1.55, multiplier: 1.25 },
      {
        id: 'cargo',
        label: 'ŁADUNEK AMUNICJI',
        cx: 0,
        cy: 1.85,
        cz: 1.2,
        hx: 1.35,
        hy: 1.35,
        hz: 2.45,
        multiplier: 1.55,
        ammoRack: true,
      },
    ],
  },
  ifv: {
    kind: 'ifv',
    name: 'BWP',
    maxHp: 145,
    armored: true,
    boundRadius: 4.1,
    centerY: 1.3,
    deathBlastScale: 1.65,
    smokeOffset: [0, 1.5, 1.8],
    zones: [
      { id: 'turret', label: 'WIEŻA / GÓRA', cx: 0, cy: 2.05, cz: -0.25, hx: 1.05, hy: 0.55, hz: 1.1, multiplier: 1.4, armored: true },
      { id: 'front', label: 'PANCERZ PRZEDNI', cx: 0, cy: 1.05, cz: -2.2, hx: 1.55, hy: 0.8, hz: 1.15, multiplier: 0.5, armored: true },
      { id: 'sides', label: 'BOK KADŁUBA', cx: 0, cy: 1.05, cz: 0.0, hx: 1.6, hy: 0.8, hz: 1.3, multiplier: 0.95, armored: true },
      { id: 'rear', label: 'TYŁ / SILNIK', cx: 0, cy: 1.05, cz: 2.25, hx: 1.5, hy: 0.85, hz: 1.15, multiplier: 1.6, armored: true },
    ],
  },
  tank: {
    kind: 'tank',
    name: 'CZOŁG',
    maxHp: 185,
    armored: true,
    boundRadius: 4.8,
    centerY: 1.55,
    deathBlastScale: 2.1,
    smokeOffset: [0, 1.6, 2.2],
    zones: [
      // Klatka nad wieżą
      {
        id: 'cage_top',
        label: 'KLATKA NAD WIEŻĄ',
        cx: 0,
        cy: 2.8,
        cz: -0.25,
        hx: 1.45,
        hy: 0.65,
        hz: 1.55,
        multiplier: 1.25,
        armored: true,
        caged: true,
      },
      // Styk wieży / bok wieży (pod klatką!)
      {
        id: 'turret_ring',
        label: 'STYK WIEŻY',
        cx: 0,
        cy: 1.9,
        cz: -0.25,
        hx: 1.4,
        hy: 0.45,
        hz: 1.45,
        multiplier: 1.45,
        armored: true,
        ammoRack: true,
      },
      // Przód pancerza
      {
        id: 'front',
        label: 'PRZÓD PANCERZA',
        cx: 0,
        cy: 1.0,
        cz: -2.5,
        hx: 1.8,
        hy: 0.8,
        hz: 1.2,
        multiplier: 0.25,
        armored: true,
      },
      // Boki kadłuba
      {
        id: 'hull_mid',
        label: 'BOK KADŁUBA',
        cx: 0,
        cy: 1.0,
        cz: -0.1,
        hx: 1.85,
        hy: 0.78,
        hz: 1.35,
        multiplier: 0.75,
        armored: true,
      },
      // Tył silnika — klasyczny weakpoint FPV (one-shot HEAT)
      {
        id: 'engine_rear',
        label: 'TYŁ SILNIKA',
        cx: 0,
        cy: 1.1,
        cz: 2.45,
        hx: 1.75,
        hy: 0.85,
        hz: 1.25,
        multiplier: 1.75,
        armored: true,
      },
    ],
  },
};
