import * as THREE from 'three';

export type EnemyDroneKind = 'recon' | 'loiter';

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
    this.name = kind === 'recon' ? 'DRON ROZPOZNAWCZY' : 'DRON-AMUNICJA';
    this.objective = objective;
    this.pos.set(startX, startY, startZ);
    this.orbitCenter.set(startX, startY, startZ);
    this.orbitAngle = Math.random() * Math.PI * 2;
    this.targetPos.set(targetX, targetY, targetZ);
    this.speed = kind === 'recon' ? 7 : 22;

    this.group.position.copy(this.pos);
    this.buildModel();
  }

  private buildModel(): void {
    const g = this.group;
    if (this.kind === 'recon') {
      // Zwiadowczy quad typu Mavic (powiększony lekko dla widoczności z daleka)
      const body = new THREE.MeshLambertMaterial({ color: 0x34383a });
      const propMat = new THREE.MeshBasicMaterial({
        color: 0xcccccc,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
      });
      const led = new THREE.MeshBasicMaterial({ color: 0xff3322 });

      g.add(new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.2, 0.7), body));
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 6), led);
      beacon.position.set(0, -0.14, 0);
      g.add(beacon);

      const propGeo = new THREE.CircleGeometry(0.35, 12);
      propGeo.rotateX(-Math.PI / 2);
      for (const [sx, sz] of [
        [1, 1],
        [-1, 1],
        [1, -1],
        [-1, -1],
      ]) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.7), body);
        arm.position.set(sx * 0.25, 0, sz * 0.25);
        arm.rotation.y = Math.atan2(sx, sz);
        g.add(arm);
        const p = new THREE.Mesh(propGeo, propMat);
        p.position.set(sx * 0.48, 0.08, sz * 0.48);
        g.add(p);
        this.props.push(p);
      }
      return;
    }

    // Dron-amunicja typu Shahed (skrzydło delta, dobrze widoczne na niebie)
    const wingMat = new THREE.MeshLambertMaterial({ color: 0x3b3d3a });
    const noseMat = new THREE.MeshLambertMaterial({ color: 0x555852 });
    const shape = new THREE.Shape();
    shape.moveTo(0, -1.8);
    shape.lineTo(1.5, 1.1);
    shape.lineTo(0, 0.75);
    shape.lineTo(-1.5, 1.1);
    shape.closePath();
    const wingGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.14, bevelEnabled: false });
    wingGeo.rotateX(Math.PI / 2);
    const wing = new THREE.Mesh(wingGeo, wingMat);
    g.add(wing);

    const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 2.8, 8), noseMat);
    fuse.rotation.x = Math.PI / 2;
    g.add(fuse);

    // Winglety na końcach skrzydeł
    for (const sx of [-1.45, 1.45]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.55, 0.55), wingMat);
      fin.position.set(sx, 0.1, 0.9);
      g.add(fin);
    }

    // Śmigło pchające z tyłu
    const prop = new THREE.Mesh(
      new THREE.BoxGeometry(0.75, 0.06, 0.08),
      new THREE.MeshBasicMaterial({ color: 0x222222 }),
    );
    prop.position.set(0, 0, 1.42);
    g.add(prop);
    this.props.push(prop);
  }

  /** Promień zbliżeniowy przechwycenia (większy dla głowicy FRAG). */
  getInterceptRadius(isFrag: boolean): number {
    const base = this.kind === 'loiter' ? 2.6 : 1.9;
    return isFrag ? base + 1.6 : base;
  }

  update(dt: number): void {
    if (this.destroyed || this.reachedTarget) return;
    this.spin += dt * 45;
    if (this.kind === 'recon') {
      this.orbitAngle += (this.speed / this.orbitRadius) * dt;
      const nx = this.orbitCenter.x + Math.cos(this.orbitAngle) * this.orbitRadius;
      const nz = this.orbitCenter.z + Math.sin(this.orbitAngle) * this.orbitRadius;
      const ny = this.orbitCenter.y + Math.sin(this.orbitAngle * 2) * 3;
      const dx = nx - this.pos.x;
      const dz = nz - this.pos.z;
      this.pos.set(nx, ny, nz);
      this.group.position.copy(this.pos);
      this.group.rotation.y = Math.atan2(-dx, -dz);
      this.props.forEach((p, i) => (p.rotation.y = this.spin * (i % 2 ? 1 : -1)));
    } else {
      const to = this.targetPos.clone().sub(this.pos);
      const dist = to.length();
      if (dist < 18) {
        this.reachedTarget = true;
        return;
      }
      to.divideScalar(dist);
      this.pos.addScaledVector(to, this.speed * dt);
      this.group.position.copy(this.pos);
      this.group.rotation.y = Math.atan2(-to.x, -to.z);
      this.props.forEach((p) => (p.rotation.z = this.spin));
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.group.visible = false;
  }
}
