/* ====================================================================
   Lighting — the single driver for the shared lighting block.

   - update(settings, dt): mutates the shared uniforms from engine state
     (sun/moon dir, color, intensity, elevation, moon phase, time)
   - lightningStrike(x, z, intensity): sets uFlash/uStrikePos so every
     shader reacts consistently; decays over ~0.35s
   ================================================================= */
import * as THREE from 'three';
import { makeSharedLighting } from './library.js';

export class Lighting {
  constructor() {
    this.shared = makeSharedLighting();
    this.time = 0;
    // lightning state
    this.flash = 0;
    this.strikePos = new THREE.Vector3(0, 0, 0);
    this.strikeStrength = 0;
    this.strikeFlashTime = 0;
  }

  /* Called every frame from the Sky update. */
  update(settings, dt = 0) {
    this.time += dt;
    const u = this.shared;
    u.uTime.value = this.time;

    const elev = settings.elevation ?? 45;
    const visibility = settings.visibility ?? 1;
    const day = settings.day ?? 1;
    const moonVisibility = settings.moonVisibility ?? 0;
    const phase = settings.moonPhase ?? 1;

    u.uElevation.value = elev;
    u.uSunDir.value.copy(settings.sunDir ?? new THREE.Vector3(0, 1, 0)).normalize();
    u.uSunColor.value.copy(settings.sunColor ?? new THREE.Color(0xfff2d8));
    u.uSunIntensity.value = (settings.sunIntensity ?? 1.0) * visibility;
    u.uMoonDir.value.copy(settings.moonDir ?? new THREE.Vector3(0, 1, 0)).normalize();
    u.uMoonColor.value.copy(settings.moonColor ?? new THREE.Color(0x9fb8e0));
    u.uMoonIntensity.value = (settings.moonIntensity ?? 0.0) * moonVisibility;
    u.uMoonPhase.value = phase;

    // decay lightning flash
    if (this.strikeFlashTime > 0) {
      this.strikeFlashTime -= dt;
      const t = Math.max(0, this.strikeFlashTime) / 0.75;
      this.flash = Math.max(0, t);
      this.strikeStrength = Math.pow(Math.max(0, t), 0.6);
    } else {
      this.flash = 0;
      this.strikeStrength = 0;
    }
    u.uFlash.value = this.flash;
    u.uStrikeStrength.value = this.strikeStrength;
    u.uStrikePos.value.copy(this.strikePos);
  }

  /* Trigger a lightning strike — called by weather.js on an impact. */
  lightningStrike(x, z, intensity = 1.0) {
    this.strikePos.set(x, 0, z);
    this.flash = 1.0;
    this.strikeStrength = 1.0;
    this.strikeFlashTime = 0.75;
    this.shared.uFlash.value = 1.0;
    this.shared.uStrikeStrength.value = 1.0;
    this.shared.uStrikePos.value.copy(this.strikePos);
  }
}
