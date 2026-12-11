import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { AbstractEntity, EntityMetadataOptions, isHeldNode } from './abstract-entity';
import { AnimationClip } from './animation-command';
import { markDriven } from './batch-thin';
import { Kit, standInHighlight } from './equipment-kit';
import { Vec3 } from './vec3';

/** Point du path d'un convoyeur, en mètres, dans le repère de l'entité. `y` est le dessus du tapis. */
export interface PathPoint {
  x: number;
  y: number;
  z: number;
}

export interface ConveyorEntityOptions extends EntityMetadataOptions {
  id?: string;
  name?: string;
  position?: Vec3;
  rotation?: Vec3;
  /** Points du tapis. Au moins deux points. */
  path?: { x: number; y?: number; z: number }[];
}

const BELT_TOP = 0.64;
const BELT_SPEED = 1.4;
/** Demi-largeur du tapis. Le suivant commence juste après, sans recouvrement. */
const BELT_HALF = 0.31;

export class ConveyorEntity extends AbstractEntity {
  private name: string;
  private root: TransformNode | null = null;
  private surfaces: StandardMaterial[] = [];
  private rollers: TransformNode[] = [];
  private path: PathPoint[] = defaultChemin();
  /** Distance déjà parcourue par la charge, en mètres, pendant le défilement. */
  private avance = 0;
  /** Distance de chaque objet au début du défilement, pour ne pas les répartir à nouveau. */
  private beltOffset = new Map<string, number>();
  /** Objets déjà déposés au bout du tapis, pour les écarter les uns des autres. */
  private beltDrops = 0;
  /** Récepteur optionnel d'un objet qui arrive au bout du tapis. */
  private autoTransfer: AbstractEntity | null = null;

