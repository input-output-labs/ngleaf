import type { RoutePoint } from './movable-entity';

/** An attached entity the solid map can read. */
export interface MappedEntity {
  readonly id: string;
  isSolid(): boolean;
  getHolder(): MappedEntity | null;
  getPosition(): { x: number; y: number; z: number };
  getRotation(): { x: number; y: number; z: number };
  solidHalfExtents(): { halfX: number; halfZ: number } | null;
  /** Local pieces of the solid footprint. A building is its walls, with gaps at the doors. */
  solidParts(): { localX: number; localZ: number; halfX: number; halfZ: number }[];
  /** Height of the obstacle, in meters, from its base. */
  solidHeight(): number;
  /** Tallest rise, in meters, this mover may pass over. */
  maxStep(): number;
  pathClearance(): number;
}

/** One non-traversable footprint on the virtual map, in meters. */
export interface SolidFootprint {
  id: string;
  x: number;
  z: number;
  halfX: number;
  halfZ: number;
  yaw: number;
  /** World altitude of the top of the obstacle. */
  top: number;
}

const attached = new Set<MappedEntity>();

/** Keeps every entity that enters the scene, so solidity is always current. */
export function trackEntity(entity: MappedEntity): void {
  attached.add(entity);
}

export function untrackEntity(entity: MappedEntity): void {
  attached.delete(entity);
}

/** Footprints of the entities that cannot be crossed right now. */
export function solidFootprints(except?: MappedEntity): SolidFootprint[] {
  const footprints: SolidFootprint[] = [];
  for (const entity of attached) {
    if (entity === except || entity.getHolder() || !entity.isSolid()) {
      continue;
    }
    const yaw = entity.getRotation().y;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const position = entity.getPosition();
    for (const part of entity.solidParts()) {
      if (part.halfX <= 0 || part.halfZ <= 0) {
        continue;
      }
      footprints.push({
        id: entity.id,
        x: position.x + part.localX * cos + part.localZ * sin,
        z: position.z - part.localX * sin + part.localZ * cos,
        halfX: part.halfX,
        halfZ: part.halfZ,
        yaw,
        top: position.y + entity.solidHeight(),
      });
    }
  }
  return footprints;
}

/**
 * Inserts waypoints so a ground route goes around obstacles taller than the mover can step over.
 * A lower obstacle stays on the path: the altitude rises to its top, then returns to the floor.
 * A leg that has no way around a tall obstacle is left straight, and the mover may cross.
 */
export function detourAroundSolids(mover: MappedEntity, points: readonly RoutePoint[]): RoutePoint[] {
  const floor = 0;
  const clearance = mover.maxStep();
  const boxes = solidFootprints(mover).map(toBox);
  const blocking = boxes.filter((box) => box.top - floor > clearance);
  const crossable = boxes.filter((box) => {
    const rise = box.top - floor;
    return rise > 0.02 && rise <= clearance;
  });
  const margin = Math.max(0.3, mover.pathClearance());
  const here = mover.getPosition();
  const flat: RoutePoint[] = [{ x: here.x, z: here.z, y: here.y }];
  if (blocking.length === 0) {
    flat.push(...points);
  } else {
    let cursor: { x: number; z: number } = here;
    for (const point of points) {
      flat.push(...planLeg(cursor, point, blocking, margin));
      cursor = point;
    }
  }
  return lift(flat, crossable, floor);
}

interface Box {
  id: string;
  x: number;
  z: number;
  halfX: number;
  halfZ: number;
  cos: number;
  sin: number;
  top: number;
}

function toBox(footprint: SolidFootprint): Box {
  return {
    id: footprint.id,
    x: footprint.x,
    z: footprint.z,
    halfX: footprint.halfX,
    halfZ: footprint.halfZ,
    cos: Math.cos(footprint.yaw),
    sin: Math.sin(footprint.yaw),
    top: footprint.top,
  };
}

