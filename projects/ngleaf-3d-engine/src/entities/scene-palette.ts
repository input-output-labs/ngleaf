import { Constants } from '@babylonjs/core/Engines/constants';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Material } from '@babylonjs/core/Materials/material';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { VertexBuffer } from '@babylonjs/core/Meshes/buffer';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { attachGroundMacro, copyGroundMacro } from './ground-macro';
import { GROUND_MATERIALS, groundMaterial } from './ground-material';
import { paintGround } from './ground-texture';
import { heightmapSurface } from './heightmap';

export type MaterialHint = 'vitre' | 'eau' | 'eclat';

interface Swatch {
  id: string;
  hex: string;
  rgb: [number, number, number];
  specular: number;
  alpha: number;
  emissive: number;
}

const SWATCHES: readonly Swatch[] = [
  swatch('vitre', '#B7D4E8', 0.5, 0.45, 0.25),
  swatch('eau', '#3C8FBF', 0.35, 0.82, 0.08),
  swatch('tronc', '#6B4423', 0.05, 1, 0),
  swatch('planche', '#C4A574', 0.08, 1, 0),
  swatch('feuille', '#3E7A45', 0.04, 1, 0),
  swatch('feuille-claire', '#B6D07A', 0.04, 1, 0),
  swatch('beton', '#C5C1B6', 0.05, 1, 0),
  swatch('brique', '#A45C49', 0.04, 1, 0),
  swatch('sable', '#E4C98A', 0.04, 1, 0),
  swatch('pierre', '#8F877C', 0.04, 1, 0),
  swatch('acier', '#C5C8CC', 0.35, 1, 0),
  swatch('anthracite', '#2A3036', 0.12, 1, 0),
  swatch('noir', '#1A1D21', 0.08, 1, 0),
  swatch('blanc', '#F7F4EE', 0.08, 1, 0),
  swatch('creme', '#F3EDE2', 0.08, 1, 0),
  swatch('gris', '#8E8A84', 0.08, 1, 0),
  swatch('eclat', '#F4E7C5', 0.2, 1, 1),
  swatch('peau-claire', '#F6D7BE', 0.08, 1, 0),
  swatch('peau-doree', '#E0A56A', 0.08, 1, 0),
  swatch('peau-mate', '#C68642', 0.08, 1, 0),
  swatch('peau-brune', '#8D5524', 0.08, 1, 0),
  swatch('peau-ebene', '#3B2418', 0.08, 1, 0),
  swatch('bleu', '#2C5F8A', 0.16, 1, 0),
  swatch('jaune', '#F0C400', 0.12, 1, 0),
  swatch('orange', '#E07A2F', 0.12, 1, 0),
  swatch('rouge', '#C0392B', 0.12, 1, 0),
  swatch('rose', '#E07A9A', 0.08, 1, 0),
  swatch('paille', '#D2B15A', 0.06, 1, 0),
];

const SOL_COLUMNS = 4;
const SOL_ROWS = 3;
const SOL_CELL = 512;
const INK_COLUMNS = 4;
const INK_ROWS = 2;
const INK_CELL = 1024;

interface Palette {
  materials: Map<string, StandardMaterial>;
  sol: StandardMaterial;
  /** One depth-biased copy of the ground atlas per `zIndex`. */
  groundLayers: Map<number, StandardMaterial>;
  /** Patterns whose tile wraps, so repetition can be hidden. Keyed by pattern name. */
  repeats: Map<string, StandardMaterial>;
  repeatLayers: Map<string, Map<number, StandardMaterial>>;
  ink: StandardMaterial;
  inkTexture: DynamicTexture;
  inkUsed: boolean[];
}

const palettes = new WeakMap<Scene, Palette>();

export function materialHint(suffix: string, glow = 0): MaterialHint | undefined {
  const name = suffix.toLowerCase();
  if (glow > 0 || /lamp|flash|eclat|lueur|glow|halo/.test(name)) {
    return 'eclat';
  }
  if (/glass|vitre|window/.test(name)) {
    return 'vitre';
  }
  if (name === 'water' || name === 'eau' || name.includes('water')) {
    return 'eau';
  }
  return undefined;
}

