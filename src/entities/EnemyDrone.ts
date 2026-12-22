import * as THREE from 'three';

export type EnemyDroneKind = 'recon' | 'loiter' | 'fpv_hunter' | 'heavy_octo' | 'fixed_wing';

const NAMES: Record<EnemyDroneKind, string> = {
  recon: 'DRON ROZPOZNAWCZY',
  loiter: 'DRON-AMUNICJA',
  fpv_hunter: 'WROGI FPV',
  heavy_octo: 'CIĘŻKI BOMBOWIEC',
  fixed_wing: 'SKRZYDŁO ZWIADOWCZE',
};

const SPEEDS: Record<EnemyDroneKind, number> = {
  recon: 7,
  loiter: 19,
  fpv_hunter: 23,
  heavy_octo: 9,
  fixed_wing: 21,
};

export class EnemyDrone {
  readonly id: number;
  readonly kind: EnemyDroneKind;
  readonly name: string;
  readonly group = new THREE.Group();
  readonly pos = new THREE.Vector3();

  destroyed = false;
  reachedTarget = false;
  objective = true;

  private orbitCenter = new THREE.Vector3();
  private orbitRadius = 45;
  private orbitAngle = 0;
  private targetPos = new THREE.Vector3();
  private speed: number;
  private props: THREE.Mesh[] = [];
  private spin = 0;

  constructor(
    id: number,
    kind: EnemyDroneKind,
    startX: number,
    startY: number,
    startZ: number,
    targetX: number,
    targetY: number,
    targetZ: number,
    objective = true,
  ) {
    this.id = id;
    this.kind = kind;
    this.name = NAMES[kind];
    this.objective = objective;
    this.pos.set(startX, startY, startZ);
    this.orbitCenter.set(startX, startY, startZ);
    this.orbitRadius = kind === 'fixed_wing' ? 120 : kind === 'heavy_octo' ? 65 : 48;
    this.orbitAngle = Math.random() * Math.PI * 2;
    this.targetPos.set(targetX, targetY, targetZ);
    this.speed = SPEEDS[kind];

    this.group.position.copy(this.pos);
    this.buildModel();
  }

  private buildModel(): void {
    const g = this.group;
    const propMat = new THREE.MeshBasicMaterial({
      color: 0xd0d0d0,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
    });

    if (this.kind === 'recon' || this.kind === 'fpv_hunter') {
      const isFpv = this.kind === 'fpv_hunter';
      const body = new THREE.MeshStandardMaterial({
        color: isFpv ? 0x222024 : 0x3b4044,
        roughness: 0.6,
        metalness: 0.25,
      });
      const led = new THREE.MeshBasicMaterial({ color: isFpv ? 0xff1e00 : 0xff6622 });

      const s = isFpv ? 0.85 : 1.0;
      g.add(new THREE.Mesh(new THREE.BoxGeometry(0.45 * s, 0.2 * s, 0.72 * s), body));
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.14 * s, 8, 8), led);
      beacon.position.set(0, -0.14 * s, isFpv ? -0.35 * s : 0);
      g.add(beacon);