/** Gives each corner an altitude, and inserts a point where the path steps onto or off a low obstacle. */
function lift(flat: RoutePoint[], crossable: Box[], floor: number): RoutePoint[] {
  if (flat.length < 2) {
    return [];
  }
  const lifted: RoutePoint[] = [];
  let previousY = altitudeAt(flat[0], crossable, flat[0].y ?? floor);
  for (let index = 1; index < flat.length; index += 1) {
    const from = flat[index - 1];
    const to = flat[index];
    const distance = Math.hypot(to.x - from.x, to.z - from.z);
    const steps = Math.max(1, Math.ceil(distance / 0.35));
    let prior = { x: from.x, z: from.z };
    let priorY = altitudeAt(from, crossable, from.y ?? floor);
    for (let step = 1; step <= steps; step += 1) {
      const t = step / steps;
      const point = { x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t };
      const end = step === steps;
      const y = altitudeAt(end ? to : point, crossable, end ? (to.y ?? floor) : floor);
      const changed = Math.abs(y - priorY) > 0.03;
      if (!end && !changed) {
        prior = point;
        continue;
      }
      if (changed) {
        const last = lifted[lifted.length - 1];
        const same = last && Math.hypot(last.x - prior.x, last.z - prior.z) <= 0.05 && Math.abs((last.y ?? priorY) - priorY) <= 0.03;
        if (!same) {
          lifted.push({ x: prior.x, y: priorY, z: prior.z });
        }
      }
      lifted.push(end ? { x: to.x, y, z: to.z, land: to.land } : { x: point.x, y, z: point.z });
      prior = point;
      priorY = y;
    }
    previousY = priorY;
  }
  return lifted.length > 0 ? lifted : flat.slice(1).map((point) => ({ ...point, y: point.y ?? previousY }));
}

function altitudeAt(point: { x: number; z: number }, boxes: Box[], floor: number): number {
  let top = floor;
  for (const box of boxes) {
    if (box.top > top && inside(box, point, 0)) {
      top = box.top;
    }
  }
  return top;
}

function planLeg(from: { x: number; z: number }, to: RoutePoint, boxes: Box[], margin: number): RoutePoint[] {
  if (!hits(from, to, boxes, margin)) {
    return [to];
  }
  if (insideAny(to, boxes, 0)) {
    return [to];
  }
  const around = search(from, to, boxes, margin);
  return around ?? [to];
}

function search(from: { x: number; z: number }, to: RoutePoint, boxes: Box[], margin: number): RoutePoint[] | null {
  const bounds = gridBounds(from, to, boxes, margin);
  const spanX = Math.max(1, bounds.maxX - bounds.minX);
  const spanZ = Math.max(1, bounds.maxZ - bounds.minZ);
  let cell = 0.5;
  let cols = Math.ceil(spanX / cell) + 1;
  let rows = Math.ceil(spanZ / cell) + 1;
  while (cols * rows > 14000 && cell < 2.4) {
    cell *= 1.4;
    cols = Math.ceil(spanX / cell) + 1;
    rows = Math.ceil(spanZ / cell) + 1;
  }
  const blocked = new Uint8Array(cols * rows);
  const key = (i: number, j: number) => j * cols + i;
  const world = (i: number, j: number) => ({ x: bounds.minX + i * cell, z: bounds.minZ + j * cell });
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < cols; i += 1) {
      const point = world(i, j);
      if (insideAny(point, boxes, margin)) {
        blocked[key(i, j)] = 1;
      }
    }
  }
  const start = clampCell(from, bounds, cell, cols, rows);
  const goal = nearestOpen(to, bounds, cell, cols, rows, blocked, 8);
  if (!goal) {
    return null;
  }
  blocked[key(start.i, start.j)] = 0;
  const found = route(start, goal, cols, rows, blocked);
  if (!found) {
    return null;
  }
  const raw = found.map((step) => world(step.i, step.j));
  raw[0] = { x: from.x, z: from.z };
  raw[raw.length - 1] = { x: to.x, z: to.z };
  const smooth = shorten(raw, boxes, margin);
  const leg: RoutePoint[] = [];
  for (let index = 1; index < smooth.length; index += 1) {
    const point = smooth[index];
    leg.push(index === smooth.length - 1 ? { x: point.x, y: to.y, z: point.z, land: to.land } : { x: point.x, z: point.z });
  }
  return leg.length > 0 ? leg : [to];
}

