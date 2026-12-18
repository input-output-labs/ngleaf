import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { AbstractEntity, EntityMetadataOptions, isHeldNode } from './abstract-entity';
import { AnimationClip } from './animation-command';
import { Kit, standInHighlight } from './equipment-kit';
import { Vec3 } from './vec3';

export interface RackEntityOptions extends EntityMetadataOptions {
  id?: string;
  name?: string;
  /** Largeur en mètres, sur l'axe X. */
  width?: number;
  /** Nombre d'étages. */
  floors?: number;
  position?: Vec3;
  rotation?: Vec3;
}

const RACK_FLOORS = 3;
const RACK_POST = 0.08;
const RACK_BAY = 2.7;
const RACK_SHELF = 0.75;
const RACK_BEAM = 0.08;
const RACK_GAP = 0.08;

export class RackEntity extends AbstractEntity {
  private name: string;
  private width: number | undefined;
  private floors: number | undefined;
  private root: TransformNode | null = null;
  private surfaces: StandardMaterial[] = [];

  constructor(options: RackEntityOptions = {}) {
    super(options);
    this.width = options.width;
    this.floors = options.floors;
    this.name = options.name?.trim() || 'Rack';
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
    return this.mesure();
  }

  setWidth(width: number): this {
    const next = clampMesure(width, 1.2, 24, this.mesure());
    if (this.width === next) {
      return this;
    }
    this.width = next;
    this.rebuild();
    return this;
  }

  getFloors(): number {
    return this.floorCount();
  }

  setFloors(floors: number): this {
    const next = clampFloors(floors, this.floorCount());
    if (this.floors === next) {
      return this;
    }
    this.floors = next;
    this.rebuild();
    return this;
  }

  protected onCarryChanged(): void {
    this.placeCarried();
  }

  protected carryPoint(entity: AbstractEntity, index: number): { x: number; y: number; z: number } {
    const items = [...this.getCarried()];
    if (!items.includes(entity)) {
      items.push(entity);
    }
    const slots = rangerSurRack(items, this.getWidth(), this.floorCount());
    return slots[Math.max(0, items.indexOf(entity))] ?? { x: 0, y: 0.74, z: 0 };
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

  private mesure(): number {
    const stored = this.width;
    if (stored === undefined || !Number.isFinite(stored)) {
      return RACK_BAY;
    }
    return Math.min(24, Math.max(1.2, stored));
  }

  private floorCount(): number {
    const stored = this.floors;
    if (stored === undefined || !Number.isFinite(stored)) {
      return RACK_FLOORS;
    }
    return clampFloors(stored, RACK_FLOORS);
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
    buildRack(kit, this.mesure(), this.floorCount());
  }
}

function clampMesure(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
}

function buildRack(kit: Kit, width: number, floors: number): void {
  const orange = kit.paint('upright', '#E07A2F', 0.12);
  const blue = kit.paint('beam', '#2C5F8A', 0.14);
  const levels = clampFloors(floors, RACK_FLOORS);
  const postHeight = 0.7 + (levels - 1) * RACK_SHELF + 0.35;
  const half = width / 2 - RACK_POST / 2;
  const bays = Math.max(1, Math.ceil((half * 2) / RACK_BAY));
  const frames = bays + 1;
  for (let frame = 0; frame < frames; frame += 1) {
    const x = -half + (half * 2 * frame) / (frames - 1);
    kit.box(`post-f-${frame}`, RACK_POST, postHeight, RACK_POST, x, postHeight / 2, 0.45, orange);
    kit.box(`post-b-${frame}`, RACK_POST, postHeight, RACK_POST, x, postHeight / 2, -0.45, orange);
    kit.box(`foot-${frame}`, RACK_POST, RACK_POST, 0.9, x, 0.12, 0, orange);
  }
  for (let level = 0; level < levels; level += 1) {
    const y = 0.7 + level * RACK_SHELF;
    kit.box(`beam-f-${level}`, width, RACK_BEAM, 0.06, 0, y, 0.45, blue);
    kit.box(`beam-b-${level}`, width, RACK_BEAM, 0.06, 0, y, -0.45, blue);
  }
}

/** Pose chaque charge sur une étagère : bas d'abord, puis de gauche à droite, centré dans la travée. */

function rangerSurRack(
  items: AbstractEntity[],
  width: number,
  floors: number,
): { x: number; y: number; z: number }[] {
  const levels = clampFloors(floors, RACK_FLOORS);
  const half = width / 2 - RACK_POST / 2;
  const span = Math.max(RACK_POST, half * 2);
  const bays = Math.max(1, Math.ceil(span / RACK_BAY));
  const baySpan = span / bays;
  const clear = Math.max(0.2, baySpan - RACK_POST);
  const gap = RACK_SHELF - RACK_BEAM;
  const boxes = items.map(mesurePortee);
  const shelf = new Array<number>(items.length);
  const bay = new Array<number>(items.length);
  const used = Array.from({ length: levels }, () => new Array<number>(bays).fill(0));
  for (let index = 0; index < items.length; index += 1) {
    const need = boxes[index].width;
    const tall = boxes[index].height > gap + 0.02;
    let placed = false;
    for (let level = tall ? levels - 1 : 0; level < levels && !placed; level += 1) {
      if (tall && level < levels - 1) {
        continue;
      }
      for (let place = 0; place < bays && !placed; place += 1) {
        const before = used[level][place] > 0 ? RACK_GAP : 0;
        if (used[level][place] + before + need <= clear + 0.001) {
          used[level][place] += before + need;
          shelf[index] = level;
          bay[index] = place;
          placed = true;
        }
      }
    }
    if (!placed) {
      const level = levels - 1;
      let chosen = 0;
      for (let place = 1; place < bays; place += 1) {
        if (used[level][place] < used[level][chosen]) {
          chosen = place;
        }
      }
      const before = used[level][chosen] > 0 ? RACK_GAP : 0;
      used[level][chosen] += before + need;
      shelf[index] = level;
      bay[index] = chosen;
    }
  }
  const groups = Array.from({ length: levels }, () => Array.from({ length: bays }, () => [] as number[]));
  for (let index = 0; index < items.length; index += 1) {
    groups[shelf[index]][bay[index]].push(index);
  }
  const slots = items.map(() => ({ x: 0, y: 0.7 + RACK_BEAM / 2, z: 0 }));
  for (let level = 0; level < levels; level += 1) {
    const y = 0.7 + level * RACK_SHELF + RACK_BEAM / 2;
    for (let place = 0; place < bays; place += 1) {
      const group = groups[level][place];
      if (group.length === 0) {
        continue;
      }
      let total = 0;
      for (let nth = 0; nth < group.length; nth += 1) {
        total += boxes[group[nth]].width + (nth > 0 ? RACK_GAP : 0);
      }
      const center = -half + baySpan * (place + 0.5);
      let cursor = center - total / 2;
      for (const index of group) {
        const itemWidth = boxes[index].width;
        slots[index] = { x: cursor + itemWidth / 2, y, z: 0 };
        cursor += itemWidth + RACK_GAP;
      }
    }
  }
  return slots;
}

function mesurePortee(entity: AbstractEntity): { width: number; height: number } {
  return entity.localSize();
}

function clampFloors(value: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(8, Math.max(1, Math.round(value)));
}

