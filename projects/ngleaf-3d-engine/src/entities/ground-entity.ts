import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { AbstractEntity, EntityMetadataOptions, isHeldNode } from './abstract-entity';
import { standInHighlight } from './equipment-kit';
import { GROUND_MATERIALS, GroundMaterialId, groundMaterial } from './ground-material';
import { HEIGHTMAP_MAX_SAMPLES, Heightmap, type GroundHeightmap } from './heightmap';
import { bindGround, bindGroundRelief } from './scene-palette';
import { Vec3 } from './vec3';

export { HEIGHTMAP_MAX_SAMPLES, type GroundHeightmap };

export interface GroundEntityOptions extends EntityMetadataOptions {
  id?: string;
  name?: string;
  width?: number;
  depth?: number;
  material?: GroundMaterialId;
  /** Relief. Column 0 is local −X, row 0 is local −Z. Heights are metres. */
  heightmap?: GroundHeightmap;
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
  private heightmap: Heightmap | null;
  private zIndex: number;
  private root: TransformNode | null = null;

  constructor(options: GroundEntityOptions = {}) {
    super(options);
    this.setHoverLabelEnabled(false);
    this.name = options.name?.trim() || 'Sol';
    this.width = requirePositive(options.width ?? DEFAULT_WIDTH, 'width');
    this.depth = requirePositive(options.depth ?? DEFAULT_DEPTH, 'depth');
    this.materialId = resolveMaterial(options.material);
    this.heightmap = options.heightmap ? new Heightmap(options.heightmap) : null;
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

  /** Authored relief, or null when the patch is flat. */
  getHeightmap(): GroundHeightmap | null {
    return this.heightmap?.toData() ?? null;
  }

  /**
   * Height in metres at a point in the ground's local frame.
   * `x` and `z` are metres from the centre. The result is 0 when the patch is flat or the point lies outside it.
   */
  heightAt(x: number, z: number): number {
    if (!Number.isFinite(x) || !Number.isFinite(z)) {
      throw new Error('x and z must be finite numbers');
    }
    if (!this.heightmap) {
      return 0;
    }
    return this.heightmap.heightAt(x, z, this.width, this.depth);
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
    this.rebuild();
    return this;
  }

  setDepth(depth: number): this {
    const next = requirePositive(depth, 'depth');
    if (next === this.depth) {
      return this;
    }
    this.depth = next;
    this.rebuild();
    return this;
  }

  setZIndex(zIndex: number): this {
    const next = requireFinite(zIndex, 'zIndex');
    if (next === this.zIndex) {
      return this;
    }
    this.zIndex = next;
    this.rebuild();
    return this;
  }

  /** Replaces the relief. `null` flattens the patch. */
  setHeightmap(heightmap: GroundHeightmap | null): this {
    if (heightmap === null) {
      if (!this.heightmap) {
        return this;
      }
      this.heightmap = null;
      this.rebuild();
      return this;
    }
    const next = new Heightmap(heightmap);
    if (this.heightmap?.same(next)) {
      return this;
    }
    this.heightmap = next;
    this.rebuild();
    return this;
  }

  setMaterial(materialId: GroundMaterialId): this {
    if (materialId === this.materialId) {
      return this;
    }
    groundMaterial(materialId);
    this.materialId = materialId;
    this.rebuild();
    return this;
  }

  protected createNode(scene: Scene): TransformNode {
    this.root = new TransformNode(this.id, scene);
    this.spawn(scene, true);
    return this.root;
  }

  protected onDetached(): void {
    this.root = null;
  }

  protected applyHighlight(node: TransformNode, highlighted: boolean): void {
    standInHighlight(node, this.id, highlighted, () => this.spawn(node.getScene(), false), 0.15);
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
    this.spawn(scene, true);
    if (this.isHighlighted) {
      this.applyHighlight(this.root, true);
    }
  }

  /** One tiled patch. Copies with the same material, the same tile grid, and the same heightmap share a mesh. */
  private spawn(scene: Scene, pool: boolean): void {
    if (!this.root) {
      return;
    }
    const mesh = MeshBuilder.CreateGround(`${this.id}-surface`, { width: 1, height: 1 }, scene);
    mesh.parent = this.root;
    mesh.position.y = -0.012 + this.zIndex * 0.008;
    mesh.scaling.x = this.width;
    mesh.scaling.z = this.depth;
    const tile = groundMaterial(this.materialId).tileMeters;
    const index = GROUND_MATERIALS.findIndex((entry) => entry.id === this.materialId);
    const repeatU = this.width / tile;
    const repeatV = this.depth / tile;
    const relief = this.heightmap;
    if (relief) {
      bindGroundRelief(mesh, Math.max(0, index), repeatU, repeatV, relief.columns, relief.rows, relief.values(), this.zIndex);
    } else {
      bindGround(mesh, Math.max(0, index), repeatU, repeatV, this.zIndex);
    }
    if (pool) {
      mesh.metadata = relief
        ? { map: true, pool: true, poolKey: `${this.materialId}:${relief.shareKey()}`, relief: true }
        : { map: true, pool: true, poolKey: this.materialId };
      mesh.isVisible = !this.isHighlighted;
      return;
    }
    mesh.metadata = relief ? { map: true, outline: true, relief: true } : { map: true, outline: true };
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
