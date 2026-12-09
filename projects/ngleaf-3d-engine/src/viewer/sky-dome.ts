import { Color3 } from '@babylonjs/core/Maths/math.color';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Scene } from '@babylonjs/core/scene';
import type { BiomeId } from '../entities/scene-file';

export interface SkyGradient {
  zenith: Color3;
  horizon: Color3;
}

/** A fixed inward sphere at the origin. Its colors follow the biome and the time of day. */
export class SkyDome {
  private readonly mesh: Mesh;
  private readonly material: ShaderMaterial;

  constructor(scene: Scene) {
    this.material = new ShaderMaterial('skydome', scene, {
      vertexSource: VERTEX,
      fragmentSource: FRAGMENT,
    }, {
      attributes: ['position'],
      uniforms: ['worldViewProjection', 'zenith', 'horizon'],
    });
    this.material.backFaceCulling = false;
    this.mesh = MeshBuilder.CreateSphere('skydome', {
      diameter: 4000,
      segments: 32,
      sideOrientation: Mesh.BACKSIDE,
    }, scene);
    this.mesh.material = this.material;
    this.mesh.position.set(0, 0, 0);
    this.mesh.infiniteDistance = false;
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.setGradient(skyGradient(null, 1, 1));
  }

  setGradient(gradient: SkyGradient): void {
    this.material.setColor3('zenith', gradient.zenith);
    this.material.setColor3('horizon', gradient.horizon);
  }

  dispose(): void {
    this.mesh.dispose(false, false);
    this.material.dispose();
  }
}

/** Zenith and horizon for the current biome, noon light, and sun height. */
export function skyGradient(biome: BiomeId | null, daylight: number, elevation: number): SkyGradient {
  const palette = PALETTES[biome ?? 'campagne'];
  const day = clamp01(daylight);
  const high = clamp01(elevation * 1.35);
  const zenith = Color3.Lerp(palette.nightZenith, Color3.Lerp(palette.sunsetZenith, palette.zenith, high), day);
  const horizon = Color3.Lerp(palette.nightHorizon, Color3.Lerp(palette.sunset, palette.horizon, high), day);
  return { zenith, horizon };
}

interface SkyPalette {
  zenith: Color3;
  horizon: Color3;
  sunset: Color3;
  sunsetZenith: Color3;
  nightZenith: Color3;
  nightHorizon: Color3;
}

const NIGHT_ZENITH = new Color3(0.05, 0.07, 0.14);
const NIGHT_HORIZON = new Color3(0.1, 0.12, 0.2);

const PALETTES: Record<BiomeId, SkyPalette> = {
  campagne: {
    zenith: new Color3(0.45, 0.7, 0.92),
    horizon: new Color3(0.9, 0.88, 0.76),
    sunset: new Color3(0.95, 0.58, 0.32),
    sunsetZenith: new Color3(0.55, 0.48, 0.72),
    nightZenith: NIGHT_ZENITH,
    nightHorizon: NIGHT_HORIZON,
  },
  foret: {
    zenith: new Color3(0.32, 0.55, 0.62),
    horizon: new Color3(0.72, 0.8, 0.68),
    sunset: new Color3(0.86, 0.5, 0.32),
    sunsetZenith: new Color3(0.4, 0.42, 0.55),
    nightZenith: new Color3(0.04, 0.07, 0.1),
    nightHorizon: new Color3(0.08, 0.12, 0.14),
  },
  desert: {
    zenith: new Color3(0.42, 0.68, 0.9),
    horizon: new Color3(0.94, 0.78, 0.5),
    sunset: new Color3(0.95, 0.48, 0.22),
    sunsetZenith: new Color3(0.72, 0.42, 0.38),
    nightZenith: new Color3(0.08, 0.06, 0.14),
    nightHorizon: new Color3(0.18, 0.1, 0.12),
  },
  plage: {
    zenith: new Color3(0.28, 0.62, 0.9),
    horizon: new Color3(0.75, 0.88, 0.92),
    sunset: new Color3(0.96, 0.62, 0.42),
    sunsetZenith: new Color3(0.45, 0.42, 0.7),
    nightZenith: new Color3(0.04, 0.08, 0.16),
    nightHorizon: new Color3(0.08, 0.14, 0.22),
  },
  ville: {
    zenith: new Color3(0.5, 0.58, 0.68),
    horizon: new Color3(0.75, 0.72, 0.68),
    sunset: new Color3(0.82, 0.5, 0.38),
    sunsetZenith: new Color3(0.42, 0.4, 0.5),
    nightZenith: new Color3(0.06, 0.07, 0.1),
    nightHorizon: new Color3(0.14, 0.13, 0.14),
  },
};

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

const VERTEX = `
precision highp float;
attribute vec3 position;
uniform mat4 worldViewProjection;
varying vec3 vDirection;
void main() {
  vDirection = position;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}
`;

const FRAGMENT = `
precision highp float;
varying vec3 vDirection;
uniform vec3 zenith;
uniform vec3 horizon;
void main() {
  float height = normalize(vDirection).y;
  float sky = smoothstep(-0.08, 0.72, height);
  vec3 color = mix(horizon, zenith, sky);
  float band = exp(-pow(height * 5.5, 2.0));
  color = mix(color, horizon, band * 0.45);
  gl_FragColor = vec4(color, 1.0);
}
`;
