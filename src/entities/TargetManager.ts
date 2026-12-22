import * as THREE from 'three';
import { Vehicle } from './Vehicle';
import type { VehicleKind } from './VehicleDefs';
import type { DamageResult } from '../combat/damage';
import type { WarheadSpec } from '../combat/warheads';
import { roadX, roadZ, type World } from '../world/World';

export interface DetonationReport {
  directTarget: Vehicle | null;
  directResult: DamageResult | null;
  splashHits: { vehicle: Vehicle; result: DamageResult }[];
  point: THREE.Vector3;
}

export class TargetManager {
  readonly group = new THREE.Group();
  readonly vehicles: Vehicle[] = [];
  private nextId = 1;

  constructor(private world: World) {
    this.spawnTestRange();
  }

  private add(kind: VehicleKind, x: number, z: number, yaw: number): Vehicle {
    const y = this.world.heightAt(x, z);
    const v = new Vehicle(this.nextId++, kind, x, y, z, yaw);
    this.vehicles.push(v);
    this.group.add(v.group);
    return v;
  }

  /** Rozmieszcza zróżnicowane cele: strzelnica przed startem, konwój na drodze, wioska i ferma. */
  private spawnTestRange(): void {
    const h = this.world.home;
    const v = this.world.village;

    // 1. Bliska strzelnica na otwartym polu (120–240m na północ/północny-wschód od startu)
    this.add('car', h.x + 55, h.z - 115, 0.3);
    this.add('moto', h.x + 85, h.z - 130, -0.5);
    this.add('truck', h.x + 125, h.z - 145, 0.9);
    this.add('ifv', h.x + 165, h.z - 165, 1.2);
    this.add('tank', h.x + 205, h.z - 185, 2.2); // lekko bokiem/tyłem, łatwiej poćwiczyć weakpointy

    // 2. Kolumna na głównej drodze asfaltowej (w stronę wioski)
    for (const [offset, kind] of [
      [-110, 'ifv'],
      [-70, 'truck'],
      [-35, 'truck'],
      [15, 'tank'],
      [60, 'car'],
    ] as const) {
      const x = h.x + 170 + offset;
      const z = roadZ(x);
      const ang = Math.atan2(roadZ(x + 2) - roadZ(x - 2), 4);
      this.add(kind, x, z, -ang + Math.PI / 2);
    }

    // 3. Wioska i skrzyżowanie
    this.add('tank', v.x - 25, v.y + 18, 0.7);
    this.add('ifv', v.x + 35, v.y - 22, -1.1);
    this.add('moto', roadX(v.y + 60) + 4, v.y + 60, 0.1);

    // 4. Ferma przy silosach
    this.add('truck', v.x + 165, v.y + 105, 1.5);
    this.add('tank', v.x + 145, v.y + 150, -0.4);
  }

  get destroyedCount(): number {
    let n = 0;
    for (const v of this.vehicles) if (v.state === 'destroyed') n++;
    return n;
  }

  get totalCount(): number {
    return this.vehicles.length;
  }

  /** Sprawdza czy dron uderzył w którykolwiek pojazd. */
  checkDroneHit(pos: THREE.Vector3, radius: number): { vehicle: Vehicle; zone: ReturnType<Vehicle['testHit']> } | null {
    // Używamy nieco większego promienia detonacji (0.45m) jak wąsy zapalnika FPV
    const triggerR = Math.max(radius, 0.45);
    for (const v of this.vehicles) {
      const z = v.testHit(pos, triggerR);
      if (z) return { vehicle: v, zone: z };
    }
    return null;
  }

  /** Detonuje głowicę w punkcie `point`, opcjonalnie z trafieniem bezpośrednim w `directVehicle`. */
  detonate(
    point: THREE.Vector3,
    warhead: WarheadSpec,
    directVehicle: Vehicle | null = null,
    directZone: ReturnType<Vehicle['testHit']> = null,
  ): DetonationReport {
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
      splashHits,
      point: point.clone(),
    };
  }
}
