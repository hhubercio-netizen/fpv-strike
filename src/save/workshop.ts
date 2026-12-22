import type { VehicleKind } from '../entities/VehicleDefs';
import type { EnemyDroneKind } from '../entities/EnemyDrone';

export type UpgradeId = 'motors' | 'battery' | 'vtx' | 'fiberSpool' | 'armor';

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  description: string;
  costs: [number, number, number];
  levelLabels: [string, string, string, string];
}

export const UPGRADES: Record<UpgradeId, UpgradeDef> = {
  motors: {
    id: 'motors',
    name: 'Silniki bezszczotkowe',
    description: 'Zwiększa ciąg i przyspieszenie (TWR) wszystkich dronów.',
    costs: [350, 750, 1400],
    levelLabels: ['Seria (0%)', '+10% ciągu', '+20% ciągu', '+32% ciągu'],
  },
  battery: {
    id: 'battery',
    name: 'Pakiet Li-Ion HV',
    description: 'Większa pojemność (mAh) i mniejszy przysiad napięcia pod obciążeniem.',
    costs: [300, 650, 1200],
    levelLabels: ['Seria (0%)', '+20% mAh', '+45% mAh', '+75% mAh'],
  },
  vtx: {
    id: 'vtx',
    name: 'Nadajnik VTX + Antena',
    description: 'Większy zasięg obrazu wideo oraz słabsze zakłócenia od stacji WRE.',
    costs: [400, 850, 1500],
    levelLabels: ['Seria (1.6 km)', '2.0 km (-15% WRE)', '2.5 km (-30% WRE)', '3.0 km (-45% WRE)'],
  },
  fiberSpool: {
    id: 'fiberSpool',
    name: 'Szpula światłowodu',
    description: 'Wydłuża maksymalny zasięg kabla w dronie 7" Światłowód.',
    costs: [350, 700, 1300],
    levelLabels: ['950 m', '1200 m', '1500 m', '1850 m'],
  },
  armor: {
    id: 'armor',
    name: 'Wzmocniona rama i zasobnik',
    description: 'Dodatkowa odporność na ostrzał KM, więcej granatów dla Bombowca i mocniejsze głowice.',
    costs: [450, 950, 1750],
    levelLabels: [
      'Seria (2 traf. KM, 4 granaty)',
      '3 trafienia KM',
      '3 traf. KM, 6 granatów',
      '4 traf. KM, 6 granatów, +15% obr.',
    ],
  },
};

export const UPGRADE_ORDER: UpgradeId[] = ['motors', 'battery', 'vtx', 'fiberSpool', 'armor'];

export interface WorkshopState {
  credits: number;
  levels: Record<UpgradeId, number>;
}

const KEY = 'fpvstrike.workshop.v1';

export function defaultWorkshop(): WorkshopState {
  return {
    credits: 500,
    levels: {
      motors: 0,
      battery: 0,
      vtx: 0,
      fiberSpool: 0,
      armor: 0,
    },
  };
}

export function loadWorkshop(): WorkshopState {
  const base = defaultWorkshop();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<WorkshopState>;
    return {
      credits: typeof parsed.credits === 'number' ? Math.max(0, Math.round(parsed.credits)) : base.credits,
      levels: { ...base.levels, ...(parsed.levels ?? {}) },
    };
  } catch {
    return base;
  }
}

export function saveWorkshop(state: WorkshopState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* ignore */
  }
}

export function nextUpgradeCost(state: WorkshopState, id: UpgradeId): number | null {
  const lvl = state.levels[id] ?? 0;
  if (lvl >= 3) return null;
  return UPGRADES[id].costs[lvl];
}

export function buyUpgrade(state: WorkshopState, id: UpgradeId): boolean {
  const cost = nextUpgradeCost(state, id);
  if (cost === null || state.credits < cost) return false;
  state.credits -= cost;
  state.levels[id] = (state.levels[id] ?? 0) + 1;
  saveWorkshop(state);
  return true;
}

export function addCredits(state: WorkshopState, amount: number): void {
  if (amount <= 0) return;
  state.credits += Math.round(amount);
  saveWorkshop(state);
}

export function vehicleBounty(kind: VehicleKind): number {
  switch (kind) {
    case 'moto':
    case 'car':
      return 100;
    case 'truck':
      return 150;
    case 'ifv':
    case 'jammer':
      return 220;
    case 'tank':
      return 300;
  }
}

export function droneBounty(kind: EnemyDroneKind): number {
  switch (kind) {
    case 'recon':
      return 130;
    case 'fpv_hunter':
      return 160;
    case 'loiter':
    case 'fixed_wing':
      return 200;
    case 'heavy_octo':
      return 240;
  }
}

/** Zwraca konkretne mnożniki i bonusy wynikające z zakupionych ulepszeń. */
export function getUpgradeBonuses(levels: Record<UpgradeId, number>) {
  const m = levels.motors ?? 0;
  const b = levels.battery ?? 0;
  const v = levels.vtx ?? 0;
  const f = levels.fiberSpool ?? 0;
  const a = levels.armor ?? 0;

  return {
    thrustMult: [1.0, 1.1, 1.2, 1.32][m] ?? 1.0,
    batteryMult: [1.0, 1.2, 1.45, 1.75][b] ?? 1.0,
    resistanceMult: [1.0, 0.88, 0.76, 0.65][b] ?? 1.0,
    signalRangeMeters: [1600, 2000, 2500, 3000][v] ?? 1600,
    jamResistance: [1.0, 0.85, 0.7, 0.55][v] ?? 1.0,
    fiberBonusMeters: [0, 250, 550, 900][f] ?? 0,
    maxMgHits: [2, 3, 3, 4][a] ?? 2,
    extraBombs: [0, 0, 2, 2][a] ?? 0,
    damageMult: [1.0, 1.0, 1.0, 1.15][a] ?? 1.0,
  };
}
