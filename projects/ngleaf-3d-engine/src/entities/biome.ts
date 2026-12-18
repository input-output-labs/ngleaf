import type { GroundMaterialId } from './ground-material';
import type { BiomeId, EntityDefinition, SceneFile } from './scene-file';
import { scenerySize, type SceneryKind, type SceneryProp } from './scenery-entity';
import { isTree, TREE_SIZE_MAX, TREE_SIZE_MIN, type VegetationKind } from './vegetation-entity';

export const BIOMES: { id: BiomeId; label: string; icon: string }[] = [
  { id: 'campagne', label: 'Countryside', icon: 'grass' },
  { id: 'foret', label: 'Forest', icon: 'forest' },
  { id: 'desert', label: 'Desert', icon: 'landscape' },
  { id: 'plage', label: 'Beach', icon: 'beach_access' },
  { id: 'ville', label: 'City', icon: 'location_city' },
];

interface Box {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

const RING = 320;
/** Flat ground around the authored site, so placed objects stay on y = 0. */
const FLAT_MARGIN = 28;
const TERRAIN_SAMPLES = 41;

export function biomeLabel(biome: BiomeId | undefined): string {
  return BIOMES.find((entry) => entry.id === biome)?.label ?? '';
}

export function extendScene(file: SceneFile): EntityDefinition[] {
  const authored = file.entities ?? [];
  if (!file.decor) {
    return authored;
  }
  const biome = resolveBiome(file.decor.biome);
  const seed = file.decor.seed ?? hashText(biome);
  const random = mulberry32(seed);
  return [...generateDecor(biome, random, authored, seed), ...authored];
}

function generateDecor(biome: BiomeId, random: () => number, authored: EntityDefinition[], seed: number): EntityDefinition[] {
  const reserved = authored.map((definition) => expand(footprint(definition), clearance(definition)));
  const site = boundsOf(reserved) ?? { minX: -20, maxX: 20, minZ: -20, maxZ: 20 };
  const area = expand(site, RING);
  const generated: EntityDefinition[] = [];
  let index = 0;
  const nextId = (prefix: string) => `decor-${prefix}-${index++}`;

  const flat = expand(site, FLAT_MARGIN);
  const span = Math.max(area.maxX - area.minX, area.maxZ - area.minZ);
  const plateau = expand(flat, span / (TERRAIN_SAMPLES - 1));
  const water = biome === 'plage' ? waterStrip(site, area) : null;
  generated.push(ground(nextId('sol'), area, groundMaterialFor(biome), -1, terrain(biome, area, plateau, water, seed)));
  if (water) {
    generated.push(ground(nextId('mer'), water, 'eau', 0));
    reserved.push(water);
  }

  const budget = scatterBudget(scatterPlan(biome).max, flat, area);
  const props = placeScatter(biome, reserved, flat, random, budget);
  if (biome === 'plage' && water) {
    placeShoreBoats(props, reserved, area, water, random);
  }
  if (props.length > 0) {
    generated.push({
      type: 'scenery',
      id: nextId('details'),
      name: 'Environment',
      showLabel: false,
      props,
    });
  }
  return generated;
}

function placeScatter(biome: BiomeId, reserved: Box[], area: Box, random: () => number, limit: number): SceneryProp[] {
  const plan = scatterPlan(biome);
  const props: SceneryProp[] = [];
  const width = area.maxX - area.minX;
  const depth = area.maxZ - area.minZ;
  let attempts = 0;
  while (props.length < limit && attempts < limit * 8) {
    attempts += 1;
    tryPlace(props, reserved, area, random, plan.pick(random), random() * width + area.minX, random() * depth + area.minZ);
  }
  return props;
}

function placeShoreBoats(props: SceneryProp[], reserved: Box[], area: Box, water: Box, random: () => number): void {
  const span = water.maxX - water.minX;
  for (let index = 0; index < 10; index += 1) {
    const px = water.minX + span * (0.08 + random() * 0.84);
    tryPlace(props, reserved, area, random, 'barque', px, water.minZ - 1.4);
  }
}

function tryPlace(
  props: SceneryProp[],
  reserved: Box[],
  area: Box,
  random: () => number,
  kind: SceneryKind,
  px: number,
  pz: number,
): void {
  const scale = 0.82 + random() * 0.33;
  const yaw = random() * Math.PI * 2;
  const size = scenerySize(kind);
  const box = footprintAt(px, pz, size.width * scale, size.depth * scale, yaw);
  if (!contains(area, box) || reserved.some((kept) => overlaps(kept, box))) {
    return;
  }
  props.push({ kind, x: px, z: pz, yaw, scale });
  reserved.push(box);
}

function scatterPlan(biome: BiomeId): { max: number; pick: (random: () => number) => SceneryKind } {
  if (biome === 'foret') {
    return {
      max: 1500,
      pick: (random) => pickKind(random, [
        ['arbre', 5],
        ['sapin', 5],
        ['arbuste', 2],
        ['tronc', 1],
        ['champignon', 2],
        ['fougere', 3],
        ['souche', 2],
        ['mousse', 2],
      ]),
    };
  }
  if (biome === 'desert') {
    return {
      max: 750,
      pick: (random) => pickKind(random, [
        ['cactus', 5],
        ['rocher', 3],
        ['rocher-clair', 2],
        ['buisson-sec', 3],
        ['dune', 2],
        ['bois-mort', 1],
        ['cactus-tonneau', 3],
        ['tente', 1],
        ['crane', 1],
      ]),
    };
  }
  if (biome === 'plage') {
    return {
      max: 650,
      pick: (random) => pickKind(random, [
        ['palmier', 4],
        ['parasol', 2],
        ['parasol-bleu', 2],
        ['parasol-jaune', 1],
        ['serviette', 2],
        ['serviette-rouge', 1],
        ['arbuste', 1],
        ['rocher', 2],
        ['coquillage', 3],
        ['coquillage-rose', 2],
        ['barque', 1],
        ['bouee', 2],
        ['chateau-sable', 2],
        ['planche', 1],
      ]),
    };
  }
  if (biome === 'ville') {
    return {
      max: 800,
      pick: (random) => pickKind(random, [
        ['immeuble', 3],
        ['immeuble-brique', 3],
        ['tour', 2],
        ['tour-brique', 1],
        ['lampadaire', 4],
        ['arbre', 2],
        ['banc', 2],
        ['haie-ville', 2],
        ['voiture', 2],
        ['voiture-rouge', 1],
        ['voiture-sombre', 1],
        ['poubelle', 3],
        ['panneau', 2],
        ['borne', 2],
      ]),
    };
  }
  return {
    max: 850,
    pick: (random) => pickKind(random, [
      ['arbre', 4],
      ['arbuste', 4],
      ['fleurs', 3],
      ['haie', 2],
      ['sapin', 1],
      ['meule', 2],
      ['cloture', 3],
      ['champ', 2],
      ['vache', 2],
      ['puits', 1],
      ['epouvantail', 1],
    ]),
  };
}

function ground(
  id: string,
  box: Box,
  material: GroundMaterialId,
  zIndex = -1,
  heightmap?: { columns: number; rows: number; heights: number[] },
): EntityDefinition {
  return {
    type: 'ground',
    id,
    name: material === 'eau' ? 'Mer' : 'Décor',
    width: box.maxX - box.minX,
    depth: box.maxZ - box.minZ,
    material,
    zIndex,
    ...(heightmap ? { heightmap } : {}),
    showLabel: false,
    position: { x: (box.minX + box.maxX) / 2, y: 0, z: (box.minZ + box.maxZ) / 2 },
    rotation: { x: 0, y: 0, z: 0 },
  };
}

/**
 * Hills outside the plateau. Samples that cover the plateau stay at 0, including one
 * extra step so bilinear interpolation does not lift the ground under the site.
 */
function terrain(
  biome: BiomeId,
  area: Box,
  plateau: Box,
  water: Box | null,
  seed: number,
): { columns: number; rows: number; heights: number[] } {
  const columns = TERRAIN_SAMPLES;
  const rows = TERRAIN_SAMPLES;
  const width = area.maxX - area.minX;
  const depth = area.maxZ - area.minZ;
  const profile = terrainProfile(biome);
  const heights: number[] = [];
  for (let row = 0; row < rows; row += 1) {
    const z = area.minZ + (row / (rows - 1)) * depth;
    for (let column = 0; column < columns; column += 1) {
      const x = area.minX + (column / (columns - 1)) * width;
      heights.push(reliefAt(x, z, plateau, water, seed, profile));
    }
  }
  return { columns, rows, heights };
}

function reliefAt(
  x: number,
  z: number,
  plateau: Box,
  water: Box | null,
  seed: number,
  profile: { amplitude: number; rise: number; frequency: number },
): number {
  if (containsPoint(plateau, x, z)) {
    return 0;
  }
  if (water && z >= water.minZ - 4) {
    return 0;
  }
  const distance = outsideDistance(plateau, x, z);
  const slope = smoothstep(0, profile.rise, distance);
  const wave = 0.4 + 0.6 * terrainNoise(x, z, seed, profile.frequency);
  const height = slope * profile.amplitude * wave;
  return Math.round(height * 100) / 100;
}

function terrainProfile(biome: BiomeId): { amplitude: number; rise: number; frequency: number } {
  if (biome === 'foret') {
    return { amplitude: 11, rise: 55, frequency: 0.018 };
  }
  if (biome === 'desert') {
    return { amplitude: 6, rise: 42, frequency: 0.035 };
  }
  if (biome === 'plage') {
    return { amplitude: 3.5, rise: 36, frequency: 0.04 };
  }
  if (biome === 'ville') {
    return { amplitude: 2.5, rise: 110, frequency: 0.012 };
  }
  return { amplitude: 7, rise: 70, frequency: 0.02 };
}

function terrainNoise(x: number, z: number, seed: number, frequency: number): number {
  const shift = (seed % 997) * 0.17;
  const broad = Math.sin((x + shift) * frequency) * Math.cos((z - shift * 0.4) * frequency * 0.85);
  const fine = Math.sin((x * 0.65 - z) * frequency * 2.1 + shift);
  return clamp01(broad * 0.65 + fine * 0.35 + 0.5);
}

function outsideDistance(box: Box, x: number, z: number): number {
  const dx = Math.max(box.minX - x, x - box.maxX, 0);
  const dz = Math.max(box.minZ - z, z - box.maxZ, 0);
  return Math.hypot(dx, dz);
}

function containsPoint(box: Box, x: number, z: number): boolean {
  return x >= box.minX && x <= box.maxX && z >= box.minZ && z <= box.maxZ;
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const span = edge1 - edge0;
  if (!(span > 0)) {
    return value >= edge1 ? 1 : 0;
  }
  const t = clamp01((value - edge0) / span);
  return t * t * (3 - 2 * t);
}

function clamp01(value: number): number {
  if (value < 0) {
    return 0;
  }
  if (value > 1) {
    return 1;
  }
  return value;
}

function scatterBudget(max: number, flat: Box, area: Box): number {
  const flatArea = (flat.maxX - flat.minX) * (flat.maxZ - flat.minZ);
  const fullArea = (area.maxX - area.minX) * (area.maxZ - area.minZ);
  if (!(fullArea > 0)) {
    return max;
  }
  return Math.max(18, Math.min(max, Math.round(max * flatArea / fullArea)));
}

function waterStrip(site: Box, area: Box): Box | null {
  const minZ = site.maxZ + 8;
  const maxZ = area.maxZ;
  if (maxZ - minZ < 8) {
    return null;
  }
  return { minX: area.minX, maxX: area.maxX, minZ, maxZ };
}

function groundMaterialFor(biome: BiomeId): GroundMaterialId {
  if (biome === 'desert' || biome === 'plage') {
    return 'sable';
  }
  if (biome === 'ville') {
    return 'goudron';
  }
  return 'herbe';
}

function footprint(definition: EntityDefinition): Box {
  const position = definition.position ?? { x: 0, y: 0, z: 0 };
  const yaw = definition.rotation?.y ?? 0;
  const size = entitySize(definition);
  return footprintAt(position.x, position.z, size.width, size.depth, yaw);
}

function entitySize(definition: EntityDefinition): { width: number; depth: number } {
  switch (definition.type) {
    case 'building':
      return { width: definition.width, depth: definition.depth };
    case 'ground':
      return { width: definition.width ?? 40, depth: definition.depth ?? 40 };
    case 'cube':
      return { width: definition.size ?? 1, depth: definition.size ?? 1 };
    case 'vehicle':
      return vehicleSize(definition.kind);
    case 'vegetation':
      return vegetationSize(definition.kind, definition.size);
    case 'scenery':
      return { width: 0, depth: 0 };
    case 'equipment':
      return equipmentSize(definition);
    case 'machine':
    case 'cabinet':
    case 'light':
      return equipmentSize({ kind: definition.kind });
    case 'robot':
      return { width: 1.6, depth: 1.6 };
    case 'conveyor':
      return equipmentSize({ kind: 'convoyeur', path: definition.path });
    case 'rack':
      return equipmentSize({ kind: 'rack' });
    case 'cargo':
      return { width: 1.4, depth: 1.2 };
    case 'agent':
      return { width: 1, depth: 1 };
    case 'bird':
      return { width: 1.2, depth: 1.2 };
    case 'screen':
      return { width: 1.2, depth: 0.4 };
    default:
      return { width: 1, depth: 1 };
  }
}

function vehicleSize(kind: string | undefined): { width: number; depth: number } {
  if (kind === 'camion') {
    return { width: 10, depth: 3.2 };
  }
  if (kind === 'voiture') {
    return { width: 4.6, depth: 2.1 };
  }
  if (kind === 'chariot') {
    return { width: 3.2, depth: 1.4 };
  }
  if (kind === 'helicoptere') {
    return { width: 8, depth: 8 };
  }
  if (kind === 'bus') {
    return { width: 9.2, depth: 2.8 };
  }
  return { width: 2.2, depth: 1.1 };
}

const VEGETATION_SIZE: Record<VegetationKind, { width: number; depth: number }> = {
  arbre: { width: 5, depth: 5 },
  chene: { width: 4.8, depth: 4.8 },
  bouleau: { width: 2.6, depth: 2.6 },
  saule: { width: 4.6, depth: 4.6 },
  pin: { width: 2.8, depth: 2.8 },
  cerisier: { width: 3.4, depth: 3.4 },
  erable: { width: 4.2, depth: 4.2 },
  olivier: { width: 3.6, depth: 3.6 },
  cypres: { width: 1.6, depth: 1.6 },
  baobab: { width: 3.2, depth: 3.2 },
  palmier: { width: 4.6, depth: 4.6 },
  sapin: { width: 3.2, depth: 3.2 },
  arbuste: { width: 1.8, depth: 1.8 },
  haie: { width: 4.2, depth: 1.2 },
  fleurs: { width: 2, depth: 1.4 },
  pot: { width: 0.8, depth: 0.8 },
};

function vegetationSize(kind: VegetationKind | undefined, size?: number): { width: number; depth: number } {
  const base = (kind && VEGETATION_SIZE[kind]) || { width: 1.8, depth: 1.8 };
  const scale = kind && isTree(kind) && size !== undefined && Number.isFinite(size)
    ? Math.min(TREE_SIZE_MAX, Math.max(TREE_SIZE_MIN, size))
    : 1;
  return { width: base.width * scale, depth: base.depth * scale };
}

function equipmentSize(definition: { kind?: string; path?: { x: number; z: number }[] }): { width: number; depth: number } {
  const kind = definition.kind;
  if (kind === 'convoyeur') {
    const path = definition.path;
    if (path && path.length >= 2) {
      let minX = path[0].x;
      let maxX = path[0].x;
      let minZ = path[0].z;
      let maxZ = path[0].z;
      for (const point of path) {
        minX = Math.min(minX, point.x);
        maxX = Math.max(maxX, point.x);
        minZ = Math.min(minZ, point.z);
        maxZ = Math.max(maxZ, point.z);
      }
      return { width: Math.max(1.6, maxX - minX + 1.2), depth: Math.max(1.6, maxZ - minZ + 1.2) };
    }
    return { width: 8.6, depth: 1.6 };
  }
  if (kind === 'quai') {
    return { width: 6.4, depth: 3.6 };
  }
  if (kind === 'ligne') {
    return { width: 1.2, depth: 12 };
  }
  if (kind === 'tuyaux') {
    return { width: 1.2, depth: 6.4 };
  }
  if (kind === 'cabine' || kind === 'reception') {
    return { width: 4.5, depth: 4 };
  }
  if (kind === 'rack') {
    return { width: 3, depth: 1.6 };
  }
  return { width: 2.2, depth: 2.2 };
}

function clearance(definition: EntityDefinition): number {
  if (definition.type === 'ground') {
    return 1;
  }
  if (definition.type === 'building') {
    return 8;
  }
  return 1.4;
}

function footprintAt(x: number, z: number, width: number, depth: number, yaw: number): Box {
  const halfWidth = width / 2;
  const halfDepth = depth / 2;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const corners: [number, number][] = [
    [-halfWidth, -halfDepth],
    [halfWidth, -halfDepth],
    [halfWidth, halfDepth],
    [-halfWidth, halfDepth],
  ];
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const [localX, localZ] of corners) {
    const worldX = x + localX * cos + localZ * sin;
    const worldZ = z - localX * sin + localZ * cos;
    minX = Math.min(minX, worldX);
    maxX = Math.max(maxX, worldX);
    minZ = Math.min(minZ, worldZ);
    maxZ = Math.max(maxZ, worldZ);
  }
  return { minX, maxX, minZ, maxZ };
}

