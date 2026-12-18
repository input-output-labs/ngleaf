import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { AbstractEntity, EntityMetadataOptions, isHeldNode } from './abstract-entity';
import { Kit, standInHighlight } from './equipment-kit';
import { Vec3 } from './vec3';

export const LIGHT_KINDS = [
  { id: 'lampadaire', label: 'Street light' },
  { id: 'plafonnier', label: 'Ceiling light' },
] as const;

export type LightKind = (typeof LIGHT_KINDS)[number]['id'];

export interface LightEntityOptions extends EntityMetadataOptions {
  id?: string;
  name?: string;
  kind?: LightKind;
  position?: Vec3;
  rotation?: Vec3;
}

const DEFAULT_KIND: LightKind = 'lampadaire';

export class LightEntity extends AbstractEntity {
  private name: string;
  private kind: LightKind;
  private root: TransformNode | null = null;
  private surfaces: StandardMaterial[] = [];

  constructor(options: LightEntityOptions = {}) {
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
    return false;
  }

  override isSolid(): boolean {
    return this.kind === 'lampadaire';
  }

  override solidHeight(): number {
    return this.kind === 'lampadaire' ? 3.6 : 0;
  }

  override solidHalfExtents(): { halfX: number; halfZ: number } | null {
    return this.kind === 'lampadaire' ? { halfX: 0.45, halfZ: 0.2 } : null;
  }

  getName(): string {
    return this.name;
  }

  getKind(): LightKind {
    return this.kind;
  }

  setKind(kind: LightKind): this {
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
    this.build(scene);
    return this.root;
  }

  protected onDetached(): void {
    this.root = null;
    this.surfaces = [];
  }

  protected applyHighlight(node: TransformNode, highlighted: boolean): void {
    standInHighlight(node, this.id, highlighted, () => this.build(node.getScene(), true));
  }

  private rebuild(): void {
    if (!this.root) {
      return;
    }
    const scene = this.root.getScene();
    this.holdCarriedDuringRebuild(() => {
      for (const child of [...this.root!.getChildren()]) {
        if (isHeldNode(child, this.id)) {
          continue;
        }
        child.dispose(false, false);
      }
      this.surfaces = [];
      this.build(scene);
      if (this.root && this.isHighlighted) {
        this.applyHighlight(this.root, true);
      }
    });
  }

  private build(scene: Scene, outline = false): void {
    if (!this.root) {
      return;
    }
    const kit = new Kit(this.id, this.root, scene, this.surfaces, outline, !outline && this.isHighlighted);
    if (this.kind === 'plafonnier') {
      buildPlafonnier(kit);
      return;
    }
    buildStreetLight(kit);
  }
}

function kindLabel(kind: LightKind): string {
  return LIGHT_KINDS.find((entry) => entry.id === kind)?.label ?? 'Light';
}

function resolveKind(value: LightKind | undefined): LightKind {
  const kind = value ?? DEFAULT_KIND;
  if (!LIGHT_KINDS.some((entry) => entry.id === kind)) {
    throw new Error(`Unknown light kind "${kind}".`);
  }
  return kind;
}

function buildStreetLight(kit: Kit): void {
  const pole = kit.paint('pole', '#2A3036', 0.2);
  const lamp = kit.eclat('lamp', '#F4E7C5');
  kit.cyl('pole', 0.1, 3.6, 0, 1.8, 0, pole, 'y');
  kit.box('base', 0.36, 0.08, 0.36, 0, 0.04, 0, pole);
  kit.box('arm', 0.7, 0.06, 0.06, 0.32, 3.55, 0, pole);
  kit.box('head', 0.42, 0.1, 0.22, 0.62, 3.46, 0, lamp);
}

/** Grand plafonnier jaune. La dalle éclaire la pièce en dessous. */

function buildPlafonnier(kit: Kit): void {
  const cord = kit.paint('cord', '#E7D7A8', 0.2);
  const shade = kit.eclat('shade', '#FFC107');
  const halo = kit.eclat('halo', '#FFE08A');
  kit.cyl('cord', 0.05, 0.55, 0, 3.95, 0, cord, 'y');
  kit.box('canopy', 0.36, 0.05, 0.36, 0, 4.2, 0, cord);
  kit.box('shade', 3.1, 0.16, 1.7, 0, 3.58, 0, shade);
  kit.box('halo', 3.4, 0.05, 2, 0, 3.46, 0, halo);
  kit.warmth('glow', 3.35, '#FFC107', 6, 7);
}
