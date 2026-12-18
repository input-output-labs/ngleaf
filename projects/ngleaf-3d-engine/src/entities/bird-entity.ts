import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { EntityMetadataOptions, isHeldNode, type AbstractEntity } from './abstract-entity';
import { markDriven } from './batch-thin';
import { AnimationClip } from './animation-command';
import { BuildingEntity } from './building-entity';
import { standInHighlight } from './equipment-kit';
import { MovableEntity } from './movable-entity';
import { isTree, VegetationEntity } from './vegetation-entity';
import { materialHint, sharedMaterial } from './scene-palette';
import { Vec3 } from './vec3';

interface Silhouette {
  id: string;
  label: string;
  corps: string;
  ventre: string;
  tete: string;
  aile: string;
  bec: string;
  echelle: number;
  queue: number;
  becLong: number;
  ailes: number;
}

const SILHOUETTES: Silhouette[] = [
  { id: 'mouette', label: 'Gull', corps: '#F4F1EA', ventre: '#FFFFFF', tete: '#F4F1EA', aile: '#9AA3AB', bec: '#E0A020', echelle: 1.15, queue: 0.22, becLong: 0.14, ailes: 0.55 },
  { id: 'corbeau', label: 'Crow', corps: '#1A1D21', ventre: '#24282C', tete: '#14171A', aile: '#101316', bec: '#2A3036', echelle: 1.1, queue: 0.3, becLong: 0.16, ailes: 0.5 },
  { id: 'pigeon', label: 'Pigeon', corps: '#8E8A84', ventre: '#D5D0C6', tete: '#3D6B55', aile: '#6E6A64', bec: '#C4A574', echelle: 1, queue: 0.2, becLong: 0.08, ailes: 0.42 },
  { id: 'moineau', label: 'Sparrow', corps: '#8C6A3C', ventre: '#E8D7A8', tete: '#6B4423', aile: '#5C4030', bec: '#C4A574', echelle: 0.75, queue: 0.14, becLong: 0.06, ailes: 0.32 },
  { id: 'merle', label: 'Blackbird', corps: '#1C1814', ventre: '#2A2420', tete: '#1C1814', aile: '#14110E', bec: '#E07A2F', echelle: 0.9, queue: 0.22, becLong: 0.1, ailes: 0.4 },
  { id: 'mesange', label: 'Tit', corps: '#F0C400', ventre: '#F4E27A', tete: '#2C5F8A', aile: '#3D6B8A', bec: '#2A3036', echelle: 0.72, queue: 0.16, becLong: 0.05, ailes: 0.3 },
  { id: 'rouge-gorge', label: 'Robin', corps: '#8C5A3C', ventre: '#E05A3C', tete: '#6B4228', aile: '#5C3A24', bec: '#2A3036', echelle: 0.78, queue: 0.14, becLong: 0.06, ailes: 0.32 },
  { id: 'hirondelle', label: 'Swallow', corps: '#1C3358', ventre: '#F4F1EA', tete: '#1C3358', aile: '#15243F', bec: '#2A3036', echelle: 0.85, queue: 0.34, becLong: 0.05, ailes: 0.7 },
  { id: 'pie', label: 'Magpie', corps: '#F7F4EE', ventre: '#F7F4EE', tete: '#1A1D21', aile: '#1A1D21', bec: '#2A3036', echelle: 1, queue: 0.42, becLong: 0.1, ailes: 0.46 },
  { id: 'canard', label: 'Duck', corps: '#6B5344', ventre: '#C4A574', tete: '#1F4E3A', aile: '#5C4638', bec: '#E07A2F', echelle: 1.25, queue: 0.16, becLong: 0.16, ailes: 0.5 },
];

export const BIRD_KINDS = SILHOUETTES.map((entry) => ({ id: entry.id, label: entry.label }));

export type BirdKind = (typeof BIRD_KINDS)[number]['id'];

export interface BirdEntityOptions extends EntityMetadataOptions {
  id?: string;
  name?: string;
  kind?: BirdKind;
  position?: Vec3;
  rotation?: Vec3;
}

const DEFAULT_KIND: BirdKind = 'mouette';
const PERCH = 3.2;

export class BirdEntity extends MovableEntity {
  private name: string;
  private kind: BirdKind;
  private root: TransformNode | null = null;
  private leftWing: TransformNode | null = null;
  private rightWing: TransformNode | null = null;
  private flap = 0;

