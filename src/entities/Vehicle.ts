import * as THREE from 'three';
import {
  computeDirectDamage,
  computeSplashDamage,
  type DamageResult,
  type HitZoneDef,
  type VehicleState,
} from '../combat/damage';
import type { WarheadSpec } from '../combat/warheads';
import { VEHICLE_DEFS, type VehicleBehavior, type VehicleDef, type VehicleKind } from './VehicleDefs';

const _local = new THREE.Vector3();
const _world = new THREE.Vector3();
const _invQ = new THREE.Quaternion();

function box(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function cyl(
  rt: number,
  rb: number,
  h: number,
  seg: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  rx = 0,
  rz = 0,
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, 0, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export class Vehicle {
  readonly id: number;
  readonly def: VehicleDef;
  readonly group = new THREE.Group();

  hp: number;
  state: VehicleState = 'intact';
  behavior: VehicleBehavior;
  /** Kierunek jazdy po drodze (+1 = wschód, -1 = zachód). */
  roadDir = 1;
  /** Czy cel uciekł poza strefę misji. */
  escaped = false;
  /** Czy to cel kluczowy misji. */
  objective = true;
  smokeTimer = 0;
  /** Czas do wtórnej eksplozji (sekundy), > 0 gdy uzbrojona. */
  secondaryTimer = 0;
  /** Cooldown ostrzału z KM. */
  fireCooldown = 1.5;
  /** Aktualna prędkość jazdy (do płynnego przyspieszania/hamowania). */
  curSpeed = 0;
  /** Faza zygzaka przy ucieczce. */
  private fleePhase = Math.random() * 6.28;
  private dish: THREE.Object3D | null = null;

  private paintMats: THREE.MeshStandardMaterial[] = [];
  private originalColors: number[] = [];
  private thermal = false;

  private static armorTex: THREE.Texture | null = null;

  private static getArmorTex(): THREE.Texture {
    if (Vehicle.armorTex) return Vehicle.armorTex;
    const size = 128;
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#dcdcdc';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 1800; i++) {
      const v = 185 + Math.floor(Math.random() * 65);
      ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
      ctx.fillRect(Math.random() * size, Math.random() * size, 3, 3);
    }
    // Delikatne plamy kamuflażu
    ctx.fillStyle = 'rgba(130,135,120,0.22)';
    for (let i = 0; i < 12; i++) {
      ctx.beginPath();
      ctx.arc(Math.random() * size, Math.random() * size, 12 + Math.random() * 18, 0, Math.PI * 2);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    Vehicle.armorTex = tex;
    return tex;
  }

  constructor(
    id: number,
    kind: VehicleKind,
    x: number,
    y: number,
    z: number,
    yaw: number,
    behavior: VehicleBehavior = 'static',
    roadDir = 1,
    objective = true,
  ) {
    this.id = id;
    this.def = VEHICLE_DEFS[kind];
    this.hp = this.def.maxHp;
    this.behavior = behavior;
    this.roadDir = roadDir;
    this.objective = objective;

    this.group.position.set(x, y, z);
    this.group.rotation.y = yaw;

    this.buildModel(kind);
  }

  private mat(color: number, metalness = 0.2, roughness = 0.74, camo = false): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({
      color,
      metalness,
      roughness,
      map: camo ? Vehicle.getArmorTex() : null,
    });
    this.paintMats.push(m);
    this.originalColors.push(color);
    return m;
  }

  private buildModel(kind: VehicleKind): void {
    const g = this.group;
    const rubber = this.mat(0x1b1c1e, 0.1, 0.9);
    const rim = this.mat(0x70757a, 0.75, 0.35);
    const darkMetal = this.mat(0x2e3230, 0.55, 0.45);
    const glass = this.mat(0x284052, 0.88, 0.12);
    const headLight = this.mat(0xfff4c4, 0.15, 0.2);
    const tailLight = this.mat(0xc9261e, 0.2, 0.3);

    if (kind === 'moto') {
      const frame = this.mat(0x4c5838);
      const seat = this.mat(0x282420);
      // 2 koła
      g.add(cyl(0.36, 0.36, 0.16, 12, rubber, 0, 0.36, -0.78, 0, Math.PI / 2));
      g.add(cyl(0.36, 0.36, 0.16, 12, rubber, 0, 0.36, 0.78, 0, Math.PI / 2));
      // rama, bak, siedzenie
      g.add(box(0.28, 0.42, 1.2, frame, 0, 0.65, 0));
      g.add(box(0.34, 0.22, 0.5, frame, 0, 0.92, -0.25));
      g.add(box(0.3, 0.14, 0.65, seat, 0, 0.9, 0.3));
      // kierownica + widelec
      g.add(box(0.78, 0.06, 0.06, darkMetal, 0, 1.15, -0.58));
      g.add(box(0.12, 0.65, 0.12, darkMetal, 0, 0.8, -0.68));
      return;
    }

    if (kind === 'car') {
      const body = this.mat(0x5b6446);
      const bed = this.mat(0x3a402e);
      // podwozie + nadwozie
      g.add(box(1.88, 0.62, 4.4, body, 0, 0.68, 0));
      // kabina
      g.add(box(1.74, 0.68, 1.65, body, 0, 1.32, -0.35));
      g.add(box(1.66, 0.5, 1.7, glass, 0, 1.34, -0.35));
      // paka z tyłu
      g.add(box(1.7, 0.35, 1.75, bed, 0, 1.05, 1.25));
      // 4 koła z felgami + światła
      for (const sx of [-0.94, 0.94]) {
        for (const sz of [-1.35, 1.35]) {
          g.add(cyl(0.38, 0.38, 0.28, 12, rubber, sx, 0.38, sz, 0, Math.PI / 2));
          g.add(cyl(0.2, 0.2, 0.3, 8, rim, sx, 0.38, sz, 0, Math.PI / 2));
        }
      }
      g.add(box(0.28, 0.16, 0.08, headLight, -0.68, 0.78, -2.21));
      g.add(box(0.28, 0.16, 0.08, headLight, 0.68, 0.78, -2.21));
      g.add(box(0.24, 0.16, 0.08, tailLight, -0.74, 0.78, 2.21));
      g.add(box(0.24, 0.16, 0.08, tailLight, 0.74, 0.78, 2.21));
      return;
    }

    if (kind === 'truck') {
      const olive = this.mat(0x4b5636);
      const canvas = this.mat(0x6b6f4e);
      const chassis = this.mat(0x2a2d28);
      // rama
      g.add(box(2.1, 0.4, 7.2, chassis, 0, 0.72, 0));
      // maska + kabina
      g.add(box(2.05, 0.95, 1.55, olive, 0, 1.32, -2.85));
      g.add(box(2.3, 1.55, 1.6, olive, 0, 1.72, -1.6));
      g.add(box(2.16, 0.58, 1.66, glass, 0, 1.98, -1.62));
      // skrzynia ładunkowa z plandeką
      g.add(box(2.45, 0.75, 4.4, olive, 0, 1.3, 1.35));
      g.add(box(2.38, 1.35, 4.25, canvas, 0, 2.32, 1.35));
      // 6 kół z felgami + światła
      for (const sx of [-1.18, 1.18]) {
        for (const sz of [-2.55, 0.75, 2.2]) {
          g.add(cyl(0.55, 0.55, 0.38, 12, rubber, sx, 0.55, sz, 0, Math.PI / 2));
          g.add(cyl(0.28, 0.28, 0.4, 8, rim, sx, 0.55, sz, 0, Math.PI / 2));
        }
      }
      g.add(box(0.3, 0.2, 0.08, headLight, -0.82, 1.05, -3.64));
      g.add(box(0.3, 0.2, 0.08, headLight, 0.82, 1.05, -3.64));
      return;
    }

    if (kind === 'ifv') {
      const armor = this.mat(0x4f5a3c);
      const dark = this.mat(0x363d2b);
      // kadłub
      g.add(box(2.9, 1.05, 6.4, armor, 0, 1.02, 0));
      // ścięty przód
      const nose = box(2.86, 0.75, 1.4, armor, 0, 0.95, -3.1);
      nose.rotation.x = 0.38;
      g.add(nose);
      // gąsienice / fartuchy
      g.add(box(0.55, 0.72, 6.2, rubber, -1.35, 0.44, 0));
      g.add(box(0.55, 0.72, 6.2, rubber, 1.35, 0.44, 0));
      // wieża + działko
      g.add(cyl(0.95, 1.15, 0.65, 8, armor, 0, 1.85, -0.3));
      g.add(cyl(0.06, 0.08, 2.8, 8, darkMetal, 0, 1.92, -2.0, Math.PI / 2, 0));
      // kratka silnika z tyłu
      g.add(box(1.9, 0.12, 1.2, dark, 0, 1.56, 2.15));
      return;
    }

    if (kind === 'jammer') {
      const olive = this.mat(0x4b5636);
      const shelter = this.mat(0x525d40);
      const dishMat = this.mat(0xb8bfb0);
      const chassis = this.mat(0x262924);
      // podwozie + koła
      g.add(box(2.2, 0.4, 6.8, chassis, 0, 0.72, 0));
      for (const sx of [-1.18, 1.18]) {
        for (const sz of [-2.4, 0.7, 2.15]) {
          g.add(cyl(0.54, 0.54, 0.36, 12, rubber, sx, 0.54, sz, 0, Math.PI / 2));
        }
      }
      // kabina
      g.add(box(2.2, 1.45, 1.6, olive, 0, 1.65, -2.25));
      g.add(box(2.05, 0.52, 1.66, glass, 0, 1.9, -2.28));
      // kontener WRE
      g.add(box(2.45, 1.85, 4.1, shelter, 0, 1.85, 0.85));
      // maszt + obracana antena WRE
      g.add(cyl(0.12, 0.16, 2.2, 8, darkMetal, 0, 3.6, 0.5));
      const dishGroup = new THREE.Group();
      dishGroup.position.set(0, 4.75, 0.5);
      dishGroup.add(box(1.9, 0.9, 0.14, dishMat, 0, 0, 0));
      dishGroup.add(box(0.18, 0.18, 0.7, darkMetal, 0, 0, -0.35));
      g.add(dishGroup);
      this.dish = dishGroup;
      return;
    }

    // tank
    const armor = this.mat(0x475236, 0.32, 0.62, true);
    const era = this.mat(0x3a432d, 0.28, 0.68, false);
    const engineGrille = this.mat(0x262922, 0.4, 0.75);
    const cageMat = this.mat(0x3c3c3c, 0.5, 0.55);
    // kadłub
    g.add(box(3.2, 0.95, 6.8, armor, 0, 0.95, 0));
    // kostki pancerza reaktywnego ERA z przodu i na bokach
    for (let i = -3; i <= 3; i++) {
      g.add(box(0.36, 0.26, 0.16, era, i * 0.42, 1.05, -3.44));
    }
    for (let i = -3; i <= 2; i++) {
      g.add(box(0.14, 0.28, 0.55, era, -1.94, 0.86, i * 0.78));
      g.add(box(0.14, 0.28, 0.55, era, 1.94, 0.86, i * 0.78));
    }
    // reflektory z przodu
    g.add(box(0.24, 0.18, 0.12, headLight, -1.2, 1.25, -3.42));
    g.add(box(0.24, 0.18, 0.12, headLight, 1.2, 1.25, -3.42));
    // gąsienice i fartuchy boczne
    g.add(box(0.68, 0.82, 6.7, rubber, -1.52, 0.45, 0));
    g.add(box(0.68, 0.82, 6.7, rubber, 1.52, 0.45, 0));
    g.add(box(0.14, 0.55, 6.4, armor, -1.86, 0.72, 0));
    g.add(box(0.14, 0.55, 6.4, armor, 1.86, 0.72, 0));
    // kratka silnika z tyłu (wyraźny słaby punkt)
    g.add(box(2.1, 0.12, 1.65, engineGrille, 0, 1.46, 2.2));
    // zewnętrzne beczki paliwa z tyłu
    g.add(cyl(0.26, 0.26, 0.85, 8, armor, -0.65, 1.15, 3.55, 0, Math.PI / 2));
    g.add(cyl(0.26, 0.26, 0.85, 8, armor, 0.65, 1.15, 3.55, 0, Math.PI / 2));
    // wieża + właz + kostki ERA na wieży
    g.add(cyl(1.22, 1.45, 0.75, 8, armor, 0, 1.8, -0.25));
    g.add(cyl(0.36, 0.36, 0.14, 8, engineGrille, 0.45, 2.2, 0.1));
    // armata + przedmuchiwacz + hamulec wylotowy
    g.add(cyl(0.1, 0.13, 5.2, 8, darkMetal, 0, 1.85, -3.55, Math.PI / 2, 0));
    g.add(cyl(0.16, 0.16, 0.7, 8, darkMetal, 0, 1.85, -3.6, Math.PI / 2, 0));
    g.add(box(0.26, 0.24, 0.36, darkMetal, 0, 1.85, -6.15));
    // klatka przeciwdronowa nad wieżą (4 słupki + kratownica)
    const cageY = 3.05;
    for (const sx of [-1.25, 1.25]) {
      for (const sz of [-1.5, 1.0]) {
        g.add(box(0.07, 1.15, 0.07, cageMat, sx, 2.48, sz));
      }
    }
    // rama górna klatki + poprzeczki
    g.add(box(2.6, 0.07, 0.07, cageMat, 0, cageY, -1.5));
    g.add(box(2.6, 0.07, 0.07, cageMat, 0, cageY, 1.0));
    g.add(box(0.07, 0.07, 2.6, cageMat, -1.25, cageY, -0.25));
    g.add(box(0.07, 0.07, 2.6, cageMat, 1.25, cageY, -0.25));
    for (let i = -1; i <= 1; i++) {
      g.add(box(2.55, 0.05, 0.05, cageMat, 0, cageY, -0.25 + i * 0.65));
      g.add(box(0.05, 0.05, 2.55, cageMat, i * 0.65, cageY, -0.25));
    }
  }

  getWorldCenter(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.group.position.x, this.group.position.y + this.def.centerY, this.group.position.z);
  }

  getSmokeWorldPos(out: THREE.Vector3): THREE.Vector3 {
    const [sx, sy, sz] = this.def.smokeOffset;
    out.set(sx, sy, sz).applyQuaternion(this.group.quaternion).add(this.group.position);
    return out;
  }

  /**
   * Sprawdza trafienie punktu drona `p` o promieniu `r` w strefy pojazdu.
   * Zwraca trafioną strefę lub null.
   */
  testHit(p: THREE.Vector3, r: number): HitZoneDef | null {
    // szybki broadphase
    const cx = this.group.position.x;
    const cy = this.group.position.y + this.def.centerY;
    const cz = this.group.position.z;
    const dx = p.x - cx;
    const dy = p.y - cy;
    const dz = p.z - cz;
    const br = this.def.boundRadius + r;
    if (dx * dx + dy * dy + dz * dz > br * br) return null;

    _invQ.copy(this.group.quaternion).invert();
    _local.copy(p).sub(this.group.position).applyQuaternion(_invQ);

    let bestZone: HitZoneDef | null = null;
    let bestDistSq = Infinity;

    for (const z of this.def.zones) {
      const qx = Math.max(z.cx - z.hx, Math.min(z.cx + z.hx, _local.x));
      const qy = Math.max(z.cy - z.hy, Math.min(z.cy + z.hy, _local.y));
      const qz = Math.max(z.cz - z.hz, Math.min(z.cz + z.hz, _local.z));
      const ex = _local.x - qx;
      const ey = _local.y - qy;
      const ez = _local.z - qz;
      const d2 = ex * ex + ey * ey + ez * ez;
      if (d2 <= r * r && d2 < bestDistSq) {
        bestDistSq = d2;
        bestZone = z;
      }
    }
    return bestZone;
  }

  applyDirectHit(warhead: WarheadSpec, zone: HitZoneDef): DamageResult {
    const res = computeDirectDamage(warhead, zone, this.hp, this.def.maxHp);
    this.hp = res.hpAfter;
    this.state = res.nextState;
    if (res.secondaryExplosion) {
      this.secondaryTimer = 0.75;
    }
    this.updateVisualState();
    return res;
  }

  applySplash(warhead: WarheadSpec, blastPos: THREE.Vector3): DamageResult | null {
    if (this.state === 'destroyed') return null;
    const dist = this.getWorldCenter(_world).distanceTo(blastPos);
    const res = computeSplashDamage(warhead, dist, this.def.armored, this.hp, this.def.maxHp);
    if (!res) return null;
    this.hp = res.hpAfter;
    this.state = res.nextState;
    this.updateVisualState();
    return res;
  }

  updateVisual(dt: number): void {
    if (this.dish && this.state !== 'destroyed') {
      this.dish.rotation.y += dt * (this.state === 'intact' ? 1.8 : 0.6);
    }
  }

  getSpeedFactor(): number {
    if (this.state === 'destroyed' || this.state === 'immobilized') return 0;
    if (this.state === 'damaged') return 0.5;
    return 1.0;
  }

  stepFleePhase(dt: number): number {
    this.fleePhase += dt * 2.2;
    return Math.sin(this.fleePhase);
  }

  setThermal(on: boolean): void {
    this.thermal = on;
    this.updateVisualState();
  }

  private updateVisualState(): void {
    const factor =
      this.state === 'destroyed'
        ? 0.22
        : this.state === 'immobilized'
          ? 0.55
          : this.state === 'damaged'
            ? 0.78
            : 1.0;
    for (let i = 0; i < this.paintMats.length; i++) {
      const m = this.paintMats[i];
      m.color.setHex(this.originalColors[i]).multiplyScalar(factor);
      if (this.thermal) {
        m.emissive.setHex(0xffffff);
        m.emissiveIntensity = this.state === 'destroyed' ? 2.0 : 1.7;
        if (m.fog) {
          m.fog = false;
          m.needsUpdate = true;
        }
      } else {
        m.emissive.setHex(0x000000);
        m.emissiveIntensity = 0;
        if (!m.fog) {
          m.fog = true;
          m.needsUpdate = true;
        }
      }
    }
  }
}
