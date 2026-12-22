import * as THREE from 'three';
import type { Drone } from './Drone';

/** Prosty model 5-calowego quada (prawdziwy rozmiar, metry). */
export class DroneModel {
  readonly group = new THREE.Group();
  private props: THREE.Mesh[] = [];
  private propMat: THREE.MeshBasicMaterial;
  private spin = 0;

  constructor() {
    const carbon = new THREE.MeshLambertMaterial({ color: 0x1d1d1f });
    const metal = new THREE.MeshLambertMaterial({ color: 0x8a8a8a });
    const accent = new THREE.MeshLambertMaterial({ color: 0xd9a400 });

    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      this.group.add(m);
      return m;
    };

    add(new THREE.BoxGeometry(0.05, 0.03, 0.14), carbon, 0, 0.012, 0);
    add(new THREE.BoxGeometry(0.036, 0.03, 0.08), accent, 0, 0.042, 0.01); // bateria
    add(new THREE.BoxGeometry(0.022, 0.022, 0.02), carbon, 0, 0.018, -0.075); // kamera
    add(new THREE.CylinderGeometry(0.003, 0.003, 0.07, 4), carbon, 0, 0.05, 0.07); // antena
    // Podwieszony ładunek pod ramą + 2 miedziane ząbki zapalnika (widoczne w kamerze zewnętrznej)
    const olive = new THREE.MeshLambertMaterial({ color: 0x455233 });
    const copper = new THREE.MeshLambertMaterial({ color: 0xd97a3a });
    const bomb = add(new THREE.CylinderGeometry(0.022, 0.026, 0.14, 8), olive, 0, -0.024, -0.02);
    bomb.rotation.x = Math.PI / 2;
    for (const sx of [-1, 1]) {
      const prong = add(new THREE.CylinderGeometry(0.002, 0.002, 0.07, 4), copper, sx * 0.02, -0.015, -0.1);
      prong.rotation.x = Math.PI / 2;
      prong.rotation.z = sx * 0.25;
    }

    const armGeo = new THREE.BoxGeometry(0.014, 0.006, 0.12);
    const motorGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.016, 10);
    const propGeo = new THREE.CircleGeometry(0.064, 20);
    propGeo.rotateX(-Math.PI / 2);
    this.propMat = new THREE.MeshBasicMaterial({
      color: 0xff6a00,
      transparent: true,
      opacity: 0.4,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    for (const [sx, sz] of [
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ]) {
      const arm = add(armGeo, carbon, sx * 0.042, 0.004, sz * 0.042);
      arm.rotation.y = Math.atan2(sx, sz);
      add(motorGeo, metal, sx * 0.08, 0.014, sz * 0.08);
      const prop = new THREE.Mesh(propGeo, this.propMat);
      prop.position.set(sx * 0.08, 0.026, sz * 0.08);
      this.group.add(prop);
      this.props.push(prop);
    }
  }

  update(d: Drone, dt: number): void {
    this.group.position.copy(d.pos);
    this.group.quaternion.copy(d.quat);
    const armed = d.state === 'armed';
    this.spin += dt * (armed ? 30 + d.motorOutput * 200 : 0);
    this.props.forEach((p, i) => (p.rotation.y = this.spin * (i % 2 ? 1 : -1)));
    this.propMat.opacity = armed ? 0.25 + d.motorOutput * 0.2 : 0.6;
  }
}
