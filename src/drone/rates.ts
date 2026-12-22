/**
 * Klasyczne rates Betaflight (RC Rate / Super Rate / Expo).
 * @param rc wychylenie drążka -1..1
 * @returns prędkość obrotu w stopniach/s
 */
export function bfRate(rc: number, rcRate: number, superRate: number, expo: number): number {
  let x = Math.max(-1, Math.min(1, rc));
  if (expo > 0) {
    const a = Math.abs(x);
    x = x * a * a * a * expo + x * (1 - expo);
  }
  let r = rcRate;
  if (r > 2) r = r + (r - 2) * 14.54;
  let rate = 200 * r * x;
  if (superRate > 0) {
    const f = 1 / Math.min(1, Math.max(0.01, 1 - Math.abs(x) * superRate));
    rate *= f;
  }
  return rate;
}

export function applyDeadzone(v: number, dz: number): number {
  const a = Math.abs(v);
  if (a <= dz) return 0;
  return (Math.sign(v) * (a - dz)) / (1 - dz);
}

/**
 * Mapuje oś gazu (-1..1) na 0..1 z zadaną wartością w środku gałki (np. 30%).
 */
export function mapThrottleStick(raw: number, midPercent: number): number {
  const x = Math.max(-1, Math.min(1, raw));
  const mid = Math.max(0.05, Math.min(0.95, midPercent / 100));
  return x <= 0 ? (x + 1) * mid : mid + x * (1 - mid);
}

