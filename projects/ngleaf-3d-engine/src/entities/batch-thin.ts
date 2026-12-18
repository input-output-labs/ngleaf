import { VertexBuffer } from '@babylonjs/core/Meshes/buffer';
import { Matrix, Quaternion } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { Node } from '@babylonjs/core/node';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { meshExtent } from './detail-lod';

/** One animated copy. The driver keeps the existing rotation; the matrix is rewritten each frame. */
export interface ThinFollower {
  mesh: Mesh;
  index: number;
  driver: TransformNode;
  /** Mesh transform in the driver's space. World = local × driver world. */
  local: Matrix;
}

/**
 * Marks a pivot whose rotation or position changes after construction.
 * Copies under different marked pivots still share a mesh; their matrices follow the pivots.
 */
export function markDriven(node: TransformNode): void {
  const metadata = node.metadata && typeof node.metadata === 'object' ? node.metadata : {};
  node.metadata = { ...metadata, driven: true };
}

/**
 * Collapses meshes that share a geometry and a material.
 * Copies under the same parent stay on that parent, so a spinning rotor keeps its tips.
 * Copies under different parents move to `root`: static pivots are baked once,
 * driven pivots are returned and must be flushed every frame with `syncThinFollowers`.
 * Pieces that share a cutaway tag collapse together, so hiding that tag hides every copy.
 * The lathe chuck stays a real mesh: there is only one, and its animation rotates it.
 */
export function batchIdenticalMeshes(root: TransformNode, skip: (node: Node) => boolean): ThinFollower[] {
  const meshes: Mesh[] = [];
  const walk = (node: Node): void => {
    for (const child of node.getChildren()) {
      if (skip(child)) {
        continue;
      }
      if (child instanceof Mesh && canBatch(child)) {
        meshes.push(child);
      }
      walk(child);
    }
  };
  walk(root);

  const groups = new Map<string, Mesh[]>();
  for (const mesh of meshes) {
    const key = geometryKey(mesh);
    if (!key) {
      continue;
    }
    const list = groups.get(key);
    if (list) {
      list.push(mesh);
    } else {
      groups.set(key, [mesh]);
    }
  }

  const followers: ThinFollower[] = [];
  for (const copies of groups.values()) {
    if (copies.length < 2) {
      continue;
    }
    if (copies.every((mesh) => mesh.parent === copies[0].parent)) {
      collapseLocal(copies);
    } else {
      collapseSpread(copies, root, followers);
    }
  }
  return followers;
}

/** Writes follower matrices after animations, before the scene renders. */
export function syncThinFollowers(root: TransformNode, followers: ThinFollower[]): void {
  if (followers.length === 0) {
    return;
  }
  root.computeWorldMatrix(true);
  const inverseRoot = Matrix.Invert(root.getWorldMatrix());
  const dirty = new Set<Mesh>();
  for (const follower of followers) {
    if (follower.mesh.isDisposed() || follower.driver.isDisposed()) {
      continue;
    }
    follower.driver.computeWorldMatrix(true);
    const world = follower.local.multiply(follower.driver.getWorldMatrix());
    follower.mesh.thinInstanceSetMatrixAt(follower.index, world.multiply(inverseRoot), false);
    dirty.add(follower.mesh);
  }
  for (const mesh of dirty) {
    mesh.thinInstanceBufferUpdated('matrix');
    mesh.thinInstanceRefreshBoundingInfo(false);
  }
}

/** Local matrix of a mesh relative to its parent. Scale, rotation and position stay per copy. */
export function meshLocalMatrix(mesh: Mesh): Matrix {
  const rotation = mesh.rotationQuaternion
    ?? Quaternion.FromEulerAngles(mesh.rotation.x, mesh.rotation.y, mesh.rotation.z);
  return Matrix.Compose(mesh.scaling.clone(), rotation, mesh.position.clone());
}

/**
 * Groups raw geometry. The cutaway tag is part of the key so two walls never share a mesh.
 * `shapeOnly` drops the tag and the bounding size: a unit mesh then matches every scale,
 * and the size stays on the instance matrix.
 */
