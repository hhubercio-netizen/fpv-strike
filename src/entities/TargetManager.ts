import * as THREE from 'three';
import { Vehicle } from './Vehicle';
import { EnemyDrone } from './EnemyDrone';
import type { DamageResult } from '../combat/damage';
import type { WarheadSpec } from '../combat/warheads';
import { HALF, roadZ, type World } from '../world/World';
import type { MissionDef } from '../missions/types';
import type { Tracers } from '../fx/Tracers';

export interface DetonationReport {
  directTarget: Vehicle | null;
  directResult: DamageResult | null;
  interceptedDrone: EnemyDrone | null;
  splashHits: { vehicle: Vehicle; result: DamageResult }[];
  point: THREE.Vector3;
}

const _vpos = new THREE.Vector3();

export class TargetManager {
  readonly group = new THREE.Group();
  vehicles: Vehicle[] = [];
  enemyDrones: EnemyDrone[] = [];
  private nextId = 1;
  private escapeX: number | undefined;

  constructor(private world: World) {}

  setWorld(world: World): void {
    this.world = world;
  }

  setThermal(on: boolean): void {
    for (const v of this.vehicles) v.setThermal(on);
    for (const d of this.enemyDrones) d.setThermal(on);
  }

  clear(): void {
    for (const v of this.vehicles) this.group.remove(v.group);
    for (const d of this.enemyDrones) this.group.remove(d.group);
    this.vehicles = [];
    this.enemyDrones = [];
  }

  loadMission(m: MissionDef): void {
    this.clear();
    this.escapeX = m.escapeX;
    const h = this.world.home;
    const vil = this.world.village;

    for (const def of m.vehicles) {
      let x = 0;
      let z = 0;
      let yaw = def.yaw ?? 0;
      const dir = def.roadDir ?? 1;

      if (def.anchor === 'home_offset') {
        x = h.x + def.x;
        z = h.z + (def.z ?? 0);
      } else if (def.anchor === 'village_offset') {
        x = vil.x + def.x;
        z = vil.y + (def.z ?? 0);
      } else {
        // 'road'
        x = h.x + 170 + def.x;
        z = roadZ(x);
        const slope = Math.atan2(roadZ(x + 2 * dir) - roadZ(x - 2 * dir), 4 * dir);
        // -Z jest przodem pojazdu w modelu
        yaw = Math.atan2(-Math.cos(slope), -Math.sin(slope));
      }

      const y = this.world.heightAt(x, z);
      const v = new Vehicle(
        this.nextId++,
        def.kind,
        x,
        y,
        z,
        yaw,
        def.behavior ?? 'static',
        dir,
        def.objective ?? true,
      );
      this.vehicles.push(v);
      this.group.add(v.group);
    }

    for (const ed of m.enemyDrones) {
      const base = ed.anchor === 'home_offset' ? { x: h.x, z: h.z } : { x: vil.x, z: vil.y };
      const sx = base.x + ed.x;
      const sz = base.z + ed.z;
      const sy = this.world.heightAt(sx, sz) + ed.altitude;
      const d = new EnemyDrone(
        this.nextId++,
        ed.kind,
        sx,
        sy,
        sz,
        h.x,
        h.y + 8,
        h.z,
        ed.objective ?? true,
      );
      this.enemyDrones.push(d);
      this.group.add(d.group);
    }
  }

  get objectivesDone(): number {
    let n = 0;
    for (const v of this.vehicles) if (v.objective && v.state === 'destroyed') n++;
    for (const d of this.enemyDrones) if (d.objective && d.destroyed) n++;
    return n;
  }

  get objectivesTotal(): number {
    let n = 0;
    for (const v of this.vehicles) if (v.objective) n++;
    for (const d of this.enemyDrones) if (d.objective) n++;
    return n;
  }

  get escapedCount(): number {
    let n = 0;
    for (const v of this.vehicles) if (v.objective && v.escaped && v.state !== 'destroyed') n++;
    return n;
  }

  get baseHitCount(): number {
    let n = 0;
    for (const d of this.enemyDrones) if (d.reachedTarget && !d.destroyed) n++;
    return n;
  }

  /** Siła zakłóceń WRE (0..1) w punkcie `pos` od wszystkich żywych stacji jammer. */
  jamIntensity(pos: THREE.Vector3): number {
    let maxJam = 0;
    for (const v of this.vehicles) {
      if (v.state === 'destroyed' || !v.def.jamRadius) continue;
      const r = v.def.jamRadius * (v.state === 'damaged' ? 0.65 : 1.0);
      const d = v.getWorldCenter(_vpos).distanceTo(pos);
      if (d < r) {
        const strength = Math.pow(1 - d / r, 1.35);
        if (strength > maxJam) maxJam = strength;
      }
    }
    return Math.min(1, maxJam);
  }

