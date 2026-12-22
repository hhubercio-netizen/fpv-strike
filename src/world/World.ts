import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fbm, hash2, mulberry32, smoothstep } from './noise';
import { Colliders, boxCollider } from './Colliders';
import type { CollisionHit, Environment } from '../drone/Drone';

export const WORLD_SIZE = 2048;
export const HALF = WORLD_SIZE / 2;
const SEG = 512;
const CELL = WORLD_SIZE / SEG;
const FX = 170; // szerokość pola
const FZ = 120; // długość pola

export function roadZ(x: number): number {
  return -150 + 40 * Math.sin(x / 210) + 15 * Math.sin(x / 77 + 1.3);
}
export function roadX(z: number): number {
  return 250 + 30 * Math.sin(z / 170 + 0.5);
}

const FIELD_COLORS = [0x5d7f3b, 0xb9a65c, 0x7b6147, 0x7f9b4b, 0x9c915f, 0x6a8a3f, 0xa38a55];
const GRASS = 0x6f8f44;
const DIRT = 0x7a6a52;
const WALLS = [0xe8e2d0, 0xd9cfb2, 0xbfc8cc, 0xe0d6a8, 0xc9b79c, 0xa7b8a0];
const ROOFS = [0x8b3a2b, 0x5a4a42, 0x6b7378, 0x3f5a3f, 0x9a5b3a];

interface Tree {
  x: number;
  z: number;
  y: number;
  h: number;
  r: number;
  color: THREE.Color;
}

const _c = new THREE.Color();

export class World implements Environment {
  readonly group = new THREE.Group();
  readonly heights = new Float32Array((SEG + 1) * (SEG + 1));
  readonly colliders = new Colliders(16);
  readonly village = new THREE.Vector2();
  readonly home = new THREE.Vector3(-150, 0, 150);
  homeYaw = 0;
  /** Pozycja anteny naziemnej (do liczenia sygnału). */
  readonly antenna = new THREE.Vector3();

  constructor() {
    const vz = roadZ(250);
    this.village.set(roadX(vz), vz);

    for (let j = 0; j <= SEG; j++) {
      for (let i = 0; i <= SEG; i++) {
        this.heights[j * (SEG + 1) + i] = this.rawHeight(-HALF + i * CELL, -HALF + j * CELL);
      }
    }
    this.home.y = this.heightAt(this.home.x, this.home.z);
    this.homeYaw = Math.atan2(-(this.village.x - this.home.x), -(this.village.y - this.home.z));
    this.antenna.set(this.home.x - 3, this.home.y + 3, this.home.z + 2);

    this.buildTerrain();
    this.buildRoads();
    this.buildBuildings();
    this.buildTrees();
    this.buildPoles();
    this.buildHome();
  }

  // ------------------------------------------------------------------ teren

  distToRoad(x: number, z: number): number {
    return Math.min(Math.abs(z - roadZ(x)), Math.abs(x - roadX(z)));
  }

  private rawHeight(x: number, z: number): number {
    const large = (fbm(x / 700 + 3.1, z / 700 - 1.7, 2) - 0.5) * 70;
    let detail = (fbm(x / 160 + 11, z / 160 + 5, 3) - 0.5) * 14 + (fbm(x / 45, z / 45, 2) - 0.5) * 2.5;
    detail *= smoothstep(5, 28, this.distToRoad(x, z));
    detail *= 0.25 + 0.75 * smoothstep(150, 420, Math.hypot(x - this.village.x, z - this.village.y));
    detail *= 0.3 + 0.7 * smoothstep(8, 40, Math.hypot(x - this.home.x, z - this.home.z));
    return large + detail;
  }

