import * as THREE from 'three';

type ParticleKind = 'fire' | 'smoke' | 'debris';

interface Particle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vel: THREE.Vector3;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  kind: ParticleKind;
  active: boolean;
}

interface Shockwave {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  life: number;
  maxScale: number;
  active: boolean;
}

const MAX_PARTICLES = 260;

/** Efekty wybuchów, fali uderzeniowej, ognia, odłamków i dymu z wraków. */
export class Effects {
  readonly group = new THREE.Group();
  private pool: Particle[] = [];
  private waves: Shockwave[] = [];
  private cursor = 0;
  private flashLight: THREE.PointLight;
  private flashTimer = 0;

  constructor() {
    const geo = new THREE.IcosahedronGeometry(0.5, 0);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffaa22, transparent: true, opacity: 1 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.pool.push({
        mesh,
        mat,
        vel: new THREE.Vector3(),
        age: 0,
        life: 1,
        startScale: 1,
        endScale: 1,
        kind: 'smoke',
        active: false,
      });
    }

    const ringGeo = new THREE.RingGeometry(0.75, 1.0, 24).rotateX(-Math.PI / 2);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffe8b0,
        transparent: true,
        opacity: 0.7,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.waves.push({ mesh, mat, age: 0, life: 0.45, maxScale: 12, active: false });
    }

    this.flashLight = new THREE.PointLight(0xffaa44, 0, 80, 1.5);
    this.group.add(this.flashLight);
  }

  private alloc(): Particle {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const idx = (this.cursor + i) % MAX_PARTICLES;
      if (!this.pool[idx].active) {
        this.cursor = (idx + 1) % MAX_PARTICLES;
        return this.pool[idx];
      }
    }
    const p = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;
    return p;
  }

  private spawn(
    pos: THREE.Vector3,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    startScale: number,
    endScale: number,
    color: number,
    kind: ParticleKind,
  ): void {
    const p = this.alloc();
    p.active = true;
    p.age = 0;
    p.life = life;
    p.startScale = startScale;
    p.endScale = endScale;
    p.kind = kind;
    p.vel.set(vx, vy, vz);
    p.mat.color.setHex(color);
    p.mat.opacity = 1;
    p.mesh.position.copy(pos);
    p.mesh.scale.setScalar(startScale);
    p.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    p.mesh.visible = true;
  }

  explode(pos: THREE.Vector3, scale = 1): void {
    // Błysk + fala uderzeniowa
    this.flashLight.position.copy(pos).add(new THREE.Vector3(0, 1.5, 0));
    this.flashLight.intensity = 28 * scale;
    this.flashTimer = 0.25;

    const w = this.waves.find((x) => !x.active) ?? this.waves[0];
    w.active = true;
    w.age = 0;
    w.life = 0.42;
    w.maxScale = 9.5 * scale;
    w.mesh.position.set(pos.x, pos.y + 0.35, pos.z);
    w.mesh.scale.setScalar(0.8);
    w.mat.opacity = 0.85;
    w.mesh.visible = true;

    // Kula ognia
    const fireCount = Math.round(12 * scale);
    for (let i = 0; i < fireCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (1.5 + Math.random() * 5) * scale;
      this.spawn(
        pos,
        Math.cos(ang) * spd,
        (2 + Math.random() * 6) * scale,
        Math.sin(ang) * spd,
        0.45 + Math.random() * 0.45,
        (0.9 + Math.random() * 0.7) * scale,
        (2.8 + Math.random() * 1.4) * scale,
        i % 3 === 0 ? 0xfff0a0 : 0xff6a14,
        'fire',
      );
    }

    // Chmura dymu po wybuchu
    const smokeCount = Math.round(14 * scale);
    for (let i = 0; i < smokeCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (1 + Math.random() * 4.5) * scale;
      this.spawn(
        pos,
        Math.cos(ang) * spd,
        (3 + Math.random() * 6.5) * scale,
        Math.sin(ang) * spd,
        1.8 + Math.random() * 1.8,
        (1.0 + Math.random() * 0.8) * scale,
        (4.5 + Math.random() * 2.5) * scale,
        0x222222,
        'smoke',
      );
    }

    // Odłamki / iskry
    const debrisCount = Math.round(16 * scale);
    for (let i = 0; i < debrisCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (6 + Math.random() * 16) * scale;
      this.spawn(
        pos,
        Math.cos(ang) * spd,
        (5 + Math.random() * 14) * scale,
        Math.sin(ang) * spd,
        0.9 + Math.random() * 0.9,
        0.22 * scale,
        0.08 * scale,
        i % 2 === 0 ? 0xffbb33 : 0x333333,
        'debris',
      );
    }
  }

  emitSmoke(pos: THREE.Vector3, burning: boolean, wind?: THREE.Vector3): void {
    const jitterX = (Math.random() - 0.5) * 0.8;
    const jitterZ = (Math.random() - 0.5) * 0.8;
    const p = pos.clone();
    p.x += jitterX;
    p.z += jitterZ;
    const wx = wind ? wind.x * 0.65 : 0.6;
    const wz = wind ? wind.z * 0.65 : 0;

    this.spawn(
      p,
      (Math.random() - 0.5) * 1.2 + wx,
      burning ? 3.5 + Math.random() * 2.0 : 2.0 + Math.random() * 1.2,
      (Math.random() - 0.5) * 1.2 + wz,
      burning ? 3.2 : 2.2,
      burning ? 0.9 : 0.55,
      burning ? 4.2 : 2.4,
      burning ? 0x181818 : 0x555555,
      'smoke',
    );

    if (burning && Math.random() < 0.75) {
      this.spawn(
        p,
        (Math.random() - 0.5) * 0.9,
        2.2 + Math.random() * 1.6,
        (Math.random() - 0.5) * 0.9,
        0.45 + Math.random() * 0.25,
        0.75,
        0.2,
        Math.random() < 0.4 ? 0xffd24a : 0xff5a12,
        'fire',
      );
    }
  }

  update(dt: number): void {
    if (this.flashTimer > 0) {
      this.flashTimer = Math.max(0, this.flashTimer - dt);
      this.flashLight.intensity *= Math.exp(-dt * 14);
      if (this.flashTimer === 0) this.flashLight.intensity = 0;
    }

    for (const w of this.waves) {
      if (!w.active) continue;
      w.age += dt;
      if (w.age >= w.life) {
        w.active = false;
        w.mesh.visible = false;
        continue;
      }
      const t = w.age / w.life;
      w.mesh.scale.setScalar(0.8 + w.maxScale * (1 - (1 - t) * (1 - t)));
      w.mat.opacity = (1 - t) * 0.78;
    }

    for (const p of this.pool) {
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      const t = p.age / p.life;
      if (p.kind === 'debris') {
        p.vel.y -= 18 * dt;
      } else if (p.kind === 'smoke') {
        p.vel.x *= Math.exp(-dt * 0.8);
        p.vel.z *= Math.exp(-dt * 0.8);
      } else {
        p.vel.multiplyScalar(Math.exp(-dt * 2.5));
      }
      p.mesh.position.addScaledVector(p.vel, dt);
      const s = p.startScale + (p.endScale - p.startScale) * t;
      p.mesh.scale.setScalar(s);
      p.mat.opacity = p.kind === 'fire' ? 1 - t * t : Math.min(1, (1 - t) * 1.25) * 0.78;
    }
  }
}
