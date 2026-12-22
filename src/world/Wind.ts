import * as THREE from 'three';

/**
 * Model wiatru z delikatnymi podmuchami.
 * Wiatr wpływa na opór aerodynamiczny drona i kierunek dymu.
 */
export class Wind {
  /** Bazowa prędkość wiatru (m/s). */
  baseSpeed = 4.5;
  /** Kierunek, W KTÓRYM wieje wiatr (rad, 0 = -Z / północ). */
  baseDir = 0.9;
  /** Aktualny wektor wiatru w świecie (m/s). */
  readonly current = new THREE.Vector3();

  private time = 0;

  configure(speed: number, dirDeg: number): void {
    this.baseSpeed = Math.max(0, speed);
    this.baseDir = (dirDeg * Math.PI) / 180;
    this.update(0);
  }

  update(dt: number): void {
    this.time += dt;
    if (this.baseSpeed <= 0.01) {
      this.current.set(0, 0, 0);
      return;
    }
    // Płynne podmuchy +/- 35% oraz lekkie zmiany kierunku
    const gust = 1 + 0.25 * Math.sin(this.time * 0.45) + 0.12 * Math.sin(this.time * 1.37 + 1.1);
    const dir = this.baseDir + 0.14 * Math.sin(this.time * 0.27);
    const spd = this.baseSpeed * gust;
    this.current.set(-Math.sin(dir) * spd, 0, -Math.cos(dir) * spd);
  }

  get speed(): number {
    return Math.hypot(this.current.x, this.current.z);
  }

  /** Kąt kierunku wiatru (rad, 0 = -Z). */
  get angle(): number {
    return Math.atan2(-this.current.x, -this.current.z);
  }
}
