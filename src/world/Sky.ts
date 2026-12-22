import * as THREE from 'three';

export interface SkyPalette {
  zenith: number;
  horizon: number;
  sunColor: number;
  cloudColor: number;
  cloudDensity?: number;
}

export const DAY_SKY: SkyPalette = {
  zenith: 0x3569a4,
  horizon: 0xc5d6e4,
  sunColor: 0xfff3d1,
  cloudColor: 0xf6f8fb,
  cloudDensity: 0.55,
};

/** Gradientowe niebo ze słońcem i miękkimi proceduralnymi chmurami w shaderze (zero ciężkiej geometrii). */
export class Sky {
  readonly group = new THREE.Group();
  private domeMat: THREE.ShaderMaterial;
  private dome: THREE.Mesh;
  private cloudOffset = new THREE.Vector2();

  constructor(sunDir: THREE.Vector3, palette: SkyPalette = DAY_SKY) {
    this.domeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        zenith: { value: new THREE.Color(palette.zenith) },
        horizon: { value: new THREE.Color(palette.horizon) },
        sunColor: { value: new THREE.Color(palette.sunColor) },
        cloudColor: { value: new THREE.Color(palette.cloudColor) },
        cloudDensity: { value: palette.cloudDensity ?? 0.55 },
        cloudOffset: { value: this.cloudOffset },
        sunDir: { value: sunDir.clone().normalize() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 zenith;
        uniform vec3 horizon;
        uniform vec3 sunColor;
        uniform vec3 cloudColor;
        uniform float cloudDensity;
        uniform vec2 cloudOffset;
        uniform vec3 sunDir;
        varying vec3 vDir;

        float hash(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash(i);
          float b = hash(i + vec2(1.0, 0.0));
          float c = hash(i + vec2(0.0, 1.0));
          float d = hash(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * noise(p);
            p *= 2.03;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 col = mix(horizon, zenith, pow(h, 0.52));

          // Tarcza słońca i poświata
          float sunDot = max(0.0, dot(d, sunDir));
          col += sunColor * pow(sunDot, 10.0) * 0.25;
          col += sunColor * smoothstep(0.9965, 0.9993, sunDot) * 1.15;

          // Miękkie chmury na płaszczyźnie nieba (widoczne ponad horyzontem)
          if (d.y > 0.03 && cloudDensity > 0.01) {
            vec2 uv = (d.xz / (d.y + 0.14)) * 0.75 + cloudOffset;
            float n = fbm(uv);
            float c = smoothstep(0.56 - cloudDensity * 0.22, 0.82, n);
            // Delikatne wygaszenie przy horyzoncie
            float fade = smoothstep(0.03, 0.25, d.y);
            // Lekkie cieniowanie chmur od słońca
            vec3 cCol = mix(cloudColor * 0.84, cloudColor + sunColor * 0.14, 0.5 + 0.5 * sunDot);
            col = mix(col, cCol, c * fade * 0.82);
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.dome = new THREE.Mesh(new THREE.SphereGeometry(2400, 24, 16), this.domeMat);
    this.group.add(this.dome);
  }

  setPalette(p: SkyPalette): void {
    (this.domeMat.uniforms.zenith.value as THREE.Color).setHex(p.zenith);
    (this.domeMat.uniforms.horizon.value as THREE.Color).setHex(p.horizon);
    (this.domeMat.uniforms.sunColor.value as THREE.Color).setHex(p.sunColor);
    (this.domeMat.uniforms.cloudColor.value as THREE.Color).setHex(p.cloudColor);
    this.domeMat.uniforms.cloudDensity.value = p.cloudDensity ?? 0.55;
  }

  update(dt: number, cameraPos: THREE.Vector3, wind: THREE.Vector3): void {
    this.dome.position.copy(cameraPos);
    this.cloudOffset.x -= wind.x * dt * 0.0025;
    this.cloudOffset.y -= wind.z * dt * 0.0025;
  }
}