  /** Aktualizuje ruch AI pojazdów, wrogich dronów i ostrzał plot/KM. */
  updateAI(
    dt: number,
    dronePos: THREE.Vector3,
    droneSpeed: number,
    droneArmed: boolean,
    tracers: Tracers,
  ): { aaFired: boolean; droneShotDown: boolean; spotted: boolean; inCover: boolean } {
    let aaFired = false;
    let droneShotDown = false;
    let spottedByEnemy = false;
    let nearEnemyCount = 0;

    for (const v of this.vehicles) {
      v.updateVisual(dt);
      const spdFactor = v.getSpeedFactor();

      if (spdFactor > 0 && v.behavior !== 'static' && v.def.speed > 0 && !v.escaped) {
        this.stepVehicleAI(v, dt, spdFactor, dronePos);
      }

      // Ostrzał z KM / plot do uzbrojonego drona w promieniu 18..155m TYLKO przy czystej linii wzroku
      if (droneArmed && v.def.hasMg && v.state !== 'destroyed' && v.state !== 'immobilized') {
        v.fireCooldown -= dt;
        const origin = v.getWorldCenter(_vpos);
        origin.y += 1.0;
        const dist = origin.distanceTo(dronePos);
        if (dist < 155 && dist > 18) {
          const visible = this.world.hasLineOfSight(origin, dronePos);
          if (visible) {
            spottedByEnemy = true;
            if (v.fireCooldown <= 0) {
              tracers.spawn(origin, dronePos, 0.12);
              aaFired = true;
              v.fireCooldown = 0.55 + Math.random() * 0.35;
              const closeness = 1 - dist / 155;
              // Szybki lot (> 80 km/h) mocno chroni przed trafieniem; groźne jest głównie wiszenie w miejscu
              const slowness = Math.max(0.05, Math.pow(Math.max(0, 1 - droneSpeed / 26), 1.5));
              const hitProb = closeness * closeness * slowness * 0.045;
              if (Math.random() < hitProb) {
                droneShotDown = true;
              }
            }
          } else {
            // Ukryty za budynkiem / drzewem / wzgórzem — strzelec traci cel (1.3s reakcji po wyjściu z osłony)
            v.fireCooldown = Math.max(v.fireCooldown, 1.3);
          }
        } else {
          // Poza zasięgiem lub tuż nad celem — czas reakcji po wejściu w zasięg
          v.fireCooldown = Math.max(v.fireCooldown, 1.2);
        }
      }
    }

    for (const d of this.enemyDrones) {
      d.update(dt, dronePos, droneArmed);
    }

    // Sprawdź czy dron jest w pobliżu wrogich pojazdów z KM, ale ukryty za przeszkodą
    if (droneArmed && !spottedByEnemy) {
      for (const v of this.vehicles) {
        if (v.def.hasMg && v.state !== 'destroyed' && v.state !== 'immobilized') {
          if (v.getWorldCenter(_vpos).distanceTo(dronePos) < 155) {
            nearEnemyCount++;
            break;
          }
        }
      }
    }

    return {
      aaFired,
      droneShotDown,
      spotted: spottedByEnemy,
      inCover: droneArmed && nearEnemyCount > 0 && !spottedByEnemy,
    };
  }