  constructor(options: ConveyorEntityOptions = {}) {
    super(options);
    this.name = options.name?.trim() || 'Conveyor';
    if (options.path) {
      this.path = normaliserChemin(options.path);
    }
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

  /** Entité qui reçoit un objet arrivé au bout du tapis. `null` le pose au sol. */
  getAutoTransfer(): AbstractEntity | null {
    const target = this.autoTransfer;
    if (!target || target === this || !target.isAttached || this.getCarried().includes(target)) {
      return null;
    }
    return target;
  }

  setAutoTransfer(entity: AbstractEntity | null): this {
    this.autoTransfer = entity && entity !== this ? entity : null;
    return this;
  }

  /** Points du tapis, en mètres locaux. Le dessus du tapis est `y`. */
  getPath(): PathPoint[] {
    return this.path.map((point) => ({ ...point }));
  }

  /** Remplace le path. Il faut au moins deux points. `y` manquant vaut le dessus standard du tapis. */
  setPath(path: { x: number; y?: number; z: number }[]): this {
    this.path = normaliserChemin(path);
    this.avance = 0;
    this.beltOffset.clear();
    this.beltDrops = 0;
    this.rebuild();
    return this;
  }

  protected onCarryChanged(): void {
    const kept = new Set(this.getCarried().map((item) => item.id));
    for (const id of this.beltOffset.keys()) {
      if (!kept.has(id)) {
        this.beltOffset.delete(id);
      }
    }
    this.placeCarried();
  }

  protected carryPoint(entity: AbstractEntity, index: number): { x: number; y: number; z: number } {
    const items = [...this.getCarried()];
    if (!items.includes(entity)) {
      items.push(entity);
    }
    return this.beltSlot(items, Math.max(0, items.indexOf(entity)));
  }

  protected carrySlot(index: number): { x: number; y: number; z: number } {
    return this.beltSlot(this.getCarried(), index);
  }

  /** Place sur le tapis. Le premier arrivé est le plus avancé ; un transfert se met en dernier. */
  private beltSlot(items: readonly AbstractEntity[], index: number): { x: number; y: number; z: number } {
    const total = longueurChemin(this.path);
    const entity = items[index];
    const carried = this.getCarried();
    const aboard = !!entity && carried.includes(entity);
    if (!this.exitsAtBeltEnd() && this.avance === 0 && this.beltOffset.size > 0) {
      this.beltOffset.clear();
    }
    const othersPlaced = carried.some((item) => item !== entity && this.beltOffset.has(item.id));
    const joining = !!entity && (!aboard || (carried[carried.length - 1] === entity && !this.beltOffset.has(entity.id)));
    let distance: number;
    if (othersPlaced && joining) {
      distance = this.placeLast(entity, aboard);
    } else if (aboard && entity && (this.avance > 0 || this.beltOffset.has(entity.id))) {
      distance = this.baseOnBelt(entity, carried.indexOf(entity)) + this.avance;
    } else {
      distance = this.fifoDistance(items, index);
    }
    if (this.exitsAtBeltEnd()) {
      if (distance >= total) {
        return pointSurChemin(this.path, total, false);
      }
      return pointSurChemin(this.path, Math.max(0, distance), false);
    }
    return pointSurChemin(this.path, distance);
  }

  /** Longueur de l'objet le long du tapis, en mètres. */
  private alongBelt(entity: AbstractEntity): number {
    return Math.max(0.35, entity.localSize().width);
  }

  /**
   * File d'attente au début du tapis.
   * L'index 0 (premier arrivé) est le plus loin ; le dernier arrivé est le plus près du départ.
   */
  private fifoDistance(items: readonly AbstractEntity[], index: number): number {
    const gap = 0.16;
    let cursor = 0.04;
    if (items.length === 0) {
      return 0.3;
    }
    const clamped = Math.min(Math.max(0, index), items.length - 1);
    const fromStart = items.length - 1 - clamped;
    for (let place = 0; place <= fromStart; place += 1) {
      const item = items[items.length - 1 - place];
      const span = item ? this.alongBelt(item) : 0.5;
      if (place === fromStart) {
        return cursor + span / 2;
      }
      cursor += span + gap;
    }
    return 0.3;
  }

  /**
   * Le nouvel objet entre au début du tapis, même si la file a déjà avancé.
   * Seuls les objets encore sur cette entrée se décalent d'une place.
   */
  private placeLast(entity: AbstractEntity, store: boolean): number {
    const span = this.alongBelt(entity);
    const gap = 0.16;
    const margin = 0.04;
    const minimum = margin + span / 2;
    const carried = this.getCarried();
    const visuals = carried
      .filter((other) => other && other !== entity)
      .map((other) => {
        const known = this.beltOffset.get(other.id);
        const visual = known !== undefined
          ? known + this.avance
          : this.fifoDistance(carried, carried.indexOf(other)) + this.avance;
        return { other, visual, span: this.alongBelt(other), known };
      })
      .sort((a, b) => a.visual - b.visual);
    let nextStart = margin + span + gap;
    for (const item of visuals) {
      const itemStart = item.visual - item.span / 2;
      if (itemStart >= nextStart - 0.001) {
        break;
      }
      const shift = nextStart - itemStart;
      if (store) {
        const base = item.known !== undefined ? item.known : item.visual - this.avance;
        this.beltOffset.set(item.other.id, base + shift);
      }
      nextStart += item.span + gap;
    }
    if (store) {
      this.beltOffset.set(entity.id, minimum - this.avance);
    }
    return minimum;
  }

  private rememberBeltPlaces(): void {
    const items = [...this.getCarried()];
    const fresh = items.every((item) => !this.beltOffset.has(item.id));
    items.forEach((item, index) => {
      if (this.beltOffset.has(item.id)) {
        return;
      }
      if (fresh) {
        this.beltOffset.set(item.id, this.fifoDistance(items, index));
        return;
      }
      this.placeLast(item, true);
    });
  }

  private baseOnBelt(entity: AbstractEntity, index: number): number {
    const known = this.beltOffset.get(entity.id);
    if (known !== undefined) {
      return known;
    }
    const packed = this.fifoDistance(this.getCarried(), index);
    const distance = this.avance > 0.01 ? packed - this.avance : packed;
    this.beltOffset.set(entity.id, distance);
    return distance;
  }

  private dropPastBeltEnd(): void {
    const total = longueurChemin(this.path);
    const leaving = this.getCarried().filter((item) => {
      const base = this.beltOffset.get(item.id) ?? 0;
      return base + this.avance >= total - 0.02;
    });
    for (const item of leaving) {
      const target = this.getAutoTransfer();
      const sent = target ? this.passCarriedTo(target, [item]) : false;
      if (!sent || !this.getCarried().includes(item)) {
        this.beltOffset.delete(item.id);
      } else {
        this.beltOffset.set(item.id, total);
      }
      if (!sent) {
        this.releaseAtBeltEnd(item);
      }
    }
  }

  private exitsAtBeltEnd(): boolean {
    return this.dropsAutomatically() || this.getAutoTransfer() !== null;
  }

  private releaseAtBeltEnd(entity: AbstractEntity): void {
    const path = this.path;
    const end = path[path.length - 1];
    const before = path.length > 1 ? path[path.length - 2] : end;
    let dx = end.x - before.x;
    let dz = end.z - before.z;
    const flat = Math.hypot(dx, dz);
    if (flat < 1e-4) {
      dx = 1;
      dz = 0;
    } else {
      dx /= flat;
      dz /= flat;
    }
    const column = this.beltDrops % 3;
    const row = Math.floor(this.beltDrops / 3);
    this.beltDrops += 1;
    const along = 0.6 + row * 0.55;
    const side = (column - 1) * 0.55;
    const localX = end.x + dx * along - dz * side;
    const localZ = end.z + dz * along + dx * side;
    const yaw = this.getRotation().y;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const origin = this.getPosition();
    this.releaseCarriedAt(entity, {
      x: origin.x + localX * cos + localZ * sin,
      z: origin.z - localX * sin + localZ * cos,
      yaw,
    });
  }

  protected clips(): AnimationClip[] {
    if (this.rollers.length === 0) {
      return [];
    }
    const duration = Math.max(3, longueurChemin(this.path) / BELT_SPEED);
    return [{
      id: 'defilement',
      name: 'Belt',
      duration,
      apply: (temps) => {
        const total = longueurChemin(this.path);
        const next = Math.min(1, temps / duration) * total;
        if (this.avance > next + 0.05) {
          if (this.exitsAtBeltEnd()) {
            this.avance = total;
            this.rememberBeltPlaces();
            this.placeCarried();
            this.dropPastBeltEnd();
          } else {
            this.beltOffset.clear();
          }
        }
        this.avance = next;
        this.rememberBeltPlaces();
        const spin = temps * 5;
        for (const roller of this.rollers) {
          roller.rotation.x = Math.PI / 2;
          roller.rotation.y = 0;
          roller.rotation.z = spin;
        }
        this.placeCarried();
        if (this.exitsAtBeltEnd()) {
          this.dropPastBeltEnd();
        }
      },
      release: () => {
        if (this.exitsAtBeltEnd()) {
          const total = longueurChemin(this.path);
          if (this.avance >= total - 0.5) {
            this.avance = total;
            this.dropPastBeltEnd();
          } else {
            for (const item of this.getCarried()) {
              const base = this.beltOffset.get(item.id);
              if (base !== undefined) {
                this.beltOffset.set(item.id, base + this.avance);
              }
            }
          }
        } else {
          this.beltOffset.clear();
        }
        this.avance = 0;
        for (const roller of this.rollers) {
          roller.rotation.x = Math.PI / 2;
          roller.rotation.y = 0;
          roller.rotation.z = 0;
        }
        this.placeCarried();
      },
    }];
  }

  protected createNode(scene: Scene): TransformNode {
    this.root = new TransformNode(this.id, scene);
    this.build(scene);
    return this.root;
  }

  protected onDetached(): void {
    this.root = null;
    this.rollers = [];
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
      this.rollers = [];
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
    buildConveyor(kit, this.path);
    this.rollers = kit.rollers;
  }
}

function buildConveyor(kit: Kit, path: PathPoint[]): void {
  const steel = kit.paint('steel', '#8E969E', 0.22);
  const dark = kit.paint('dark', '#2A3036', 0.12);
  const belt = kit.paint('belt', '#3A4148', 0.05);
  const points = path.length >= 2 ? path : defaultChemin();
  for (let index = 0; index < points.length; index += 1) {
    const point = points[index];
    const height = Math.max(point.y, 0.08);
    kit.box(`leg-${index}`, 0.14, height, 0.14, point.x, height / 2, point.z, steel);
  }
  const dirs = segmentsOf(points);
  for (let index = 0; index < dirs.length; index += 1) {
    const dir = dirs[index];
    if (dir.length < 0.15) {
      continue;
    }
    const insetStart = index > 0 ? jointInset(dirs[index - 1], dir) : 0;
    const insetEnd = index < dirs.length - 1 ? jointInset(dir, dirs[index + 1]) : 0;
    const heading = horizontalUnit(dir);
    const start = {
      x: points[index].x + heading.x * insetStart,
      y: points[index].y,
      z: points[index].z + heading.z * insetStart,
    };
    const end = {
      x: points[index + 1].x - heading.x * insetEnd,
      y: points[index + 1].y,
      z: points[index + 1].z - heading.z * insetEnd,
    };
    if (index > 0) {
      buildJoint(kit, points[index], dirs[index - 1], dir, belt, steel);
    }
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const dz = end.z - start.z;
    const length = Math.hypot(dx, dy, dz);
    if (length < 0.15) {
      continue;
    }
    const pivot = kit.pivot(
      `segment-${index}`,
      (start.x + end.x) / 2,
      (start.y + end.y) / 2,
      (start.z + end.z) / 2,
    );
    pivot.rotation.y = Math.atan2(-dz, dx);
    pivot.rotation.z = Math.atan2(dy, Math.hypot(dx, dz));
    kit.box(`belt-${index}`, length, 0.05, 0.62, 0, -0.03, 0, belt, pivot);
    kit.box(`rail-a-${index}`, length, 0.1, 0.06, 0, 0.03, 0.34, steel, pivot);
    kit.box(`rail-b-${index}`, length, 0.1, 0.06, 0, 0.03, -0.34, steel, pivot);
    const rolls = Math.max(2, Math.round(length / 0.85));
    for (let roll = 0; roll < rolls; roll += 1) {
      const along = -length / 2 + (roll + 0.5) * (length / rolls);
      const spin = kit.pivot(`roll-${index}-${roll}`, along, -0.09, 0, pivot);
      spin.rotation.x = Math.PI / 2;
      markDriven(spin);
      kit.cyl(`roll-${index}-${roll}`, 0.1, 0.58, 0, 0, 0, dark, 'y', spin);
      kit.rollers.push(spin);
    }
  }
}

function pointSurChemin(path: PathPoint[], distance: number, wrap = true): PathPoint {
  const total = longueurChemin(path);
  if (total < 0.001 || path.length === 0) {
    return path[0] ?? { x: 0, y: BELT_TOP, z: 0 };
  }
  let reste = distance;
  if (wrap) {
    reste = ((distance % total) + total) % total;
  } else {
    reste = Math.min(Math.max(0, distance), total - 0.001);
  }
  for (let index = 0; index < path.length - 1; index += 1) {
    const start = path[index];
    const end = path[index + 1];
    const length = Math.hypot(end.x - start.x, end.y - start.y, end.z - start.z);
    if (reste <= length || index === path.length - 2) {
      const part = length < 0.001 ? 0 : Math.min(1, reste / length);
      return {
        x: start.x + (end.x - start.x) * part,
        y: start.y + (end.y - start.y) * part,
        z: start.z + (end.z - start.z) * part,
      };
    }
    reste -= length;
  }
  return path[path.length - 1];
}

function segmentsOf(points: PathPoint[]): { x: number; y: number; z: number; length: number }[] {
  const dirs = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    const start = points[index];
    const end = points[index + 1];
    const x = end.x - start.x;
    const y = end.y - start.y;
    const z = end.z - start.z;
    const length = Math.hypot(x, y, z);
    dirs.push(length < 1e-6
      ? { x: 0, y: 0, z: 0, length: 0 }
      : { x: x / length, y: y / length, z: z / length, length });
  }
  return dirs;
}

