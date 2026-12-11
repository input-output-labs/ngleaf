import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import '@babylonjs/core/Rendering/outlineRenderer';
import { Scene } from '@babylonjs/core/scene';
import { AbstractEntity, EntityMetadataOptions } from './abstract-entity';
import { AnimationClip } from './animation-command';
import { sharedMaterial } from './scene-palette';
import { setPooledHidden } from './shared-thin';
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
  private root: TransformNode | null = null;
  private body: Mesh | null = null;
  private outline: Mesh | null = null;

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
    this.refreshBody();
    return this;
  }

  setColor(color: string): this {
    this.color = normalizeHex(color);
    this.refreshBody();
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

  protected createNode(scene: Scene): TransformNode {
    const root = new TransformNode(this.id, scene);
    this.root = root;
    this.body = this.makeBody(scene);
    this.body.parent = root;
    return root;
  }

  protected applyHighlight(_node: TransformNode, highlighted: boolean): void {
    this.clearOutline();
    const root = this.root;
    if (!root) {
      return;
    }
    const scene = root.getScene();
    setPooledHidden(scene, this.id, highlighted);
    if (!highlighted) {
      return;
    }
    const mesh = MeshBuilder.CreateBox(`${this.id}-outline`, { size: 1 }, scene);
    mesh.parent = root;
    mesh.scaling.setAll(this.size);
    mesh.material = sharedMaterial(scene, this.color);
    mesh.renderOutline = true;
    mesh.outlineColor = new Color3(1, 0.54, 0);
    mesh.outlineWidth = 0.06;
    this.outline = mesh;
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
    this.clearOutline();
    this.body = null;
    this.root = null;
  }

  private refreshBody(): void {
    const root = this.root;
    if (!root) {
      return;
    }
    const scene = root.getScene();
    this.forgetDetails();
    const mine = this.body && !this.body.isDisposed() && this.body.parent === root;
    if (mine && this.body) {
      this.body.scaling.setAll(this.size);
      this.body.material = sharedMaterial(scene, this.color);
    } else {
      this.body = this.makeBody(scene);
      this.body.parent = root;
    }
    if (this.outline && !this.outline.isDisposed()) {
      this.outline.scaling.setAll(this.size);
      this.outline.material = sharedMaterial(scene, this.color);
      setPooledHidden(scene, this.id, true);
    }
  }

  /** Unit box. The pool turns every cube of one colour into one thin-instance mesh. */
  private makeBody(scene: Scene): Mesh {
    const mesh = MeshBuilder.CreateBox(`${this.id}-body`, { size: 1 }, scene);
    mesh.scaling.setAll(this.size);
    mesh.material = sharedMaterial(scene, this.color);
    mesh.metadata = { pool: true };
    return mesh;
  }

  private clearOutline(): void {
    const scene = this.root?.getScene();
    if (scene) {
      setPooledHidden(scene, this.id, false);
    }
    if (this.outline && !this.outline.isDisposed()) {
      this.outline.dispose(false, false);
    }
    this.outline = null;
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