  heightAt(x: number, z: number): number {
    const fx = (x + HALF) / CELL;
    const fz = (z + HALF) / CELL;
    const i = Math.max(0, Math.min(SEG - 1, Math.floor(fx)));
    const j = Math.max(0, Math.min(SEG - 1, Math.floor(fz)));
    const u = Math.max(0, Math.min(1, fx - i));
    const v = Math.max(0, Math.min(1, fz - j));
    const H = this.heights;
    const row = SEG + 1;
    const a = H[j * row + i];
    const b = H[j * row + i + 1];
    const c = H[(j + 1) * row + i];
    const d = H[(j + 1) * row + i + 1];
    if (u + v <= 1) return a + (b - a) * u + (c - a) * v;
    return d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }

  normalAt(x: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    const e = 1;
    return out
      .set(this.heightAt(x - e, z) - this.heightAt(x + e, z), 2 * e, this.heightAt(x, z - e) - this.heightAt(x, z + e))
      .normalize();
  }

  collide(p: THREE.Vector3, r: number, out: CollisionHit): boolean {
    return this.colliders.query(p, r, out);
  }

  /** Siła sygnału wideo 0..1 (odległość + zasłonięcie terenem). */
  signal(target: THREE.Vector3): number {
    const a = this.antenna;
    const d = a.distanceTo(target);
    let blocked = 0;
    const N = 20;
    for (let k = 1; k < N; k++) {
      const t = k / N;
      const x = a.x + (target.x - a.x) * t;
      const y = a.y + (target.y - a.y) * t;
      const z = a.z + (target.z - a.z) * t;
      if (this.heightAt(x, z) > y) blocked++;
    }
    const range = 1600;
    const dist = Math.max(0, 1 - Math.pow(d / range, 2));
    return Math.max(0, dist * (1 - Math.min(0.9, blocked * 0.12)));
  }

  private colorAt(x: number, z: number, out: THREE.Color): THREE.Color {
    const cx = Math.floor(x / FX);
    const cz = Math.floor(z / FZ);
    out.setHex(FIELD_COLORS[Math.floor(hash2(cx, cz) * FIELD_COLORS.length)]);
    const mx = ((x % FX) + FX) % FX;
    const mz = ((z % FZ) + FZ) % FZ;
    const edge = Math.min(mx, FX - mx, mz, FZ - mz);
    if (edge < 5) out.setHex(GRASS);
    const dv = Math.hypot(x - this.village.x, z - this.village.y);
    if (dv < 340) out.lerp(_c.setHex(GRASS), smoothstep(340, 300, dv));
    const rd = this.distToRoad(x, z);
    if (rd < 9) out.lerp(_c.setHex(DIRT), smoothstep(9, 5, rd));
    const n = 0.82 + 0.36 * fbm(x / 22, z / 22, 2);
    return out.multiplyScalar(n);
  }