/** Recul partagé des deux tapis, pour qu'une cale les relie sans trou ni recouvrement. */

function jointInset(
  previous: { x: number; y: number; z: number; length: number },
  next: { x: number; y: number; z: number; length: number },
): number {
  const limit = Math.min(previous.length, next.length) * 0.45;
  return Math.min(departApresJonction(previous, next), Math.max(0, limit));
}

function horizontalUnit(dir: { x: number; z: number }): { x: number; z: number } {
  const length = Math.hypot(dir.x, dir.z);
  if (length < 1e-4) {
    return { x: 1, z: 0 };
  }
  return { x: dir.x / length, z: dir.z / length };
}

/** Cale triangulaire entre deux tapis, à la hauteur du point de jonction. */

function buildJoint(
  kit: Kit,
  joint: PathPoint,
  previous: { x: number; y: number; z: number; length: number },
  next: { x: number; y: number; z: number; length: number },
  belt: StandardMaterial,
  steel: StandardMaterial,
): void {
  const inset = jointInset(previous, next);
  if (inset < 0.02) {
    return;
  }
  const incoming = horizontalUnit(previous);
  const outgoing = horizontalUnit(next);
  const sideIn = { x: -incoming.z, z: incoming.x };
  const sideOut = { x: -outgoing.z, z: outgoing.x };
  const end = {
    x: joint.x - incoming.x * inset,
    z: joint.z - incoming.z * inset,
  };
  const start = {
    x: joint.x + outgoing.x * inset,
    z: joint.z + outgoing.z * inset,
  };
  const corners = [
    { x: end.x + sideIn.x * BELT_HALF, z: end.z + sideIn.z * BELT_HALF },
    { x: end.x - sideIn.x * BELT_HALF, z: end.z - sideIn.z * BELT_HALF },
    { x: start.x + sideOut.x * BELT_HALF, z: start.z + sideOut.z * BELT_HALF },
    { x: start.x - sideOut.x * BELT_HALF, z: start.z - sideOut.z * BELT_HALF },
  ].filter((point, index, all) => all.findIndex((other) => Math.hypot(other.x - point.x, other.z - point.z) < 0.01) === index);
  if (corners.length < 3) {
    return;
  }
  const cx = corners.reduce((sum, point) => sum + point.x, 0) / corners.length;
  const cz = corners.reduce((sum, point) => sum + point.z, 0) / corners.length;
  corners.sort((a, b) => Math.atan2(a.z - cz, a.x - cx) - Math.atan2(b.z - cz, b.x - cx));
  const top = joint.y - 0.005;
  const positions: number[] = [];
  const push = (x: number, y: number, z: number) => positions.push(x, y, z);
  for (let index = 1; index < corners.length - 1; index += 1) {
    push(corners[0].x, top, corners[0].z);
    push(corners[index].x, top, corners[index].z);
    push(corners[index + 1].x, top, corners[index + 1].z);
    push(corners[0].x, top - 0.05, corners[0].z);
    push(corners[index + 1].x, top - 0.05, corners[index + 1].z);
    push(corners[index].x, top - 0.05, corners[index].z);
  }
  kit.solid(`joint-${joint.x.toFixed(2)}-${joint.z.toFixed(2)}`, positions, belt);
  let outerA = corners[0];
  let outerB = corners[1];
  let span = 0;
  for (let index = 0; index < corners.length; index += 1) {
    const following = corners[(index + 1) % corners.length];
    const length = Math.hypot(following.x - corners[index].x, following.z - corners[index].z);
    if (length > span) {
      span = length;
      outerA = corners[index];
      outerB = following;
    }
  }
  const dx = outerB.x - outerA.x;
  const dz = outerB.z - outerA.z;
  const rail = kit.pivot(
    `joint-rail-${joint.x.toFixed(2)}-${joint.z.toFixed(2)}`,
    (outerA.x + outerB.x) / 2,
    joint.y + 0.03,
    (outerA.z + outerB.z) / 2,
  );
  rail.rotation.y = Math.atan2(-dz, dx);
  kit.box(`joint-rail-bar-${joint.x.toFixed(2)}-${joint.z.toFixed(2)}`, span, 0.1, 0.06, 0, 0, 0, steel, rail);
}