/** One shared material for this appearance. The same colour on a car and on trousers is the same object. */
export function sharedMaterial(scene: Scene, color: string, hint?: MaterialHint): StandardMaterial {
  const palette = paletteOf(scene);
  const id = hint ?? nearestSwatch(color);
  const material = palette.materials.get(id);
  if (!material) {
    throw new Error(`Unknown swatch "${id}".`);
  }
  return material;
}

export function bindGround(mesh: Mesh, patternIndex: number, repeatU: number, repeatV: number, layer = 0): void {
  const palette = paletteOf(mesh.getScene());
  const pattern = repeatPattern(patternIndex);
  mesh.material = pattern ? repeatLayer(palette, pattern, layer) : groundLayer(palette, layer);
  const metadata = (mesh.metadata ?? {}) as { map?: boolean };
  metadata.map = true;
  mesh.metadata = metadata;
  writeGroundTiles(mesh, Math.max(repeatU, 0.25), Math.max(repeatV, 0.25), solCell(patternIndex), pattern !== null);
}

/** Same atlas as a flat ground. The relief is in the vertices, so each distinct heightmap keeps its own mesh. */
export function bindGroundRelief(
  mesh: Mesh,
  patternIndex: number,
  repeatU: number,
  repeatV: number,
  columns: number,
  rows: number,
  heights: ArrayLike<number>,
  layer = 0,
): void {
  const palette = paletteOf(mesh.getScene());
  const pattern = repeatPattern(patternIndex);
  mesh.material = pattern ? repeatLayer(palette, pattern, layer) : groundLayer(palette, layer);
  const metadata = (mesh.metadata ?? {}) as { map?: boolean };
  metadata.map = true;
  mesh.metadata = metadata;
  const surface = heightmapSurface(
    columns,
    rows,
    heights,
    Math.max(repeatU, 0.25),
    Math.max(repeatV, 0.25),
    solCell(patternIndex),
    pattern !== null,
  );
  const data = new VertexData();
  data.positions = surface.positions;
  data.indices = surface.indices;
  data.normals = surface.normals;
  data.uvs = surface.uvs;
  data.applyToMesh(mesh, true);
}

/**
 * Coplanar grounds share a slope, so a slope-scaled offset cannot separate them.
 * `zIndex` is chosen when the ground is created. A higher value is pulled toward
 * the camera by a constant depth bias, so that layer wins every pixel.
 * The atlas is shared: cloning the material copies an empty canvas and the layer disappears.
 */
function groundLayer(palette: Palette, layer: number): StandardMaterial {
  const index = Number.isFinite(layer) ? layer : 0;
  const existing = palette.groundLayers.get(index);
  if (existing) {
    return existing;
  }
  const material = index === 0 ? palette.sol : shareGround(palette.sol, index);
  material.zOffsetUnits = -index * 4;
  palette.groundLayers.set(index, material);
  return material;
}

function shareGround(source: StandardMaterial, index: number, name = `sol-${index}`): StandardMaterial {
  const material = new StandardMaterial(name, source.getScene());
  material.diffuseTexture = source.diffuseTexture;
  material.diffuseColor = source.diffuseColor.clone();
  material.specularColor = source.specularColor.clone();
  material.specularPower = source.specularPower;
  material.emissiveColor = source.emissiveColor.clone();
  material.backFaceCulling = source.backFaceCulling;
  material.textureRepetitionMode = source.textureRepetitionMode;
  return material;
}

/**
 * These patterns are a wrapping tile, not a cell of the atlas. Stochastic sampling
 * hides the grid up close. A macro shade replaces the tile once it is only a few pixels.
 */
const REPEAT_PATTERNS = new Set(['grass', 'sand', 'asphalt', 'gravel', 'water']);

function repeatPattern(patternIndex: number): string | null {
  const pattern = GROUND_MATERIALS[patternIndex]?.pattern;
  return pattern && REPEAT_PATTERNS.has(pattern) ? pattern : null;
}