function gridBounds(from: { x: number; z: number }, to: { x: number; z: number }, boxes: Box[], margin: number): { minX: number; maxX: number; minZ: number; maxZ: number } {
  let minX = Math.min(from.x, to.x);
  let maxX = Math.max(from.x, to.x);
  let minZ = Math.min(from.z, to.z);
  let maxZ = Math.max(from.z, to.z);
  const near = { minX: minX - 1, maxX: maxX + 1, minZ: minZ - 1, maxZ: maxZ + 1 };
  const touched = new Set<string>();
  for (const box of boxes) {
    const reach = Math.hypot(box.halfX, box.halfZ);
    if (box.x + reach < near.minX || box.x - reach > near.maxX || box.z + reach < near.minZ || box.z - reach > near.maxZ) {
      continue;
    }
    touched.add(box.id);
  }
  for (const box of boxes) {
    if (!touched.has(box.id)) {
      continue;
    }
    const padX = box.halfX + margin + 3;
    const padZ = box.halfZ + margin + 3;
    minX = Math.min(minX, box.x - padX);
    maxX = Math.max(maxX, box.x + padX);
    minZ = Math.min(minZ, box.z - padZ);
    maxZ = Math.max(maxZ, box.z + padZ);
  }
  return { minX, maxX, minZ, maxZ };
}

function route(
  start: { i: number; j: number },
  goal: { i: number; j: number },
  cols: number,
  rows: number,
  blocked: Uint8Array,
): { i: number; j: number }[] | null {
  const total = cols * rows;
  const key = (i: number, j: number) => j * cols + i;
  const gScore = new Float64Array(total);
  gScore.fill(Number.POSITIVE_INFINITY);
  const parent = new Int32Array(total);
  parent.fill(-1);
  const startKey = key(start.i, start.j);
  const goalKey = key(goal.i, goal.j);
  gScore[startKey] = 0;
  const open = new Heap();
  open.push(0, startKey);
  const dirs = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, Math.SQRT2],
    [1, -1, Math.SQRT2],
    [-1, 1, Math.SQRT2],
    [-1, -1, Math.SQRT2],
  ];
  while (open.size > 0) {
    const current = open.pop();
    if (current === goalKey) {
      const steps: { i: number; j: number }[] = [];
      let cursor = current;
      while (cursor !== -1) {
        steps.push({ i: cursor % cols, j: Math.floor(cursor / cols) });
        cursor = parent[cursor];
      }
      steps.reverse();
      return steps;
    }
    const i = current % cols;
    const j = Math.floor(current / cols);
    const base = gScore[current];
    for (const [di, dj, cost] of dirs) {
      const ni = i + di;
      const nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= cols || nj >= rows) {
        continue;
      }
      const next = key(ni, nj);
      if (blocked[next]) {
        continue;
      }
      if (di !== 0 && dj !== 0 && (blocked[key(i + di, j)] || blocked[key(i, j + dj)])) {
        continue;
      }
      const nextG = base + cost;
      if (nextG >= gScore[next]) {
        continue;
      }
      gScore[next] = nextG;
      parent[next] = current;
      const heuristic = Math.hypot(goal.i - ni, goal.j - nj);
      open.push(nextG + heuristic, next);
    }
  }
  return null;
}

