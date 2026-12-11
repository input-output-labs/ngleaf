import { Axis, Space } from '@babylonjs/core/Maths/math.axis';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { AbstractEntity, EntityMetadataOptions, isHeldNode } from './abstract-entity';
import { AnimationClip } from './animation-command';
import { markDriven } from './batch-thin';
import { Kit, standInHighlight } from './equipment-kit';
import { Vec3 } from './vec3';

export const MACHINE_KINDS = [
  { id: 'presse', label: 'Press' },
  { id: 'tour', label: 'Lathe' },
  { id: 'fraiseuse', label: 'Mill' },
  { id: 'soudure', label: 'Welding station' },
  { id: 'cabine', label: 'Paint booth' },
  { id: 'poste', label: 'Assembly station' },
  { id: 'compresseur', label: 'Compressor' },
] as const;

export type MachineKind = (typeof MACHINE_KINDS)[number]['id'];

export interface MachineEntityOptions extends EntityMetadataOptions {
  id?: string;
  name?: string;
  kind?: MachineKind;
  position?: Vec3;
  rotation?: Vec3;
}

const DEFAULT_KIND: MachineKind = 'presse';

export class MachineEntity extends AbstractEntity {
  private name: string;
  private kind: MachineKind;
  private root: TransformNode | null = null;
  private surfaces: StandardMaterial[] = [];
  private ram: TransformNode | null = null;
  private chuck: TransformNode | null = null;

  constructor(options: MachineEntityOptions = {}) {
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

  getKind(): MachineKind {
    return this.kind;
  }

  setKind(kind: MachineKind): this {
    const next = resolveKind(kind);
    if (next === this.kind) {
      return this;
    }
    this.kind = next;
    this.rebuild();
    return this;
  }

  protected clips(): AnimationClip[] {
    if (this.ram) {
      const ram = this.ram;
      return [{
        id: 'frappe',
        name: 'Stroke',
        duration: 1.8,
        apply: (temps) => {
          const tour = temps / 1.8;
          const down = tour < 0.45 ? tour / 0.45 : tour > 0.7 ? (1 - tour) / 0.3 : 1;
          ram.position.y = 1.45 - down * 0.62;
        },
        release: () => {
          ram.position.y = 1.45;
        },
      }];
    }
    if (this.chuck) {
      const chuck = this.chuck;
      return [{
        id: 'tournage',
        name: 'Spin',
        duration: 2.2,
        apply: () => chuck.rotate(Axis.Y, 0.35, Space.LOCAL),
        release: () => {
          chuck.rotation.x = 0;
          chuck.rotation.y = 0;
          chuck.rotation.z = Math.PI / 2;
        },
      }];
    }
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
    this.ram = null;
    this.chuck = null;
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
      this.ram = null;
      this.chuck = null;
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
      case 'presse':
        buildPress(kit);
        break;
      case 'tour':
        buildLathe(kit);
        break;
      case 'fraiseuse':
        buildMill(kit);
        break;
      case 'soudure':
        buildWelder(kit);
        break;
      case 'cabine':
        buildBooth(kit);
        break;
      case 'poste':
        buildStation(kit);
        break;
      case 'compresseur':
        buildCompressor(kit);
        break;
    }
    this.ram = kit.ram;
    this.chuck = kit.chuck;
  }
}

function kindLabel(kind: MachineKind): string {
  return MACHINE_KINDS.find((entry) => entry.id === kind)?.label ?? 'Machine';
}

function resolveKind(value: MachineKind | undefined): MachineKind {
  const kind = value ?? DEFAULT_KIND;
  if (!MACHINE_KINDS.some((entry) => entry.id === kind)) {
    throw new Error(`Unknown machine kind "${kind}".`);
  }
  return kind;
}

function buildPress(kit: Kit): void {
  const steel = kit.paint('steel', '#8E969E', 0.25);
  const yellow = kit.paint('yellow', '#E2A30A', 0.16);
  const dark = kit.paint('dark', '#2A3036', 0.1);
  kit.box('base', 1.6, 0.28, 1.15, 0, 0.14, 0, dark);
  kit.box('column-left', 0.18, 1.7, 0.18, 0, 1.1, 0.42, steel);
  kit.box('column-right', 0.18, 1.7, 0.18, 0, 1.1, -0.42, steel);
  kit.box('crown', 0.5, 0.22, 1.15, 0, 1.95, 0, steel);
  const ram = kit.pivot('ram-pivot', 0, 1.45, 0);
  markDriven(ram);
  kit.box('ram', 0.28, 0.7, 0.28, 0, 0, 0, yellow, ram);
  kit.ram = ram;
  kit.box('bed', 1.1, 0.12, 0.7, 0, 0.34, 0, steel);
}