function repeatLayer(palette: Palette, pattern: string, layer: number): StandardMaterial {
  const index = Number.isFinite(layer) ? layer : 0;
  let layers = palette.repeatLayers.get(pattern);
  if (!layers) {
    layers = new Map();
    palette.repeatLayers.set(pattern, layers);
  }
  const existing = layers.get(index);
  if (existing) {
    return existing;
  }
  const source = palette.repeats.get(pattern);
  if (!source) {
    throw new Error(`Missing repeating ground "${pattern}".`);
  }
  const material = index === 0 ? source : shareGround(source, index, `sol-${pattern}-${index}`);
  material.zOffsetUnits = -index * 4;
  material.textureRepetitionMode = Constants.TEXTURE_REPETITION_NOISE_BLEND;
  if (index !== 0) {
    copyGroundMacro(source, material);
  }
  layers.set(index, material);
  return material;
}

export interface InkSlot {
  material: StandardMaterial;
  paint(source: CanvasImageSource): void;
  place(mesh: Mesh): void;
  release(): void;
}

export function reserveInk(scene: Scene): InkSlot {
  const palette = paletteOf(scene);
  const index = palette.inkUsed.findIndex((used) => !used);
  if (index < 0) {
    throw new Error('The screen atlas is full.');
  }
  palette.inkUsed[index] = true;
  const column = index % INK_COLUMNS;
  const row = Math.floor(index / INK_COLUMNS);
  let released = false;
  return {
    material: palette.ink,
    paint(source: CanvasImageSource): void {
      if (released) {
        return;
      }
      const ctx = palette.inkTexture.getContext() as CanvasRenderingContext2D;
      const x = column * INK_CELL;
      const y = row * INK_CELL;
      ctx.clearRect(x, y, INK_CELL, INK_CELL);
      ctx.drawImage(source, x, y, INK_CELL, INK_CELL);
      palette.inkTexture.update();
    },
    place(mesh: Mesh): void {
      mesh.material = palette.ink;
      remapUvs(mesh, column, row, INK_COLUMNS, INK_ROWS);
    },
    release(): void {
      if (released) {
        return;
      }
      released = true;
      palette.inkUsed[index] = false;
    },
  };
}

function paletteOf(scene: Scene): Palette {
  const existing = palettes.get(scene);
  if (existing) {
    return existing;
  }
  const materials = new Map<string, StandardMaterial>();
  for (const entry of SWATCHES) {
    materials.set(entry.id, createSwatch(scene, entry));
  }
  const sol = createSol(scene);
  const repeats = new Map<string, StandardMaterial>();
  for (const pattern of REPEAT_PATTERNS) {
    repeats.set(pattern, createRepeat(scene, pattern));
  }
  const inkTexture = createInkAtlas(scene);
  const ink = new StandardMaterial('encre', scene);
  ink.diffuseTexture = inkTexture;
  ink.emissiveTexture = inkTexture;
  ink.diffuseColor = Color3.White();
  ink.emissiveColor = new Color3(0.45, 0.45, 0.45);
  ink.specularColor = Color3.Black();
  ink.backFaceCulling = false;
  const palette: Palette = {
    materials,
    sol,
    groundLayers: new Map(),
    repeats,
    repeatLayers: new Map(),
    ink,
    inkTexture,
    inkUsed: new Array(INK_COLUMNS * INK_ROWS).fill(false),
  };
  palettes.set(scene, palette);
  return palette;
}

function createSwatch(scene: Scene, entry: Swatch): StandardMaterial {
  const material = new StandardMaterial(entry.id, scene);
  const color = Color3.FromHexString(entry.hex);
  material.diffuseColor = color;
  material.specularColor = new Color3(entry.specular, entry.specular, entry.specular);
  material.specularPower = entry.specular > 0.2 ? 32 : 64;
  material.emissiveColor = entry.emissive > 0 ? color.scale(entry.emissive) : Color3.Black();
  if (entry.alpha < 1) {
    material.alpha = entry.alpha;
    material.transparencyMode = Material.MATERIAL_ALPHABLEND;
    material.backFaceCulling = false;
  }
  material.backFaceCulling = false;
  material.twoSidedLighting = true;
  return material;
}

