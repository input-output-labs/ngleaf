import { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';

/** Eyes, tape edges, labels: gone once the camera is past this, in metres. */
const CLOSE = 12;
/** Hair, hoops, hubs, handles. */
const MID = 20;
/** Lamps, spoilers, and other fittings that still read at a medium distance. */
const FAR = 36;

export interface MeshExtent {
  min: number;
  mid: number;
  max: number;
}

/** Local size of a mesh, scaling included. Sorted from the smallest side to the largest. */
export function meshExtent(mesh: AbstractMesh): MeshExtent {
  const saved = (mesh.metadata as { batchExtent?: MeshExtent } | null)?.batchExtent;
  if (saved) {
    return saved;
  }
  const extend = mesh.getBoundingInfo().boundingBox.extendSize;
  const scale = mesh.scaling;
  const dims = [
    Math.abs(extend.x * scale.x) * 2,
    Math.abs(extend.y * scale.y) * 2,
    Math.abs(extend.z * scale.z) * 2,
  ].sort((a, b) => a - b);
  return { min: dims[0], mid: dims[1], max: dims[2] };
}

/**
 * Distance at which this part should disappear, or null when it belongs to the silhouette.
 * `part` is the mesh name without the entity id. `largest` is the biggest part of that entity.
 */
export function detailDistance(part: string, extent: MeshExtent, largest: number): number | null {
  if (!part || isStructural(part)) {
    return null;
  }
  const named = namedDistance(part, extent);
  if (named !== null) {
    return named;
  }
  if (largest < extent.max * 2.4) {
    return null;
  }
  if (extent.max <= 0.09) {
    return CLOSE;
  }
  if (extent.min <= 0.06 && extent.max <= 0.45 && extent.max <= largest * 0.5) {
    return MID;
  }
  return null;
}

function namedDistance(part: string, extent: MeshExtent): number | null {
  if (
    /^eye(-|$)/.test(part)
    || part === 'flash'
    || part === 'led'
    || part === 'socket'
    || part === 'plug'
    || part === 'arrow'
    || part === 'hose'
    || part === 'seam'
    || part === 'patch'
    || part === 'ear'
    || part === 'shell'
    || part === 'flag'
    || part === 'slot'
    || part === 'tap'
    || /^label-/.test(part)
    || /^pages-/.test(part)
    || /^ring-/.test(part)
  ) {
    return CLOSE;
  }
  if (
    /^hair-/.test(part)
    || /^curl-/.test(part)
    || part === 'tape'
    || /^cercle-/.test(part)
    || /(^|-)hub$/.test(part)
    || part === 'mark'
    || /^mark-/.test(part)
    || /-mark$/.test(part)
    || /^bloom/.test(part)
    || /^handle/.test(part)
    || part === 'appareil'
    || part === 'cup'
    || /^cable/.test(part)
    || part === 'jig'
    || part === 'grip'
    || part === 'visor'
    || part === 'beacon'
    || part === 'towel'
    || /^cushion-/.test(part)
    || /^line-/.test(part)
  ) {
    return MID;
  }
  if (/^stripe/.test(part)) {
    return extent.max < 1.2 ? MID : FAR;
  }
  if (/^lamp/.test(part) && extent.max < 0.45) {
    return MID;
  }
  if (part === 'window' && extent.max < 1) {
    return MID;
  }
  if (part === 'panel' && extent.max < 0.5) {
    return MID;
  }
  if (part === 'screen' && extent.max < 0.35) {
    return MID;
  }
  if (part === 'band' && extent.max < 0.5) {
    return MID;
  }
  if (part === 'cap' && extent.max < 0.25) {
    return MID;
  }
  if (part === 'spoiler' || part === 'lightbar' || /^tip-/.test(part)) {
    return FAR;
  }
  if (/^rack-/.test(part) && extent.max < 2) {
    return FAR;
  }
  return null;
}

/** Parts that stay visible: the body, the limbs, the walls, the wheels, the foliage masses. */
function isStructural(part: string): boolean {
  if (part.startsWith('wheel-') && !part.endsWith('-hub') && !part.endsWith('-mark')) {
    return true;
  }
  return /^(head|torso|pelvis|neck|corps|ventre|tete|bec|queue|trunk|crown|body|floor|roof|wall|parapet|chimney|chassis|cabin|mast|fork|frond|strand|cover-|belt-|roll-|leg(?:-|$)|post(?:-|$)|rail(?:-|$)|jamb|thigh|shin|shoe|upper|forearm|aile|blade|skid|strut|door(?:-|$)|cab(?:-|$))/.test(part);
}
