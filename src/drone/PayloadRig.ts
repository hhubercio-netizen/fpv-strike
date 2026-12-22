import * as THREE from 'three';
import type { WarheadId } from '../core/settings';

/**
 * Realistyczny widok z kamery FPV:
 * - delikatnie wystający nos ładunku u samej dolnej krawędzi kadru,
 * - dwa proste, lekko zbieżne metalowe druty zapalnika kontaktowego ("wąsy").
 */
export class PayloadRig {
  readonly group = new THREE.Group();
  private warheadGroup = new THREE.Group();
  private currentId: WarheadId | null = null;

  private steelWireMat = new THREE.MeshStandardMaterial({
    color: 0x868e96,
    metalness: 0.85,
    roughness: 0.32,
  });
  private darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x262a2d,
    metalness: 0.65,
    roughness: 0.45,
  });
  private oliveMat = new THREE.MeshStandardMaterial({
    color: 0x38422b,
    metalness: 0.22,
    roughness: 0.72,
  });
  private tapeMat = new THREE.MeshStandardMaterial({
    color: 0x131416,
    metalness: 0.08,
    roughness: 0.88,
  });

  constructor() {
    // Dwa normalne, cienkie sztywne druty stalowe wystające do przodu z lewej i prawej (delikatnie zbieżne)
    for (const sx of [-1, 1]) {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx * 0.044, -0.185, -0.16),
        new THREE.Vector3(sx * 0.036, -0.155, -0.23),
        new THREE.Vector3(sx * 0.024, -0.128, -0.31),
        new THREE.Vector3(sx * 0.017, -0.122, -0.335),
      ]);
      const wireGeo = new THREE.TubeGeometry(curve, 12, 0.0014, 6, false);
      const wire = new THREE.Mesh(wireGeo, this.steelWireMat);
      this.group.add(wire);
    }

    this.group.add(this.warheadGroup);
    this.setWarhead('heat');
  }

  setWarhead(id: WarheadId): void {
    if (this.currentId === id) return;
    this.currentId = id;
    while (this.warheadGroup.children.length > 0) {
      const ch = this.warheadGroup.children[0];
      this.warheadGroup.remove(ch);
      if (ch instanceof THREE.Mesh) ch.geometry.dispose();
    }

    const g = this.warheadGroup;

    if (id === 'heat' || id === 'tandem') {
      // Delikatnie wystający czubek głowicy kumulacyjnej przy samej dolnej krawędzi
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.11, 16), this.oliveMat);
      cone.rotation.x = -Math.PI / 2;
      cone.position.set(0, -0.178, -0.23);
      g.add(cone);

      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.033, 0.022, 16), this.tapeMat);
      collar.rotation.x = Math.PI / 2;
      collar.position.set(0, -0.178, -0.18);
      g.add(collar);

      const tip = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0045, 0.008, id === 'tandem' ? 0.036 : 0.018, 10),
        this.darkMetalMat,
      );
      tip.rotation.x = Math.PI / 2;
      tip.position.set(0, -0.178, id === 'tandem' ? -0.295 : -0.286);
      g.add(tip);
      return;
    }

    if (id === 'frag') {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.028, 0.1, 14), this.darkMetalMat);
      body.rotation.x = Math.PI / 2;
      body.position.set(0, -0.178, -0.21);
      g.add(body);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 8), this.darkMetalMat);
      cap.position.set(0, -0.178, -0.26);
      g.add(cap);
      return;
    }

    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.11, 16), this.oliveMat);
    body.rotation.x = Math.PI / 2;
    body.position.set(0, -0.182, -0.215);
    g.add(body);
    const front = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.034, 0.02, 16), this.darkMetalMat);
    front.rotation.x = Math.PI / 2;
    front.position.set(0, -0.182, -0.28);
    g.add(front);
  }
}