function createSol(scene: Scene): StandardMaterial {
  const texture = new DynamicTexture('sol-atlas', { width: SOL_COLUMNS * SOL_CELL, height: SOL_ROWS * SOL_CELL }, scene, false, Texture.TRILINEAR_SAMPLINGMODE, undefined, true);
  texture.wrapU = Texture.CLAMP_ADDRESSMODE;
  texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 8;
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  const tile = document.createElement('canvas');
  tile.width = SOL_CELL;
  tile.height = SOL_CELL;
  const tileCtx = tile.getContext('2d');
  if (!tileCtx) {
    throw new Error('The ground atlas needs a canvas.');
  }
  GROUND_MATERIALS.forEach((entry, index) => {
    paintGround(tileCtx as Parameters<typeof paintGround>[0], groundMaterial(entry.id));
    const column = index % SOL_COLUMNS;
    const row = Math.floor(index / SOL_COLUMNS);
    ctx.drawImage(tile, column * SOL_CELL, row * SOL_CELL);
  });
  texture.update();
  const material = new StandardMaterial('sol', scene);
  material.diffuseTexture = texture;
  material.diffuseColor = Color3.White();
  material.specularColor = new Color3(0.05, 0.05, 0.05);
  material.specularPower = 32;
  material.backFaceCulling = true;
  return material;
}

function createRepeat(scene: Scene, pattern: string): StandardMaterial {
  const entry = GROUND_MATERIALS.find((item) => item.pattern === pattern);
  if (!entry) {
    throw new Error(`Missing ground pattern "${pattern}".`);
  }
  const texture = new DynamicTexture(
    `sol-${pattern}`,
    { width: SOL_CELL, height: SOL_CELL },
    scene,
    true,
    Texture.TRILINEAR_SAMPLINGMODE,
    undefined,
    true,
  );
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 8;
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  paintGround(ctx as Parameters<typeof paintGround>[0], entry);
  const average = averageColor(ctx);
  texture.update();
  const material = new StandardMaterial(`sol-${pattern}`, scene);
  material.diffuseTexture = texture;
  material.diffuseColor = Color3.White();
  material.specularColor = new Color3(entry.specular, entry.specular, entry.specular);
  material.specularPower = entry.specular > 0.2 ? 32 : 64;
  material.backFaceCulling = true;
  material.textureRepetitionMode = Constants.TEXTURE_REPETITION_NOISE_BLEND;
  attachGroundMacro(material, average);
  return material;
}

function averageColor(ctx: CanvasRenderingContext2D): Color3 {
  const image = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
  const pixels = image.data;
  let red = 0;
  let green = 0;
  let blue = 0;
  const count = pixels.length / 4;
  for (let index = 0; index < pixels.length; index += 4) {
    red += pixels[index];
    green += pixels[index + 1];
    blue += pixels[index + 2];
  }
  return new Color3(red / count / 255, green / count / 255, blue / count / 255);
}

function createInkAtlas(scene: Scene): DynamicTexture {
  const texture = new DynamicTexture('encre-atlas', {
    width: INK_COLUMNS * INK_CELL,
    height: INK_ROWS * INK_CELL,
  }, scene, false, Texture.TRILINEAR_SAMPLINGMODE, undefined, true);
  texture.hasAlpha = true;
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, INK_COLUMNS * INK_CELL, INK_ROWS * INK_CELL);
  texture.update();
  return texture;
}

function solCell(patternIndex: number): { u0: number; v0: number; u1: number; v1: number } {
  const index = ((patternIndex % GROUND_MATERIALS.length) + GROUND_MATERIALS.length) % GROUND_MATERIALS.length;
  const column = index % SOL_COLUMNS;
  const row = Math.floor(index / SOL_COLUMNS);
  return {
    u0: column / SOL_COLUMNS,
    u1: (column + 1) / SOL_COLUMNS,
    v0: 1 - (row + 1) / SOL_ROWS,
    v1: 1 - row / SOL_ROWS,
  };
}

