import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { AbstractEntity, EntityMetadataOptions, isHeldNode } from './abstract-entity';
import { AnimationClip } from './animation-command';
import { Kit, standInHighlight } from './equipment-kit';
import { Vec3 } from './vec3';

export const CABINET_KINDS = [
  { id: 'armoire', label: 'Electrical cabinet' },
  { id: 'casiers', label: 'Lockers' },
  { id: 'dossiers', label: 'Filing cabinet' },
] as const;

export type CabinetKind = (typeof CABINET_KINDS)[number]['id'];

export interface CabinetEntityOptions extends EntityMetadataOptions {
  id?: string;
  name?: string;
  kind?: CabinetKind;
  position?: Vec3;
  rotation?: Vec3;
}

const DEFAULT_KIND: CabinetKind = 'armoire';

export class CabinetEntity extends AbstractEntity {
  private name: string;
  private kind: CabinetKind;
  private root: TransformNode | null = null;
  private surfaces: StandardMaterial[] = [];

  constructor(options: CabinetEntityOptions = {}) {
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

  getName(): string {
    return this.name;
  }

  getKind(): CabinetKind {
    return this.kind;
  }

  setKind(kind: CabinetKind): this {
    const next = resolveKind(kind);
    if (next === this.kind) {
      return this;
    }
    this.kind = next;
    this.rebuild();
    return this;
  }

  protected clips(): AnimationClip[] {
    return [{
      id: 'vibration',
      name: 'Vibration',
      duration: 1.8,
      apply: (temps) => this.tilt('z', Math.sin(temps * 10) * 0.22),
      release: () => this.restorePose(),
    }];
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
    switch (this.kind) {
      case 'armoire':
        buildCabinet(kit);
        break;
      case 'casiers':
        buildLockers(kit);
        break;
      case 'dossiers':
        buildFiles(kit);
        break;
    }
  }
}

function kindLabel(kind: CabinetKind): string {
  return CABINET_KINDS.find((entry) => entry.id === kind)?.label ?? 'Cabinet';
}

function resolveKind(value: CabinetKind | undefined): CabinetKind {
  const kind = value ?? DEFAULT_KIND;
  if (!CABINET_KINDS.some((entry) => entry.id === kind)) {
    throw new Error(`Unknown cabinet kind "${kind}".`);
  }
  return kind;
}

function buildCabinet(kit: Kit): void {
  const gray = kit.paint('gray', '#8E969E', 0.16);
  const dark = kit.paint('dark', '#2A3036', 0.1);
  const yellow = kit.paint('yellow', '#F0C400', 0.15);
  kit.box('body', 0.85, 2, 0.45, 0, 1, 0, gray);
  kit.box('seam', 0.02, 1.7, 0.02, 0, 1.05, -0.23, dark);
  kit.box('mark', 0.16, 0.16, 0.02, 0.22, 1.55, -0.24, yellow);
}

function buildLockers(kit: Kit): void {
  const body = kit.paint('body', '#5C656E', 0.14);
  const door = kit.paint('door', '#8E969E', 0.16);
  const dark = kit.paint('dark', '#1A1D21', 0.2);
  kit.box('body', 1.6, 1.85, 0.45, 0, 0.925, 0, body);
  for (let column = 0; column < 2; column += 1) {
    for (let row = 0; row < 3; row += 1) {
      const x = column === 0 ? -0.38 : 0.38;
      const y = 0.4 + row * 0.55;
      kit.box(`door-${column}-${row}`, 0.68, 0.48, 0.03, x, y, -0.24, door);
      kit.box(`handle-${column}-${row}`, 0.06, 0.03, 0.03, x + 0.22, y, -0.27, dark);
    }
  }
}

function buildFiles(kit: Kit): void {
  const wood = kit.paint('wood', '#8D6A43', 0.08);
  const dark = kit.paint('dark', '#3A2A24', 0.06);
  kit.box('body', 0.9, 1.8, 0.4, 0, 0.9, 0, wood);
  kit.box('line-a', 0.7, 0.02, 0.02, 0, 0.6, -0.2, dark);
  kit.box('line-b', 0.7, 0.02, 0.02, 0, 1.15, -0.2, dark);
}