  private stepVehicleAI(v: Vehicle, dt: number, spdFactor: number, dronePos: THREE.Vector3): void {
    const pos = v.group.position;
    // Konwój jedzie kolumną ostrożniej (~4.2 m/s = ~15 km/h), żeby dało się polować
    let spd = v.behavior === 'convoy' ? Math.min(4.2, v.def.speed) * spdFactor : v.def.speed * spdFactor;

    if (v.behavior === 'convoy' || v.behavior === 'patrol') {
      // Sprawdź czy z przodu na drodze nie stoi inny pojazd (np. zniszczony blokujący drogę!)
      const dir = v.roadDir;
      for (const other of this.vehicles) {
        if (other === v) continue;
        const dx = (other.group.position.x - pos.x) * dir;
        const dz = Math.abs(other.group.position.z - pos.z);
        if (dx > 0 && dx < 19 && dz < 7) {
          // Jeśli pojazd przed nami stoi/jest zniszczony -> zatrzymaj się (zasadzka!)
          if (other.getSpeedFactor() === 0 || dx < 14) {
            spd = 0;
            break;
          }
          spd = Math.min(spd, other.def.speed * other.getSpeedFactor());
        }
      }

      if (spd > 0) {
        const nx = pos.x + dir * spd * dt;
        const nz = roadZ(nx);
        const dx = nx - pos.x;
        const dz = nz - pos.z;
        pos.x = nx;
        pos.z = nz;
        pos.y = this.world.heightAt(pos.x, pos.z);
        v.group.rotation.y = Math.atan2(-dx, -dz);

        if (v.behavior === 'patrol' && Math.abs(pos.x) > 420) {
          v.roadDir = pos.x > 0 ? -1 : 1;
        }
        if (v.behavior === 'convoy' && this.escapeX !== undefined && pos.x >= this.escapeX) {
          v.escaped = true;
        }
      }
      return;
    }

    if (v.behavior === 'flee') {
      const distToDrone = Math.hypot(dronePos.x - pos.x, dronePos.z - pos.z);
      const origin = v.getWorldCenter(_vpos);
      origin.y += 1.0;
      const fleeing = distToDrone < 165 && this.world.hasLineOfSight(origin, dronePos);
      // Realistyczna prędkość ucieczki w terenie (pickup ~34 km/h, motocykl ~43 km/h)
      const targetSpd = fleeing ? Math.min(v.def.kind === 'moto' ? 12.0 : 9.5, spd) : 0;
      const accel = fleeing ? 5.5 : 8.0;
      if (v.curSpeed < targetSpd) v.curSpeed = Math.min(targetSpd, v.curSpeed + accel * dt);
      else v.curSpeed = Math.max(targetSpd, v.curSpeed - accel * dt);

      if (v.curSpeed > 0.1) {
        // Powyżej 22m kierowca powoli skręca od drona; poniżej 22m jedzie już prosto (brak nierealnych uników 10 cm przed trafieniem!)
        if (fleeing && distToDrone > 22) {
          const awayX = pos.x - dronePos.x;
          const awayZ = pos.z - dronePos.z;
          const zig = v.stepFleePhase(dt) * 0.35;
          const desiredYaw = Math.atan2(-awayX, -awayZ) + zig;
          let diff = desiredYaw - v.group.rotation.y;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          const maxTurn = (v.def.kind === 'moto' ? 1.9 : 1.25) * dt;
          v.group.rotation.y += Math.max(-maxTurn, Math.min(maxTurn, diff));
        }

        const yaw = v.group.rotation.y;
        const moveX = -Math.sin(yaw) * v.curSpeed * dt;
        const moveZ = -Math.cos(yaw) * v.curSpeed * dt;
        const lim = HALF - 60;
        pos.x = Math.max(-lim, Math.min(lim, pos.x + moveX));
        pos.z = Math.max(-lim, Math.min(lim, pos.z + moveZ));
        pos.y = this.world.heightAt(pos.x, pos.z);
      }
    }
  }

  /** Sprawdza czy dron uderzył w którykolwiek pojazd. */
  checkDroneHit(pos: THREE.Vector3, radius: number): { vehicle: Vehicle; zone: ReturnType<Vehicle['testHit']> } | null {
    const triggerR = Math.max(radius, 0.6);
    for (const v of this.vehicles) {
      const z = v.testHit(pos, triggerR);
      if (z) return { vehicle: v, zone: z };
    }
    return null;
  }

  /** Sprawdza przechwycenie wrogiego drona w powietrzu (zbliżeniowo). */
  checkEnemyDroneHit(pos: THREE.Vector3, isFrag: boolean): EnemyDrone | null {
    for (const d of this.enemyDrones) {
      if (d.destroyed || d.reachedTarget) continue;
      if (d.pos.distanceTo(pos) <= d.getInterceptRadius(isFrag)) {
        return d;
      }
    }
    return null;
  }

  /** Detonuje głowicę w punkcie `point`. */
  detonate(
    point: THREE.Vector3,
    warhead: WarheadSpec,
    directVehicle: Vehicle | null = null,
    directZone: ReturnType<Vehicle['testHit']> = null,
    interceptedDrone: EnemyDrone | null = null,
  ): DetonationReport {
    if (interceptedDrone) {
      interceptedDrone.destroy();
    }

    let directResult: DamageResult | null = null;
    if (directVehicle && directZone) {
      directResult = directVehicle.applyDirectHit(warhead, directZone);
    }

    const splashHits: { vehicle: Vehicle; result: DamageResult }[] = [];
    for (const v of this.vehicles) {
      if (v === directVehicle) continue;
      const res = v.applySplash(warhead, point);
      if (res) splashHits.push({ vehicle: v, result: res });
    }

    return {
      directTarget: directVehicle,
      directResult,
      interceptedDrone,
      splashHits,
      point: point.clone(),
    };
  }
}
