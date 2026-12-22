import * as THREE from 'three';
import type { WarheadId } from '../core/settings';

/**
 * Widoczny w kamerze FPV ładunek wybuchowy oraz dwa miedziane druty zapalnika ("ząbki")
 * wystające z przodu drona w dolnej części kadru (jak w prawdziwych dronach FPV).
 */
export class PayloadRig {
  readonly group = new THREE.Group();
  private warheadGroup = new THREE.Group();
  private currentId: WarheadId | null = null;

  private copperMat = new THREE.MeshStandardMaterial({ color: 0xd97a3a, metalness: 0.85, roughness: 0.25 });
  private tapeMat = new THREE.MeshStandardMaterial({ color: 0x16171a, roughness: 0.85, metalness: 0.05 });
  private carbonMat = new THREE.MeshStandardMaterial({ color: 0x1e2022, roughness: 0.55, metalness: 0.35 });
  private oliveMat = new THREE.MeshStandardMaterial({ color: 0x455233, roughness: 0.65, metalness: 0.25 });
  private darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x383c3e, roughness: 0.5, metalness: 0.55 });
  private accentRedMat = new THREE.MeshStandardMaterial({ color: 0x9e3226, roughness: 0.6, metalness: 0.2 });

  constructor() {
    // Delikatne przednie końcówki ramy karbonowej po bokach u dołu kadru
    const armGeo = new THREE.BoxGeometry(0.022, 0.008, 0.16);
    for (const sx of [-1, 1]) {
      const arm = new THREE.Mesh(armGeo, this.carbonMat);
      arm.position.set(sx * 0.13, -0.095, -0.17);
      arm.rotation.y = sx * 0.55;
      this.group.add(arm);

      // Ząbki / wąsy zapalnika z drutu miedzianego wystające z przodu (charakterystyczne V u dołu ekranu)
      const prongBase = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0025, 0.13, 6), this.copperMat);
      prongBase.position.set(sx * 0.038, -0.068, -0.24);
      prongBase.rotation.x = Math.PI / 2 - 0.16;
      prongBase.rotation.z = sx * 0.22;
      this.group.add(prongBase);

      // Zakrzywiona końcówka "ząbka" skierowana lekko do środka
      const prongTip = new THREE.Mesh(new THREE.CylinderGeometry(0.0018, 0.0022, 0.048, 6), this.copperMat);
      prongTip.position.set(sx * 0.025, -0.056, -0.305);
      prongTip.rotation.x = Math.PI / 2 - 0.08;
      prongTip.rotation.z = -sx * 0.42;
      this.group.add(prongTip);

      // Opaska / czarna taśma izolacyjna trzymająca drut
      const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.018, 6), this.tapeMat);
      wrap.position.set(sx * 0.048, -0.078, -0.19);
      wrap.rotation.x = Math.PI / 2;
      this.group.add(wrap);
    }

    // Izolator między dwoma ząbkami
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.012, 0.022), this.tapeMat);
    bridge.position.set(0, -0.082, -0.195);
    this.group.add(bridge);

    this.group.add(this.warheadGroup);
    this.setWarhead('heat');
  }

  setWarhead(id: WarheadId): void {
    if (this.currentId === id) return;
    this.currentId = id;
    while (this.warheadGroup.children.length > 0) {
      this.warheadGroup.remove(this.warheadGroup.children[0]);
    }

    const g = this.warheadGroup;

    if (id === 'heat' || id === 'tandem') {
      // Głowica kumulacyjna w stylu PG-7V: stożkowy zielony nos + aluminiowy czubek zapalnika + czarna taśma
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.042, 0.12, 12), this.oliveMat);
      body.rotation.x = Math.PI / 2;
      body.position.set(0, -0.105, -0.18);
      g.add(body);

      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.085, 12), this.oliveMat);
      cone.rotation.x = -Math.PI / 2;
      cone.position.set(0, -0.105, -0.28);
      g.add(cone);

      const fuze = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.013, 0.036, 8), this.darkMetalMat);
      fuze.rotation.x = Math.PI / 2;
      fuze.position.set(0, -0.105, -0.33);
      g.add(fuze);

      // Taśma izolacyjna mocująca ładunek
      const strap = new THREE.Mesh(new THREE.CylinderGeometry(0.041, 0.041, 0.022, 12), this.tapeMat);
      strap.rotation.x = Math.PI / 2;
      strap.position.set(0, -0.105, -0.185);
      g.add(strap);

      if (id === 'tandem') {
        // Drugi mniejszy przedładunek z przodu + czerwony pasek ostrzegawczy
        const pre = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.024, 0.055, 10), this.oliveMat);
        pre.rotation.x = Math.PI / 2;
        pre.position.set(0, -0.105, -0.355);
        g.add(pre);
        const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.037, 0.037, 0.012, 12), this.accentRedMat);
        stripe.rotation.x = Math.PI / 2;
        stripe.position.set(0, -0.105, -0.225);
        g.add(stripe);
      }
      return;
    }

    if (id === 'frag') {
      // Głowica odłamkowa: karbowany metalowy cylinder z widocznymi pierścieniami odłamkowymi
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.14, 10), this.darkMetalMat);
      cyl.rotation.x = Math.PI / 2;
      cyl.position.set(0, -0.102, -0.21);
      g.add(cyl);
      for (let i = 0; i < 4; i++) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.033, 0.0035, 6, 12), this.oliveMat);
        ring.position.set(0, -0.102, -0.165 - i * 0.028);
        g.add(ring);
      }
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.031, 10, 8), this.darkMetalMat);
      cap.position.set(0, -0.102, -0.28);
      g.add(cap);
      return;
    }

    // Termobaryczna: masywna tępo zakończona głowica z czerwonym pasem
    const bulk = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.15, 12), this.oliveMat);
    bulk.rotation.x = Math.PI / 2;
    bulk.position.set(0, -0.108, -0.21);
    g.add(bulk);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.02, 12), this.accentRedMat);
    band.rotation.x = Math.PI / 2;
    band.position.set(0, -0.108, -0.255);
    g.add(band);
    const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.044, 0.035, 12), this.darkMetalMat);
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, -0.108, -0.3);
    g.add(nose);
  }
}
