import { Color3 } from '@babylonjs/core/Maths/math.color';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { ShaderLanguage } from '@babylonjs/core/Materials/shaderLanguage';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';

/**
 * Breaks the tile that remains once a ground is far enough for its detail to shrink
 * into a few pixels. Up close the tile stays. Farther away it fades into a broad
 * shade read from the world position, so a field does not show a grid.
 */
const averages = new WeakMap<StandardMaterial, Color3>();

export function attachGroundMacro(material: StandardMaterial, average: Color3): void {
  averages.set(material, average);
  new GroundMacroPlugin(material, average);
}

/** The clone keeps the same far colour as the texture it shares. */
export function copyGroundMacro(source: StandardMaterial, target: StandardMaterial): void {
  const average = averages.get(source);
  if (average) {
    attachGroundMacro(target, average);
  }
}

class GroundMacroPlugin extends MaterialPluginBase {
  constructor(
    material: StandardMaterial,
    private readonly average: Color3,
  ) {
    super(material, 'GroundMacro', 200, {}, true, true);
  }

  isCompatible(shaderLanguage: ShaderLanguage): boolean {
    return shaderLanguage === ShaderLanguage.GLSL;
  }

  getUniforms(): {
    ubo: Array<{ name: string; size: number; type: string }>;
    fragment: string;
  } {
    return {
      ubo: [{ name: 'groundMacroAverage', size: 3, type: 'vec3' }],
      fragment: 'uniform vec3 groundMacroAverage;',
    };
  }

  bindForSubMesh(uniformBuffer: UniformBuffer): void {
    uniformBuffer.updateColor3('groundMacroAverage', this.average);
  }

  getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType !== 'fragment') {
      return null;
    }
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
        float groundMacroHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float groundMacroValue(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(groundMacroHash(i), groundMacroHash(i + vec2(1.0, 0.0)), f.x),
            mix(groundMacroHash(i + vec2(0.0, 1.0)), groundMacroHash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }
        float groundMacroNoise(vec2 world) {
          float broad = groundMacroValue(world / 140.0);
          float mid = groundMacroValue(world / 46.0);
          return broad * 0.65 + mid * 0.35;
        }
      `,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
        #ifdef DIFFUSE
          float groundSpan = max(length(dFdx(vPositionW.xz)), length(dFdy(vPositionW.xz)));
          float groundFar = smoothstep(0.08, 0.22, groundSpan);
          float groundShade = mix(0.78, 1.22, groundMacroNoise(vPositionW.xz));
          baseColor.rgb = mix(baseColor.rgb * mix(1.0, groundShade, 0.35), groundMacroAverage * groundShade, groundFar);
        #endif
      `,
    };
  }
}
