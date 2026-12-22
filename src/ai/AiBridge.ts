import type { Sticks } from '../input/Input';

/**
 * Obserwacja stanu drona i najbliższego celu w formacie gotowym pod trening AI (RL / PPO / NEAT).
 * Udostępniana pod `window.__fpvAI` do sterowania z Pythona (Playwright/WebSocket) lub skryptu JS.
 */
export interface AiObservation {
  /** Pozycja drona względem punktu startu [x, y, z] (m). */
  pos: [number, number, number];
  /** Wysokość nad terenem (AGL, m). */
  agl: number;
  /** Prędkość liniowa [vx, vy, vz] (m/s). */
  vel: [number, number, number];
  /** Kwaternion orientacji [x, y, z, w]. */
  quat: [number, number, number, number];
  /** Prędkość kątowa w układzie drona [wx, wy, wz] (rad/s). */
  angVel: [number, number, number];
  /** Wektor wiatru [wx, wz] (m/s). */
  wind: [number, number];
  /** Względna pozycja najbliższego żywego celu (pojazdu lub drona) w układzie świata [dx, dy, dz], lub null. */
  nearestTargetRel: [number, number, number] | null;
  /** Odległość do najbliższego celu (m). */
  nearestTargetDist: number;
  /** Stan drona. */
  state: 'disarmed' | 'armed' | 'crashed';
  /** Liczba zaliczonych i wszystkich celów w misji. */
  objectivesDone: number;
  objectivesTotal: number;
}

export interface FpvAiBridge {
  /** Włącza / wyłącza przejęcie sterowania przez agenta AI. */
  setEnabled(on: boolean): void;
  /** Ustawia drążki agenta (throttle: 0..1, yaw/pitch/roll: -1..1). */
  setAction(sticks: Sticks): void;
  /** Zwraca aktualny wektor obserwacji. */
  getObservation(): AiObservation;
  /** Resetuje drona na starcie i opcjonalnie od razu go uzbraja. */
  reset(autoArm?: boolean): void;
  /** Uruchamia wybraną misję po ID (np. 'flight_school', 'convoy_ambush', 'free_hunt'). */
  startMission(missionId: string): boolean;
}

declare global {
  interface Window {
    __fpvAI?: FpvAiBridge;
  }
}