      const propGeo = new THREE.CircleGeometry(0.36 * s, 12);
      propGeo.rotateX(-Math.PI / 2);
      for (const [sx, sz] of [
        [1, 1],
        [-1, 1],
        [1, -1],
        [-1, -1],
      ]) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08 * s, 0.06 * s, 0.72 * s), body);
        arm.position.set(sx * 0.25 * s, 0, sz * 0.25 * s);
        arm.rotation.y = Math.atan2(sx, sz);
        g.add(arm);
        const p = new THREE.Mesh(propGeo, propMat);
        p.position.set(sx * 0.48 * s, 0.08 * s, sz * 0.48 * s);
        g.add(p);
        this.props.push(p);
      }
      return;
    }

    if (this.kind === 'heavy_octo') {
      // Ciężki 6-wirnikowiec rolniczo-bojowy ("Baba Jaga")
      const frame = new THREE.MeshStandardMaterial({ color: 0x262926, roughness: 0.7, metalness: 0.3 });
      const payload = new THREE.MeshStandardMaterial({ color: 0x4b5632, roughness: 0.75 });
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.65, 0.28, 8), frame));
      const bomb = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.14, 0.9, 8), payload);
      bomb.position.set(0, -0.45, 0);
      bomb.rotation.x = Math.PI / 2;
      g.add(bomb);
      // podwozie
      for (const sx of [-0.55, 0.55]) {
        const skid = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 1.3), frame);
        skid.position.set(sx, -0.65, 0);
        g.add(skid);
      }
      const propGeo = new THREE.CircleGeometry(0.55, 14);
      propGeo.rotateX(-Math.PI / 2);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.08, 1.25), frame);
        arm.position.set(Math.sin(a) * 0.75, 0.05, Math.cos(a) * 0.75);
        arm.rotation.y = a;
        g.add(arm);
        const p = new THREE.Mesh(propGeo, propMat);
        p.position.set(Math.sin(a) * 1.35, 0.16, Math.cos(a) * 1.35);
        g.add(p);
        this.props.push(p);
      }
      return;
    }

    if (this.kind === 'fixed_wing') {
      // Skrzydło rozpoznawcze typu Orlan (jasnoszare z daleka)
      const body = new THREE.MeshStandardMaterial({ color: 0xbac2c8, roughness: 0.55, metalness: 0.15 });
      const dark = new THREE.MeshStandardMaterial({ color: 0x3a4045, roughness: 0.7 });
      const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 2.4, 8), body);
      fuse.rotation.x = Math.PI / 2;
      g.add(fuse);
      const wing = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.08, 0.55), body);
      wing.position.set(0, 0.1, -0.15);
      g.add(wing);
      const hstab = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.06, 0.3), body);
      hstab.position.set(0, 0.12, 1.05);
      g.add(hstab);
      const vstab = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.5, 0.35), dark);
      vstab.position.set(0, 0.25, 1.02);
      g.add(vstab);
      const prop = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.05, 0.06), dark);
      prop.position.set(0, 0, -1.25);
      g.add(prop);
      this.props.push(prop);
      return;
    }

    // Dron-amunicja typu Shahed (skrzydło delta)
    const wingMat = new THREE.MeshStandardMaterial({ color: 0x3b3d3a, roughness: 0.65, metalness: 0.2 });
    const noseMat = new THREE.MeshStandardMaterial({ color: 0x555852, roughness: 0.6 });
    const shape = new THREE.Shape();
    shape.moveTo(0, -1.8);
    shape.lineTo(1.5, 1.1);
    shape.lineTo(0, 0.75);
    shape.lineTo(-1.5, 1.1);
    shape.closePath();
    const wingGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.14, bevelEnabled: false });
    wingGeo.rotateX(Math.PI / 2);
    g.add(new THREE.Mesh(wingGeo, wingMat));

    const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 2.8, 8), noseMat);
    fuse.rotation.x = Math.PI / 2;
    g.add(fuse);

    for (const sx of [-1.45, 1.45]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.55, 0.55), wingMat);
      fin.position.set(sx, 0.1, 0.9);
      g.add(fin);
    }

    const prop = new THREE.Mesh(
      new THREE.BoxGeometry(0.75, 0.06, 0.08),
      new THREE.MeshBasicMaterial({ color: 0x222222 }),
    );
    prop.position.set(0, 0, 1.42);
    g.add(prop);
    this.props.push(prop);
  }

  /** Promień zbliżeniowy przechwycenia (większy dla głowicy FRAG i większych dronów). */
  getInterceptRadius(isFrag: boolean): number {
    const base =
      this.kind === 'heavy_octo'
        ? 3.2
        : this.kind === 'fixed_wing' || this.kind === 'loiter'
          ? 2.8
          : 2.1;
    return isFrag ? base + 1.8 : base;
  }

  update(dt: number, playerPos?: THREE.Vector3, playerArmed?: boolean): void {
    if (this.destroyed || this.reachedTarget) return;
    this.spin += dt * 45;

    if (this.kind === 'recon' || this.kind === 'fixed_wing' || this.kind === 'heavy_octo') {
      this.orbitAngle += (this.speed / this.orbitRadius) * dt;
      const nx = this.orbitCenter.x + Math.cos(this.orbitAngle) * this.orbitRadius;
      const nz = this.orbitCenter.z + Math.sin(this.orbitAngle) * this.orbitRadius;
      const ny = this.orbitCenter.y + Math.sin(this.orbitAngle * 2) * (this.kind === 'fixed_wing' ? 4 : 2.5);
      const dx = nx - this.pos.x;
      const dz = nz - this.pos.z;
      this.pos.set(nx, ny, nz);
      this.group.position.copy(this.pos);
      this.group.rotation.y = Math.atan2(-dx, -dz);
      if (this.kind === 'fixed_wing') {
        this.group.rotation.z = -0.25;
        this.props.forEach((p) => (p.rotation.z = this.spin));
      } else {
        this.props.forEach((p, i) => (p.rotation.y = this.spin * (i % 2 ? 1 : -1)));
      }
      return;
    }

    // loiter lub fpv_hunter: leci na bazę (a fpv_hunter dodatkowo lekko goni drona gracza gdy ten jest blisko)
    const aim =
      this.kind === 'fpv_hunter' && playerArmed && playerPos && playerPos.distanceTo(this.pos) < 160
        ? playerPos
        : this.targetPos;
    const to = aim.clone().sub(this.pos);
    const dist = to.length();
    if (aim === this.targetPos && dist < 18) {
      this.reachedTarget = true;
      return;
    }
    if (dist > 0.1) {
      to.divideScalar(dist);
      this.pos.addScaledVector(to, this.speed * dt);
      this.group.position.copy(this.pos);
      this.group.rotation.y = Math.atan2(-to.x, -to.z);
    }
    if (this.kind === 'loiter') {
      this.props.forEach((p) => (p.rotation.z = this.spin));
    } else {
      this.props.forEach((p, i) => (p.rotation.y = this.spin * (i % 2 ? 1 : -1)));
    }
  }

  setThermal(on: boolean): void {
    this.group.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (m instanceof THREE.MeshStandardMaterial) {
        m.emissive.setHex(on ? 0xffffff : 0x000000);
        m.emissiveIntensity = on ? 1.8 : 0;
        if (m.fog === on) {
          m.fog = !on;
          m.needsUpdate = true;
        }
      }
    });
  }

  destroy(): void {
    this.destroyed = true;
    this.group.visible = false;
  }
}
