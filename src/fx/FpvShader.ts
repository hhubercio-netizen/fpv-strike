import * as THREE from 'three';

/**
 * Analogowy obraz FPV (PAL/600TVL):
 * - minimalnie "chunky" kwantyzacja pikseli i lekki rozjazd chrominancji,
 * - dystorsja obiektywu szerokokątnego, linie przeplotu,
 * - zakłócenia zasięgu (śnieg + zrywanie linii) oraz zakłócenia WRE (pasy RF).
 */
export const FpvShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    time: { value: 0 },
    noise: { value: 0 },
    jam: { value: 0 },
    chunky: { value: 1.0 },
    thermal: { value: 0.0 },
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
    uniform float jam;
    uniform float chunky;
    uniform float thermal;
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

      // Dystorsja szerokokątnego obiektywu FPV (mocniejsza przy trybie FPV)
      float distAmt = mix(0.06, 0.22, chunky);
      vec2 uv = 0.5 + c * (1.0 - distAmt * 0.45 + distAmt * r2);

      // Poza kadrem obiektywu = czarny brzeg
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
        gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
        return;
      }

      // Minimalnie "chunky" rozdzielczość analogowej kamery (~560x325, a w termowizji ~480x290)
      if (chunky > 0.5) {
        vec2 grid = thermal > 0.5 ? vec2(480.0, 290.0) : vec2(560.0, 325.0);
        uv = (floor(uv * grid) + 0.5) / grid;
      }

      float n = clamp(noise, 0.0, 1.0);
      float j = clamp(jam, 0.0, 1.0);
      float totalN = clamp(max(n, j * 0.9), 0.0, 1.0);

      float frame = floor(time * 28.0);
      float line = floor(uv.y * 288.0);

      // Zrywanie linii poziomych (sync tear)
      float tearSel = step(1.0 - totalN * 0.65, hash(vec2(line * 0.37, frame)));
      uv.x += (hash(vec2(line, frame + 7.0)) - 0.5) * 0.11 * totalN * tearSel;

      // Falowanie od WRE (charakterystyczne pasy RF)
      float jamWave = sin(uv.y * 95.0 - time * 26.0) * 0.012 * j;
      uv.x += jamWave + sin(uv.y * 35.0 + time * 3.0) * 0.0009 * chunky;

      // Aberracja chromatyczna + analogowe rozmycie chrominancji
      float ca = (0.002 + 0.006 * totalN) * mix(0.4, 1.0, chunky);
      vec3 col;
      col.r = texture2D(tDiffuse, uv + vec2(ca, 0.0)).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - vec2(ca * 1.2, 0.0)).b;

      // Tryby obrazu: 0 = kolor analogowy, 1 = TERMOWIZJA (White-Hot), 2 = NOKTOWIZJA (zielone NVG)
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      if (thermal > 1.5) {
        // Noktowizja NVG: mocne wzmocnienie światła w zieleni, wyraźny teren i niebo
        float nvg = clamp(pow(lum * 3.4, 0.72), 0.0, 1.0);
        col = vec3(nvg * 0.25, nvg * 1.05, nvg * 0.35);
      } else if (thermal > 0.5) {
        // Termowizja White-Hot (FLIR): wyraźny teren/drzewa/budynki w szarościach + gorące silniki czysta biel
        float boosted = clamp(pow(lum * 2.35, 0.78), 0.0, 1.0);
        // Rozciągnięcie kontrastu tak, by niebo było ciemne, teren dobrze widoczny, a cele (lum > 0.55) oślepiająco białe
        float hot = smoothstep(0.55, 0.88, lum);
        vec3 base = mix(vec3(0.04, 0.06, 0.08), vec3(0.62, 0.66, 0.7), boosted);
        col = mix(base, vec3(1.0, 1.0, 0.98), hot);
      } else {
        col = mix(vec3(lum), col, (1.18 - 0.78 * totalN));
        col = clamp((col - 0.03) * 1.08, 0.0, 1.0);
      }

      // Linie przeplotu (scanlines) + rolling bar
      float scan = 0.93 + 0.07 * sin(vUv.y * 310.0 * 3.14159);
      float rollBar = 1.0 - 0.04 * exp(-pow(fract(vUv.y - time * 0.18) - 0.5, 2.0) * 80.0);
      col *= mix(1.0, scan * rollBar, chunky);

      // Śnieg analogowy (delikatniejszy w termo/NVG, żeby nie zakrywał ciemnego tła)
      vec2 noiseUv = chunky > 0.5 ? floor(vUv * vec2(480.0, 270.0)) : vUv * resolution;
      float s = hash(noiseUv + vec2(time * 61.0, time * 37.0));
      float baseGrain = thermal > 0.5 ? 0.015 : 0.04;
      float snow = baseGrain * chunky + (1.0 - baseGrain) * totalN * totalN;
      col = mix(col, vec3(s * 0.92), snow);

      // Zakłócenia WRE: kolorowe i białe pasy poziome
      float jamBand = step(0.86 - j * 0.45, hash(vec2(floor(line * 0.25), frame * 1.7)));
      col = mix(col, vec3(s * 0.95, s * 0.65, s), jamBand * max(n, j));

      // Winieta gogli FPV
      col *= mix(1.0, smoothstep(0.82, 0.22, length(c)), 0.7 * chunky);
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};
