/* ====================================================================
   Light shafts — volumetric beam cones for sun & moon.

   Each shaft is a tapered cylinder (apex at the sun/moon, base on the
   ground) that the shared lighting system drives every frame. The
   shader draws streaked god-ray bands with fbm noise and soft edge
   falloff, additive-blended, depthWrite false so it reads as light
   passing through the cloud layer.
   ================================================================= */
import * as THREE from 'three';
import { makeMaterial } from './library.js';

/* Streaked-ray fragment shader. vLocal is the local position of the
   cone (0 at apex, 1 at base, y-axis = travel direction). */
function makeShaftMaterial(shared, { tint = 0xffe0a8, glow = 0xffe0a8 } = {}) {
  const extras = {
    uTintColor: { value: new THREE.Color(tint) },
    uHaloColor: { value: new THREE.Color(glow) },
    uIntensity: { value: 0.0 },
    uStreak: { value: 0.9 },
    uOpacity: { value: 0.0 },
  };
  return makeMaterial({
    shared,
    extras,
    vertexShader: /* glsl */`
      varying vec3 vLocal;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      uniform float uTime;
      void main() {
        vLocal = position;
        vNormal = normal;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vec4 mv = viewMatrix * wp;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */`
      varying vec3 vLocal;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      uniform vec3 uTintColor;
      uniform vec3 uHaloColor;
      uniform float uIntensity;
      uniform float uStreak;
      uniform float uOpacity;
      uniform float uTime;
      void main() {
        // travel progress 0 (apex/sun) .. 1 (base/ground)
        float prog = clamp(vLocal.y, 0.0, 1.0);
        // azimuth angle around the cone axis — use periodic sin/cos so
        // the noise input is continuous across the seam at atan(±π)
        float ang = atan(vLocal.z, vLocal.x);
        float streaks = fbm(vec2(sin(ang) * 2.2 + prog * 3.0, cos(ang) * 2.2 + prog * 5.0 - uTime * 0.35), 3);
        float bands = smoothstep(0.22, 0.68, streaks);
        // soft falloff: brighter near apex/sky, fading toward the ground
        float falloff = (1.0 - prog) * (1.0 - prog) * 0.9 + 0.25;
        // edge fade around the silhouette: dim the rim
        float r = length(vLocal.xz);
        float rim = smoothstep(0.0, 1.0, 1.0 - r);
        // Beam color driven by the shaft's own intensity/opacity, not the shared block
        vec3 col = mix(uTintColor, uHaloColor, 0.5);
        col = col * uIntensity;
        float alpha = bands * falloff * rim * uOpacity * 1.6;
        // gentle breathing with time
        alpha *= 0.85 + 0.15 * sin(uTime * 0.9 + prog * 6.0);
        gl_FragColor = vec4(col * (0.6 + 0.4 * bands), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    renderOrder: 12.4,
  });
}

/* Tapered beam cone: apex at y=0 (sun/moon side), base at y=1 (ground).
   Local +Y axis aligns with the travel direction (sun/moon -> ground). */
export function makeShaftCone() {
  // Normalized unit beam cone: apex (small radius) at vLocal.y=0, base
  // (large radius) at vLocal.y=1, radius in [0.14, 1.0], open-ended.
  const geo = new THREE.CylinderGeometry(0.14, 1.0, 1, 24, 14, true);
  geo.translate(0, 0.5, 0);
  // small radius (apex) at y=1 -> flip so apex sits at y=0
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, 1.0 - pos.getY(i));
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/* Build a shaft mesh: one cone, oriented from the apex (sky) to the base
   (ground). The mesh is re-oriented each frame in updateShaftCone(). */
export function makeShaft(shared, { tint, glow, height = 400, baseRadius = 110 } = {}) {
  const geo = makeShaftCone();
  const mat = makeShaftMaterial(shared, { tint, glow });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 12.4;
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.userData = { height, baseRadius, mat };
  return mesh;
}

/* Position/orient one shaft: apex at `apexDistance` along the lightDir,
   base reaching the ground plane. `prog` = 1 - (height/apexDistance) style
   handled in the shader via vLocal. */
export function updateShaftCone(mesh, lightDir, apexDistance = 420, height = 420) {
  if (!mesh) return;
  const u = mesh.userData;
  const dir = lightDir.clone().normalize(); // ground -> sun/moon
  // travel direction (sun/moon -> ground)
  const travel = dir.clone().negate();
  // apex sits along the light direction near the dome
  const apex = dir.clone().multiplyScalar(apexDistance);
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), travel);
  mesh.quaternion.copy(quat);
  mesh.position.copy(apex);
  // scale the unit cone so its base reaches the ground plane
  const travelY = travel.y;
  let h = Math.abs(apex.y / travelY);
  if (!(h > 0) || !isFinite(h)) h = height;
  h = Math.min(h, 760);
  mesh.scale.set(u.baseRadius, h, u.baseRadius);
}

/* Apply a shaft's per-frame shader intensity/opacity. */
export function updateShaftMaterial(mesh, { intensity = 0, opacity = 0, streak = 0.9 } = {}) {
  if (!mesh || !mesh.userData) return;
  const mat = mesh.userData.mat;
  if (mat.uniforms.uIntensity) mat.uniforms.uIntensity.value = intensity;
  if (mat.uniforms.uOpacity) mat.uniforms.uOpacity.value = opacity;
  if (mat.uniforms.uStreak) mat.uniforms.uStreak.value = streak;
}