function writeGroundTiles(
  mesh: Mesh,
  repeatU: number,
  repeatV: number,
  cell: { u0: number; v0: number; u1: number; v1: number },
  repeating = false,
): void {
  const across = Math.max(1, Math.round(repeatU));
  const depth = Math.max(1, Math.round(repeatV));
  const positions: number[] = [];
  const indices: number[] = [];
  const uvs: number[] = [];
  const stepX = 1 / across;
  const stepZ = 1 / depth;
  for (let x = 0; x < across; x += 1) {
    for (let z = 0; z < depth; z += 1) {
      const x0 = -0.5 + x * stepX;
      const x1 = x0 + stepX;
      const z0 = -0.5 + z * stepZ;
      const z1 = z0 + stepZ;
      const base = positions.length / 3;
      positions.push(x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z1);
      if (repeating) {
        uvs.push(x, z, x + 1, z, x + 1, z + 1, x, z + 1);
      } else {
        uvs.push(cell.u0, cell.v0, cell.u1, cell.v0, cell.u1, cell.v1, cell.u0, cell.v1);
      }
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.normals = normals;
  data.uvs = uvs;
  data.applyToMesh(mesh, true);
}

function remapUvs(mesh: Mesh, column: number, row: number, columns: number, rows: number): void {
  const uvs = mesh.getVerticesData(VertexBuffer.UVKind);
  if (!uvs) {
    return;
  }
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (let index = 0; index < uvs.length; index += 2) {
    minU = Math.min(minU, uvs[index]);
    maxU = Math.max(maxU, uvs[index]);
    minV = Math.min(minV, uvs[index + 1]);
    maxV = Math.max(maxV, uvs[index + 1]);
  }
  const spanU = maxU - minU || 1;
  const spanV = maxV - minV || 1;
  const u0 = column / columns;
  const u1 = (column + 1) / columns;
  const v0 = 1 - (row + 1) / rows;
  const v1 = 1 - row / rows;
  for (let index = 0; index < uvs.length; index += 2) {
    const u = (uvs[index] - minU) / spanU;
    const v = (uvs[index + 1] - minV) / spanV;
    uvs[index] = u0 + u * (u1 - u0);
    uvs[index + 1] = v0 + v * (v1 - v0);
  }
  mesh.setVerticesData(VertexBuffer.UVKind, uvs);
}

function nearestSwatch(color: string): string {
  const rgb = parseHex(color);
  const sourceSat = saturation(rgb);
  let best = SWATCHES[0];
  let bestScore = Number.POSITIVE_INFINITY;
  for (const entry of SWATCHES) {
    if (entry.id === 'eclat') {
      continue;
    }
    const score = matchScore(rgb, sourceSat, entry);
    if (score < bestScore) {
      best = entry;
      bestScore = score;
    }
  }
  return best.id;
}

function matchScore(rgb: [number, number, number], sourceSat: number, entry: Swatch): number {
  const entrySat = saturation(entry.rgb);
  let penalty = 0;
  if (sourceSat > 0.35 && entrySat < 0.25) {
    penalty += 0.35;
  }
  if (sourceSat < 0.18 && entrySat > 0.35) {
    penalty += 0.35;
  }
  const chroma = chromaDistance(rgb, entry.rgb);
  const sourceLum = luminance(rgb) / 255;
  const entryLum = luminance(entry.rgb) / 255;
  return chroma * 4 + (sourceLum - entryLum) ** 2 * 2 + penalty;
}

function chromaDistance(left: [number, number, number], right: [number, number, number]): number {
  const leftChroma = chroma(left);
  const rightChroma = chroma(right);
  const red = leftChroma[0] - rightChroma[0];
  const green = leftChroma[1] - rightChroma[1];
  const blue = leftChroma[2] - rightChroma[2];
  return red * red + green * green + blue * blue;
}

function chroma(rgb: [number, number, number]): [number, number, number] {
  const average = (rgb[0] + rgb[1] + rgb[2]) / 3 || 1;
  return [rgb[0] / average, rgb[1] / average, rgb[2] / average];
}

function luminance(rgb: [number, number, number]): number {
  return 0.3 * rgb[0] + 0.59 * rgb[1] + 0.11 * rgb[2];
}

function saturation(rgb: [number, number, number]): number {
  const max = Math.max(rgb[0], rgb[1], rgb[2]);
  const min = Math.min(rgb[0], rgb[1], rgb[2]);
  return max === 0 ? 0 : (max - min) / max;
}

function parseHex(color: string): [number, number, number] {
  const hex = color.trim().replace('#', '');
  const full = hex.length === 3 ? hex.split('').map((channel) => channel + channel).join('') : hex;
  const value = Number.parseInt(full, 16);
  if (!Number.isFinite(value) || full.length !== 6) {
    return [42, 48, 54];
  }
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function swatch(id: string, hex: string, specular: number, alpha: number, emissive: number): Swatch {
  return { id, hex, rgb: parseHex(hex), specular, alpha, emissive };
}
