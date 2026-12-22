import type * as THREE from 'three';
import type { CollisionHit } from '../drone/Drone';

export interface CylCollider {
  kind: 'cyl';
  x: number;
  z: number;
  r: number;
  y0: number;
  y1: number;
}

export interface BoxCollider {
  kind: 'box';
  cx: number;
  cy: number;
  cz: number;
  hx: number;
  hy: number;
  hz: number;
  /** cos/sin obrotu wokół Y (jak Object3D.rotation.y) */
  cos: number;
  sin: number;
}

export type Collider = CylCollider | BoxCollider;

export function boxCollider(
  cx: number,
  cy: number,
  cz: number,
  hx: number,
  hy: number,
  hz: number,
  rotY: number,
): BoxCollider {
  return { kind: 'box', cx, cy, cz, hx, hy, hz, cos: Math.cos(rotY), sin: Math.sin(rotY) };
}

/** Siatka przestrzenna z prostymi bryłami kolizji. */
export class Colliders {
  private cells = new Map<number, Collider[]>();

  constructor(private cellSize: number) {}

  private key(ix: number, iz: number): number {
    return (ix + 32768) * 65536 + (iz + 32768);
  }

  add(c: Collider): void {
    let x: number, z: number, r: number;
    if (c.kind === 'cyl') {
      x = c.x;
      z = c.z;
      r = c.r;
    } else {
      x = c.cx;
      z = c.cz;
      r = Math.hypot(c.hx, c.hz);
    }
    r += 1;
    const cs = this.cellSize;
    for (let ix = Math.floor((x - r) / cs); ix <= Math.floor((x + r) / cs); ix++) {
      for (let iz = Math.floor((z - r) / cs); iz <= Math.floor((z + r) / cs); iz++) {
        const k = this.key(ix, iz);
        let list = this.cells.get(k);
        if (!list) {
          list = [];
          this.cells.set(k, list);
        }
        list.push(c);
      }
    }
  }

  query(p: THREE.Vector3, r: number, out: CollisionHit): boolean {
    const list = this.cells.get(this.key(Math.floor(p.x / this.cellSize), Math.floor(p.z / this.cellSize)));
    if (!list) return false;
    let best = 0;
    let nx = 0,
      ny = 0,
      nz = 0;
    for (const c of list) {
      if (c.kind === 'cyl') {
        if (p.y < c.y0 - r || p.y > c.y1 + r) continue;
        const dx = p.x - c.x;
        const dz = p.z - c.z;
        const dh = Math.hypot(dx, dz);
        if (p.y > c.y1) {
          if (dh < c.r) {
            const depth = c.y1 + r - p.y;
            if (depth > best) {
              best = depth;
              nx = 0;
              ny = 1;
              nz = 0;
            }
          }
          continue;
        }
        if (dh < c.r + r) {
          const depth = c.r + r - dh;
          if (depth > best) {
            best = depth;
            nx = dh > 1e-6 ? dx / dh : 1;
            ny = 0;
            nz = dh > 1e-6 ? dz / dh : 0;
          }
        }
      } else {
        const dx = p.x - c.cx;
        const dz = p.z - c.cz;
        const dy = p.y - c.cy;
        const lx = dx * c.cos - dz * c.sin;
        const lz = dx * c.sin + dz * c.cos;
        const qx = Math.max(-c.hx, Math.min(c.hx, lx));
        const qy = Math.max(-c.hy, Math.min(c.hy, dy));
        const qz = Math.max(-c.hz, Math.min(c.hz, lz));
        const ex = lx - qx;
        const ey = dy - qy;
        const ez = lz - qz;
        const d2 = ex * ex + ey * ey + ez * ez;
        if (d2 > r * r) continue;
        let lnx = 0,
          lny = 0,
          lnz = 0,
          depth: number;
        if (d2 > 1e-10) {
          const d = Math.sqrt(d2);
          lnx = ex / d;
          lny = ey / d;
          lnz = ez / d;
          depth = r - d;
        } else {
          const px = c.hx - Math.abs(lx);
          const py = c.hy - Math.abs(dy);
          const pz = c.hz - Math.abs(lz);
          if (px < py && px < pz) {
            lnx = Math.sign(lx) || 1;
            depth = px + r;
          } else if (py < pz) {
            lny = Math.sign(dy) || 1;
            depth = py + r;
          } else {
            lnz = Math.sign(lz) || 1;
            depth = pz + r;
          }
        }
        if (depth > best) {
          best = depth;
          nx = lnx * c.cos + lnz * c.sin;
          ny = lny;
          nz = -lnx * c.sin + lnz * c.cos;
        }
      }
    }
    if (best <= 0) return false;
    out.normal.set(nx, ny, nz);
    out.depth = best;
    return true;
  }
}