export function geometryKey(mesh: Mesh, shapeOnly = false): string {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
  const material = mesh.material;
  if (!positions || positions.length === 0 || !material) {
    return '';
  }
  let hash = positions.length;
  for (let index = 0; index < positions.length; index += 9) {
    hash = Math.imul(hash, 31) + Math.round(positions[index] * 1000);
    hash |= 0;
  }
  const stamp = (mesh.metadata as { poolKey?: string } | null)?.poolKey ?? '';
  const mark = stamp ? `${stamp}:` : '';
  if (shapeOnly) {
    return `${mark}${material.uniqueId}:${positions.length}:${hash}`;
  }
  const size = mesh.getBoundingInfo().boundingBox.extendSize;
  const cutaway = (mesh.metadata as { cutaway?: string } | null)?.cutaway ?? '';
  return `${mark}${cutaway}:${material.uniqueId}:${positions.length}:${size.x.toFixed(4)}:${size.y.toFixed(4)}:${size.z.toFixed(4)}:${hash}`;
}

function canBatch(mesh: Mesh): boolean {
  if (mesh.hasThinInstances || mesh.getChildren().length > 0 || !mesh.material) {
    return false;
  }
  const metadata = mesh.metadata as { pool?: boolean } | null;
  if (metadata?.pool) {
    return false;
  }
  return !/-chuck(?:-|$)/.test(mesh.name);
}

function collapseLocal(copies: Mesh[]): void {
  const source = copies[0];
  const matrices = copies.map(meshLocalMatrix);
  const extent = meshExtent(source);
  const metadata = source.metadata && typeof source.metadata === 'object' ? source.metadata : {};
  source.metadata = { ...metadata, batchExtent: extent };
  resetTransform(source);
  // The GPU buffer is allocated full of zeros, then the matrices are written on the CPU.
  // Babylon uploads that buffer only when refresh is true. Left at zero, every vertex
  // collapses to the origin and the copies disappear.
  source.thinInstanceAdd(matrices, true);
  source.thinInstanceEnablePicking = true;
  source.thinInstanceRefreshBoundingInfo(false);
  disposeCopies(copies);
}

function collapseSpread(copies: Mesh[], root: TransformNode, followers: ThinFollower[]): void {
  root.computeWorldMatrix(true);
  for (const mesh of copies) {
    mesh.computeWorldMatrix(true);
  }
  const inverseRoot = Matrix.Invert(root.getWorldMatrix());
  const source = copies[0];
  const extent = meshExtent(source);
  const matrices: Matrix[] = [];
  const driven: Array<{ index: number; driver: TransformNode; local: Matrix }> = [];
  copies.forEach((mesh, index) => {
    const driver = driverOf(mesh, root);
    if (driver) {
      const local = mesh.getWorldMatrix().multiply(Matrix.Invert(driver.getWorldMatrix()));
      const world = local.multiply(driver.getWorldMatrix());
      matrices.push(world.multiply(inverseRoot));
      driven.push({ index, driver, local });
    } else {
      matrices.push(mesh.getWorldMatrix().multiply(inverseRoot));
    }
  });
  const metadata = source.metadata && typeof source.metadata === 'object' ? source.metadata : {};
  source.metadata = { ...metadata, batchExtent: extent };
  source.parent = root;
  resetTransform(source);
  source.thinInstanceAdd(matrices, true);
  source.thinInstanceEnablePicking = true;
  source.thinInstanceRefreshBoundingInfo(false);
  for (const entry of driven) {
    followers.push({ mesh: source, index: entry.index, driver: entry.driver, local: entry.local });
  }
  disposeCopies(copies);
}

function driverOf(mesh: Mesh, root: TransformNode): TransformNode | null {
  let current = mesh.parent;
  while (current && current !== root) {
    if (current instanceof TransformNode && (current.metadata as { driven?: boolean } | null)?.driven) {
      return current;
    }
    current = current.parent;
  }
  return null;
}

function resetTransform(mesh: Mesh): void {
  mesh.position.set(0, 0, 0);
  mesh.rotation.set(0, 0, 0);
  mesh.rotationQuaternion = null;
  mesh.scaling.set(1, 1, 1);
}

function disposeCopies(copies: Mesh[]): void {
  for (let index = 1; index < copies.length; index += 1) {
    copies[index].dispose(false, false);
  }
}