function buildLathe(kit: Kit): void {
  const steel = kit.paint('steel', '#B7BDC4', 0.3);
  const dark = kit.paint('dark', '#2C333A', 0.12);
  const blue = kit.paint('blue', '#2C5F8A', 0.16);
  kit.box('bed', 2.2, 0.28, 0.55, 0.1, 0.55, 0, steel);
  kit.box('head', 0.55, 0.7, 0.7, -0.75, 0.7, 0, blue);
  const chuck = kit.pivot('chuck', -0.4, 0.78, 0);
  chuck.rotation.z = Math.PI / 2;
  markDriven(chuck);
  kit.cyl('chuck', 0.36, 0.28, 0, 0, 0, dark, 'y', chuck);
  kit.chuck = chuck;
  kit.box('tail', 0.28, 0.4, 0.4, 0.85, 0.7, 0, dark);
  kit.box('leg-a', 0.16, 0.4, 0.4, -0.7, 0.2, 0, dark);
  kit.box('leg-b', 0.16, 0.4, 0.4, 0.8, 0.2, 0, dark);
}

function buildMill(kit: Kit): void {
  const steel = kit.paint('steel', '#C5C8CC', 0.28);
  const blue = kit.paint('blue', '#3D5A80', 0.14);
  const dark = kit.paint('dark', '#2A3036', 0.1);
  kit.box('base', 1.3, 0.2, 1.05, 0, 0.1, 0, dark);
  kit.box('column', 0.35, 1.5, 0.4, 0.4, 0.95, 0, blue);
  kit.box('table', 1.15, 0.1, 0.55, -0.15, 0.72, 0, steel);
  kit.box('head', 0.4, 0.35, 0.4, -0.05, 1.45, 0, steel);
  kit.cyl('tool', 0.08, 0.35, -0.05, 1.15, 0, dark, 'y');
}

function buildWelder(kit: Kit): void {
  const dark = kit.paint('dark', '#2C333A', 0.1);
  const steel = kit.paint('steel', '#8E969E', 0.2);
  const screen = kit.paint('screen', '#1E3A34', 0.05);
  kit.box('table', 1.3, 0.08, 0.75, 0, 0.85, 0, steel);
  kit.box('leg-a', 0.08, 0.85, 0.08, -0.55, 0.42, 0.28, dark);
  kit.box('leg-b', 0.08, 0.85, 0.08, 0.55, 0.42, 0.28, dark);
  kit.box('leg-c', 0.08, 0.85, 0.08, -0.55, 0.42, -0.28, dark);
  kit.box('leg-d', 0.08, 0.85, 0.08, 0.55, 0.42, -0.28, dark);
  kit.box('shield', 0.08, 0.7, 0.9, 0.55, 1.25, 0, screen);
  kit.box('pack', 0.35, 0.4, 0.25, -0.7, 0.4, 0, dark);
}

function buildBooth(kit: Kit): void {
  const wall = kit.paint('wall', '#F4F1EA', 0.05);
  const trim = kit.paint('trim', '#E07A2F', 0.1);
  const dark = kit.paint('dark', '#2A3036', 0.1);
  kit.box('back', 0.08, 2.4, 2.4, 1.5, 1.2, 0, wall);
  kit.box('left', 3, 2.4, 0.08, 0, 1.2, 1.16, wall);
  kit.box('right', 3, 2.4, 0.08, 0, 1.2, -1.16, wall);
  kit.box('roof', 3, 0.08, 2.4, 0, 2.4, 0, wall);
  kit.box('stripe', 0.06, 0.18, 2.4, -1.45, 1.3, 0, trim);
  kit.cyl('vent', 0.35, 0.4, 0.4, 2.6, 0, dark, 'y');
}

function buildStation(kit: Kit): void {
  const top = kit.paint('top', '#D9D4C8', 0.08);
  const steel = kit.paint('steel', '#5C656E', 0.16);
  const lamp = kit.paint('lamp', '#F4E7C5', 0.3);
  kit.box('top', 1.2, 0.06, 0.7, 0, 0.9, 0, top);
  kit.box('leg-a', 0.06, 0.9, 0.06, -0.52, 0.45, 0.28, steel);
  kit.box('leg-b', 0.06, 0.9, 0.06, 0.52, 0.45, 0.28, steel);
  kit.box('leg-c', 0.06, 0.9, 0.06, -0.52, 0.45, -0.28, steel);
  kit.box('leg-d', 0.06, 0.9, 0.06, 0.52, 0.45, -0.28, steel);
  kit.box('jig', 0.2, 0.12, 0.16, -0.3, 0.99, 0, steel);
  kit.box('lamp', 0.16, 0.05, 0.16, 0.35, 1.45, 0, lamp);
  kit.box('neck', 0.04, 0.45, 0.04, 0.35, 1.2, 0, steel);
}

function buildCompressor(kit: Kit): void {
  const tank = kit.paint('tank', '#3D7A9C', 0.25);
  const dark = kit.paint('dark', '#2A3036', 0.12);
  const steel = kit.paint('steel', '#C5C8CC', 0.3);
  kit.cyl('tank', 0.55, 1.5, 0, 0.55, 0, tank, 'x');
  kit.box('motor', 0.45, 0.4, 0.4, 0.85, 0.55, 0, dark);
  kit.box('leg-a', 0.08, 0.28, 0.4, -0.5, 0.14, 0, steel);
  kit.box('leg-b', 0.08, 0.28, 0.4, 0.5, 0.14, 0, steel);
}