function expand(box: Box, margin: number): Box {
  return {
    minX: box.minX - margin,
    maxX: box.maxX + margin,
    minZ: box.minZ - margin,
    maxZ: box.maxZ + margin,
  };
}

function boundsOf(boxes: Box[]): Box | null {
  if (boxes.length === 0) {
    return null;
  }
  return boxes.reduce((total, box) => ({
    minX: Math.min(total.minX, box.minX),
    maxX: Math.max(total.maxX, box.maxX),
    minZ: Math.min(total.minZ, box.minZ),
    maxZ: Math.max(total.maxZ, box.maxZ),
  }));
}

function overlaps(left: Box, right: Box): boolean {
  return left.minX < right.maxX && left.maxX > right.minX && left.minZ < right.maxZ && left.maxZ > right.minZ;
}

function contains(area: Box, box: Box): boolean {
  return box.minX >= area.minX && box.maxX <= area.maxX && box.minZ >= area.minZ && box.maxZ <= area.maxZ;
}

function pickKind<T extends string>(random: () => number, weights: [T, number][]): T {
  const total = weights.reduce((sum, entry) => sum + entry[1], 0);
  let cursor = random() * total;
  for (const [kind, weight] of weights) {
    cursor -= weight;
    if (cursor <= 0) {
      return kind;
    }
  }
  return weights[0][0];
}

function resolveBiome(value: string): BiomeId {
  const biome = BIOMES.find((entry) => entry.id === value);
  if (!biome) {
    throw new Error(`Unknown biome "${value}".`);
  }
  return biome.id;
}

function hashText(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}
