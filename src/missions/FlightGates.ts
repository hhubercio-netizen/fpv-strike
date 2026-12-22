import * as THREE from 'three';

export interface GateDef {
  x: number;
  z: number;
  altitude: number;
  yaw?: number;
  radius?: number;
}

interface GateObj {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  radius: number;
  passed: boolean;
}

/** Bramki do Szkoły latania (przelot przez kolejne bramki FPV). */
export class FlightGates {
  readonly group = new THREE.Group();
  private gates: GateObj[] = [];
  private activeMat = new THREE.MeshBasicMaterial({ color: 0xffe14a });
  private nextMat = new THREE.MeshBasicMaterial({ color: 0x5ce1ff, transparent: true, opacity: 0.45 });
  private doneMat = new THREE.MeshBasicMaterial({ color: 0x52c41a, transparent: true, opacity: 0.25 });

  clear(): void {
    for (const g of this.gates) this.group.remove(g.mesh);
    this.gates = [];
  }

  load(defs: GateDef[], origin: THREE.Vector3, heightAt: (x: number, z: number) => number): void {
    this.clear();
    defs.forEach((d, idx) => {
      const r = d.radius ?? 6.5;
      const x = origin.x + d.x;
      const z = origin.z + d.z;
      const y = heightAt(x, z) + d.altitude;
      const geo = new THREE.TorusGeometry(r, 0.35, 8, 24);
      const mesh = new THREE.Mesh(geo, idx === 0 ? this.activeMat : this.nextMat);
      mesh.position.set(x, y, z);
      mesh.rotation.y = d.yaw ?? 0;
      this.group.add(mesh);
      this.gates.push({ mesh, pos: new THREE.Vector3(x, y, z), radius: r, passed: false });
    });
  }

  get total(): number {
    return this.gates.length;
  }

  get passedCount(): number {
    let n = 0;
    for (const g of this.gates) if (g.passed) n++;
    return n;
  }

  get nextGate(): { pos: THREE.Vector3; index: number } | null {
    for (let i = 0; i < this.gates.length; i++) {
      if (!this.gates[i].passed) return { pos: this.gates[i].pos, index: i + 1 };
    }
    return null;
  }

  /** Zwraca numer właśnie zaliczonej bramki (1..N) albo 0. */
  check(dronePos: THREE.Vector3): number {
    for (let i = 0; i < this.gates.length; i++) {
      const g = this.gates[i];
      if (g.passed) continue;
      if (g.pos.distanceTo(dronePos) <= g.radius + 1.2) {
        g.passed = true;
        g.mesh.material = this.doneMat;
        if (i + 1 < this.gates.length) {
          this.gates[i + 1].mesh.material = this.activeMat;
        }
        return i + 1;
      }
      // Wymagamy zaliczania po kolei
      break;
    }
    return 0;
  }
}
