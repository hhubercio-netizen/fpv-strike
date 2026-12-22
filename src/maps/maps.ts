import type { SkyPalette } from '../world/Sky';

export type MapId =
  | 'steppe'
  | 'forest'
  | 'city'
  | 'industrial'
  | 'winter'
  | 'night'
  | 'desert'
  | 'mountains'
  | 'airfield'
  | 'swamp';

export interface MapDef {
  id: MapId;
  name: string;
  subtitle: string;
  seed: number;
  /** Skala wysokości pagórków. */
  hillScale: number;
  /** Gęstość lasów / pasów drzew (0.1..2.0). */
  treeDensity: number;
  /** Typ zabudowy. */
  layout: 'village' | 'trenches' | 'city' | 'industrial' | 'winter' | 'night' | 'desert' | 'mountains' | 'airfield' | 'swamp';
  /** Kolory pól i trawy. */
  fieldColors: number[];
  grassColor: number;
  dirtColor: number;
  roadColor: number;
  treeHueRange: [number, number];
  treeLightRange: [number, number];
  snow?: boolean;
  frozenRiver?: boolean;
  swampWater?: boolean;
  night?: boolean;
  fogColor: number;
  fogNear: number;
  fogFar: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  sky: SkyPalette;
}

export const MAPS: Record<MapId, MapDef> = {
  steppe: {
    id: 'steppe',
    name: '1. Step i wioska',
    subtitle: 'Otwarte pola, pasy drzew, wioska i ferma',
    seed: 42,
    hillScale: 1.0,
    treeDensity: 1.0,
    layout: 'village',
    fieldColors: [0x5d7f3b, 0xb9a65c, 0x7b6147, 0x7f9b4b, 0x9c915f, 0x6a8a3f, 0xa38a55],
    grassColor: 0x6f8f44,
    dirtColor: 0x7a6a52,
    roadColor: 0x3b3b3d,
    treeHueRange: [0.22, 0.3],
    treeLightRange: [0.22, 0.32],
    fogColor: 0xc5d6e4,
    fogNear: 180,
    fogFar: 1450,
    sunIntensity: 2.35,
    hemiSky: 0xd6e8ff,
    hemiGround: 0x5c6842,
    hemiIntensity: 1.15,
    sky: {
      zenith: 0x3569a4,
      horizon: 0xc5d6e4,
      sunColor: 0xfff3d1,
      cloudColor: 0xf6f8fb,
      cloudDensity: 0.55,
    },
  },
  forest: {
    id: 'forest',
    name: '2. Las i okopy',
    subtitle: 'Gęste bory, umocnienia, ziemianki i wąskie przesmyki',
    seed: 108,
    hillScale: 1.25,
    treeDensity: 1.9,
    layout: 'trenches',
    fieldColors: [0x3d552c, 0x4b5c34, 0x554835, 0x364d28, 0x475933],
    grassColor: 0x3f572d,
    dirtColor: 0x5c4b39,
    roadColor: 0x5e503f,
    treeHueRange: [0.26, 0.36],
    treeLightRange: [0.15, 0.25],
    fogColor: 0xaab8b2,
    fogNear: 110,
    fogFar: 1050,
    sunIntensity: 1.95,
    hemiSky: 0xbdd0c8,
    hemiGround: 0x354229,
    hemiIntensity: 1.05,
    sky: {
      zenith: 0x4d6b7a,
      horizon: 0xaab8b2,
      sunColor: 0xf7e6c4,
      cloudColor: 0xdbe2e0,
      cloudDensity: 0.72,
    },
  },
  city: {
    id: 'city',
    name: '3. Zrujnowane miasto',
    subtitle: 'Bloki mieszkalne, ulice i ruiny do chowania się przed ostrzałem',
    seed: 217,
    hillScale: 0.45,
    treeDensity: 0.55,
    layout: 'city',
    fieldColors: [0x686a64, 0x76746b, 0x5d615a, 0x6e6a60],
    grassColor: 0x626b54,
    dirtColor: 0x5d5b56,
    roadColor: 0x333538,
    treeHueRange: [0.18, 0.26],
    treeLightRange: [0.2, 0.28],
    fogColor: 0xb6b8b6,
    fogNear: 130,
    fogFar: 1150,
    sunIntensity: 2.0,
    hemiSky: 0xc9cdd0,
    hemiGround: 0x52504c,
    hemiIntensity: 1.1,
    sky: {
      zenith: 0x5d6b78,
      horizon: 0xb6b8b6,
      sunColor: 0xffe4b8,
      cloudColor: 0xd4d6d8,
      cloudDensity: 0.68,
    },
  },
  industrial: {
    id: 'industrial',
    name: '4. Port i przemysł',
    subtitle: 'Wielkie hale, magazyny, suwnice, kontenery i silosy',
    seed: 314,
    hillScale: 0.35,
    treeDensity: 0.35,
    layout: 'industrial',
    fieldColors: [0x6e7072, 0x5f6266, 0x7b786e, 0x65696c],
    grassColor: 0x646c59,
    dirtColor: 0x605d56,
    roadColor: 0x383a3e,
    treeHueRange: [0.2, 0.28],
    treeLightRange: [0.2, 0.28],
    fogColor: 0xc2c8cc,
    fogNear: 150,
    fogFar: 1300,
    sunIntensity: 2.15,
    hemiSky: 0xd0dce6,
    hemiGround: 0x585a5c,
    hemiIntensity: 1.1,
    sky: {
      zenith: 0x4a6988,
      horizon: 0xc2c8cc,
      sunColor: 0xffefc9,
      cloudColor: 0xe6eaee,
      cloudDensity: 0.58,
    },
  },
  winter: {
    id: 'winter',
    name: '5. Zima nad rzeką',
    subtitle: 'Śnieg, zamarznięta rzeka, gęsta mgła i porywisty wiatr',
    seed: 512,
    hillScale: 0.9,
    treeDensity: 0.9,
    layout: 'winter',
    fieldColors: [0xdde6ee, 0xcfdbe6, 0xe5edf4, 0xd4dfe8],
    grassColor: 0xdbe5ee,
    dirtColor: 0x9aa4ad,
    roadColor: 0x6a727a,
    treeHueRange: [0.35, 0.45],
    treeLightRange: [0.22, 0.35],
    snow: true,
    frozenRiver: true,
    fogColor: 0xd4e0eb,
    fogNear: 90,
    fogFar: 820,
    sunIntensity: 1.85,
    hemiSky: 0xe6f0fa,
    hemiGround: 0x9eb2c4,
    hemiIntensity: 1.35,
    sky: {
      zenith: 0x7a96b2,
      horizon: 0xd4e0eb,
      sunColor: 0xffffff,
      cloudColor: 0xf2f6fa,
      cloudDensity: 0.8,
    },
  },
  night: {
    id: 'night',
    name: '6. Noc (Termowizja)',
    subtitle: 'Nocny nalot z kamerą termowizyjną i noktowizją – gorące silniki widać z daleka',
    seed: 777,
    hillScale: 1.0,
    treeDensity: 0.95,
    layout: 'night',
    fieldColors: [0x2a352f, 0x3b463c, 0x242e2a, 0x343e36, 0x424a3e],
    grassColor: 0x2c3930,
    dirtColor: 0x454a44,
    roadColor: 0x1c2024,
    treeHueRange: [0.28, 0.36],
    treeLightRange: [0.16, 0.24],
    night: true,
    fogColor: 0x0a1018,
    fogNear: 260,
    fogFar: 1550,
    sunIntensity: 1.35,
    hemiSky: 0x465c78,
    hemiGround: 0x1e2824,
    hemiIntensity: 1.05,
    sky: {
      zenith: 0x050912,
      horizon: 0x121d2c,
      sunColor: 0xaac4e4,
      cloudColor: 0x1e2c3e,
      cloudDensity: 0.35,
    },
  },
  desert: {
    id: 'desert',
    name: '7. Pustynia i kanion',
    subtitle: 'Złote wydmy, czerwone skały, gliniana osada i pustynny wiatr',
    seed: 901,
    hillScale: 1.35,
    treeDensity: 0.14,
    layout: 'desert',
    fieldColors: [0xd6b47c, 0xc9a063, 0xdfb97e, 0xba8d55, 0xcfae75],
    grassColor: 0xc29e65,
    dirtColor: 0xa87c49,
    roadColor: 0x8f6b42,
    treeHueRange: [0.18, 0.24],
    treeLightRange: [0.22, 0.3],
    fogColor: 0xe6cda8,
    fogNear: 200,
    fogFar: 1550,
    sunIntensity: 2.6,
    hemiSky: 0xffe8c2,
    hemiGround: 0xa07c4c,
    hemiIntensity: 1.25,
    sky: {
      zenith: 0x2c6eb8,
      horizon: 0xe6cda8,
      sunColor: 0xfff6d4,
      cloudColor: 0xfff5e4,
      cloudDensity: 0.22,
    },
  },
  mountains: {
    id: 'mountains',
    name: '8. Górska przełęcz',
    subtitle: 'Wysokie strome szczyty, kręta dolina i posterunki w górach',
    seed: 1024,
    hillScale: 2.35,
    treeDensity: 1.25,
    layout: 'mountains',
    fieldColors: [0x546848, 0x6b6f64, 0x4b5e42, 0x7b7e76, 0x5d6755],
    grassColor: 0x4f6444,
    dirtColor: 0x6b655a,
    roadColor: 0x3f4144,
    treeHueRange: [0.3, 0.38],
    treeLightRange: [0.14, 0.22],
    fogColor: 0xb8cad8,
    fogNear: 150,
    fogFar: 1350,
    sunIntensity: 2.25,
    hemiSky: 0xd0e2f5,
    hemiGround: 0x4a5248,
    hemiIntensity: 1.15,
    sky: {
      zenith: 0x265490,
      horizon: 0xb8cad8,
      sunColor: 0xfff4d8,
      cloudColor: 0xf4f7fb,
      cloudDensity: 0.62,
    },
  },
  airfield: {
    id: 'airfield',
    name: '9. Baza lotnicza',
    subtitle: 'Betonowy pas startowy, hangary łukowe, wieża kontroli i magazyny',
    seed: 1205,
    hillScale: 0.25,
    treeDensity: 0.45,
    layout: 'airfield',
    fieldColors: [0x617a42, 0x6c824c, 0x59703d, 0x748058],
    grassColor: 0x5f7842,
    dirtColor: 0x727470,
    roadColor: 0x4a4d50,
    treeHueRange: [0.22, 0.3],
    treeLightRange: [0.2, 0.28],
    fogColor: 0xc2d4e2,
    fogNear: 200,
    fogFar: 1600,
    sunIntensity: 2.3,
    hemiSky: 0xd8e8fa,
    hemiGround: 0x586248,
    hemiIntensity: 1.15,
    sky: {
      zenith: 0x3467a0,
      horizon: 0xc2d4e2,
      sunColor: 0xfff3d4,
      cloudColor: 0xf5f8fb,
      cloudDensity: 0.48,
    },
  },
  swamp: {
    id: 'swamp',
    name: '10. Bagna o świcie',
    subtitle: 'Wschód słońca, niska mgła, rozlewiska wodne i kępy drzew',
    seed: 1410,
    hillScale: 0.45,
    treeDensity: 1.15,
    layout: 'swamp',
    fieldColors: [0x3d4d34, 0x4b5336, 0x35442f, 0x545038],
    grassColor: 0x3c4c32,
    dirtColor: 0x4e4638,
    roadColor: 0x584c3c,
    treeHueRange: [0.2, 0.32],
    treeLightRange: [0.14, 0.22],
    swampWater: true,
    fogColor: 0xd9a88a,
    fogNear: 85,
    fogFar: 860,
    sunIntensity: 1.9,
    hemiSky: 0xf2bfa0,
    hemiGround: 0x363e2c,
    hemiIntensity: 1.1,
    sky: {
      zenith: 0x3e4c78,
      horizon: 0xe6a57e,
      sunColor: 0xffd28a,
      cloudColor: 0xf5c8a8,
      cloudDensity: 0.65,
    },
  },
};

export const MAP_ORDER: MapId[] = [
  'steppe',
  'forest',
  'city',
  'industrial',
  'winter',
  'night',
  'desert',
  'mountains',
  'airfield',
  'swamp',
];
