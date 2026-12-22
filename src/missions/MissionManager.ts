import missionsData from './missions.json';
import type { MissionDef, MissionOutcome } from './types';

export const MISSIONS: MissionDef[] = missionsData as MissionDef[];

const PROGRESS_KEY = 'fpvstrike.progress.v1';

export type ProgressMap = Record<string, { stars: number; bestTime: number }>;

export function loadProgress(): ProgressMap {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    return raw ? (JSON.parse(raw) as ProgressMap) : {};
  } catch {
    return {};
  }
}

export function saveMissionResult(missionId: string, outcome: MissionOutcome): void {
  if (outcome.status !== 'won') return;
  const prog = loadProgress();
  const prev = prog[missionId];
  prog[missionId] = {
    stars: Math.max(prev?.stars ?? 0, outcome.stars),
    bestTime: prev ? Math.min(prev.bestTime, outcome.timeSec) : outcome.timeSec,
  };
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(prog));
  } catch {
    /* ignore */
  }
}

/**
 * Ewaluuje stan misji na podstawie czystych danych (łatwe do testowania jednostkowego).
 */
export function evaluateMission(params: {
  mission: MissionDef;
  objectivesDone: number;
  objectivesTotal: number;
  dronesUsed: number;
  elapsedSec: number;
  escapedCount: number;
  baseHitCount: number;
}): MissionOutcome {
  const { mission, objectivesDone, objectivesTotal, dronesUsed, elapsedSec, escapedCount, baseHitCount } = params;

  if (objectivesTotal > 0 && objectivesDone >= objectivesTotal) {
    let stars = 1;
    if (mission.droneStock === 0 || dronesUsed <= Math.max(objectivesTotal + 1, Math.ceil(mission.droneStock * 0.65))) {
      stars = 2;
    }
    if (
      stars === 2 &&
      (mission.timeLimit === 0 || elapsedSec <= mission.timeLimit * 0.7) &&
      (mission.droneStock === 0 || dronesUsed <= objectivesTotal)
    ) {
      stars = 3;
    }
    return {
      status: 'won',
      reason: 'Wszystkie cele zniszczone!',
      stars,
      timeSec: elapsedSec,
      dronesUsed,
    };
  }

  if (baseHitCount > 0) {
    return {
      status: 'lost',
      reason: 'Wrogi dron uderzył w pozycję operatora!',
      stars: 0,
      timeSec: elapsedSec,
      dronesUsed,
    };
  }

  if (escapedCount > 0) {
    return {
      status: 'lost',
      reason: 'Konwój uciekł do strefy bezpiecznej!',
      stars: 0,
      timeSec: elapsedSec,
      dronesUsed,
    };
  }

  if (mission.timeLimit > 0 && elapsedSec >= mission.timeLimit) {
    return {
      status: 'lost',
      reason: 'Koniec czasu misji!',
      stars: 0,
      timeSec: elapsedSec,
      dronesUsed,
    };
  }

  if (mission.droneStock > 0 && dronesUsed >= mission.droneStock) {
    return {
      status: 'lost',
      reason: 'Brak dronów w zapasie!',
      stars: 0,
      timeSec: elapsedSec,
      dronesUsed,
    };
  }

  return {
    status: 'playing',
    reason: '',
    stars: 0,
    timeSec: elapsedSec,
    dronesUsed,
  };
}
