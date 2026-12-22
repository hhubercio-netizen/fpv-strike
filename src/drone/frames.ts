import * as THREE from 'three';
import type { DroneSpec } from './Drone';

export type DroneFrameId = 'fpv5' | 'fpv7' | 'fpv10' | 'interceptor' | 'fiber' | 'bomber';

export interface DroneFrameDef {
  id: DroneFrameId;
  name: string;
  shortName: string;
  description: string;
  /** Maksymalny ciąg silników w Newtonach (bazowy przed przysiadem baterii). */
  maxThrustN: number;
  /** Limit długości kabla światłowodowego (metry), 0 = brak kabla (radio). */
  fiberMaxMeters?: number;
  /** Liczba granatów do zrzutu (dla bombowca). */
  bombCount?: number;
  spec: DroneSpec;
}

export const DRONE_FRAMES: Record<DroneFrameId, DroneFrameDef> = {
  fpv5: {
    id: 'fpv5',
    name: '5" Kamikaze',
    shortName: '5" FPV',
    description: 'Lekki i bardzo zwinny. Świetny do uników i lekkich głowic.',
    maxThrustN: 52,
    spec: {
      name: '5" Kamikaze',
      mass: 0.65,
      twr: 6.0,
      cells: 6,
      capacityMah: 1400,
      maxCurrent: 120,
      cellResistance: 0.004,
      drag: new THREE.Vector3(0.022, 0.06, 0.022),
      linearDrag: 0.04,
      radius: 0.12,
      crashSpeed: 8,
      rateResponse: 26,
    },
  },
  fpv7: {
    id: 'fpv7',
    name: '7" Uderzeniowy',
    shortName: '7" LONG',
    description: 'Większy zasięg baterii i lepszy udźwig dla głowic HEAT / THERMO.',
    maxThrustN: 76,
    spec: {
      name: '7" Uderzeniowy',
      mass: 0.95,
      twr: 5.8,
      cells: 6,
      capacityMah: 2800,
      maxCurrent: 135,
      cellResistance: 0.0035,
      drag: new THREE.Vector3(0.02, 0.055, 0.02),
      linearDrag: 0.035,
      radius: 0.16,
      crashSpeed: 8,
      rateResponse: 22,
    },
  },
  fpv10: {
    id: 'fpv10',
    name: '10" Ciężki',
    shortName: '10" HEAVY',
    description: 'Ogromny udźwig i bateria – idealny pod ciężką głowicę TANDEM na czołgi.',
    maxThrustN: 112,
    spec: {
      name: '10" Ciężki',
      mass: 1.45,
      twr: 5.5,
      cells: 6,
      capacityMah: 4500,
      maxCurrent: 165,
      cellResistance: 0.003,
      drag: new THREE.Vector3(0.024, 0.065, 0.024),
      linearDrag: 0.04,
      radius: 0.22,
      crashSpeed: 7.5,
      rateResponse: 18,
    },
  },
  interceptor: {
    id: 'interceptor',
    name: 'Przechwytujący',
    shortName: 'INTERCEPT',
    description: 'Ekstremalna prędkość i przyspieszenie do gonienia wrogich dronów.',
    maxThrustN: 74,
    spec: {
      name: 'Przechwytujący',
      mass: 0.62,
      twr: 8.2,
      cells: 6,
      capacityMah: 1550,
      maxCurrent: 155,
      cellResistance: 0.0035,
      drag: new THREE.Vector3(0.013, 0.042, 0.013),
      linearDrag: 0.025,
      radius: 0.12,
      crashSpeed: 9,
      rateResponse: 30,
    },
  },
  fiber: {
    id: 'fiber',
    name: '7" Światłowód',
    shortName: 'FIBER',
    description: 'Całkowicie odporny na WRE i zasłonięcie wzgórzem! Limit kabla: 950 m.',
    maxThrustN: 82,
    fiberMaxMeters: 950,
    spec: {
      name: '7" Światłowód',
      mass: 1.25,
      twr: 5.2,
      cells: 6,
      capacityMah: 3000,
      maxCurrent: 140,
      cellResistance: 0.0035,
      drag: new THREE.Vector3(0.023, 0.06, 0.023),
      linearDrag: 0.04,
      radius: 0.17,
      crashSpeed: 8,
      rateResponse: 20,
    },
  },
  bomber: {
    id: 'bomber',
    name: 'Bombowiec (Hexa)',
    shortName: 'BOMBER',
    description: 'Zrzuca 4 granaty z góry (klawisz B / L2). Przełącz kamerę zrzutu przez V.',
    maxThrustN: 108,
    bombCount: 4,
    spec: {
      name: 'Bombowiec (Hexa)',
      mass: 1.7,
      twr: 4.8,
      cells: 6,
      capacityMah: 5200,
      maxCurrent: 150,
      cellResistance: 0.003,
      drag: new THREE.Vector3(0.028, 0.075, 0.028),
      linearDrag: 0.055,
      radius: 0.24,
      crashSpeed: 7,
      rateResponse: 15,
    },
  },
};

export const FRAME_ORDER: DroneFrameId[] = ['fpv5', 'fpv7', 'fpv10', 'interceptor', 'fiber', 'bomber'];
