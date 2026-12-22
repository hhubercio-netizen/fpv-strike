import * as THREE from 'three';

interface Tracer {
  line: THREE.Line;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  active: boolean;
}

const MAX_TRACERS = 48;

/** Smugi pocisków z KM / plot strzelających do drona. */
export class Tracers {
  readonly group = new THREE.Group();
  private pool: Tracer[] = [];
  private cursor = 0;

  constructor() {
    const mat = new THREE.LineBasicMaterial({ color: 0xffe478 });
    for (let i = 0; i < MAX_TRACERS; i++) {
      const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]);
      const line = new THREE.Line(geo, mat);
      line.visible = false;
      this.group.add(line);
      this.pool.push({
        line,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        active: false,
      });
    }
  }

  spawn(origin: THREE.Vector3, target: THREE.Vector3, spread = 0.08): void {
    const t = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % MAX_TRACERS;
    const dir = target.clone().sub(origin).normalize();
    dir.x += (Math.random() - 0.5) * spread;
    dir.y += (Math.random() - 0.5) * spread;
    dir.z += (Math.random() - 0.5) * spread;
    dir.normalize();

    t.active = true;
    t.life = 0.7;
    t.pos.copy(origin);
    t.vel.copy(dir).multiplyScalar(240);
    t.line.visible = true;
    this.syncLine(t);
  }

  private syncLine(t: Tracer): void {
    const attr = t.line.geometry.getAttribute('position') as THREE.BufferAttribute;
    const tail = t.vel.clone().normalize().multiplyScalar(-9);
    attr.setXYZ(0, t.pos.x, t.pos.y, t.pos.z);
    attr.setXYZ(1, t.pos.x + tail.x, t.pos.y + tail.y, t.pos.z + tail.z);
    attr.needsUpdate = true;
  }

  update(dt: number): void {
    for (const t of this.pool) {
      if (!t.active) continue;
      t.life -= dt;
      if (t.life <= 0) {
        t.active = false;
        t.line.visible = false;
        continue;
      }
      t.pos.addScaledVector(t.vel, dt);
      this.syncLine(t);
    }
  }
}
