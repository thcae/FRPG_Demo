/* ====================================================================
   Day sky shader — procedural Polaris glint.
   No canvas textures: everything is computed in-shader.
   ================================================================= */
import * as THREE from 'three';
import { makeMaterial } from './library.js';

export function makeDaySkyMaterial(shared, { opacity = 0.16 } = {}) {
  const extras = {
    uPolaris: { value: 0.7 },
    uOpacity: { value: opacity },
  };
  return makeMaterial({
    shared,
    extras,
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */`
      varying vec3 vDir;
      uniform float uPolaris;
      uniform float uOpacity;
      uniform vec3 uSunDir;
      uniform vec3 uMoonDir;
      uniform vec3 uSunColor;
      uniform float uTime;
      uniform float uFlash;
      uniform vec3 uStrikePos;
      uniform float uStrikeStrength;
      void main() {
        vec3 dir = normalize(vDir);

        // Polaris: fixed bright glint just under the zenith
        vec3 polarisDir = normalize(vec3(0.0, 0.92, 0.22));
        float dp = distance(dir, polarisDir);
        vec3 axis1 = normalize(cross(polarisDir, vec3(0.0, 1.0, 0.0)));
        vec3 axis2 = normalize(cross(polarisDir, axis1));
        vec3 rel = dir - polarisDir;
        float u = dot(rel, axis1);
        float v = dot(rel, axis2);
        float core = (1.0 - smoothstep(0.010, 0.030, abs(u))) * (1.0 - smoothstep(0.010, 0.030, abs(v)));
        float glint = (1.0 - smoothstep(0.004, 0.035, abs(u))) * (1.0 - smoothstep(0.02, 0.22, abs(v)))
                    + (1.0 - smoothstep(0.004, 0.035, abs(v))) * (1.0 - smoothstep(0.02, 0.22, abs(u)));
        float halo = exp(-dp * dp * 120.0) * 0.9;
        float twinkle = 0.85 + 0.15 * sin(uTime * 1.6 + dp * 40.0);
        vec3 polaris = vec3(1.00, 0.92, 0.74) * (core * 1.6 + glint * 0.6 + halo * 0.5) * uPolaris * twinkle;

        // fade glint near the sun and moon (same occlusion as night)
        float cosS = dot(dir, normalize(uSunDir));
        float cosM = dot(dir, normalize(uMoonDir));
        float occ = (1.0 - smoothstep(0.95, 0.99, cosS))
                  * (1.0 - smoothstep(0.95, 0.99, cosM));
        polaris *= occ;

        // horizon fade: keep Polaris in the upper sky
        float horizFade = smoothstep(-0.02, 0.18, dir.y);
        polaris *= horizFade;

        // lightning: soft glow rising from the strike point
        vec3 strikeDir = normalize(vec3(uStrikePos.x, 380.0, uStrikePos.z));
        float strikeCos = dot(dir, strikeDir);
        float strikeGlow = exp(-pow(max(0.0, 1.0 - strikeCos), 2.0) * 26.0) * uStrikeStrength;
        polaris += (uSunColor * 0.35 + vec3(0.30, 0.38, 0.55)) * uFlash * 0.35
                 * (0.35 + 0.65 * strikeGlow)
                 + uSunColor * strikeGlow * 0.5;

        gl_FragColor = vec4(polaris, uOpacity);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    renderOrder: 9,
  });
}
