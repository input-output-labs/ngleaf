import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { Node } from '@babylonjs/core/node';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { geometryKey } from './batch-thin';
import { detailDistance, meshExtent } from './detail-lod';

interface Slot {
  entityId: string;
  root: TransformNode;
  driver: TransformNode | null;
  /** Static: world = local × entity world. Driven: world = local × driver world. */
  local: Matrix;
  distance: number | null;
  shown: boolean;
  /** The copy is replaced by another mesh, for example a selection outline. */
  hidden: boolean;
  /** Wall or roof. Empty when the copy is never cut away. */
  cutaway: string;
  /** This copy is hidden on its own. Other copies of the mesh stay. */
  culled: boolean;
}

interface Host {
  mesh: Mesh;
  slots: Slot[];
  data: Float32Array | null;
}

const pools = new WeakMap<Scene, Map<string, Host>>();
const hiddenEntities = new Set<string>();

/**
 * Moves meshes tagged `pool` onto scene-level thin instances.
 * A desk leg and every other desk leg of the same size share one mesh.
 * Call `syncPooledInstances` each frame so moved and opened copies follow.
 */
export function adoptPooledMeshes(
  entityId: string,
  root: TransformNode,
  skip: (node: Node) => boolean,
  largest: number,
): void {
  const meshes: Mesh[] = [];
  const walk = (node: Node): void => {
    for (const child of node.getChildren()) {
      if (skip(child)) {
        continue;
      }
      if (child instanceof Mesh && isPooled(child) && child.getChildren().length === 0 && !child.hasThinInstances) {
        meshes.push(child);
      } else {
        walk(child);
      }
    }
  };
  walk(root);
  if (meshes.length === 0) {
    return;
  }
  root.computeWorldMatrix(true);
  for (const mesh of meshes) {
    mesh.computeWorldMatrix(true);
  }
  const prepared: Array<{ mesh: Mesh; key: string; slot: Slot }> = [];
  for (const mesh of meshes) {
    const metadata = mesh.metadata as { unit?: boolean; cutaway?: string; concealed?: boolean } | null;
    const key = geometryKey(mesh, metadata?.unit === true);
    if (!key) {
      continue;
    }
    const driver = driverOf(mesh, root);
    const local = driver
      ? mesh.getWorldMatrix().multiply(Matrix.Invert(driver.getWorldMatrix()))
      : mesh.getWorldMatrix().multiply(Matrix.Invert(root.getWorldMatrix()));
    const prefix = `${entityId}-`;
    const part = mesh.name.startsWith(prefix) ? mesh.name.slice(prefix.length) : mesh.name;
    prepared.push({
      mesh,
      key,
      slot: {
        entityId,
        root,
        driver,
        local,
        distance: detailDistance(part, meshExtent(mesh), largest),
        shown: true,
        hidden: hiddenEntities.has(entityId),
        cutaway: metadata?.cutaway ?? '',
        culled: metadata?.concealed === true,
      },
    });
  }
  const scene = root.getScene();
  const map = hostsOf(scene);
  const touched = new Set<Host>();
  for (const item of prepared) {
    let host = map.get(item.key);
    if (!host) {
      host = { mesh: claim(item.mesh), slots: [], data: null };
      map.set(item.key, host);
    } else {
      item.mesh.dispose(false, false);
    }
    host.slots.push(item.slot);
    touched.add(host);
  }
  for (const host of touched) {
    writeHost(host, null);
  }
}

/** Drops every instance owned by an entity and frees a mesh that no longer has copies. */
export function releasePooled(scene: Scene | null, entityId: string): void {
  if (!scene) {
    return;
  }
  const map = pools.get(scene);
  if (!map) {
    return;
  }
  for (const [key, host] of [...map.entries()]) {
    const next = host.slots.filter((slot) => slot.entityId !== entityId);
    if (next.length === host.slots.length) {
      continue;
    }
    host.slots = next;
    host.data = null;
    if (next.length === 0) {
      host.mesh.dispose(false, false);
      map.delete(key);
    } else {
      writeHost(host, null);
    }
  }
}