/** Recul du tapis suivant, le long de sa direction, pour qu'il commence au bout du précédent. */

function departApresJonction(
  previous: { x: number; y: number; z: number },
  next: { x: number; y: number; z: number },
): number {
  const previousGround = Math.hypot(previous.x, previous.z);
  const nextGround = Math.hypot(next.x, next.z);
  if (previousGround < 1e-4 || nextGround < 1e-4) {
    return 0;
  }
  const cos = Math.min(1, Math.max(-1, (previous.x * next.x + previous.z * next.z) / (previousGround * nextGround)));
  const turn = Math.acos(cos);
  if (turn < 0.05) {
    return 0;
  }
  return BELT_HALF * Math.tan(turn / 2);
}

function defaultChemin(): PathPoint[] {
  return [
    { x: -4, y: BELT_TOP, z: 0 },
    { x: 4, y: BELT_TOP, z: 0 },
  ];
}

function normaliserChemin(path: { x: number; y?: number; z: number }[]): PathPoint[] {
  if (path.length < 2) {
    throw new Error('A conveyor path needs at least two points.');
  }
  return path.map((point, index) => {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.z) || (point.y !== undefined && !Number.isFinite(point.y))) {
      throw new Error(`Conveyor point ${index + 1} is not a valid position.`);
    }
    return { x: point.x, y: point.y ?? BELT_TOP, z: point.z };
  });
}

function longueurChemin(path: PathPoint[]): number {
  let total = 0;
  for (let index = 0; index < path.length - 1; index += 1) {
    const start = path[index];
    const end = path[index + 1];
    total += Math.hypot(end.x - start.x, end.y - start.y, end.z - start.z);
  }
  return total;
}

