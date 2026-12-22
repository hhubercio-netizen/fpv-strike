import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fbm, hash2, mulberry32, smoothstep } from './noise';
import { Colliders, boxCollider } from './Colliders';
import type { CollisionHit, Environment } from '../drone/Drone';
import { MAPS, type MapDef, type MapId } from '../maps/maps';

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
  readonly map: MapDef;
  readonly heights = new Float32Array((SEG + 1) * (SEG + 1));
  readonly colliders = new Colliders(16);
  readonly village = new THREE.Vector2();
  readonly home = new THREE.Vector3(-150, 0, 150);
  homeYaw = 0;
  /** Pozycja anteny naziemnej (do liczenia sygnału). */
  readonly antenna = new THREE.Vector3();

  constructor(mapId: MapId = 'steppe') {
    this.map = MAPS[mapId] ?? MAPS.steppe;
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
    if (this.map.frozenRiver) this.buildFrozenRiver();
    if (this.map.swampWater) this.buildSwampWater();
    if (this.map.waterLevel !== undefined) this.buildWaterPlane(this.map.waterLevel, this.map.waterColor ?? 0x1d5b7a);
    this.buildRoads();
    this.buildBuildings();
    this.buildCraters();
    this.buildProps();
    this.buildTrees();
    this.buildPoles();
    this.buildHome();
  }

  /** Zwalnia geometrię i tekstury starej mapy z pamięci GPU przed przełączeniem na nową. */
  dispose(): void {
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          const mm = m as THREE.MeshLambertMaterial;
          if (mm.map) mm.map.dispose();
          m.dispose();
        }
      }
    });
  }

  // ------------------------------------------------------------------ teren

  distToRoad(x: number, z: number): number {
    return Math.min(Math.abs(z - roadZ(x)), Math.abs(x - roadX(z)));
  }

  private rawHeight(x: number, z: number): number {
    const s = this.map.seed * 0.013;
    const hs = this.map.hillScale;
    const large = (fbm(x / 700 + 3.1 + s, z / 700 - 1.7 + s, 2) - 0.5) * 70 * hs;
    let detail =
      ((fbm(x / 160 + 11 + s, z / 160 + 5, 3) - 0.5) * 14 + (fbm(x / 45 + s, z / 45, 2) - 0.5) * 2.5) * hs;
    detail *= smoothstep(5, 28, this.distToRoad(x, z));
    detail *= 0.25 + 0.75 * smoothstep(150, 420, Math.hypot(x - this.village.x, z - this.village.y));
    detail *= 0.3 + 0.7 * smoothstep(8, 40, Math.hypot(x - this.home.x, z - this.home.z));
    let h = large + detail;
    if (this.map.frozenRiver) {
      const riverX = 75 + 70 * Math.sin(z / 260);
      const rd = Math.abs(x - riverX);
      if (rd < 42) {
        const dip = smoothstep(42, 16, rd);
        h = h * (1 - dip) - 3.5 * dip;
      }
    }
    if (this.map.layout === 'canyon') {
      // Głęboki skalisty kanion wzdłuż rzeki
      const gorgeX = 85 + 85 * Math.sin(z / 230);
      const gd = Math.abs(x - gorgeX);
      if (gd < 85) {
        const cut = smoothstep(85, 28, gd);
        h = h * (1 - cut) - 14.5 * cut;
      }
    } else if (this.map.layout === 'coast') {
      // Linia brzegowa i morze na wschodzie (x > 330)
      const shoreX = 360 + 55 * Math.sin(z / 240);
      if (x > shoreX - 50) {
        const drop = smoothstep(shoreX - 50, shoreX + 80, x);
        h = h * (1 - drop) - 10 * drop;
      }
    } else if (this.map.layout === 'dam') {
      // Zbiornik wodny na północy za zaporą (z < -265)
      if (z < -250) {
        const basin = smoothstep(-250, -340, z);
        h = h * (1 - basin) - 8 * basin;
      }
    }
    return h;
  }

  private buildWaterPlane(level: number, color: number): void {
    const isDam = this.map.layout === 'dam';
    const geo = new THREE.PlaneGeometry(WORLD_SIZE, isDam ? HALF - 260 : WORLD_SIZE);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.14,
      metalness: 0.55,
      transparent: true,
      opacity: 0.88,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, level, isDam ? -260 - (HALF - 260) / 2 : 0);
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  private buildSwampWater(): void {
    const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x26342c,
      roughness: 0.18,
      metalness: 0.35,
      transparent: true,
      opacity: 0.86,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = -2.2;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  private buildFrozenRiver(): void {
    const pts: THREE.Vector2[] = [];
    for (let z = -HALF; z <= HALF; z += 12) {
      pts.push(new THREE.Vector2(75 + 70 * Math.sin(z / 260), z));
    }
    const pos: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      pos.push(p.x - 28, -2.9, p.y, p.x + 28, -2.9, p.y);
      if (i > 0) {
        const b = (i - 1) * 2;
        const c = i * 2;
        idx.push(b, b + 1, c, b + 1, c + 1, c);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: 0xaed2ea, roughness: 0.22, metalness: 0.15 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    this.group.add(mesh);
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

  /** Sprawdza czystą linię wzroku między punktami (teren, budynki i drzewa dają osłonę). */
  hasLineOfSight(from: THREE.Vector3, to: THREE.Vector3): boolean {
    const dist = from.distanceTo(to);
    if (dist < 2) return true;
    const steps = Math.max(4, Math.min(80, Math.ceil(dist / 2.5)));
    const p = new THREE.Vector3();
    const hit: CollisionHit = { normal: new THREE.Vector3(), depth: 0 };
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      p.lerpVectors(from, to, t);
      if (this.heightAt(p.x, p.z) > p.y - 0.15) return false;
      if (this.colliders.query(p, 0.35, hit)) return false;
    }
    return true;
  }

  /** Siła sygnału wideo 0..1 (odległość + zasłonięcie terenem). */
  signal(target: THREE.Vector3, range = 1600): number {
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
    const dist = Math.max(0, 1 - Math.pow(d / range, 2));
    return Math.max(0, dist * (1 - Math.min(0.9, blocked * 0.12)));
  }

  private colorAt(x: number, z: number, out: THREE.Color): THREE.Color {
    const m = this.map;
    const cx = Math.floor(x / FX);
    const cz = Math.floor(z / FZ);
    const fc = m.fieldColors;
    out.setHex(fc[Math.floor(hash2(cx + m.seed, cz) * fc.length)]);
    const mx = ((x % FX) + FX) % FX;
    const mz = ((z % FZ) + FZ) % FZ;
    const edge = Math.min(mx, FX - mx, mz, FZ - mz);
    if (edge < 5) out.setHex(m.grassColor);
    const dv = Math.hypot(x - this.village.x, z - this.village.y);
    if (dv < 340) out.lerp(_c.setHex(m.grassColor), smoothstep(340, 300, dv));
    const rd = this.distToRoad(x, z);
    if (rd < 9) out.lerp(_c.setHex(m.dirtColor), smoothstep(9, 5, rd));
    // Piaszczysta plaża przy linii brzegowej na mapie Wybrzeże
    if (m.layout === 'coast') {
      const h = this.heightAt(x, z);
      if (h < 1.2) out.lerp(_c.setHex(0xdfc790), smoothstep(1.2, -1.8, h));
    }
    // Nachylenie terenu -> strome zbocza i klify naturalnie przechodzą w skałę/ziemię
    const sx = (this.heightAt(x + 2, z) - this.heightAt(x - 2, z)) * 0.25;
    const sz = (this.heightAt(x, z + 2) - this.heightAt(x, z - 2)) * 0.25;
    const slope = Math.hypot(sx, sz);
    if (slope > 0.22) {
      const rockHex = m.layout === 'desert' || m.layout === 'canyon' ? 0x8e5638 : m.snow ? 0x7b8896 : 0x626058;
      out.lerp(_c.setHex(rockHex), smoothstep(0.22, 0.62, slope) * 0.85);
    }
    const n = 0.8 + 0.38 * fbm(x / 18, z / 18, 3);
    return out.multiplyScalar(n);
  }

  private detailTexture(): THREE.Texture {
    const size = 512;
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const ctx = cv.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    const rnd = mulberry32(7);
    for (let i = 0; i < size * size; i++) {
      const x = i % size;
      const y = Math.floor(i / size);
      const furrow = Math.sin(x * 0.18) * 11;
      const grain = (rnd() - 0.5) * 48;
      const patch = (fbm(x / 26, y / 26, 3) - 0.5) * 52;
      const micro = (fbm(x / 7, y / 7, 2) - 0.5) * 24;
      const v = 212 + furrow + grain + patch + micro;
      img.data[i * 4] = Math.max(0, Math.min(255, v));
      img.data[i * 4 + 1] = Math.max(0, Math.min(255, v * 0.99));
      img.data[i * 4 + 2] = Math.max(0, Math.min(255, v * 0.96));
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }

  private asphaltTexture(): THREE.Texture {
    const w = 128;
    const h = 256;
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#383a3d';
    ctx.fillRect(0, 0, w, h);
    const rnd = mulberry32(19);
    for (let i = 0; i < 3500; i++) {
      const shade = 44 + Math.floor(rnd() * 30);
      ctx.fillStyle = `rgb(${shade},${shade},${shade + 2})`;
      ctx.fillRect(rnd() * w, rnd() * h, 2, 2);
    }
    // Ślady kół
    ctx.fillStyle = 'rgba(20,20,22,0.28)';
    ctx.fillRect(26, 0, 18, h);
    ctx.fillRect(w - 44, 0, 18, h);
    // Pobocza i przerywana linia środkowa
    ctx.fillStyle = 'rgba(195,190,175,0.45)';
    ctx.fillRect(5, 0, 3, h);
    ctx.fillRect(w - 8, 0, 3, h);
    ctx.fillStyle = 'rgba(235,230,210,0.65)';
    ctx.fillRect(w / 2 - 2, 16, 4, 96);
    ctx.fillRect(w / 2 - 2, 144, 4, 96);

    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }

  private buildingTexture(): THREE.Texture {
    const size = 256;
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#e6e4de';
    ctx.fillRect(0, 0, size, size);
    const rnd = mulberry32(73);
    // Tynk / zabrudzenia
    for (let i = 0; i < 4000; i++) {
      const v = 190 + Math.floor(rnd() * 55);
      ctx.fillStyle = `rgba(${v},${v - 4},${v - 10},0.35)`;
      ctx.fillRect(rnd() * size, rnd() * size, 3, 3);
    }
    // Podmurówka na dole
    ctx.fillStyle = 'rgba(90,85,78,0.45)';
    ctx.fillRect(0, size - 36, size, 36);
    // Okna w siatce 4x2
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 4; col++) {
        const wx = 16 + col * 60;
        const wy = 34 + row * 92;
        ctx.fillStyle = '#404850';
        ctx.fillRect(wx - 2, wy - 2, 32, 42);
        ctx.fillStyle = '#24303a';
        ctx.fillRect(wx, wy, 28, 38);
        // Rama okna
        ctx.fillStyle = '#d8d6ce';
        ctx.fillRect(wx + 13, wy, 2, 38);
        ctx.fillRect(wx, wy + 17, 28, 2);
      }
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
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

  private ribbon(points: THREE.Vector2[], width: number, color: number, map?: THREE.Texture): void {
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const t = new THREE.Vector2();
    let dist = 0;
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (i > 0) dist += p.distanceTo(points[i - 1]);
      t.copy(points[Math.min(points.length - 1, i + 1)]).sub(points[Math.max(0, i - 1)]).normalize();
      const nx = -t.y;
      const nz = t.x;
      const uVals = [0, 0.5, 1];
      const sVals = [-0.5, 0, 0.5];
      for (let k = 0; k < 3; k++) {
        const s = sVals[k];
        const x = p.x + nx * width * s;
        const z = p.y + nz * width * s;
        pos.push(x, this.heightAt(x, z) + 0.08, z);
        uv.push(uVals[k], dist / 14);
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
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const n = geo.getAttribute('normal');
    if (n.count > 0 && n.getY(0) < 0) {
      for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
      geo.setIndex(idx);
      geo.computeVertexNormals();
    }
    const mat = new THREE.MeshLambertMaterial({
      color: map ? 0xffffff : color,
      map,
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
    const useAsphalt = this.map.layout !== 'trenches' && this.map.layout !== 'desert' && this.map.layout !== 'swamp' && !this.map.snow;
    this.ribbon(main, 7.4, this.map.roadColor, useAsphalt ? this.asphaltTexture() : undefined);
    const cross: THREE.Vector2[] = [];
    for (let z = -HALF; z <= HALF; z += 4) cross.push(new THREE.Vector2(roadX(z), z));
    this.ribbon(cross, 6, this.map.dirtColor);
    const track: THREE.Vector2[] = [];
    const endZ = roadZ(this.home.x);
    for (let z = this.home.z + 6; z >= endZ; z -= 4) track.push(new THREE.Vector2(this.home.x + 4, z));
    this.ribbon(track, 3.5, this.map.dirtColor);
  }

  // ------------------------------------------------------------------ budynki

  private colorize(geo: THREE.BufferGeometry, hex: number, keepUv = false): THREE.BufferGeometry {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (!keepUv) g.deleteAttribute('uv');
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
    wallParts: THREE.BufferGeometry[],
    roofParts: THREE.BufferGeometry[],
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
    wallParts.push(this.colorize(walls, wall, true).applyMatrix4(m));
    if (roofH > 0) {
      const r = new THREE.ConeGeometry(1, 1, 4, 1)
        .rotateY(Math.PI / 4)
        .scale((w / 2 + 0.45) / Math.SQRT1_2, roofH, (d / 2 + 0.45) / Math.SQRT1_2)
        .translate(0, h + roofH / 2, 0);
      roofParts.push(this.colorize(r, roof).applyMatrix4(m));
      // Komin na dachu
      const chim = new THREE.BoxGeometry(0.55, roofH * 0.75 + 0.6, 0.55).translate(w * 0.18, h + roofH * 0.65, 0);
      roofParts.push(this.colorize(chim, 0x6f4338).applyMatrix4(m));
    }
    const top = h + roofH;
    this.colliders.add(boxCollider(x, gy + top / 2, z, w / 2, top / 2, d / 2, rot));
  }

  private buildBuildings(): void {
    const rnd = mulberry32(this.map.seed);
    const wallParts: THREE.BufferGeometry[] = [];
    const roofParts: THREE.BufferGeometry[] = [];
    const V = this.village;
    const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
    const snowRoof = this.map.snow;
    const nightDim = this.map.night;
    const layout = this.map.layout;

    if (layout === 'city') {
      // Zrujnowane miasto: wielopiętrowe bloki z wielkiej płyty i ruiny wokół skrzyżowania
      const blockWalls = [0x9a9c98, 0x888680, 0xa89f90, 0x7e8488, 0x928a82];
      for (let gx = -240; gx <= 240; gx += 46) {
        for (let gz = -220; gz <= 220; gz += 44) {
          const x = V.x + gx + (rnd() - 0.5) * 10;
          const z = V.y + gz + (rnd() - 0.5) * 10;
          if (this.distToRoad(x, z) < 16) continue;
          if (rnd() < 0.25) continue;
          const w = 14 + rnd() * 14;
          const d = 10 + rnd() * 8;
          const floors = 2 + Math.floor(rnd() * 5);
          const h = floors * 3.4;
          this.addBuilding(wallParts, roofParts, x, z, rnd() < 0.5 ? 0 : Math.PI / 2, w, d, h, 0.3, pick(blockWalls), 0x4a4c4e);
        }
      }
      // Dodatkowe bloki bliżej startu jako osłona taktyczna
      for (let k = 0; k < 10; k++) {
        const x = this.home.x + 70 + k * 28;
        const z = roadZ(x) + (k % 2 === 0 ? 18 : -18);
        this.addBuilding(wallParts, roofParts, x, z, 0, 14, 10, 9 + rnd() * 8, 0.3, pick(blockWalls), 0x484a4c);
      }
    } else if (layout === 'industrial') {
      // Strefa przemysłowa / port: wielkie hale, kontenery, silosy i suwnice
      const containerColors = [0x9e3b33, 0x2f5a8a, 0x4f753a, 0xc28a2e, 0x6b7075];
      for (let i = 0; i < 6; i++) {
        const hx = V.x - 160 + i * 62;
        const hz = V.y + (i % 2 === 0 ? 45 : -48);
        this.addBuilding(wallParts, roofParts, hx, hz, 0, 44, 18, 9 + rnd() * 4, 2.2, 0x8e9498, 0x565c62);
      }
      // Stosy kontenerów morskich
      for (let c = 0; c < 48; c++) {
        const cx = V.x - 220 + rnd() * 440;
        const cz = V.y - 160 + rnd() * 320;
        if (this.distToRoad(cx, cz) < 12) continue;
        const stacks = 1 + Math.floor(rnd() * 3);
        const rot = rnd() < 0.5 ? 0 : Math.PI / 2;
        this.addBuilding(wallParts, roofParts, cx, cz, rot, 12, 2.6, stacks * 2.6, 0, pick(containerColors), 0x444444);
      }
      // Wysokie kominy / silosy
      for (let k = 0; k < 5; k++) {
        const sx = V.x + 120 + k * 14;
        const sz = V.y - 90;
        const gy = this.heightAt(sx, sz);
        roofParts.push(this.colorize(new THREE.CylinderGeometry(3.8, 3.8, 22, 12).translate(sx, gy + 11, sz), 0xb8bab6));
        this.colliders.add({ kind: 'cyl', x: sx, z: sz, r: 3.8, y0: gy - 1, y1: gy + 22 });
      }
    } else if (layout === 'desert') {
      // Pustynna osada (gliniane domy z płaskimi dachami) + czerwone skały/płaskowyże
      const adobe = [0xc9a87c, 0xb8966a, 0xd4b68c, 0xa8855c];
      for (let t = -220; t <= 220; t += 24 + rnd() * 10) {
        const x = V.x + t;
        const z = roadZ(x) + (rnd() < 0.5 ? 18 + rnd() * 16 : -18 - rnd() * 16);
        this.addBuilding(wallParts, roofParts, x, z, (rnd() - 0.5) * 0.4, 8 + rnd() * 5, 7 + rnd() * 4, 3.2 + rnd() * 2.8, 0, pick(adobe), 0x9c7b52);
      }
      // Skaliste ostańce / klify jako osłona
      for (let r = 0; r < 22; r++) {
        const rx = (rnd() - 0.5) * 1400;
        const rz = (rnd() - 0.5) * 1400;
        if (this.distToRoad(rx, rz) < 28 || Math.hypot(rx - this.home.x, rz - this.home.z) < 50) continue;
        const rad = 10 + rnd() * 18;
        const rh = 12 + rnd() * 22;
        const gy = this.heightAt(rx, rz);
        roofParts.push(this.colorize(new THREE.CylinderGeometry(rad * 0.65, rad, rh, 7).translate(rx, gy + rh * 0.45, rz), 0x9e6944));
        this.colliders.add({ kind: 'cyl', x: rx, z: rz, r: rad * 0.82, y0: gy - 2, y1: gy + rh });
      }
    } else if (layout === 'mountains') {
      // Górskie posterunki, betonowe schrony i maszty przekaźnikowe
      for (let t = -260; t <= 260; t += 44) {
        const x = V.x + t;
        const z = roadZ(x) + (t % 88 === 0 ? 18 : -18);
        this.addBuilding(wallParts, roofParts, x, z, (rnd() - 0.5) * 0.5, 9, 6, 3.5, 1.5, 0x7b7e78, 0x4c524e);
      }
      // Skaliste głazy na zboczach
      for (let r = 0; r < 30; r++) {
        const rx = (rnd() - 0.5) * 1400;
        const rz = (rnd() - 0.5) * 1400;
        if (this.distToRoad(rx, rz) < 18 || Math.hypot(rx - this.home.x, rz - this.home.z) < 40) continue;
        const rad = 4 + rnd() * 8;
        const gy = this.heightAt(rx, rz);
        roofParts.push(this.colorize(new THREE.DodecahedronGeometry(rad, 0).translate(rx, gy + rad * 0.4, rz), 0x6f7476));
        this.colliders.add({ kind: 'cyl', x: rx, z: rz, r: rad * 0.75, y0: gy - 1, y1: gy + rad * 1.1 });
      }
    } else if (layout === 'airfield') {
      // Betonowy pas startowy (420m x 36m) wzdłuż drogi przy bazie
      const rx = V.x;
      const rz = V.y;
      const gy = this.heightAt(rx, rz);
      const runway = new THREE.Mesh(
        new THREE.PlaneGeometry(440, 38).rotateX(-Math.PI / 2),
        new THREE.MeshLambertMaterial({ color: 0x4c5054, map: this.asphaltTexture(), polygonOffset: true, polygonOffsetFactor: -3 }),
      );
      runway.position.set(rx, gy + 0.14, rz);
      runway.receiveShadow = true;
      this.group.add(runway);
      // Hangary lotnicze wzdłuż pasa
      for (let i = -3; i <= 3; i++) {
        if (i === 0) continue;
        const hx = rx + i * 54;
        const hz = rz - 48;
        this.addBuilding(wallParts, roofParts, hx, hz, 0, 36, 22, 8.5, 3.8, 0x8a9094, 0x525a60);
      }
      // Wieża kontroli lotów (wysoka z przeszklonym szczytem)
      this.addBuilding(wallParts, roofParts, rx, rz + 46, 0, 9, 9, 22, 1.2, 0xc8ccc8, 0x3b4856);
      // Zbiorniki paliwa
      for (let k = 0; k < 4; k++) {
        const sx = rx - 140 + k * 14;
        const sz = rz + 52;
        const sy = this.heightAt(sx, sz);
        roofParts.push(this.colorize(new THREE.CylinderGeometry(5, 5, 10, 12).translate(sx, sy + 5, sz), 0xd4d6d2));
        this.colliders.add({ kind: 'cyl', x: sx, z: sz, r: 5, y0: sy - 1, y1: sy + 10 });
      }
    } else if (layout === 'canyon') {
      // Most nad kanionem wzdłuż głównej drogi + posterunki skalne
      const bz = roadZ(85);
      const bx = 85 + 85 * Math.sin(bz / 230);
      const deckY = Math.max(this.heightAt(bx - 60, bz), this.heightAt(bx + 60, bz)) + 1.2;
      const deck = new THREE.BoxGeometry(110, 2.2, 10).translate(bx, deckY, bz);
      roofParts.push(this.colorize(deck, 0x7e7a74));
      this.colliders.add(boxCollider(bx, deckY, bz, 55, 1.1, 5, 0));
      for (const ox of [-35, 0, 35]) {
        const pier = new THREE.BoxGeometry(4, 24, 8).translate(bx + ox, deckY - 12, bz);
        roofParts.push(this.colorize(pier, 0x6b6762));
        this.colliders.add(boxCollider(bx + ox, deckY - 12, bz, 2, 12, 4, 0));
      }
      for (let t = -180; t <= 180; t += 45) {
        const px = V.x + t;
        const pz = roadZ(px) + (t % 90 === 0 ? 18 : -18);
        this.addBuilding(wallParts, roofParts, px, pz, 0.2, 8.5, 6.5, 3.2, 0.4, 0xb88d68, 0x7a563a);
      }
    } else if (layout === 'coast') {
      // Latarnia morska + betonowe bunkry nadbrzeżne + osada rybacka
      const lx = 335;
      const lz = V.y - 35;
      const lgy = this.heightAt(lx, lz);
      roofParts.push(this.colorize(new THREE.CylinderGeometry(2.2, 3.6, 12, 12).translate(lx, lgy + 6, lz), 0xf0f0ec));
      roofParts.push(this.colorize(new THREE.CylinderGeometry(1.9, 2.2, 8, 12).translate(lx, lgy + 16, lz), 0xc9382b));
      roofParts.push(this.colorize(new THREE.CylinderGeometry(1.7, 1.9, 6, 12).translate(lx, lgy + 23, lz), 0xf0f0ec));
      roofParts.push(this.colorize(new THREE.ConeGeometry(2.1, 3, 12).translate(lx, lgy + 27.5, lz), 0x2c3640));
      this.colliders.add({ kind: 'cyl', x: lx, z: lz, r: 3.4, y0: lgy - 1, y1: lgy + 29 });
      for (let k = -3; k <= 3; k++) {
        const bz = V.y + k * 55;
        const bx = 315 + 40 * Math.sin(bz / 240);
        this.addBuilding(wallParts, roofParts, bx, bz, 0.1, 10, 8, 3.2, 0.3, 0x8a8c88, 0x626664);
      }
      for (let i = 0; i < 16; i++) {
        const hx = V.x - 120 + (rnd() - 0.5) * 180;
        const hz = V.y + (rnd() - 0.5) * 260;
        if (this.distToRoad(hx, hz) > 10)
          this.addBuilding(wallParts, roofParts, hx, hz, rnd() * 3, 8, 6.5, 3, 2, pick(WALLS), pick(ROOFS));
      }
    } else if (layout === 'dam') {
      // Potężna betonowa zapora wodna na Z = -260 + elektrownia
      const dx = 100;
      const dz = -260;
      const wall = new THREE.BoxGeometry(340, 26, 22).translate(dx, -2, dz);
      roofParts.push(this.colorize(wall, 0x8e9290));
      this.colliders.add(boxCollider(dx, -2, dz, 170, 13, 11, 0));
      for (let ox = -140; ox <= 140; ox += 35) {
        const butt = new THREE.BoxGeometry(7, 24, 14).translate(dx + ox, -3, dz + 15);
        roofParts.push(this.colorize(butt, 0x7b807e));
        this.colliders.add(boxCollider(dx + ox, -3, dz + 15, 3.5, 12, 7, 0));
      }
      // Hala elektrowni u podstawy zapory
      this.addBuilding(wallParts, roofParts, dx, dz + 42, 0, 56, 22, 11, 1.5, 0x9aa09e, 0x50585e);
      for (let i = 0; i < 12; i++) {
        const hx = V.x + (rnd() - 0.5) * 240;
        const hz = V.y + 40 + rnd() * 140;
        if (this.distToRoad(hx, hz) > 10)
          this.addBuilding(wallParts, roofParts, hx, hz, 0, 9, 7, 3.2, 2.2, pick(WALLS), pick(ROOFS));
      }
    } else if (layout === 'swamp') {
      // Drewniane chaty na palach / posterunki przy grobli
      for (let t = -220; t <= 220; t += 40) {
        const x = V.x + t;
        const z = roadZ(x) + (t % 80 === 0 ? 16 : -16);
        this.addBuilding(wallParts, roofParts, x, z, (rnd() - 0.5) * 0.3, 7, 5.5, 2.8, 1.8, 0x5c4c3c, 0x3a3e32);
      }
    } else if (layout === 'trenches') {
      // Las i okopy: drewniano-ziemne bunkry, ziemianki i umocnienia z worków z piaskiem
      for (let t = -220; t <= 220; t += 26) {
        const x = V.x + t;
        const z = roadZ(x) + (t % 52 === 0 ? 22 : -22);
        this.addBuilding(wallParts, roofParts, x, z, (rnd() - 0.5) * 0.6, 8, 4.5, 1.8, 0.5, 0x5c4a38, 0x3f4a32);
      }
      // Kilka drewnianych chat leśniczówki
      for (let i = 0; i < 10; i++) {
        const x = V.x + (rnd() - 0.5) * 260;
        const z = V.y + (rnd() - 0.5) * 260;
        if (this.distToRoad(x, z) < 12) continue;
        this.addBuilding(wallParts, roofParts, x, z, rnd() * 3.14, 7.5, 6, 2.8, 2.2, 0x6b523b, 0x48382c);
      }
    } else {
      // Klasyczna wioska (step, zima, noc)
      const house = (x: number, z: number, rot: number) => {
        const w = 7 + rnd() * 3;
        const d = 6 + rnd() * 2;
        const h = 2.8 + rnd() * 0.6;
        const wallCol = nightDim ? 0x3b4248 : pick(WALLS);
        const roofCol = snowRoof ? 0xe8eff5 : nightDim ? 0x262c32 : pick(ROOFS);
        this.addBuilding(wallParts, roofParts, x, z, rot, w, d, h, 2 + rnd() * 1.2, wallCol, roofCol);
        if (rnd() < 0.5) {
          const back = 9 + rnd() * 4;
          const bx = x + Math.sin(rot) * back * (rnd() < 0.5 ? 1 : -1);
          const bz = z + Math.cos(rot) * back;
          if (this.distToRoad(bx, bz) > 8)
            this.addBuilding(wallParts, roofParts, bx, bz, rot, 4, 3.5, 2.3, 0.8, nightDim ? 0x2e3236 : 0x8a7560, roofCol);
        }
      };

      for (let t = -300; t <= 300; t += 18 + rnd() * 6) {
        if (Math.abs(t) < 16) continue;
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
        this.addBuilding(
          wallParts,
          roofParts,
          fx + k * 22,
          fz,
          Math.PI / 2,
          42,
          12,
          6,
          2.5,
          nightDim ? 0x353b40 : 0xb8b0a0,
          snowRoof ? 0xe8eff5 : nightDim ? 0x24292e : 0x6b7378,
        );
      }
      for (let k = 0; k < 3; k++) {
        const sx = fx - 25;
        const sz = fz - 20 + k * 9;
        const gy = this.heightAt(sx, sz);
        const silo = new THREE.CylinderGeometry(3.2, 3.2, 16, 12).translate(sx, gy + 7.5, sz);
        roofParts.push(this.colorize(silo, nightDim ? 0x3d4348 : 0xc9c9c4));
        const cap = new THREE.ConeGeometry(3.4, 2, 12).translate(sx, gy + 16.5, sz);
        roofParts.push(this.colorize(cap, snowRoof ? 0xe8eff5 : 0x8d8d8d));
        this.colliders.add({ kind: 'cyl', x: sx, z: sz, r: 3.2, y0: gy - 1, y1: gy + 17.5 });
      }
    }

    const wallGeo = mergeGeometries(wallParts, false);
    if (wallGeo) {
      wallGeo.computeVertexNormals();
      const wm = new THREE.Mesh(
        wallGeo,
        new THREE.MeshLambertMaterial({ vertexColors: true, map: this.buildingTexture() }),
      );
      wm.castShadow = wm.receiveShadow = true;
      this.group.add(wm);
    }
    const roofGeo = mergeGeometries(roofParts, false);
    if (roofGeo) {
      roofGeo.computeVertexNormals();
      const rm = new THREE.Mesh(roofGeo, new THREE.MeshLambertMaterial({ vertexColors: true }));
      rm.castShadow = rm.receiveShadow = true;
      this.group.add(rm);
    }
  }

  /** Rozsiewa ciemne leje po ostrzale artyleryjskim (klimat pola walki). */
  private buildCraters(): void {
    const rnd = mulberry32(this.map.seed + 555);
    const count = 90;
    const geo = new THREE.CircleGeometry(1, 10).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshLambertMaterial({
      color: this.map.snow ? 0x626a72 : 0x2a241e,
      transparent: true,
      opacity: 0.72,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    let n = 0;
    for (let i = 0; i < count * 2 && n < count; i++) {
      const x = (rnd() - 0.5) * 1400;
      const z = (rnd() - 0.5) * 1400;
      const y = this.heightAt(x, z);
      if (this.map.waterLevel !== undefined && y < this.map.waterLevel + 0.5) continue;
      if (this.map.swampWater && y < -1.8) continue;
      const rad = 1.6 + rnd() * 3.4;
      m.compose(p.set(x, y + 0.06, z), q, s.set(rad, 1, rad));
      mesh.setMatrixAt(n++, m);
    }
    mesh.count = n;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  /** Rozmieszcza detale środowiskowe: głazy, bele siana na polach i zapory betonowe przy drogach. */
  private buildProps(): void {
    const rnd = mulberry32(this.map.seed + 888);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();

    // 1. Głazy / kamienie na polach i zboczach
    const rockCount = 160;
    const rockCol =
      this.map.layout === 'desert' || this.map.layout === 'canyon'
        ? 0x9b6644
        : this.map.snow
          ? 0x8a95a0
          : 0x6c6e6a;
    const rocks = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(1, 0),
      new THREE.MeshLambertMaterial({ color: rockCol, flatShading: true }),
      rockCount,
    );
    let rn = 0;
    for (let i = 0; i < rockCount * 2 && rn < rockCount; i++) {
      const x = (rnd() - 0.5) * 1500;
      const z = (rnd() - 0.5) * 1500;
      if (this.distToRoad(x, z) < 10) continue;
      const y = this.heightAt(x, z);
      if (this.map.waterLevel !== undefined && y < this.map.waterLevel + 0.8) continue;
      const sx = 0.7 + rnd() * 1.8;
      const sy = 0.45 + rnd() * 1.0;
      const sz = 0.7 + rnd() * 1.8;
      m.compose(p.set(x, y + sy * 0.25, z), q.setFromEuler(e.set(rnd() * 3, rnd() * 6, rnd() * 3)), s.set(sx, sy, sz));
      rocks.setMatrixAt(rn++, m);
    }
    rocks.count = rn;
    rocks.castShadow = rocks.receiveShadow = true;
    this.group.add(rocks);

    // 2. Bele siana na polach (mapy wiejskie/stepowe/jesień) lub zapory betonowe na drogach
    const isRural = this.map.layout === 'village' || this.map.layout === 'autumn';
    if (isRural) {
      const baleCount = 70;
      const bales = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.85, 0.85, 1.3, 10).rotateZ(Math.PI / 2),
        new THREE.MeshLambertMaterial({ color: 0xc2a452 }),
        baleCount,
      );
      let bn = 0;
      for (let i = 0; i < baleCount * 2 && bn < baleCount; i++) {
        const x = (rnd() - 0.5) * 1200;
        const z = (rnd() - 0.5) * 1200;
        if (this.distToRoad(x, z) < 16 || Math.hypot(x - this.village.x, z - this.village.y) < 260) continue;
        const y = this.heightAt(x, z);
        m.compose(p.set(x, y + 0.8, z), q.setFromEuler(e.set(0, rnd() * 6, 0)), s.set(1, 1, 1));
        bales.setMatrixAt(bn++, m);
      }
      bales.count = bn;
      bales.castShadow = bales.receiveShadow = true;
      this.group.add(bales);
    }

    // 3. Betonowe zapory / bloki drogowe przy wjazdach do wioski/miasta
    const barrierGeo = new THREE.BoxGeometry(2.4, 0.95, 0.65);
    const barriers = new THREE.InstancedMesh(
      barrierGeo,
      new THREE.MeshLambertMaterial({ color: 0x9c9e98 }),
      24,
    );
    let brn = 0;
    for (const off of [-220, -140, 140, 220]) {
      const bx = this.village.x + off;
      const bz = roadZ(bx);
      const ang = Math.atan2(roadZ(bx + 2) - roadZ(bx - 2), 4);
      for (const side of [-1, 1]) {
        const px = bx - Math.sin(ang) * 4.8 * side;
        const pz = bz + Math.cos(ang) * 4.8 * side;
        const py = this.heightAt(px, pz);
        m.compose(p.set(px, py + 0.45, pz), q.setFromEuler(e.set(0, -ang + 0.25 * side, 0)), s.set(1, 1, 1));
        barriers.setMatrixAt(brn++, m);
      }
    }
    barriers.count = brn;
    barriers.castShadow = barriers.receiveShadow = true;
    this.group.add(barriers);
  }

  // ------------------------------------------------------------------ drzewa

  private buildTrees(): void {
    const rnd = mulberry32(1337 + this.map.seed);
    const trees: Tree[] = [];
    const V = this.village;
    const hit: CollisionHit = { normal: new THREE.Vector3(), depth: 0 };
    const tmp = new THREE.Vector3();
    const density = this.map.treeDensity;
    const [hMin, hMax] = this.map.treeHueRange;
    const [lMin, lMax] = this.map.treeLightRange;

    const free = (x: number, z: number, roadClear = 9) => {
      if (
        Math.abs(x) >= HALF - 8 ||
        Math.abs(z) >= HALF - 8 ||
        this.distToRoad(x, z) <= roadClear ||
        Math.hypot(x - this.home.x, z - this.home.z) <= 10
      )
        return false;
      if (this.map.frozenRiver) {
        const riverX = 75 + 70 * Math.sin(z / 260);
        if (Math.abs(x - riverX) < 36) return false;
      }
      if (this.map.waterLevel !== undefined && this.heightAt(x, z) < this.map.waterLevel + 1.2) return false;
      if (this.map.swampWater && this.heightAt(x, z) < -1.6) return false;
      return true;
    };

    const mk = (x: number, z: number, kind: 'windbreak' | 'forest' | 'garden') => {
      const y = this.heightAt(x, z);
      let h: number, r: number;
      if (kind === 'windbreak') {
        h = 9 + rnd() * 5;
        r = 1.6 + rnd() * 0.8;
      } else if (kind === 'forest') {
        h = 9 + rnd() * 7;
        r = 2.0 + rnd() * 1.2;
      } else {
        h = 5 + rnd() * 4;
        r = 2 + rnd() * 1.2;
      }
      const color = new THREE.Color().setHSL(
        hMin + rnd() * (hMax - hMin),
        this.map.snow ? 0.16 + rnd() * 0.15 : 0.42 + rnd() * 0.2,
        lMin + rnd() * (lMax - lMin),
      );
      trees.push({ x, z, y, h, r, color });
    };

    // pasy wiatrochronne wzdłuż granic pól
    for (let k = Math.floor(-HALF / FX); k * FX < HALF; k++) {
      for (let m = Math.floor(-HALF / FZ); m * FZ < HALF; m++) {
        if (hash2(k * 7 + 1, m * 13 + 5) < 0.36 * density) {
          for (let z = m * FZ; z < (m + 1) * FZ; z += (4.8 + rnd() * 2) / Math.max(0.5, density * 0.7)) {
            const x = k * FX + (rnd() - 0.5) * 2;
            if (free(x, z) && Math.hypot(x - V.x, z - V.y) > 330) mk(x, z, 'windbreak');
          }
        }
        if (hash2(k * 11 + 3, m * 5 + 9) < 0.28 * density) {
          for (let x = k * FX; x < (k + 1) * FX; x += (4.8 + rnd() * 2) / Math.max(0.5, density * 0.7)) {
            const z = m * FZ + (rnd() - 0.5) * 2;
            if (free(x, z) && Math.hypot(x - V.x, z - V.y) > 330) mk(x, z, 'windbreak');
          }
        }
      }
    }

    // pas drzew osłaniający pozycję operatora
    for (let x = this.home.x - 90; x < this.home.x + 70; x += 4.5 + rnd() * 2) {
      const z = this.home.z + 12 + (rnd() - 0.5) * 3;
      if (free(x, z, 6)) mk(x, z, 'windbreak');
    }

    // lasy (w mapie Las i okopy dużo gęstsze)
    const forestClusters = Math.round(7 * density);
    for (let f = 0; f < forestClusters; f++) {
      const cx = (rnd() - 0.5) * (WORLD_SIZE - 300);
      const cz = (rnd() - 0.5) * (WORLD_SIZE - 300);
      const rad = 50 + rnd() * 75;
      const vilClear = this.map.layout === 'trenches' ? 90 : 340;
      if (Math.hypot(cx - V.x, cz - V.y) < rad + vilClear || Math.hypot(cx - this.home.x, cz - this.home.z) < rad + 55)
        continue;
      const count = Math.min(260, Math.floor((Math.PI * rad * rad) / 48));
      for (let i = 0; i < count; i++) {
        const ang = rnd() * Math.PI * 2;
        const rr = Math.sqrt(rnd()) * rad;
        const x = cx + Math.cos(ang) * rr;
        const z = cz + Math.sin(ang) * rr;
        if (free(x, z)) mk(x, z, 'forest');
      }
    }

    // drzewa w ogrodach wioski / mieście
    const gardenCount = Math.round(220 * Math.min(1.2, density));
    for (let i = 0; i < gardenCount; i++) {
      const ang = rnd() * Math.PI * 2;
      const rr = Math.sqrt(rnd()) * 320;
      const x = V.x + Math.cos(ang) * rr;
      const z = V.y + Math.sin(ang) * rr;
      if (!free(x, z, 8)) continue;
      tmp.set(x, this.heightAt(x, z) + 1.5, z);
      if (this.colliders.query(tmp, 4.5, hit)) continue;
      mk(x, z, 'garden');
    }

    // instancje: pnie + 2-warstwowe korony (iglaste stożki lub liściaste korony)
    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.28, 1, 5).translate(0, 0.5, 0);
    const crownGeo = this.map.conifers ? new THREE.ConeGeometry(1.15, 1.9, 6) : new THREE.IcosahedronGeometry(1, 0);
    const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: 0x4b3b2c }), trees.length);
    const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshLambertMaterial({ flatShading: true }), trees.length * 2);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const cTop = new THREE.Color();
    trees.forEach((t, i) => {
      m.compose(tmp.set(t.x, t.y - 0.3, t.z), q.identity(), new THREE.Vector3(1, t.h * 0.48, 1));
      trunks.setMatrixAt(i, m);
      q.setFromEuler(e.set(0, rnd() * 6.28, 0));
      // Dolna szersza korona
      m.compose(tmp.set(t.x, t.y + t.h * 0.55, t.z), q, new THREE.Vector3(t.r * 1.05, t.h * 0.34, t.r * 1.05));
      crowns.setMatrixAt(i * 2, m);
      crowns.setColorAt(i * 2, t.color);
      // Górna węższa, jaśniejsza korona
      q.setFromEuler(e.set(0, rnd() * 6.28, 0));
      m.compose(
        tmp.set(t.x + (rnd() - 0.5) * 0.4, t.y + t.h * 0.8, t.z + (rnd() - 0.5) * 0.4),
        q,
        new THREE.Vector3(t.r * 0.72, t.h * 0.28, t.r * 0.72),
      );
      crowns.setMatrixAt(i * 2 + 1, m);
      cTop.copy(t.color).multiplyScalar(this.map.snow ? 1.7 : 1.16);
      if (this.map.snow) cTop.lerp(new THREE.Color(0xeef5fb), 0.72);
      crowns.setColorAt(i * 2 + 1, cTop);
      this.colliders.add({ kind: 'cyl', x: t.x, z: t.z, r: t.r * 0.82, y0: t.y - 1, y1: t.y + t.h });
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
