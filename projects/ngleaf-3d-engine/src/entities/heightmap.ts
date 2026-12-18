import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';

/** Samples along one side of a ground heightmap. */
export const HEIGHTMAP_MAX_SAMPLES = 257;

/**
 * Relief of a ground, in metres.
 * `heights` is row-major: index = row * columns + column.
 * Column 0 is local −X, row 0 is local −Z.
 */
export interface GroundHeightmap {
  columns: number;
  rows: number;
  heights: readonly number[];
}

/** Samples that lift one ground patch. The patch stays flat when the ground has none. */
export class Heightmap {
  readonly columns: number;
  readonly rows: number;
  private readonly heights: readonly number[];

  constructor(source: GroundHeightmap) {
    this.columns = requireCount(source.columns, 'columns');
    this.rows = requireCount(source.rows, 'rows');
    const expected = this.columns * this.rows;
    if (!Array.isArray(source.heights) || source.heights.length !== expected) {
      throw new Error(`heights must contain ${expected} numbers`);
    }
    for (const height of source.heights) {
      if (!Number.isFinite(height)) {
        throw new Error('heights must be finite numbers');
      }
    }
    this.heights = source.heights.slice();
  }

  toData(): GroundHeightmap {
    return { columns: this.columns, rows: this.rows, heights: this.heights.slice() };
  }

  values(): readonly number[] {
    return this.heights;
  }

  same(other: Heightmap): boolean {
    if (this.columns !== other.columns || this.rows !== other.rows || this.heights.length !== other.heights.length) {
      return false;
    }
    for (let index = 0; index < this.heights.length; index += 1) {
      if (this.heights[index] !== other.heights[index]) {
        return false;
      }
    }
    return true;
  }

  /** Distinguishes two reliefs that share a tile grid, so they do not share a mesh. */
  shareKey(): string {
    let hash = Math.imul(this.columns, 131) + this.rows;
    for (let index = 0; index < this.heights.length; index += 1) {
      hash = Math.imul(hash, 31) + Math.round(this.heights[index] * 1000);
      hash |= 0;
    }
    return (hash >>> 0).toString(16);
  }

  /**
   * Height in metres at local `x`, `z`, measured from the centre of a patch of the given size.
   * The result is 0 outside the patch.
   */
  heightAt(x: number, z: number, width: number, depth: number): number {
    if (!(width > 0) || !(depth > 0)) {
      return 0;
    }
    if (x < -width / 2 || x > width / 2 || z < -depth / 2 || z > depth / 2) {
      return 0;
    }
    return sampleHeights(this.columns, this.rows, this.heights, x / width + 0.5, z / depth + 0.5);
  }
}

