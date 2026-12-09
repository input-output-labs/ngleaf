import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import '@babylonjs/core/Rendering/outlineRenderer';
import { Scene } from '@babylonjs/core/scene';
import { AbstractEntity, EntityMetadataOptions } from './abstract-entity';
import { AnimationClip } from './animation-command';
import { Vec3 } from './vec3';

export interface CubeEntityOptions extends EntityMetadataOptions {
  id?: string;
  size?: number;
  color?: string;
  position?: Vec3;
  rotation?: Vec3;
}

const DEFAULT_COLOR = '#3D7EFF';
const DEFAULT_SIZE = 1;

export class CubeEntity extends AbstractEntity {
  private size: number;
  private color: string;
  private mesh: Mesh | null = null;
  private material: StandardMaterial | null = null;

  constructor(options: CubeEntityOptions = {}) {
    super(options);
    this.size = options.size ?? DEFAULT_SIZE;
    if (!(this.size > 0)) {
      throw new Error('Cube size must be greater than 0');
    }
    this.color = normalizeHex(options.color ?? DEFAULT_COLOR);
    if (options.position) {
      this.setPosition(options.position.x, options.position.y, options.position.z);
    }
    if (options.rotation) {
      this.setRotation(options.rotation.x, options.rotation.y, options.rotation.z);
    }
  }

  setSize(size: number): this {
    if (!(size > 0)) {
      throw new Error('Cube size must be greater than 0');
    }
    this.size = size;
    this.mesh?.scaling.setAll(size);
    return this;
  }

  setColor(color: string): this {
    this.color = normalizeHex(color);
    if (this.material) {
      this.material.diffuseColor = Color3.FromHexString(this.color);
      this.material.emissiveColor = this.isHighlighted ? this.highlightColor() : Color3.Black();
    }
    return this;
  }

  isPortable(): boolean {
    return true;
  }

  getSize(): number {
    return this.size;
  }

  getColor(): string {
    return this.color;
  }

  protected createNode(scene: Scene): Mesh {
    const mesh = MeshBuilder.CreateBox(this.id, { size: 1 }, scene);
    mesh.scaling.setAll(this.size);

    const material = new StandardMaterial(`${this.id}-material`, scene);
    material.diffuseColor = Color3.FromHexString(this.color);
    material.specularColor = new Color3(0.08, 0.08, 0.08);
    mesh.material = material;

    this.mesh = mesh;
    this.material = material;
    return mesh;
  }

  protected applyHighlight(node: TransformNode, highlighted: boolean): void {
    if (!(node instanceof AbstractMesh)) {
      return;
    }
    node.renderOutline = highlighted;
    node.outlineColor = new Color3(1, 0.54, 0);
    node.outlineWidth = 0.06;
    if (this.material) {
      this.material.emissiveColor = highlighted ? this.highlightColor() : Color3.Black();
    }
  }

  protected clips(): AnimationClip[] {
    return [{
      id: 'tourner',
      name: 'Spin',
      duration: 2,
      apply: (temps) => this.tilt('y', temps * Math.PI),
      release: () => this.restorePose(),
    }];
  }

  protected onDetached(): void {
    this.mesh = null;
    this.material = null;
  }

  private highlightColor(): Color3 {
    return Color3.FromHexString(this.color).scale(0.45);
  }
}

function normalizeHex(color: string): string {
  const value = color.trim();
  const withHash = value.startsWith('#') ? value : `#${value}`;
  if (/^#[0-9a-fA-F]{3}$/.test(withHash)) {
    const red = withHash[1];
    const green = withHash[2];
    const blue = withHash[3];
    return `#${red}${red}${green}${green}${blue}${blue}`.toUpperCase();
  }
  if (/^#[0-9a-fA-F]{6}$/.test(withHash)) {
    return withHash.toUpperCase();
  }
  throw new Error(`Invalid color "${color}". Expected #RGB or #RRGGBB.`);
}