  constructor(options: BirdEntityOptions = {}) {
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

  override isPortable(): boolean {
    return false;
  }

  override gesturePlace(act: 'tree' | 'factory', autres: readonly AbstractEntity[]): { x: number; z: number } | null {
    return act === 'tree' ? perchoir(this, autres) : usine(this, autres);
  }

  getName(): string {
    return this.name;
  }

  getKind(): BirdKind {
    return this.kind;
  }

  setKind(kind: BirdKind): this {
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
    this.build(scene, false);
    return this.root;
  }

  protected onDetached(): void {
    super.onDetached();
    this.root = null;
    this.leftWing = null;
    this.rightWing = null;
  }

  protected getSpeed(): number {
    return 4.5;
  }

  protected getTurnRate(): number {
    return 3.2;
  }

  protected usesFlight(): boolean {
    return true;
  }

  protected flightHover(): number {
    return PERCH;
  }

  protected flightGround(): number {
    return PERCH;
  }

  protected flightArc(span: number): number {
    return Math.min(1.8, Math.max(0.4, span * 0.2));
  }

  protected onTravelTick(deltaSeconds: number): void {
    if (this.isAnimationPlaying()) {
      return;
    }
    this.flap += deltaSeconds * 14;
    this.poserAiles(Math.sin(this.flap));
  }

  protected onTravelIdle(): void {
    this.flap = 0;
    this.poserAiles(0);
  }

  protected clips(): AnimationClip[] {
    return [
      {
        id: 'vol',
        name: 'Flight',
        duration: 1.6,
        apply: (temps) => this.poserAiles(Math.sin(temps * 18)),
        release: () => this.poserAiles(0),
      },
      {
        id: 'pose',
        name: 'Perched',
        duration: 2.4,
        apply: (temps) => this.poserAiles(Math.sin(temps * Math.PI * 2 / 2.4) * 0.7),
        release: () => this.poserAiles(0),
      },
    ];
  }

  protected applyHighlight(node: TransformNode, highlighted: boolean): void {
    standInHighlight(node, this.id, highlighted, () => this.build(node.getScene(), true));
  }

  private poserAiles(battement: number): void {
    if (this.leftWing) {
      this.leftWing.rotation.x = -0.3 + battement * 0.75;
    }
    if (this.rightWing) {
      this.rightWing.rotation.x = 0.3 - battement * 0.75;
    }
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
    this.leftWing = null;
    this.rightWing = null;
    this.build(scene, false);
    if (this.isHighlighted) {
      this.applyHighlight(this.root, true);
    }
  }

  private build(scene: Scene, outline: boolean): void {
    if (!this.root) {
      return;
    }
    const look = silhouette(this.kind);
    const kit = new Plumage(this.id, this.root, scene, outline, !outline && this.isHighlighted);
    const scale = look.echelle;
    const body = kit.paint('corps', look.corps, 0.08);
    const belly = kit.paint('ventre', look.ventre, 0.06);
    const head = kit.paint('tete', look.tete, 0.08);
    const wing = kit.paint('aile', look.aile, 0.05);
    const beak = kit.paint('bec', look.bec, 0.12);
    kit.sphere('corps', 0.42 * scale, 0, 0, 0, body);
    kit.sphere('ventre', 0.28 * scale, -0.06 * scale, -0.06 * scale, 0, belly);
    kit.sphere('tete', 0.22 * scale, -0.26 * scale, 0.1 * scale, 0, head);
    kit.box('bec', look.becLong * scale, 0.05 * scale, 0.07 * scale, -0.26 * scale - look.becLong * scale * 0.5, 0.1 * scale, 0, beak);
    kit.box('queue', look.queue * scale, 0.04 * scale, 0.16 * scale, 0.22 * scale + look.queue * scale * 0.35, 0.02 * scale, 0, wing);
    const left = kit.pivot('aile-g', 0, 0.04 * scale, 0.1 * scale);
    kit.box('aile-g', 0.28 * scale, 0.04 * scale, look.ailes * scale, 0.02 * scale, 0, look.ailes * scale * 0.45, wing, left);
    const right = kit.pivot('aile-d', 0, 0.04 * scale, -0.1 * scale);
    kit.box('aile-d', 0.28 * scale, 0.04 * scale, look.ailes * scale, 0.02 * scale, 0, -look.ailes * scale * 0.45, wing, right);
    if (outline) {
      return;
    }
    markDriven(left);
    markDriven(right);
    left.rotation.x = -0.3;
    right.rotation.x = 0.3;
    this.leftWing = left;
    this.rightWing = right;
  }
}

class Plumage {
  constructor(
    private readonly id: string,
    private readonly parent: TransformNode,
    private readonly scene: Scene,
    private readonly outline: boolean,
    private readonly hidden: boolean,
  ) {}

