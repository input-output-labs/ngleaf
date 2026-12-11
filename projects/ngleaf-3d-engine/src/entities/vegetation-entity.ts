import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import '@babylonjs/core/Rendering/outlineRenderer';
import { Scene } from '@babylonjs/core/scene';
import { AbstractEntity, EntityMetadataOptions, isHeldNode } from './abstract-entity';
import { AnimationClip } from './animation-command';
import { materialHint, sharedMaterial } from './scene-palette';
import { setPooledHidden } from './shared-thin';
import { Vec3 } from './vec3';

export const VEGETATION_KINDS = [
  { id: 'arbre', label: 'Tree' },
  { id: 'chene', label: 'Oak' },
  { id: 'bouleau', label: 'Birch' },
  { id: 'saule', label: 'Weeping willow' },
  { id: 'pin', label: 'Pine' },
  { id: 'cerisier', label: 'Cherry' },
  { id: 'erable', label: 'Maple' },
  { id: 'olivier', label: 'Olive' },
  { id: 'cypres', label: 'Cypress' },
  { id: 'baobab', label: 'Baobab' },
  { id: 'palmier', label: 'Palm' },
  { id: 'sapin', label: 'Fir' },
  { id: 'arbuste', label: 'Shrub' },
  { id: 'haie', label: 'Hedge' },
  { id: 'fleurs', label: 'Flower bed' },
  { id: 'pot', label: 'Potted plant' },
] as const;

export type VegetationKind = (typeof VEGETATION_KINDS)[number]['id'];

export interface VegetationEntityOptions extends EntityMetadataOptions {
  id?: string;
  name?: string;
  kind?: VegetationKind;
  /** Échelle d'un arbre. 1 est la silhouette d'origine. Jouée sur la hauteur et l'envergure. */
  size?: number;
  position?: Vec3;
  rotation?: Vec3;
}

const DEFAULT_KIND: VegetationKind = 'arbre';
export const TREE_SIZE_MIN = 0.3;
export const TREE_SIZE_MAX = 3;

export class VegetationEntity extends AbstractEntity {
  private name: string;
  private kind: VegetationKind;
  private size: number;
  private root: TransformNode | null = null;
  private surfaces: StandardMaterial[] = [];

