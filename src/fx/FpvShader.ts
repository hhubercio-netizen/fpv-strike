import * as THREE from 'three';

/** Analogowy obraz FPV: zniekształcenie, aberracja, linie, śnieg, zrywanie obrazu. */
export const FpvShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    time: { value: 0 },
    noise: { value: 0 },
    resolution: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float time;
    uniform float noise;
    uniform vec2 resolution;
    varying vec2 vUv;

    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      vec2 uv = 0.5 + c * (0.94 + 0.12 * r2);

      float n = clamp(noise, 0.0, 1.0);
      float frame = floor(time * 30.0);
      float line = floor(uv.y * resolution.y / 3.0);
      float tearSel = step(1.0 - n * 0.6, hash(vec2(line * 0.37, frame)));
      uv.x += (hash(vec2(line, frame + 7.0)) - 0.5) * 0.08 * n * tearSel;
      uv.x += sin(uv.y * 40.0 + time * 3.0) * 0.0007;

      float ca = 0.0012 + 0.005 * n;
      vec3 col;
      col.r = texture2D(tDiffuse, uv + vec2(ca, 0.0)).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - vec2(ca, 0.0)).b;

      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(lum), col, 1.12 - 0.7 * n);
      col *= 0.94 + 0.06 * sin(vUv.y * resolution.y * 1.2);

      float s = hash(vUv * resolution + vec2(time * 61.0, time * 37.0));
      float snow = 0.035 + 0.965 * n * n;
      col = mix(col, vec3(s * 0.9), snow);

      float band = step(0.975 - n * 0.3, hash(vec2(line * 0.11, frame * 1.3)));
      col = mix(col, vec3(s * 0.8, s * 0.55, s), band * n);

      col *= mix(1.0, smoothstep(0.85, 0.25, length(c)), 0.6);
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};
