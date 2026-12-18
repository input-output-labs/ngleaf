import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import '@babylonjs/core/Rendering/outlineRenderer';
import { Scene } from '@babylonjs/core/scene';
import { EntityMetadataOptions, isHeldNode } from './abstract-entity';
import { AnimationClip } from './animation-command';
import { MovableEntity } from './movable-entity';
import { materialHint, sharedMaterial } from './scene-palette';
import { setPooledHidden } from './shared-thin';
import { Vec3 } from './vec3';

export const CARGO_KINDS = [
  { id: 'palette', label: 'Pallet' },
  { id: 'bac', label: 'Bin' },
  { id: 'carton', label: 'Box' },
  { id: 'tonneau', label: 'Barrel' },
] as const;

export type CargoKind = (typeof CARGO_KINDS)[number]['id'];

export interface CargoEntityOptions extends EntityMetadataOptions {
  id?: string;
  name?: string;
  kind?: CargoKind;
  position?: Vec3;
  rotation?: Vec3;
}

const DEFAULT_KIND: CargoKind = 'palette';

export class CargoEntity extends MovableEntity {
  private name: string;
  private kind: CargoKind;
  private root: TransformNode | null = null;
  private surfaces: StandardMaterial[] = [];

  constructor(options: CargoEntityOptions = {}) {
    super(options);
    this.kind = resolveKind(options.kind);
    this.name = options.name?.trim() || kindLabel(this.kind);
    if (options.position) {
      this.setPosition(options.position.x, options.position.y, options.position.z);
    }
    if (options.rotation) {
      this.setRotation(options.rotation.x, options.rotation.y, options.rotation.z);
    }
  }

  isPortable(): boolean {
    return true;
  }

  getName(): string {
    return this.name;
  }

  getKind(): CargoKind {
    return this.kind;
  }

  setKind(kind: CargoKind): this {
    const next = resolveKind(kind);
    if (next === this.kind) {
      return this;
    }
    this.kind = next;
    this.rebuild();
    return this;
  }

  protected createNode(scene: Scene): TransformNode {
    this.root = new TransformNode(this.id, scene);
    this.spawnBody(scene, true);
    return this.root;
  }

  protected onDetached(): void {
    this.root = null;
    this.surfaces = [];
    super.onDetached();
  }

  protected clips(): AnimationClip[] {
    return [{
      id: 'basculer',
      name: 'Tip',
      duration: 1.6,
      apply: (temps) => this.tilt('z', Math.sin(temps * Math.PI * 2 / 1.6) * 0.35),
      release: () => this.restorePose(),
    }];
  }

  protected getSpeed(): number {
    return 1.2;
  }

  protected getTurnRate(): number {
    return 2;
  }

  protected applyHighlight(node: TransformNode, highlighted: boolean): void {
    const scene = node.getScene();
    if (!highlighted) {
      this.disposeOutline();
      setPooledHidden(scene, this.id, false);
      return;
    }
    setPooledHidden(scene, this.id, true);
    if (!this.hasOutline()) {
      this.spawnBody(scene, false);
    }
    for (const mesh of node.getChildMeshes()) {
      if (!(mesh.metadata as { outline?: boolean } | null)?.outline) {
        continue;
      }
      mesh.renderOutline = true;
      mesh.outlineColor = new Color3(1, 0.54, 0);
      mesh.outlineWidth = 0.02;
    }
  }

  /** The shared cargo, or a private copy used only while it is selected. */
  private spawnBody(scene: Scene, pool: boolean): void {
    if (!this.root) {
      return;
    }
    const before = new Set(this.root.getChildMeshes());
    this.build(scene);
    for (const mesh of this.root.getChildMeshes()) {
      if (before.has(mesh) || isHeldNode(mesh, this.id)) {
        continue;
      }
      if (pool) {
        mesh.metadata = { pool: true, unit: true };
        mesh.isVisible = !this.isHighlighted;
      } else {
        mesh.metadata = { outline: true };
      }
    }
  }