function shorten(points: { x: number; z: number }[], boxes: Box[], margin: number): { x: number; z: number }[] {
  if (points.length < 3) {
    return points;
  }
  const kept = [points[0]];
  let anchor = 0;
  while (anchor < points.length - 1) {
    let farthest = anchor + 1;
    for (let index = points.length - 1; index > anchor + 1; index -= 1) {
      if (!hits(points[anchor], points[index], boxes, margin)) {
        farthest = index;
        break;
      }
    }
    kept.push(points[farthest]);
    anchor = farthest;
  }
  return kept;
}

function nearestOpen(
  point: { x: number; z: number },
  bounds: { minX: number; minZ: number },
  cell: number,
  cols: number,
  rows: number,
  blocked: Uint8Array,
  radius: number,
): { i: number; j: number } | null {
  const origin = clampCell(point, bounds, cell, cols, rows);
  if (!blocked[origin.j * cols + origin.i]) {
    return origin;
  }
  for (let ring = 1; ring <= radius; ring += 1) {
    for (let dj = -ring; dj <= ring; dj += 1) {
      for (let di = -ring; di <= ring; di += 1) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== ring) {
          continue;
        }
        const i = origin.i + di;
        const j = origin.j + dj;
        if (i < 0 || j < 0 || i >= cols || j >= rows || blocked[j * cols + i]) {
          continue;
        }
        return { i, j };
      }
    }
  }
  return null;
}

function clampCell(point: { x: number; z: number }, bounds: { minX: number; minZ: number }, cell: number, cols: number, rows: number): { i: number; j: number } {
  return {
    i: Math.min(cols - 1, Math.max(0, Math.round((point.x - bounds.minX) / cell))),
    j: Math.min(rows - 1, Math.max(0, Math.round((point.z - bounds.minZ) / cell))),
  };
}

function hits(from: { x: number; z: number }, to: { x: number; z: number }, boxes: Box[], margin: number): boolean {
  const distance = Math.hypot(to.x - from.x, to.z - from.z);
  const steps = Math.max(1, Math.ceil(distance / 0.35));
  for (let step = 0; step <= steps; step += 1) {
    const t = step / steps;
    if (insideAny({ x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t }, boxes, margin)) {
      return true;
    }
  }
  return false;
}

function insideAny(point: { x: number; z: number }, boxes: Box[], margin: number): boolean {
  return boxes.some((box) => inside(box, point, margin));
}

function inside(box: Box, point: { x: number; z: number }, margin: number): boolean {
  const dx = point.x - box.x;
  const dz = point.z - box.z;
  const localX = dx * box.cos - dz * box.sin;
  const localZ = dx * box.sin + dz * box.cos;
  return Math.abs(localX) <= box.halfX + margin && Math.abs(localZ) <= box.halfZ + margin;
}

class Heap {
  private readonly data: { f: number; key: number }[] = [];

  get size(): number {
    return this.data.length;
  }

  push(f: number, key: number): void {
    this.data.push({ f, key });
    let index = this.data.length - 1;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (this.data[parent].f <= this.data[index].f) {
        break;
      }
      const swap = this.data[parent];
      this.data[parent] = this.data[index];
      this.data[index] = swap;
      index = parent;
    }
  }

  pop(): number {
    const first = this.data[0];
    const last = this.data.pop();
    if (!last || this.data.length === 0) {
      return first.key;
    }
    this.data[0] = last;
    let index = 0;
    for (;;) {
      const left = index * 2 + 1;
      const right = left + 1;
      let smallest = index;
      if (left < this.data.length && this.data[left].f < this.data[smallest].f) {
        smallest = left;
      }
      if (right < this.data.length && this.data[right].f < this.data[smallest].f) {
        smallest = right;
      }
      if (smallest === index) {
        break;
      }
      const swap = this.data[smallest];
      this.data[smallest] = this.data[index];
      this.data[index] = swap;
      index = smallest;
    }
    return first.key;
  }
}
