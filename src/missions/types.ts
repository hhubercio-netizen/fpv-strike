import type { DroneFrameId, WarheadId } from '../core/settings';
import type { MapId } from '../maps/maps';
import type { VehicleBehavior, VehicleKind } from '../entities/VehicleDefs';
import type { EnemyDroneKind } from '../entities/EnemyDrone';
import type { GateDef } from './FlightGates';

export type MissionType = 'school' | 'convoy' | 'ew' | 'intercept' | 'hunt' | 'bomber' | 'fiber' | 'free_hunt';

export interface VehicleSpawnDef {
  kind: VehicleKind;
  anchor: 'home_offset' | 'road' | 'village_offset';
  x: number;
  z?: number;
  yaw?: number;
  behavior?: VehicleBehavior;
  roadDir?: 1 | -1;
  objective?: boolean;
}

export interface EnemyDroneSpawnDef {
  kind: EnemyDroneKind;
  anchor: 'home_offset' | 'village_offset';
  x: number;
  z: number;
  altitude: number;
  objective?: boolean;
}

export interface MissionDef {
  id: string;
  title: string;
  mapId: MapId;
  type: MissionType;
  description: string;
  recommendedFrame: DroneFrameId;
  recommendedWarhead: WarheadId;
  /** Liczba dronów w zapasie (0 = bez limitu). */
  droneStock: number;
  /** Limit czasu w sekundach (0 = bez limitu). */
  timeLimit: number;
  /** Wiatr: prędkość bazowa (m/s) i kierunek (stopnie). */
  windSpeed: number;
  windDirDeg: number;
  /** Granica X ucieczki dla konwoju (jeśli ustawiona). */
  escapeX?: number;
  /** Czy kamera termowizyjna jest domyślnie włączona. */
  thermal?: boolean;
  /** Bramki do przelotu (Szkoła latania). */
  gates?: GateDef[];
  vehicles: VehicleSpawnDef[];
  enemyDrones: EnemyDroneSpawnDef[];
}

export type MissionStatus = 'playing' | 'won' | 'lost';

export interface MissionOutcome {
  status: MissionStatus;
  reason: string;
  stars: number; // 0..3
  timeSec: number;
  dronesUsed: number;
}
