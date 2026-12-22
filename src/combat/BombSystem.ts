import * as THREE from 'three';
import type { WarheadSpec } from './warheads';
import type { World } from '../world/World';
import type { TargetManager, DetonationReport } from '../entities/TargetManager';

export const DROP_BOMB_SPEC: WarheadSpec = {
  id: 'thermo',
  name: 'Granat zrzutowy',
  shortName: 'BOMB',
  description: 'Granat zrzucany z drona bombowca.',
  mass: 0,
  directDamage: 135,
  splashDamage: 90,
  splashRadius: 7.5,
  armorPen: 0.78,
  ignoresCage: false,
  blastScale: 1.15,
};

interface ActiveBomb {
  mesh: THREE.Group;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
}

/** Obsługuje spadające granaty/bombki zrzucane z drona bombowca. */
export class BombSystem {
  readonly group = new THREE.Group();
  private bombs: ActiveBomb[] = [];
  private bodyMat = new THREE.MeshStandardMaterial({ color: 0x3f4c2c, roughness: 0.7 });
  private finMat = new THREE.MeshBasicMaterial({ color: 0xff6b2b });

  drop(pos: THREE.Vector3, droneVel: THREE.Vector3): void {
    const mesh = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.34, 8), this.bodyMat);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.02), this.finMat);
    fin.position.y = 0.16;
    const fin2 = fin.clone();
    fin2.rotation.y = Math.PI / 2;
    mesh.add(body, fin, fin2);
    mesh.position.copy(pos);
    this.group.add(mesh);

    this.bombs.push({
      mesh,
      pos: pos.clone(),
      vel: droneVel.clone().add(new THREE.Vector3(0, -1.5, 0)),
      age: 0,
    });
  }

  clear(): void {
    for (const b of this.bombs) this.group.remove(b.mesh);
    this.bombs = [];
  }

  update(dt: number, world: World, targets: TargetManager, wind: THREE.Vector3): DetonationReport[] {
    const reports: DetonationReport[] = [];
    for (let i = this.bombs.length - 1; i >= 0; i--) {
      const b = this.bombs[i];
      b.age += dt;
      b.vel.y -= 9.81 * dt;
      // Wiatr lekko znosi spadający granat
      b.vel.x += (wind.x - b.vel.x) * 0.15 * dt;
      b.vel.z += (wind.z - b.vel.z) * 0.15 * dt;
      b.pos.addScaledVector(b.vel, dt);
      b.mesh.position.copy(b.pos);

      const hit = targets.checkDroneHit(b.pos, 0.55);
      const gy = world.heightAt(b.pos.x, b.pos.z);
      if (hit || b.pos.y <= gy || b.age > 12) {
        const pt = b.pos.clone();
        if (pt.y < gy) pt.y = gy;
        const rep = targets.detonate(pt, DROP_BOMB_SPEC, hit?.vehicle ?? null, hit?.zone ?? null);
        reports.push(rep);
        this.group.remove(b.mesh);
        this.bombs.splice(i, 1);
      }
    }
    return reports;
  }
}