  private detailTexture(): THREE.Texture {
    const size = 256;
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const ctx = cv.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    const rnd = mulberry32(7);
    for (let i = 0; i < size * size; i++) {
      const x = i % size;
      const y = Math.floor(i / size);
      const v = 200 + rnd() * 40 + (fbm(x / 16, y / 16, 2) - 0.5) * 30;
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = Math.max(0, Math.min(255, v));
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }

  private buildTerrain(): void {
    const row = SEG + 1;
    const pos = new Float32Array(row * row * 3);
    const col = new Float32Array(row * row * 3);
    const uv = new Float32Array(row * row * 2);
    for (let j = 0; j <= SEG; j++) {
      for (let i = 0; i <= SEG; i++) {
        const k = j * row + i;
        const x = -HALF + i * CELL;
        const z = -HALF + j * CELL;
        pos[k * 3] = x;
        pos[k * 3 + 1] = this.heights[k];
        pos[k * 3 + 2] = z;
        this.colorAt(x, z, _c);
        col[k * 3] = _c.r;
        col[k * 3 + 1] = _c.g;
        col[k * 3 + 2] = _c.b;
        uv[k * 2] = x / 6;
        uv[k * 2 + 1] = z / 6;
      }
    }
    const idx = new Uint32Array(SEG * SEG * 6);
    let p = 0;
    for (let j = 0; j < SEG; j++) {
      for (let i = 0; i < SEG; i++) {
        const a = j * row + i;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        idx[p++] = a;
        idx[p++] = c;
        idx[p++] = b;
        idx[p++] = b;
        idx[p++] = c;
        idx[p++] = d;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, map: this.detailTexture() });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  // ------------------------------------------------------------------ drogi

  private ribbon(points: THREE.Vector2[], width: number, color: number): void {
    const pos: number[] = [];
    const idx: number[] = [];
    const t = new THREE.Vector2();
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      t.copy(points[Math.min(points.length - 1, i + 1)]).sub(points[Math.max(0, i - 1)]).normalize();
      const nx = -t.y;
      const nz = t.x;
      for (const s of [-0.5, 0, 0.5]) {
        const x = p.x + nx * width * s;
        const z = p.y + nz * width * s;
        pos.push(x, this.heightAt(x, z) + 0.08, z);
      }
      if (i > 0) {
        const b = (i - 1) * 3;
        const c = i * 3;
        for (let k = 0; k < 2; k++) {
          idx.push(b + k, b + k + 1, c + k, b + k + 1, c + k + 1, c + k);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    // ustal orientację normali w górę
    const n = geo.getAttribute('normal');
    if (n.count > 0 && n.getY(0) < 0) {
      for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
      geo.setIndex(idx);
      geo.computeVertexNormals();
    }
    const mat = new THREE.MeshLambertMaterial({
      color,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  private buildRoads(): void {
    const main: THREE.Vector2[] = [];
    for (let x = -HALF; x <= HALF; x += 4) main.push(new THREE.Vector2(x, roadZ(x)));
    this.ribbon(main, 7, 0x3b3b3d);
    const cross: THREE.Vector2[] = [];
    for (let z = -HALF; z <= HALF; z += 4) cross.push(new THREE.Vector2(roadX(z), z));
    this.ribbon(cross, 6, 0x8a7d6a);
    const track: THREE.Vector2[] = [];
    const endZ = roadZ(this.home.x);
    for (let z = this.home.z + 6; z >= endZ; z -= 4) track.push(new THREE.Vector2(this.home.x + 4, z));
    this.ribbon(track, 3.5, 0x6d5a45);
  }

  // ------------------------------------------------------------------ budynki

  private colorize(geo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.deleteAttribute('uv');
    _c.setHex(hex);
    const n = g.getAttribute('position').count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      arr[i * 3] = _c.r;
      arr[i * 3 + 1] = _c.g;
      arr[i * 3 + 2] = _c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return g;
  }

  private addBuilding(
    parts: THREE.BufferGeometry[],
    x: number,
    z: number,
    rot: number,
    w: number,
    d: number,
    h: number,
    roofH: number,
    wall: number,
    roof: number,
  ): void {
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    let gy = Infinity;
    for (const [lx, lz] of [
      [-w / 2, -d / 2],
      [w / 2, -d / 2],
      [-w / 2, d / 2],
      [w / 2, d / 2],
    ]) {
      gy = Math.min(gy, this.heightAt(x + lx * c + lz * s, z - lx * s + lz * c));
    }
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, gy, z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot),
      new THREE.Vector3(1, 1, 1),
    );
    const walls = new THREE.BoxGeometry(w, h + 1, d).translate(0, (h + 1) / 2 - 1, 0);
    parts.push(this.colorize(walls, wall).applyMatrix4(m));
    if (roofH > 0) {
      const r = new THREE.ConeGeometry(1, 1, 4, 1)
        .rotateY(Math.PI / 4)
        .scale((w / 2 + 0.4) / Math.SQRT1_2, roofH, (d / 2 + 0.4) / Math.SQRT1_2)
        .translate(0, h + roofH / 2, 0);
      parts.push(this.colorize(r, roof).applyMatrix4(m));
    }
    const top = h + roofH;
    this.colliders.add(boxCollider(x, gy + top / 2, z, w / 2, top / 2, d / 2, rot));
  }

  private buildBuildings(): void {
    const rnd = mulberry32(42);
    const parts: THREE.BufferGeometry[] = [];
    const V = this.village;
    const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];

    const house = (x: number, z: number, rot: number) => {
      const w = 7 + rnd() * 3;
      const d = 6 + rnd() * 2;
      const h = 2.8 + rnd() * 0.6;
      this.addBuilding(parts, x, z, rot, w, d, h, 2 + rnd() * 1.2, pick(WALLS), pick(ROOFS));
      if (rnd() < 0.5) {
        // szopa za domem
        const back = 9 + rnd() * 4;
        const bx = x + Math.sin(rot) * back * (rnd() < 0.5 ? 1 : -1);
        const bz = z + Math.cos(rot) * back;
        if (this.distToRoad(bx, bz) > 8) this.addBuilding(parts, bx, bz, rot, 4, 3.5, 2.3, 0.8, 0x8a7560, 0x5a5a5a);
      }
    };

    for (let t = -300; t <= 300; t += 18 + rnd() * 6) {
      if (Math.abs(t) < 16) continue;
      // wzdłuż głównej drogi
      const x = V.x + t;
      const zr = roadZ(x);
      const a = Math.atan2(roadZ(x + 1) - roadZ(x - 1), 2);
      for (const side of [-1, 1]) {
        if (rnd() < 0.75) {
          const off = 14 + rnd() * 5;
          const hx = x - Math.sin(a) * off * side;
          const hz = zr + Math.cos(a) * off * side;
          if (this.distToRoad(hx, hz) > 9) house(hx, hz, -a);
        }
      }
      // wzdłuż drogi poprzecznej
      const z = V.y + t;
      const xr = roadX(z);
      const b = Math.atan2(1, (roadX(z + 1) - roadX(z - 1)) / 2);
      for (const side of [-1, 1]) {
        if (rnd() < 0.75) {
          const off = 14 + rnd() * 5;
          const hx = xr + Math.sin(b) * off * side;
          const hz = z + Math.cos(b) * off * side;
          if (this.distToRoad(hx, hz) > 9) house(hx, hz, -b);
        }
      }
    }

    // ferma: stodoły i silosy
    const fx = V.x + 190;
    const fz = V.y + 130;
    for (let k = 0; k < 3; k++) {
      this.addBuilding(parts, fx + k * 22, fz, Math.PI / 2, 42, 12, 6, 2.5, 0xb8b0a0, 0x6b7378);
    }
    for (let k = 0; k < 3; k++) {
      const sx = fx - 25;
      const sz = fz - 20 + k * 9;
      const gy = this.heightAt(sx, sz);
      const silo = new THREE.CylinderGeometry(3.2, 3.2, 16, 12).translate(sx, gy + 7.5, sz);
      parts.push(this.colorize(silo, 0xc9c9c4));
      const cap = new THREE.ConeGeometry(3.4, 2, 12).translate(sx, gy + 16.5, sz);
      parts.push(this.colorize(cap, 0x8d8d8d));
      this.colliders.add({ kind: 'cyl', x: sx, z: sz, r: 3.2, y0: gy - 1, y1: gy + 17.5 });
    }

    const geo = mergeGeometries(parts, false);
    if (!geo) return;
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  // ------------------------------------------------------------------ drzewa

  private buildTrees(): void {
    const rnd = mulberry32(1337);
    const trees: Tree[] = [];
    const V = this.village;
    const hit: CollisionHit = { normal: new THREE.Vector3(), depth: 0 };
    const tmp = new THREE.Vector3();

    const free = (x: number, z: number, roadClear = 9) =>
      Math.abs(x) < HALF - 8 &&
      Math.abs(z) < HALF - 8 &&
      this.distToRoad(x, z) > roadClear &&
      Math.hypot(x - this.home.x, z - this.home.z) > 10;

    const mk = (x: number, z: number, kind: 'windbreak' | 'forest' | 'garden') => {
      const y = this.heightAt(x, z);
      let h: number, r: number;
      if (kind === 'windbreak') {
        h = 9 + rnd() * 5;
        r = 1.6 + rnd() * 0.8;
      } else if (kind === 'forest') {
        h = 8 + rnd() * 6;
        r = 2 + rnd() * 1.2;
      } else {
        h = 5 + rnd() * 4;
        r = 2 + rnd() * 1.2;
      }
      const color = new THREE.Color().setHSL(0.22 + rnd() * 0.08, 0.45 + rnd() * 0.2, 0.22 + rnd() * 0.1);
      trees.push({ x, z, y, h, r, color });
    };

    // pasy wiatrochronne wzdłuż granic pól
    for (let k = Math.floor(-HALF / FX); k * FX < HALF; k++) {
      for (let m = Math.floor(-HALF / FZ); m * FZ < HALF; m++) {
        if (hash2(k * 7 + 1, m * 13 + 5) < 0.38) {
          for (let z = m * FZ; z < (m + 1) * FZ; z += 4.5 + rnd() * 2) {
            const x = k * FX + (rnd() - 0.5) * 2;
            if (free(x, z) && Math.hypot(x - V.x, z - V.y) > 330) mk(x, z, 'windbreak');
          }
        }
        if (hash2(k * 11 + 3, m * 5 + 9) < 0.3) {
          for (let x = k * FX; x < (k + 1) * FX; x += 4.5 + rnd() * 2) {
            const z = m * FZ + (rnd() - 0.5) * 2;
            if (free(x, z) && Math.hypot(x - V.x, z - V.y) > 330) mk(x, z, 'windbreak');
          }
        }
      }
    }

    // pas drzew osłaniający pozycję operatora
    for (let x = this.home.x - 90; x < this.home.x + 70; x += 4 + rnd() * 2) {
      const z = this.home.z + 12 + (rnd() - 0.5) * 3;
      if (free(x, z, 6)) mk(x, z, 'windbreak');
    }

    // lasy
    for (let f = 0; f < 7; f++) {
      const cx = (rnd() - 0.5) * (WORLD_SIZE - 300);
      const cz = (rnd() - 0.5) * (WORLD_SIZE - 300);
      const rad = 50 + rnd() * 70;
      if (Math.hypot(cx - V.x, cz - V.y) < rad + 340 || Math.hypot(cx - this.home.x, cz - this.home.z) < rad + 60) continue;
      const count = Math.floor((Math.PI * rad * rad) / 45);
      for (let i = 0; i < count; i++) {
        const ang = rnd() * Math.PI * 2;
        const rr = Math.sqrt(rnd()) * rad;
        const x = cx + Math.cos(ang) * rr;
        const z = cz + Math.sin(ang) * rr;
        if (free(x, z)) mk(x, z, 'forest');
      }
    }

    // drzewa w ogrodach wioski
    for (let i = 0; i < 260; i++) {
      const ang = rnd() * Math.PI * 2;
      const rr = Math.sqrt(rnd()) * 320;
      const x = V.x + Math.cos(ang) * rr;
      const z = V.y + Math.sin(ang) * rr;
      if (!free(x, z, 8)) continue;
      tmp.set(x, this.heightAt(x, z) + 1.5, z);
      if (this.colliders.query(tmp, 4, hit)) continue;
      mk(x, z, 'garden');
    }

    // instancje
    const trunkGeo = new THREE.CylinderGeometry(0.15, 0.25, 1, 5).translate(0, 0.5, 0);
    const crownGeo = new THREE.IcosahedronGeometry(1, 0);
    const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: 0x4a3a2a }), trees.length);
    const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshLambertMaterial({ flatShading: true }), trees.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    trees.forEach((t, i) => {
      m.compose(tmp.set(t.x, t.y - 0.3, t.z), q.identity(), new THREE.Vector3(1, t.h * 0.45, 1));
      trunks.setMatrixAt(i, m);
      q.setFromEuler(e.set(0, rnd() * 6.28, 0));
      m.compose(tmp.set(t.x, t.y + t.h * 0.62, t.z), q, new THREE.Vector3(t.r, t.h * 0.42, t.r));
      crowns.setMatrixAt(i, m);
      crowns.setColorAt(i, t.color);
      this.colliders.add({ kind: 'cyl', x: t.x, z: t.z, r: t.r * 0.75, y0: t.y - 1, y1: t.y + t.h });
    });
    trunks.castShadow = crowns.castShadow = true;
    crowns.receiveShadow = true;
    this.group.add(trunks, crowns);

    // krzaki (bez kolizji) - pomagają czuć prędkość przy niskim locie
    const bushCount = 7000;
    const bushes = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshLambertMaterial({ flatShading: true }),
      bushCount,
    );
    let n = 0;
    for (let i = 0; i < bushCount * 2 && n < bushCount; i++) {
      const x = (rnd() - 0.5) * (WORLD_SIZE - 20);
      const z = (rnd() - 0.5) * (WORLD_SIZE - 20);
      if (this.distToRoad(x, z) < 6) continue;
      const s = 0.4 + rnd() * 0.9;
      m.compose(tmp.set(x, this.heightAt(x, z) + s * 0.25, z), q.setFromEuler(e.set(0, rnd() * 6, 0)), new THREE.Vector3(s, s * 0.7, s));
      bushes.setMatrixAt(n, m);
      bushes.setColorAt(n, _c.setHSL(0.2 + rnd() * 0.1, 0.4, 0.2 + rnd() * 0.12));
      n++;
    }
    bushes.count = n;
    this.group.add(bushes);
  }

  // ------------------------------------------------------------------ słupy energetyczne

  private buildPoles(): void {
    const parts: THREE.BufferGeometry[] = [];
    const wire: number[] = [];
    let prev: THREE.Vector3 | null = null;
    for (let x = -HALF + 20; x < HALF - 20; x += 45) {
      const z = roadZ(x) + 10;
      const y = this.heightAt(x, z);
      parts.push(new THREE.CylinderGeometry(0.12, 0.16, 9, 6).translate(x, y + 4.5, z));
      parts.push(new THREE.BoxGeometry(0.12, 0.12, 2.4).translate(x, y + 8.5, z));
      this.colliders.add({ kind: 'cyl', x, z, r: 0.2, y0: y - 1, y1: y + 9 });
      const top = new THREE.Vector3(x, y + 8.6, z);
      if (prev) {
        for (const off of [-1.1, 0, 1.1]) {
          const S = 8;
          for (let s = 0; s < S; s++) {
            for (const t of [s / S, (s + 1) / S]) {
              const sag = 4 * t * (1 - t) * 0.9;
              wire.push(prev.x + (top.x - prev.x) * t, prev.y + (top.y - prev.y) * t - sag, prev.z + (top.z - prev.z) * t + off);
            }
          }
        }
      }
      prev = top;
    }
    const geo = mergeGeometries(parts, false);
    if (geo) {
      const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0x6a5e50 }));
      mesh.castShadow = true;
      this.group.add(mesh);
    }
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
    this.group.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x202020 })));
  }

  // ------------------------------------------------------------------ pozycja operatora

  private buildHome(): void {
    const a = this.antenna;
    const gy = this.heightAt(a.x, a.z);
    const olive = new THREE.MeshLambertMaterial({ color: 0x4b5320 });
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, a.y - gy, 6), olive);
    mast.position.set(a.x, (a.y + gy) / 2, a.z);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.4, 0.06), olive);
    panel.position.copy(a);
    panel.rotation.y = this.homeYaw;
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.5, 0.5), olive);
    const by = this.heightAt(a.x + 1, a.z);
    box.position.set(a.x + 1, by + 0.25, a.z);
    for (const o of [mast, panel, box]) {
      o.castShadow = true;
      this.group.add(o);
    }
    this.colliders.add(boxCollider(a.x + 1, by + 0.25, a.z, 0.4, 0.25, 0.25, 0));
    this.colliders.add({ kind: 'cyl', x: a.x, z: a.z, r: 0.06, y0: gy - 1, y1: a.y + 0.2 });
  }
}