export interface HeightmapCell {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

export interface HeightmapSurface {
  positions: number[];
  indices: number[];
  normals: number[];
  uvs: number[];
}

/** Unit patch in XZ (−0.5 to 0.5). Heights stay in metres on Y, so scaling X and Z does not scale them. */
export function heightmapSurface(
  columns: number,
  rows: number,
  heights: ArrayLike<number>,
  repeatU: number,
  repeatV: number,
  cell: HeightmapCell,
  repeating = false,
): HeightmapSurface {
  if (heights.length !== columns * rows) {
    throw new Error(`heights must contain ${columns * rows} numbers`);
  }
  const across = Math.max(1, Math.round(repeatU));
  const depth = Math.max(1, Math.round(repeatV));
  const xs = gridSplits(columns, across);
  const zs = gridSplits(rows, depth);
  const xCount = xs.length;
  const zCount = zs.length;
  const welded: number[] = [];
  for (let z = 0; z < zCount; z += 1) {
    for (let x = 0; x < xCount; x += 1) {
      welded.push(xs[x] - 0.5, sampleHeights(columns, rows, heights, xs[x], zs[z]), zs[z] - 0.5);
    }
  }
  const weldedIndices: number[] = [];
  for (let z = 0; z < zCount - 1; z += 1) {
    for (let x = 0; x < xCount - 1; x += 1) {
      const corner = z * xCount + x;
      weldedIndices.push(corner, corner + 1, corner + xCount + 1, corner, corner + xCount + 1, corner + xCount);
    }
  }
  const weldedNormals: number[] = [];
  VertexData.ComputeNormals(welded, weldedIndices, weldedNormals);

  const positions: number[] = [];
  const indices: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  for (let z = 0; z < zCount - 1; z += 1) {
    for (let x = 0; x < xCount - 1; x += 1) {
      const corners = [
        { xi: x, zi: z, endU: false, endV: false },
        { xi: x + 1, zi: z, endU: true, endV: false },
        { xi: x + 1, zi: z + 1, endU: true, endV: true },
        { xi: x, zi: z + 1, endU: false, endV: true },
      ];
      const base = positions.length / 3;
      for (const corner of corners) {
        const source = (corner.zi * xCount + corner.xi) * 3;
        positions.push(welded[source], welded[source + 1], welded[source + 2]);
        normals.push(weldedNormals[source], weldedNormals[source + 1], weldedNormals[source + 2]);
        uvs.push(
          repeating ? xs[corner.xi] * across : tileUv(xs[corner.xi], across, corner.endU, cell.u0, cell.u1),
          repeating ? zs[corner.zi] * depth : tileUv(zs[corner.zi], depth, corner.endV, cell.v0, cell.v1),
        );
      }
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  return { positions, indices, normals, uvs };
}

function sampleHeights(columns: number, rows: number, heights: ArrayLike<number>, u: number, v: number): number {
  const x = clamp01(u) * (columns - 1);
  const z = clamp01(v) * (rows - 1);
  const x0 = Math.min(columns - 1, Math.floor(x));
  const z0 = Math.min(rows - 1, Math.floor(z));
  const x1 = Math.min(columns - 1, x0 + 1);
  const z1 = Math.min(rows - 1, z0 + 1);
  const tx = x1 === x0 ? 0 : x - x0;
  const tz = z1 === z0 ? 0 : z - z0;
  const h00 = heights[z0 * columns + x0];
  const h10 = heights[z0 * columns + x1];
  const h01 = heights[z1 * columns + x0];
  const h11 = heights[z1 * columns + x1];
  return lerp(lerp(h00, h10, tx), lerp(h01, h11, tx), tz);
}

function gridSplits(samples: number, tiles: number): number[] {
  const values: number[] = [];
  const push = (value: number): void => {
    const clamped = clamp01(value);
    for (const existing of values) {
      if (Math.abs(existing - clamped) <= 1e-5) {
        return;
      }
    }
    values.push(clamped);
  };
  for (let index = 0; index < samples; index += 1) {
    push(index / (samples - 1));
  }
  for (let index = 0; index <= tiles; index += 1) {
    push(index / tiles);
  }
  values.sort((left, right) => left - right);
  return values;
}

function tileUv(t: number, tiles: number, atEnd: boolean, start: number, end: number): number {
  return start + tileLocal(t, tiles, atEnd) * (end - start);
}

function tileLocal(t: number, tiles: number, atEnd: boolean): number {
  if (t <= 1e-6) {
    return 0;
  }
  if (t >= 1 - 1e-6) {
    return 1;
  }
  const scaled = t * tiles;
  const nearest = Math.round(scaled);
  if (Math.abs(scaled - nearest) <= 1e-4) {
    return atEnd ? 1 : 0;
  }
  return scaled - Math.floor(scaled);
}

function requireCount(value: number, label: string): number {
  if (!Number.isInteger(value) || value < 2 || value > HEIGHTMAP_MAX_SAMPLES) {
    throw new Error(`${label} must be an integer from 2 to ${HEIGHTMAP_MAX_SAMPLES}`);
  }
  return value;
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

function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}