  paint(suffix: string, color: string, specular: number): StandardMaterial {
    void specular;
    return sharedMaterial(this.scene, color, materialHint(suffix));
  }

  pivot(name: string, x: number, y: number, z: number): TransformNode {
    const full = `${this.id}-${name}`;
    if (this.outline) {
      for (const node of this.parent.getDescendants(false)) {
        if (node.name === full && node instanceof TransformNode && !(node instanceof Mesh)) {
          return node;
        }
      }
    }
    const node = new TransformNode(full, this.scene);
    node.parent = this.parent;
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
    return this.present(mesh);
  }

  sphere(name: string, diameter: number, x: number, y: number, z: number, surface: StandardMaterial): Mesh {
    const mesh = MeshBuilder.CreateSphere(`${this.id}-${name}`, { diameter: 1, segments: 4 }, this.scene);
    mesh.parent = this.parent;
    mesh.position.set(x, y, z);
    mesh.scaling.set(diameter, diameter, diameter);
    mesh.material = surface;
    return this.present(mesh);
  }

  private present(mesh: Mesh): Mesh {
    if (this.outline) {
      mesh.metadata = { outline: true };
      return mesh;
    }
    mesh.metadata = { pool: true, unit: true };
    if (this.hidden) {
      mesh.isVisible = false;
    }
    return mesh;
  }
}

function perchoir(bird: BirdEntity, autres: readonly AbstractEntity[]): { x: number; z: number } | null {
  const ici = bird.getPosition();
  const arbres = autres.filter((autre) => {
    if (!(autre instanceof VegetationEntity) || !autre.isAttached || autre.id.startsWith('decor-') || !isTree(autre.getKind())) {
      return false;
    }
    const la = autre.getPosition();
    return Math.hypot(la.x - ici.x, la.z - ici.z) > 2;
  });
  if (arbres.length === 0) {
    return null;
  }
  const choisi = arbres[Math.floor(Math.random() * arbres.length)];
  const pose = choisi.getPosition();
  return { x: pose.x, z: pose.z + 0.7 };
}

function usine(bird: BirdEntity, autres: readonly AbstractEntity[]): { x: number; z: number } | null {
  const ici = bird.getPosition();
  let choisi: BuildingEntity | null = null;
  let meilleur = Infinity;
  for (const autre of autres) {
    if (!(autre instanceof BuildingEntity) || !autre.isAttached || autre.id.startsWith('decor-')) {
      continue;
    }
    const la = autre.getPosition();
    const ecart = Math.hypot(la.x - ici.x, la.z - ici.z);
    if (ecart < meilleur) {
      meilleur = ecart;
      choisi = autre;
    }
  }
  if (!choisi) {
    return null;
  }
  const centre = choisi.getPosition();
  let dx = ici.x - centre.x;
  let dz = ici.z - centre.z;
  const ecart = Math.hypot(dx, dz);
  if (ecart < 0.5) {
    dx = 1;
    dz = 0;
  } else {
    dx /= ecart;
    dz /= ecart;
  }
  const marge = Math.max(choisi.getWidth(), choisi.getDepth()) / 2 + 2;
  return { x: centre.x + dx * marge, z: centre.z + dz * marge };
}

function silhouette(kind: BirdKind): Silhouette {
  return SILHOUETTES.find((entry) => entry.id === kind) ?? SILHOUETTES[0];
}

function kindLabel(kind: BirdKind): string {
  return silhouette(kind).label;
}

function resolveKind(value: BirdKind | undefined): BirdKind {
  const kind = value ?? DEFAULT_KIND;
  if (!BIRD_KINDS.some((entry) => entry.id === kind)) {
    throw new Error(`Unknown bird kind "${kind}".`);
  }
  return kind;
}