  private disposeOutline(): void {
    if (!this.root) {
      return;
    }
    for (const mesh of [...this.root.getChildMeshes()]) {
      if ((mesh.metadata as { outline?: boolean } | null)?.outline) {
        mesh.dispose(false, false);
      }
    }
  }

  private hasOutline(): boolean {
    return this.root?.getChildMeshes().some(
      (mesh) => (mesh.metadata as { outline?: boolean } | null)?.outline,
    ) ?? false;
  }

  private rebuild(): void {
    if (!this.root) {
      return;
    }
    this.forgetDetails();
    const scene = this.root.getScene();
    for (const child of [...this.root.getChildren()]) {
      if (isHeldNode(child, this.id)) {
        continue;
      }
      child.dispose(false, false);
    }
    this.surfaces = [];
    this.spawnBody(scene, true);
    if (this.isHighlighted) {
      this.applyHighlight(this.root, true);
    }
  }

  private build(scene: Scene): void {
    if (!this.root) {
      return;
    }
    const paint = (suffix: string, color: string) => sharedMaterial(scene, color, materialHint(suffix));
    const box = (name: string, width: number, height: number, depth: number, x: number, y: number, z: number, color: string) => {
      const mesh = MeshBuilder.CreateBox(`${this.id}-${name}`, { width: 1, height: 1, depth: 1 }, scene);
      mesh.parent = this.root;
      mesh.position.set(x, y, z);
      mesh.scaling.set(width, height, depth);
      mesh.material = paint(name, color);
      return mesh;
    };
    const cylinder = (name: string, diameter: number, height: number, y: number, color: string) => {
      const mesh = MeshBuilder.CreateCylinder(`${this.id}-${name}`, {
        diameter: 1,
        height: 1,
        tessellation: 24,
      }, scene);
      mesh.parent = this.root;
      mesh.position.y = y;
      mesh.scaling.set(diameter, height, diameter);
      mesh.material = paint(name, color);
      return mesh;
    };
    if (this.kind === 'palette') {
      const wood = '#C4A574';
      const dark = '#8D6A43';
      for (let index = 0; index < 5; index += 1) {
        box(`plank-${index}`, 1.2, 0.03, 0.1, 0, 0.12, -0.32 + index * 0.16, index % 2 === 0 ? wood : dark);
      }
      for (const z of [-0.28, 0, 0.28]) {
        box(`block-${z}`, 0.12, 0.09, 0.1, -0.45, 0.055, z, dark);
        box(`block-b-${z}`, 0.12, 0.09, 0.1, 0, 0.055, z, dark);
        box(`block-c-${z}`, 0.12, 0.09, 0.1, 0.45, 0.055, z, dark);
      }
      return;
    }
    if (this.kind === 'bac') {
      const blue = '#2C5F8A';
      box('floor', 0.62, 0.03, 0.42, 0, 0.03, 0, blue);
      box('side-a', 0.62, 0.24, 0.03, 0, 0.15, 0.2, blue);
      box('side-b', 0.62, 0.24, 0.03, 0, 0.15, -0.2, blue);
      box('end-a', 0.03, 0.24, 0.36, 0.3, 0.15, 0, '#1C3358');
      box('end-b', 0.03, 0.24, 0.36, -0.3, 0.15, 0, '#1C3358');
      return;
    }
    if (this.kind === 'tonneau') {
      cylinder('corps', 0.58, 0.9, 0.45, '#1F4E89');
      for (const y of [0.22, 0.7]) {
        cylinder(`cercle-${y}`, 0.63, 0.05, y, '#24282C');
      }
      return;
    }
    box('body', 0.48, 0.4, 0.4, 0, 0.2, 0, '#C48A4A');
    box('tape', 0.5, 0.06, 0.08, 0, 0.4, 0, '#E8D7A8');
  }
}

function kindLabel(kind: CargoKind): string {
  return CARGO_KINDS.find((entry) => entry.id === kind)?.label ?? 'Stock';
}

function resolveKind(value: CargoKind | undefined): CargoKind {
  const kind = value ?? DEFAULT_KIND;
  if (!CARGO_KINDS.some((entry) => entry.id === kind)) {
    throw new Error(`Unknown cargo kind "${kind}".`);
  }
  return kind;
}