  constructor(options: VegetationEntityOptions = {}) {
    super(options);
    this.kind = resolveKind(options.kind);
    this.size = resolveSize(options.size);
    this.name = options.name?.trim() || kindLabel(this.kind);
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

  getKind(): VegetationKind {
    return this.kind;
  }

  setKind(kind: VegetationKind): this {
    const next = resolveKind(kind);
    if (next === this.kind) {
      return this;
    }
    this.kind = next;
    this.rebuild();
    return this;
  }

  getSize(): number {
    return this.size;
  }

  /** Échelle la hauteur et l'envergure d'un arbre. Les autres plantes restent à leur taille. */
  setSize(size: number): this {
    const next = resolveSize(size);
    if (next === this.size) {
      return this;
    }
    this.size = next;
    this.applySize();
    return this;
  }

  protected createNode(scene: Scene): TransformNode {
    this.root = new TransformNode(this.id, scene);
    this.applySize();
    this.spawnBody(scene, true);
    return this.root;
  }

  protected onDetached(): void {
    this.root = null;
    this.surfaces = [];
  }

  protected clips(): AnimationClip[] {
    return [{
      id: 'vent',
      name: 'Wind',
      duration: 2.8,
      apply: (temps) => this.tilt('z', Math.sin(temps * Math.PI * 2 / 2.8) * 0.2),
      release: () => this.restorePose(),
    }];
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

  /** The shared plant, or a private copy used only while it is selected. */
  private spawnBody(scene: Scene, pool: boolean): void {
    if (!this.root) {
      return;
    }
    const before = new Set(this.root.getChildMeshes());
    this.build(scene, !pool);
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
    this.applySize();
    if (this.isHighlighted) {
      this.applyHighlight(this.root, true);
    }
  }

  private applySize(): void {
    if (!this.root) {
      return;
    }
    const scale = isTree(this.kind) ? this.size : 1;
    this.root.scaling.set(scale, scale, scale);
  }

  private build(scene: Scene, outline = false): void {
    if (!this.root) {
      return;
    }
    const kit = new Greens(this.id, this.root, scene, this.surfaces, outline);
    switch (this.kind) {
      case 'arbre':
        buildTree(kit);
        break;
      case 'chene':
        buildOak(kit);
        break;
      case 'bouleau':
        buildBirch(kit);
        break;
      case 'saule':
        buildWillow(kit);
        break;
      case 'pin':
        buildPine(kit);
        break;
      case 'cerisier':
        buildCherry(kit);
        break;
      case 'erable':
        buildMaple(kit);
        break;
      case 'olivier':
        buildOlive(kit);
        break;
      case 'cypres':
        buildCypress(kit);
        break;
      case 'baobab':
        buildBaobab(kit);
        break;
      case 'palmier':
        buildPalm(kit);
        break;
      case 'sapin':
        buildFir(kit);
        break;
      case 'arbuste':
        buildShrub(kit);
        break;
      case 'haie':
        buildHedge(kit);
        break;
      case 'fleurs':
        buildFlowers(kit);
        break;
      case 'pot':
        buildPot(kit);
        break;
    }
  }
}

function buildTree(kit: Greens): void {
  const bark = kit.paint('bark', '#6B4423', 0.05);
  const leaf = kit.paint('leaf', '#3E7A45', 0.04);
  const light = kit.paint('light', '#5C9A55', 0.04);
  kit.cyl('trunk', 0.28, 2.1, 0, 1.05, 0, bark);
  kit.sphere('crown', 2.3, 0, 2.7, 0, leaf);
  kit.sphere('crown-left', 1.5, -0.7, 2.5, 0.3, light);
  kit.sphere('crown-right', 1.3, 0.6, 3.1, -0.2, light);
}

function buildFir(kit: Greens): void {
  const bark = kit.paint('bark', '#5C4030', 0.05);
  const dark = kit.paint('dark', '#1E4D32', 0.04);
  const mid = kit.paint('mid', '#2F6B45', 0.04);
  kit.cyl('trunk', 0.22, 0.7, 0, 0.35, 0, bark);
  kit.cone('tier-low', 2.3, 1.5, 0, 1.35, 0, dark);
  kit.cone('tier-mid', 1.7, 1.3, 0, 2.35, 0, mid);
  kit.cone('tier-top', 1.05, 1.15, 0, 3.3, 0, dark);
}

function buildShrub(kit: Greens): void {
  const leaf = kit.paint('leaf', '#3F8F4A', 0.04);
  const dark = kit.paint('dark', '#2A6B38', 0.04);
  kit.sphere('a', 0.9, 0, 0.45, 0, leaf);
  kit.sphere('b', 0.7, -0.35, 0.4, 0.15, dark);
  kit.sphere('c', 0.65, 0.32, 0.42, -0.12, leaf);
}

function buildHedge(kit: Greens): void {
  const leaf = kit.paint('leaf', '#2F6B3A', 0.04);
  const top = kit.paint('top', '#4C8C4A', 0.04);
  kit.box('body', 4, 1.15, 0.7, 0, 0.58, 0, leaf);
  kit.box('crest', 3.8, 0.16, 0.55, 0, 1.18, 0, top);
}

function buildFlowers(kit: Greens): void {
  const soil = kit.paint('soil', '#5C4030', 0.04);
  const leaf = kit.paint('leaf', '#3E7A45', 0.04);
  kit.box('bed', 1.6, 0.12, 1.1, 0, 0.06, 0, soil);
  kit.box('foliage', 1.45, 0.16, 0.95, 0, 0.16, 0, leaf);
  const colors = ['#D4537E', '#F0C400', '#F4F1EA', '#E05A3C', '#7A6FF0'];
  const spots: [number, number][] = [[-0.45, 0.2], [-0.1, -0.25], [0.15, 0.28], [0.45, -0.1], [0, 0], [0.35, 0.15]];
  for (let index = 0; index < spots.length; index += 1) {
    const [x, z] = spots[index];
    const bloom = kit.paint(`bloom-${index}`, colors[index % colors.length], 0.08);
    kit.sphere(`bloom-${index}`, 0.16, x, 0.32, z, bloom);
  }
}

function buildOak(kit: Greens): void {
  const bark = kit.paint('bark', '#5C3A24', 0.05);
  const leaf = kit.paint('leaf', '#2E6B3A', 0.04);
  const light = kit.paint('light', '#4E8A48', 0.04);
  kit.cyl('trunk', 0.5, 1.5, 0, 0.75, 0, bark);
  kit.sphere('crown', 3.2, 0, 2.35, 0, leaf);
  kit.sphere('crown-left', 2.1, -1.05, 2.05, 0.35, light);
  kit.sphere('crown-right', 1.9, 1.1, 2.15, -0.4, light);
}

function buildBirch(kit: Greens): void {
  const bark = kit.paint('bark', '#F3F0E8', 0.08);
  const mark = kit.paint('mark', '#2A3036', 0.04);
  const leaf = kit.paint('leaf', '#B6D07A', 0.04);
  const light = kit.paint('light', '#D5E6A4', 0.05);
  kit.cyl('trunk', 0.18, 2.7, 0, 1.35, 0, bark);
  for (const y of [0.45, 1.05, 1.7, 2.25]) {
    kit.cyl(`mark-${y}`, 0.2, 0.05, 0, y, 0, mark);
  }
  kit.sphere('crown', 1.55, 0, 3.05, 0, leaf);
  kit.sphere('crown-left', 0.95, -0.45, 2.85, 0.15, light);
  kit.sphere('crown-right', 0.8, 0.4, 3.25, -0.1, light);
}

function buildWillow(kit: Greens): void {
  const bark = kit.paint('bark', '#6B5344', 0.05);
  const leaf = kit.paint('leaf', '#6A9A4A', 0.04);
  const dark = kit.paint('dark', '#3E6B38', 0.04);
  kit.cyl('trunk', 0.34, 1.15, 0, 0.58, 0, bark);
  kit.sphere('crown', 1.35, 0, 1.85, 0, leaf);
  for (let index = 0; index < 10; index += 1) {
    const yaw = (index / 10) * Math.PI * 2;
    const strand = kit.pivot(`strand-${index}`, Math.cos(yaw) * 0.55, 1.9, Math.sin(yaw) * 0.55);
    strand.rotation.y = yaw;
    strand.rotation.z = -0.95;
    kit.cyl(`strand-${index}`, 0.08, 2.1, 0, -0.85, 0, index % 2 === 0 ? leaf : dark, strand);
  }
}

function buildPine(kit: Greens): void {
  const bark = kit.paint('bark', '#6A4A32', 0.05);
  const dark = kit.paint('dark', '#234833', 0.04);
  const mid = kit.paint('mid', '#3D6B45', 0.04);
  kit.cyl('trunk', 0.22, 3.1, 0, 1.55, 0, bark);
  kit.cone('tier-low', 1.7, 1.15, 0, 3.15, 0, dark);
  kit.cone('tier-mid', 1.2, 0.95, 0, 3.9, 0, mid);
  kit.cone('tier-top', 0.7, 0.8, 0, 4.55, 0, dark);
}

function buildCherry(kit: Greens): void {
  const bark = kit.paint('bark', '#7A5340', 0.05);
  const bloom = kit.paint('bloom', '#F2A7C0', 0.08);
  const deep = kit.paint('deep', '#E07A9A', 0.08);
  const pale = kit.paint('pale', '#F8D5E0', 0.1);
  kit.cyl('trunk', 0.22, 1.25, 0, 0.62, 0, bark);
  kit.sphere('crown', 2.15, 0, 2.15, 0, bloom);
  kit.sphere('crown-left', 1.25, -0.7, 2.35, 0.25, deep);
  kit.sphere('crown-right', 1.05, 0.65, 2.45, -0.2, pale);
}

function buildMaple(kit: Greens): void {
  const bark = kit.paint('bark', '#6B4228', 0.05);
  const red = kit.paint('red', '#C4482A', 0.05);
  const orange = kit.paint('orange', '#E07A2F', 0.06);
  const gold = kit.paint('gold', '#E0A040', 0.06);
  kit.cyl('trunk', 0.32, 1.7, 0, 0.85, 0, bark);
  kit.sphere('crown', 2.6, 0, 2.55, 0, red);
  kit.sphere('crown-left', 1.7, -0.95, 2.35, 0.3, orange);
  kit.sphere('crown-right', 1.45, 0.9, 2.7, -0.25, gold);
}

function buildOlive(kit: Greens): void {
  const bark = kit.paint('bark', '#8A7A62', 0.05);
  const leaf = kit.paint('leaf', '#9AAA86', 0.05);
  const light = kit.paint('light', '#C5D2B0', 0.06);
  kit.cyl('trunk', 0.38, 0.95, 0, 0.48, 0, bark);
  const fork = kit.pivot('fork', 0.05, 0.75, 0);
  fork.rotation.z = 0.55;
  kit.cyl('branch', 0.2, 0.85, 0, 0.35, 0, bark, fork);
  kit.sphere('crown', 1.7, 0.15, 1.7, 0, leaf);
  kit.sphere('crown-left', 1.15, -0.7, 1.45, 0.25, light);
  kit.sphere('crown-right', 1, 0.85, 1.55, -0.2, leaf);
}

function buildCypress(kit: Greens): void {
  const bark = kit.paint('bark', '#5C4030', 0.05);
  const dark = kit.paint('dark', '#1B4332', 0.04);
  const mid = kit.paint('mid', '#2D6A4F', 0.04);
  kit.cyl('trunk', 0.16, 0.4, 0, 0.2, 0, bark);
  kit.cone('body', 1.05, 4.1, 0, 2.25, 0, dark);
  kit.cone('tip', 0.55, 1.3, 0, 3.7, 0, mid);
}

function buildBaobab(kit: Greens): void {
  const bark = kit.paint('bark', '#8C5A3C', 0.05);
  const dark = kit.paint('dark', '#6B4030', 0.04);
  const leaf = kit.paint('leaf', '#4E8A48', 0.04);
  kit.cyl('trunk', 1.55, 2.15, 0, 1.08, 0, bark);
  kit.cyl('neck', 0.42, 0.55, 0, 2.3, 0, dark);
  kit.sphere('crown-a', 0.85, 0, 2.75, 0, leaf);
  kit.sphere('crown-b', 0.6, -0.45, 2.65, 0.15, leaf);
  kit.sphere('crown-c', 0.55, 0.4, 2.7, -0.2, leaf);
}

function buildPalm(kit: Greens): void {
  const bark = kit.paint('bark', '#8C6A45', 0.05);
  const ring = kit.paint('ring', '#6B5038', 0.04);
  const leaf = kit.paint('leaf', '#2F7A3A', 0.04);
  const dark = kit.paint('dark', '#1E5A32', 0.04);
  kit.cyl('trunk', 0.28, 3.15, 0, 1.58, 0, bark);
  for (const y of [0.7, 1.45, 2.2]) {
    kit.cyl(`ring-${y}`, 0.32, 0.06, 0, y, 0, ring);
  }
  for (let index = 0; index < 8; index += 1) {
    const yaw = (index / 8) * Math.PI * 2;
    const frond = kit.pivot(`frond-${index}`, Math.cos(yaw) * 0.16, 3.25, Math.sin(yaw) * 0.16);
    frond.rotation.y = yaw;
    frond.rotation.z = -0.45;
    kit.box(`frond-${index}`, 2.2, 0.06, 0.32, 1.1, 0, 0, index % 2 === 0 ? leaf : dark, frond);
  }
}

function buildPot(kit: Greens): void {
  const pot = kit.paint('pot', '#A45C49', 0.08);
  const leaf = kit.paint('leaf', '#2F6B4F', 0.05);
  const light = kit.paint('light', '#6AAA62', 0.05);
  kit.cyl('pot', 0.36, 0.38, 0, 0.19, 0, pot);
  kit.sphere('leaf-a', 0.42, 0, 0.58, 0, leaf);
  kit.sphere('leaf-b', 0.3, 0.12, 0.78, 0.06, light);
  kit.sphere('leaf-c', 0.26, -0.1, 0.74, -0.08, leaf);
}

class Greens {
  constructor(
    private readonly id: string,
    private readonly parent: TransformNode,
    private readonly scene: Scene,
    private readonly surfaces: StandardMaterial[],
    private readonly outline = false,
  ) {}

  paint(suffix: string, color: string, specular: number): StandardMaterial {
    void specular;
    return sharedMaterial(this.scene, color, materialHint(suffix));
  }

  /** Reuses the pivot while drawing a selection outline, so fronds and strands stay put. */
  pivot(name: string, x: number, y: number, z: number, parent: TransformNode = this.parent): TransformNode {
    const full = `${this.id}-${name}`;
    if (this.outline) {
      const existing = this.findPivot(full);
      if (existing) {
        return existing;
      }
    }
    const node = new TransformNode(full, this.scene);
    node.parent = parent;
    node.position.set(x, y, z);
    return node;
  }

  box(
    name: string,
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
    surface: StandardMaterial,
    parent: TransformNode = this.parent,
  ): Mesh {
    const mesh = MeshBuilder.CreateBox(`${this.id}-${name}`, { width: 1, height: 1, depth: 1 }, this.scene);
    mesh.parent = parent;
    mesh.position.set(x, y, z);
    mesh.scaling.set(width, height, depth);
    mesh.material = surface;
    return mesh;
  }

  cyl(
    name: string,
    diameter: number,
    height: number,
    x: number,
    y: number,
    z: number,
    surface: StandardMaterial,
    parent: TransformNode = this.parent,
  ): Mesh {
    return this.tube(name, 1, diameter, height, x, y, z, surface, parent);
  }

  cone(
    name: string,
    diameter: number,
    height: number,
    x: number,
    y: number,
    z: number,
    surface: StandardMaterial,
    parent: TransformNode = this.parent,
  ): Mesh {
    return this.tube(name, 0, diameter, height, x, y, z, surface, parent);
  }

  sphere(
    name: string,
    diameter: number,
    x: number,
    y: number,
    z: number,
    surface: StandardMaterial,
    parent: TransformNode = this.parent,
  ): Mesh {
    const mesh = MeshBuilder.CreateSphere(`${this.id}-${name}`, { diameter: 1, segments: 4 }, this.scene);
    mesh.parent = parent;
    mesh.position.set(x, y, z);
    mesh.scaling.set(diameter, diameter, diameter);
    mesh.material = surface;
    return mesh;
  }

  private tube(
    name: string,
    diameterTop: number,
    diameterBottom: number,
    height: number,
    x: number,
    y: number,
    z: number,
    surface: StandardMaterial,
    parent: TransformNode,
  ): Mesh {
    const mesh = MeshBuilder.CreateCylinder(`${this.id}-${name}`, {
      diameterTop,
      diameterBottom: 1,
      height: 1,
      tessellation: 12,
    }, this.scene);
    mesh.parent = parent;
    mesh.position.set(x, y, z);
    mesh.scaling.set(diameterBottom, height, diameterBottom);
    mesh.material = surface;
    return mesh;
  }

  private findPivot(full: string): TransformNode | null {
    for (const node of this.parent.getDescendants(false)) {
      if (node.name === full && node instanceof TransformNode && !(node instanceof Mesh)) {
        return node;
      }
    }
    return null;
  }
}

const ARBRES = new Set<VegetationKind>([
  'arbre', 'chene', 'bouleau', 'saule', 'pin', 'cerisier', 'erable', 'olivier', 'cypres', 'baobab', 'palmier', 'sapin',
]);

/** Vrai pour les essences sur lesquelles un oiseau peut se poser. */
export function isTree(kind: string): boolean {
  return ARBRES.has(kind as VegetationKind);
}

function kindLabel(kind: VegetationKind): string {
  return VEGETATION_KINDS.find((entry) => entry.id === kind)?.label ?? 'Végétal';
}

function resolveKind(value: VegetationKind | undefined): VegetationKind {
  const kind = value ?? DEFAULT_KIND;
  if (!VEGETATION_KINDS.some((entry) => entry.id === kind)) {
    throw new Error(`Unknown vegetation kind "${kind}".`);
  }
  return kind;
}

function resolveSize(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) {
    return 1;
  }
  return Math.min(TREE_SIZE_MAX, Math.max(TREE_SIZE_MIN, value));
}
