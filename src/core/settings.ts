export type FlightMode = 'acro' | 'angle';
export type ThrottleSource = 'stick' | 'r2';
export type WarheadId = 'heat' | 'frag' | 'thermo' | 'tandem';
export type DroneFrameId = 'fpv5' | 'fpv7' | 'fpv10' | 'interceptor' | 'fiber' | 'bomber';
export type GraphicsQuality = 'low' | 'medium' | 'high';
export type FpvStyle = 'chunky' | 'clean';

export interface AxisBinding {
  axis: number;
  invert: boolean;
}

export interface ChannelMap {
  throttle: AxisBinding;
  yaw: AxisBinding;
  pitch: AxisBinding;
  roll: AxisBinding;
}

export interface Settings {
  mode: FlightMode;
  rcRate: number;
  superRate: number;
  expo: number;
  yawRcRate: number;
  yawSuperRate: number;
  yawExpo: number;
  angleLimit: number;
  cameraTilt: number;
  fov: number;
  throttleSource: ThrottleSource;
  throttleMid: number;
  deadzone: number;
  axes: ChannelMap;
  volume: number;
  shadows: boolean;
  graphicsQuality: GraphicsQuality;
  fpvStyle: FpvStyle;
  frame: DroneFrameId;
  warhead: WarheadId;
  targetMarkers: boolean;
}

/** Domyślnie: pad PS4 w trybie "standard" (Mode 2). */
export const defaultSettings: Settings = {
  mode: 'acro',
  rcRate: 1.0,
  superRate: 0.7,
  expo: 0.0,
  yawRcRate: 1.0,
  yawSuperRate: 0.6,
  yawExpo: 0.0,
  angleLimit: 55,
  cameraTilt: 25,
  fov: 85,
  throttleSource: 'stick',
  throttleMid: 50,
  deadzone: 0.05,
  axes: {
    throttle: { axis: 1, invert: true },
    yaw: { axis: 0, invert: false },
    pitch: { axis: 3, invert: true },
    roll: { axis: 2, invert: false },
  },
  volume: 0.6,
  shadows: true,
  graphicsQuality: 'high',
  fpvStyle: 'chunky',
  frame: 'fpv7',
  warhead: 'heat',
  targetMarkers: true,
};

const KEY = 'fpvstrike.settings.v1';

export function cloneSettings(s: Settings): Settings {
  return JSON.parse(JSON.stringify(s)) as Settings;
}

export function loadSettings(): Settings {
  const base = cloneSettings(defaultSettings);
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      ...base,
      ...parsed,
      axes: { ...base.axes, ...(parsed.axes ?? {}) },
    };
  } catch {
    return base;
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* brak localStorage - ignorujemy */
  }
}