/** Hides one wall or the roof of one building. The shared mesh keeps every other copy. */
export function setPooledPartHidden(scene: Scene, entityId: string, part: string, hidden: boolean): void {
  const map = pools.get(scene);
  if (!map) {
    return;
  }
  for (const host of map.values()) {
    let changed = false;
    for (const slot of host.slots) {
      if (slot.entityId === entityId && slot.cutaway === part && slot.culled !== hidden) {
        slot.culled = hidden;
        changed = true;
      }
    }
    if (changed) {
      writeHost(host, null);
    }
  }
}

/** Hides one entity's pooled copies so a stand-in mesh can draw in their place. */
export function setPooledHidden(scene: Scene, entityId: string, hidden: boolean): void {
  if (hidden) {
    hiddenEntities.add(entityId);
  } else {
    hiddenEntities.delete(entityId);
  }
  const map = pools.get(scene);
  if (!map) {
    return;
  }
  for (const host of map.values()) {
    let changed = false;
    for (const slot of host.slots) {
      if (slot.entityId === entityId && slot.hidden !== hidden) {
        slot.hidden = hidden;
        changed = true;
      }
    }
    if (changed) {
      writeHost(host, null);
    }
  }
}

/** Rewrites world matrices after entities move, doors swing, or the camera changes detail. */
export function syncPooledInstances(scene: Scene, camera: Vector3): void {
  const map = pools.get(scene);
  if (!map) {
    return;
  }
  for (const host of map.values()) {
    writeHost(host, camera);
  }
}

function hostsOf(scene: Scene): Map<string, Host> {
  let map = pools.get(scene);
  if (!map) {
    map = new Map();
    pools.set(scene, map);
  }
  return map;
}

function isPooled(mesh: Mesh): boolean {
  return (mesh.metadata as { pool?: boolean } | null)?.pool === true;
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

function claim(mesh: Mesh): Mesh {
  mesh.parent = null;
  mesh.position.set(0, 0, 0);
  mesh.rotation.set(0, 0, 0);
  mesh.rotationQuaternion = null;
  mesh.scaling.set(1, 1, 1);
  mesh.thinInstanceEnablePicking = true;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.isPickable = true;
  mesh.isVisible = true;
  mesh.renderOutline = false;
  mesh.metadata = mapMetadata(mesh, []);
  return mesh;
}

function writeHost(host: Host, camera: Vector3 | null): void {
  const count = host.slots.length;
  if (count === 0) {
    return;
  }
  const needed = count * 16;
  const created = !host.data || host.data.length !== needed;
  if (created) {
    host.data = new Float32Array(needed);
  }
  const data = host.data!;
  for (let index = 0; index < count; index += 1) {
    slotMatrix(host.slots[index], camera).copyToArray(data, index * 16);
  }
  if (created) {
    host.mesh.thinInstanceSetBuffer('matrix', data, 16, false);
  } else {
    host.mesh.thinInstanceBufferUpdated('matrix');
  }
  host.mesh.thinInstanceRefreshBoundingInfo(false);
  host.mesh.metadata = mapMetadata(host.mesh, host.slots.map((slot) => slot.entityId));
}

/** A ground stays clickable for map placement after its mesh becomes the shared host. */
function mapMetadata(mesh: Mesh, owners: string[]): { thinOwners: string[]; map?: true; relief?: true } {
  const source = mesh.metadata as { map?: boolean; relief?: boolean } | null;
  const map = source?.map === true;
  const relief = source?.relief === true;
  if (map && relief) {
    return { thinOwners: owners, map: true, relief: true };
  }
  return map ? { thinOwners: owners, map: true } : { thinOwners: owners };
}

function slotMatrix(slot: Slot, camera: Vector3 | null): Matrix {
  if (slot.hidden || slot.culled || slot.root.isDisposed()) {
    return Matrix.Scaling(0, 0, 0);
  }
  const anchor = slot.driver && !slot.driver.isDisposed() ? slot.driver : slot.root;
  anchor.computeWorldMatrix(true);
  const world = slot.local.multiply(anchor.getWorldMatrix());
  if (!slot.root.isEnabled() || (camera && !visible(slot, world, camera))) {
    return Matrix.Compose(new Vector3(0, 0, 0), Quaternion.Identity(), world.getTranslation());
  }
  return world;
}

function visible(slot: Slot, world: Matrix, camera: Vector3): boolean {
  if (slot.distance === null) {
    return true;
  }
  const distance = Vector3.Distance(camera, world.getTranslation());
  const show = slot.shown ? distance < slot.distance * 1.18 : distance < slot.distance;
  slot.shown = show;
  return show;
}
