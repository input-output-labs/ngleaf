import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import '@babylonjs/core/Rendering/outlineRenderer';
import { Scene } from '@babylonjs/core/scene';
import { AbstractEntity, EntityMetadataOptions, isHeldNode } from './abstract-entity';
import { GROUND_MATERIALS, GroundMaterialId, groundMaterial } from './ground-material';
import { bindGround } from './scene-palette';
import { Vec3 } from './vec3';

export interface GroundEntityOptions extends EntityMetadataOptions {
  id?: string;
  name?: string;
  width?: number;
  depth?: number;
  material?: GroundMaterialId;
  zIndex?: number;
  position?: Vec3;
  rotation?: Vec3;
}

const DEFAULT_WIDTH = 40;
const DEFAULT_DEPTH = 40;
const DEFAULT_MATERIAL: GroundMaterialId = 'goudron';

export class GroundEntity extends AbstractEntity {
  private readonly name: string;
  private width: number;
  private depth: number;
  private materialId: GroundMaterialId;
  private zIndex: number;
  private root: TransformNode | null = null;
  private mesh: Mesh | null = null;

  constructor(options: GroundEntityOptions = {}) {
    super(options);
    this.setHoverLabelEnabled(false);
    this.name = options.name?.trim() || 'Sol';
    this.width = requirePositive(options.width ?? DEFAULT_WIDTH, 'width');
    this.depth = requirePositive(options.depth ?? DEFAULT_DEPTH, 'depth');
    this.materialId = resolveMaterial(options.material);
    this.zIndex = requireFinite(options.zIndex ?? 0, 'zIndex');
    if (options.position) {
      this.setPosition(options.position.x, options.position.y, options.position.z);
    }
    if (options.rotation) {
      this.setRotation(options.rotation.x, options.rotation.y, options.rotation.z);
    }
  }

  isPortable(): boolean {
    return false;
  }

  getName(): string {
    return this.name;
  }

  getWidth(): number {
    return this.width;
  }

  getDepth(): number {
    return this.depth;
  }

  getMaterial(): GroundMaterialId {
    return this.materialId;
  }

  getColor(): string {
    return groundMaterial(this.materialId).color;
  }

  getZIndex(): number {
    return this.zIndex;
  }

  setWidth(width: number): this {
    const next = requirePositive(width, 'width');
    if (next === this.width) {
      return this;
    }
    this.width = next;
    this.applySize();
    return this;
  }

  setDepth(depth: number): this {
    const next = requirePositive(depth, 'depth');
    if (next === this.depth) {
      return this;
    }
    this.depth = next;
    this.applySize();
    return this;
  }

  setZIndex(zIndex: number): this {
    const next = requireFinite(zIndex, 'zIndex');
    if (next === this.zIndex) {
      return this;
    }
    this.zIndex = next;
    this.applyLayer();
    this.paint();
    return this;
  }

  setMaterial(materialId: GroundMaterialId): this {
    if (materialId === this.materialId) {
      return this;
    }
    groundMaterial(materialId);
    this.materialId = materialId;
    this.paint();
    return this;
  }

  protected createNode(scene: Scene): TransformNode {
    const root = new TransformNode(this.id, scene);
    const mesh = MeshBuilder.CreateGround(`${this.id}-surface`, { width: 1, height: 1 }, scene);
    mesh.parent = root;
    mesh.position.y = -0.004;
    mesh.metadata = { map: true };

    this.root = root;
    this.mesh = mesh;
    this.applySize();
    this.applyLayer();
    this.paint();
    return root;
  }

  protected onDetached(): void {
    this.root = null;
    this.mesh = null;
  }

  protected applyHighlight(node: TransformNode, highlighted: boolean): void {
    for (const mesh of node.getChildMeshes()) {
      if (isHeldNode(mesh, this.id)) {
        continue;
      }
      mesh.renderOutline = highlighted;
      mesh.outlineColor = new Color3(1, 0.54, 0);
      mesh.outlineWidth = 0.15;
    }
  }

  private applyLayer(): void {
    if (this.mesh) {
      this.mesh.position.y = -0.012 + this.zIndex * 0.008;
    }
  }

  private applySize(): void {
    if (!this.mesh) {
      return;
    }
    this.mesh.scaling.x = this.width;
    this.mesh.scaling.z = this.depth;
    this.applyRepeat();
  }

  private applyRepeat(): void {
    this.paint();
  }

  private paint(): void {
    if (!this.mesh) {
      return;
    }
    const tile = groundMaterial(this.materialId).tileMeters;
    const index = GROUND_MATERIALS.findIndex((entry) => entry.id === this.materialId);
    bindGround(this.mesh, Math.max(0, index), this.width / tile, this.depth / tile, this.zIndex);
  }
}

function resolveMaterial(value: GroundMaterialId | undefined): GroundMaterialId {
  const id = value ?? DEFAULT_MATERIAL;
  groundMaterial(id);
  return id;
}

function requireFinite(value: number, label: string): number {
  if (!Number.isFinite(value)) {
    throw new Error(`${label} must be a finite number`);
  }
  return value;
}

function requirePositive(value: number, label: string): number {
  if (!(value > 0)) {
    throw new Error(`${label} must be greater than 0`);
  }
  return value;
}
