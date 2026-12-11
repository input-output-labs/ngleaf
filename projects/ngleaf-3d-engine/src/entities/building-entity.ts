import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import '@babylonjs/core/Rendering/outlineRenderer';
import { Scene } from '@babylonjs/core/scene';
import { AbstractEntity, EntityMetadataOptions, isHeldNode } from './abstract-entity';
import { BuildingMaterialId, buildingMaterial } from './building-material';
import { materialHint, sharedMaterial } from './scene-palette';
import { setPooledHidden, setPooledPartHidden } from './shared-thin';
import { Vec3 } from './vec3';

export type BuildingWall = 'front' | 'back' | 'left' | 'right';
export type BuildingOpeningKind = 'door' | 'window';

export const BUILDING_KINDS = [
  { id: 'batiment', label: 'Building' },
  { id: 'salle', label: 'Room' },
] as const;

export type BuildingKind = (typeof BUILDING_KINDS)[number]['id'];

export interface BuildingOpening {
  type: BuildingOpeningKind;
  wall: BuildingWall;
  along: number;
  width: number;
  height: number;
  sill?: number;
}

export const BUILDING_WALLS: { id: BuildingWall; label: string }[] = [
  { id: 'front', label: 'Front' },
  { id: 'back', label: 'Back' },
  { id: 'left', label: 'Left' },
  { id: 'right', label: 'Right' },
];

export const BUILDING_OPENING_KINDS: { id: BuildingOpeningKind; label: string }[] = [
  { id: 'door', label: 'Door' },
  { id: 'window', label: 'Window' },
];

export const ROOF_KINDS = [
  { id: 'redents', label: 'Sawtooth' },
  { id: 'plat', label: 'Flat roof' },
  { id: 'terrasse', label: 'Terrace roof' },
  { id: 'pente', label: 'Single slope' },
  { id: 'deux-pentes', label: 'Double slope' },
  { id: 'voiles', label: 'Aerial sails' },
] as const;

export type RoofKind = (typeof ROOF_KINDS)[number]['id'];

/** Comment on voit l'intérieur des bâtiments. */
export type VisionBatiment = 'zoom' | 'toit' | 'coupe';

export interface BuildingEntityOptions extends EntityMetadataOptions {
  id?: string;
  name?: string;
  /** `batiment` is the hall. `salle` is an open-top room. Without a kind, the hall is used. */
  kind?: BuildingKind;
  width: number;
  height: number;
  depth: number;
  slopeWidth?: number;
  slopeHeight?: number;
  wallMaterial?: BuildingMaterialId;
  roofMaterial?: BuildingMaterialId;
  roof?: RoofKind;
  chimney?: boolean;
  openings?: BuildingOpening[];
  doors?: boolean;
  windows?: boolean;
  windowColor?: string;
  position?: Vec3;
  rotation?: Vec3;
}

const DEFAULT_WALL_MATERIAL: BuildingMaterialId = 'brique';
const DEFAULT_ROOF_MATERIAL: BuildingMaterialId = 'fer';
const DEFAULT_WINDOW_COLOR = '#C5E6F5';
const DEFAULT_SLOPE_WIDTH = 3;
const DEFAULT_SLOPE_HEIGHT = 2.5;
const MAX_TEETH = 40;
const AERIAL_EAVE = 0.28;
const AERIAL_GLASS_CLEARANCE = 0.95;
const AERIAL_GLASS_EXTRA = 1.2;

export class BuildingEntity extends AbstractEntity {
  private readonly name: string;
  private kind: BuildingKind;
  private width: number;
  private height: number;
  private depth: number;
  private slopeWidth: number;
  private slopeHeight: number;
  private wallMaterialId: BuildingMaterialId;
  private roofMaterialId: BuildingMaterialId;
  private roofKind: RoofKind;
  private chimney: boolean;
  private readonly openings: BuildingOpening[];
  private readonly windowColor: string;
  private root: TransformNode | null = null;
  private interiorOpen = false;

  constructor(options: BuildingEntityOptions) {
    super(options);
    this.kind = resolveBuildingKind(options.kind);
    this.name = options.name?.trim() || (this.kind === 'salle' ? 'Room' : 'Bâtiment');
    this.width = requirePositive(options.width, 'width');
    this.height = requirePositive(options.height, 'height');
    this.depth = requirePositive(options.depth, 'depth');
    if (this.kind === 'salle') {
      this.width = clampRange(this.width, 2, 24, 6);
      this.depth = clampRange(this.depth, 2, 24, 5);
      this.height = clampRange(this.height, 2.2, 4.5, 2.6);
    }
    this.slopeWidth = requirePositive(options.slopeWidth ?? DEFAULT_SLOPE_WIDTH, 'slopeWidth');
    this.slopeHeight = requirePositive(options.slopeHeight ?? DEFAULT_SLOPE_HEIGHT, 'slopeHeight');
    this.wallMaterialId = resolveMaterial(options.wallMaterial, DEFAULT_WALL_MATERIAL);
    this.roofMaterialId = resolveMaterial(options.roofMaterial, DEFAULT_ROOF_MATERIAL);
    this.roofKind = resolveRoof(options.roof);
    this.chimney = options.chimney ?? true;
    this.openings = options.openings
      ? options.openings.map((opening) => normalizeOpening(opening))
      : this.kind === 'salle'
        ? [{ type: 'door', wall: 'front', along: 0, width: 1.4, height: 2.2, sill: 0 }]
        : defaultOpenings(this.width, this.height, this.depth, options.doors ?? true, options.windows ?? true);
    this.windowColor = normalizeHex(options.windowColor ?? DEFAULT_WINDOW_COLOR);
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

  override isSolid(): boolean {
    return true;
  }

  override solidHeight(): number {
    return this.height;
  }

  override solidHalfExtents(): { halfX: number; halfZ: number } {
    return { halfX: this.width / 2, halfZ: this.depth / 2 };
  }

  /** Walls only. Each door is a gap a route can use to enter or leave. */
  override solidParts(): { localX: number; localZ: number; halfX: number; halfZ: number }[] {
    if (this.kind === 'salle') {
      return roomWalls(this.width, this.depth, this.openings);
    }
    return buildingWalls(this.width, this.depth, this.openings);
  }

  getName(): string {
    return this.name;
  }

  getKind(): BuildingKind {
    return this.kind;
  }

  setKind(kind: BuildingKind): this {
    const next = resolveBuildingKind(kind);
    if (next === this.kind) {
      return this;
    }
    this.kind = next;
    if (next === 'salle') {
      this.width = clampRange(this.width, 2, 24, 6);
      this.depth = clampRange(this.depth, 2, 24, 5);
      this.height = clampRange(this.height, 2.2, 4.5, 2.6);
    }
    this.rebuild();
    return this;
  }

  setWidth(width: number): this {
    return this.resize('width', width);
  }

  setDepth(depth: number): this {
    return this.resize('depth', depth);
  }

  setHeight(height: number): this {
    return this.resize('height', height);
  }

  getWidth(): number {
    return this.width;
  }

  getHeight(): number {
    return this.height;
  }

  getDepth(): number {
    return this.depth;
  }

  getSlopeWidth(): number {
    return this.slopeWidth;
  }

  getSlopeHeight(): number {
    return this.slopeHeight;
  }

  getToothCount(): number {
    return this.toothCount();
  }

  setSlopeWidth(slopeWidth: number): this {
    const next = requirePositive(slopeWidth, 'slopeWidth');
    if (next === this.slopeWidth) {
      return this;
    }
    this.slopeWidth = next;
    this.rebuild();
    return this;
  }

  setSlopeHeight(slopeHeight: number): this {
    const next = requirePositive(slopeHeight, 'slopeHeight');
    if (next === this.slopeHeight) {
      return this;
    }
    this.slopeHeight = next;
    this.rebuild();
    return this;
  }

  getWallMaterial(): BuildingMaterialId {
    return this.wallMaterialId;
  }

  getRoofMaterial(): BuildingMaterialId {
    return this.roofMaterialId;
  }

  getWallColor(): string {
    return buildingMaterial(this.wallMaterialId).color;
  }

  getRoofColor(): string {
    return buildingMaterial(this.roofMaterialId).color;
  }

  getRoof(): RoofKind {
    return this.roofKind;
  }

  setRoof(roof: RoofKind): this {
    const next = resolveRoof(roof);
    if (next === this.roofKind) {
      return this;
    }
    this.roofKind = next;
    this.rebuild();
    return this;
  }

  hasChimney(): boolean {
    return this.chimney;
  }

  setWallMaterial(wallMaterialId: BuildingMaterialId): this {
    if (wallMaterialId === this.wallMaterialId) {
      return this;
    }
    this.wallMaterialId = wallMaterialId;
    this.rebuild();
    return this;
  }

  setRoofMaterial(roofMaterialId: BuildingMaterialId): this {
    if (roofMaterialId === this.roofMaterialId) {
      return this;
    }
    this.roofMaterialId = roofMaterialId;
    this.rebuild();
    return this;
  }

  setChimney(chimney: boolean): this {
    if (chimney === this.chimney) {
      return this;
    }
    this.chimney = chimney;
    this.rebuild();
    return this;
  }

  getOpenings(): BuildingOpening[] {
    return this.openings;
  }

  setOpening(index: number, patch: Partial<BuildingOpening>): this {
    const current = this.openings[index];
    if (!current) {
      return this;
    }
    const next = normalizeOpening({ ...current, ...patch });
    if (
      next.type === current.type
      && next.wall === current.wall
      && next.along === current.along
      && next.width === current.width
      && next.height === current.height
      && next.sill === current.sill
    ) {
      return this;
    }
    this.openings[index] = next;
    this.rebuild();
    return this;
  }

  addOpening(type: BuildingOpeningKind): this {
    const shift = this.openings.filter((opening) => opening.wall === 'front' && opening.type === type).length * 2.4;
    this.openings.push(normalizeOpening(type === 'door'
      ? { type: 'door', wall: 'front', along: shift, width: 2.4, height: 3, sill: 0 }
      : { type: 'window', wall: 'front', along: shift, width: 1.7, height: 1.45, sill: 3.85 }));
    this.rebuild();
    return this;
  }

  removeOpening(index: number): this {
    if (index < 0 || index >= this.openings.length) {
      return this;
    }
    this.openings.splice(index, 1);
    this.rebuild();
    return this;
  }

  getWindowColor(): string {
    return this.windowColor;
  }

  /**
   * Découpe le bâtiment selon le mode de vision.
   * `zoom` cache le toit, et le mur devant la caméra, seulement de près.
   * `toit` cache le toit en permanence. `coupe` cache le mur le plus face à la caméra.
   * Pour une salle, `coupe` garde les 25 cm au sol de chaque mur et cache le reste.
   */
  revealInterior(cameraWorld: Vector3, mode: VisionBatiment = 'zoom'): void {
    if (!this.root) {
      return;
    }
    const local = Vector3.TransformCoordinates(cameraWorld, Matrix.Invert(this.root.getWorldMatrix()));
    const outsideX = Math.max(Math.abs(local.x) - this.width / 2, 0);
    const outsideZ = Math.max(Math.abs(local.z) - this.depth / 2, 0);
    const roofTop = this.height + this.roofRise();
    const outsideY = local.y > roofTop ? local.y - roofTop : local.y < 0 ? -local.y : 0;
    const distance = Math.hypot(outsideX, outsideY, outsideZ);
    if (this.interiorOpen) {
      if (distance > 18) {
        this.interiorOpen = false;
      }
    } else if (distance < 14) {
      this.interiorOpen = true;
    }
    const openRoof = mode === 'toit' || mode === 'coupe' || this.interiorOpen;
    const margin = 0.6;
    const near = mode === 'zoom' && this.interiorOpen;
    const roomCut = mode === 'coupe' && this.kind === 'salle';
    let hideFront = false;
    let hideBack = false;
    let hideRight = false;
    let hideLeft = false;
    if (roomCut) {
      hideFront = true;
      hideBack = true;
      hideRight = true;
      hideLeft = true;
    } else if (mode === 'coupe') {
      if (Math.abs(local.x) > Math.abs(local.z)) {
        hideRight = local.x >= 0;
        hideLeft = local.x < 0;
      } else {
        hideFront = local.z >= 0;
        hideBack = local.z < 0;
      }
    } else if (near) {
      hideFront = local.z > this.depth / 2 - margin;
      hideBack = local.z < -this.depth / 2 + margin;
      hideRight = local.x > this.width / 2 - margin;
      hideLeft = local.x < -this.width / 2 + margin;
    }
    const hiddenSide = (part: string): boolean | null => {
      if (part === 'front') {
        return hideFront;
      }
      if (part === 'back') {
        return hideBack;
      }
      if (part === 'right') {
        return hideRight;
      }
      if (part === 'left') {
        return hideLeft;
      }
      return null;
    };
    for (const mesh of this.root.getChildMeshes()) {
      const part = (mesh.metadata as { cutaway?: string } | null)?.cutaway;
      if (part === 'roof') {
        mesh.isVisible = !openRoof;
        continue;
      }
      if (!part) {
        continue;
      }
      const base = part.endsWith('-base');
      const hidden = hiddenSide(base ? part.slice(0, -5) : part);
      if (hidden === null) {
        continue;
      }
      mesh.isVisible = base ? !hidden || roomCut : !hidden;
    }
    const scene = this.root.getScene();
    const hideBase = (hidden: boolean): boolean => hidden && !roomCut;
    setPooledPartHidden(scene, this.id, 'roof', openRoof);
    setPooledPartHidden(scene, this.id, 'front', hideFront);
    setPooledPartHidden(scene, this.id, 'back', hideBack);
    setPooledPartHidden(scene, this.id, 'right', hideRight);
    setPooledPartHidden(scene, this.id, 'left', hideLeft);
    setPooledPartHidden(scene, this.id, 'front-base', hideBase(hideFront));
    setPooledPartHidden(scene, this.id, 'back-base', hideBase(hideBack));
    setPooledPartHidden(scene, this.id, 'right-base', hideBase(hideRight));
    setPooledPartHidden(scene, this.id, 'left-base', hideBase(hideLeft));
  }

  protected createNode(scene: Scene): TransformNode {
    this.root = new TransformNode(this.id, scene);
    this.spawnShell(scene, true);
    return this.root;
  }

  protected onDetached(): void {
    this.root = null;
  }

  private rebuild(): void {
    if (!this.root) {
      return;
    }
    this.forgetDetails();
    const scene = this.root.getScene();
    for (const child of [...this.root.getChildMeshes()]) {
      if (isHeldNode(child, this.id)) {
        continue;
      }
      child.dispose(false, false);
    }
    this.spawnShell(scene, true);
    if (this.isHighlighted) {
      this.applyHighlight(this.root, true);
    }
  }

  /** The shared shell, or a private copy used only while the building is selected. */
  private spawnShell(scene: Scene, pool: boolean): void {
    if (!this.root) {
      return;
    }
    const before = new Set(this.root.getChildMeshes());
    this.buildGeometry(scene);
    for (const mesh of this.root.getChildMeshes()) {
      if (before.has(mesh) || isHeldNode(mesh, this.id)) {
        continue;
      }
      const cutaway = (mesh.metadata as { cutaway?: string } | null)?.cutaway ?? '';
      if (pool) {
        mesh.metadata = { cutaway, pool: true, unit: true };
        mesh.isVisible = !this.isHighlighted;
      } else {
        mesh.metadata = { cutaway, outline: true };
      }
    }
  }

  private disposeOutline(): void {
    if (!this.root) {
      return;
    }
    for (const mesh of [...this.root.getChildMeshes()]) {
      if ((mesh.metadata as { outline?: boolean } | null)?.outline) {
        mesh.dispose(false, false);
      }
    }
  }

  private hasOutline(): boolean {
    return this.root?.getChildMeshes().some(
      (mesh) => (mesh.metadata as { outline?: boolean } | null)?.outline,
    ) ?? false;
  }

  private roofRise(): number {
    if (this.roofKind === 'plat') {
      return 0.25;
    }
    if (this.roofKind === 'terrasse') {
      return 0.85;
    }
    if (this.roofKind === 'voiles') {
      const rise = Math.max(this.slopeHeight, 2.2);
      return AERIAL_EAVE + rise + AERIAL_GLASS_CLEARANCE + AERIAL_GLASS_EXTRA;
    }
    return this.slopeHeight;
  }

  private toothCount(): number {
    return Math.min(MAX_TEETH, Math.max(1, Math.round(this.width / this.slopeWidth)));
  }

  private toothWidth(): number {
    return this.width / this.toothCount();
  }

  private resize(axis: 'width' | 'depth' | 'height', value: number): this {
    const next = this.kind === 'salle'
      ? clampRange(value, axis === 'height' ? 2.2 : 2, axis === 'height' ? 4.5 : 24, this[axis])
      : requirePositive(value, axis);
    if (next === this[axis]) {
      return this;
    }
    this[axis] = next;
    this.rebuild();
    return this;
  }

  private buildGeometry(scene: Scene): void {
    if (!this.root) {
      return;
    }
    if (this.kind === 'salle') {
      buildRoom(this.root, this.id, this.width, this.height, this.depth, this.openings, scene);
      return;
    }

    const wallsMaterial = buildingMaterial(this.wallMaterialId);
    const roofMaterial = buildingMaterial(this.roofMaterialId);
    const wallMaterial = createMaterial(`${this.id}-walls-material`, wallsMaterial.color, wallsMaterial.specular, scene);
    buildHollowWalls(
      this.root,
      this.id,
      this.width,
      this.height,
      this.depth,
      this.openings,
      scene,
      wallMaterial,
    );

    const roofSurface = createMaterial(`${this.id}-roof-material`, roofMaterial.color, roofMaterial.specular, scene);
    const endSurface = this.roofKind === 'plat'
      ? roofSurface
      : createMaterial(`${this.id}-roof-ends-material`, wallsMaterial.color, wallsMaterial.specular, scene);
    this.buildRoof(scene, roofSurface, endSurface);

    if (this.chimney) {
      const chimneyHeight = this.roofRise() + 2.4;
      const chimney = scaledBox(`${this.id}-chimney`, 1.1, chimneyHeight, 1.1, scene);
      chimney.parent = this.root;
      markCutaway(chimney, 'roof');
      chimney.position.set(-this.width / 2 + 1.6, this.height + chimneyHeight / 2, -this.depth / 2 + 1.4);
      chimney.material = createMaterial(
        `${this.id}-chimney-material`,
        darken(wallsMaterial.color, 0.72),
        wallsMaterial.specular,
        scene,
      );
    }

  }

  private buildRoof(scene: Scene, roofSurface: StandardMaterial, endSurface: StandardMaterial): void {
    if (this.roofKind === 'redents') {
      const roof = createSawtoothRoof(this.id, this.width, this.depth, this.toothCount(), this.slopeHeight, scene);
      for (const mesh of roof.slopes) {
        this.placeRoof(mesh, roofSurface);
      }
      for (const mesh of roof.ends) {
        this.placeRoof(mesh, endSurface);
      }
      const glazing = createWindowMaterial(`${this.id}-window-material`, this.windowColor, scene);
      for (const mesh of roof.windows) {
        this.placeRoof(mesh, glazing);
      }
      return;
    }
    if (this.roofKind === 'plat') {
      const slab = scaledBox(`${this.id}-roof`, this.width + 0.8, 0.2, this.depth + 0.8, scene);
      slab.position.y = 0.1;
      this.placeRoof(slab, roofSurface);
      return;
    }
    if (this.roofKind === 'terrasse') {
      this.buildTerrace(scene, roofSurface, endSurface);
      return;
    }
    if (this.roofKind === 'voiles') {
      const rise = Math.max(this.slopeHeight, 2.2);
      const roof = createAerialRoof(this.id, this.width, this.depth, rise, scene);
      const metal = createMaterial(`${this.id}-roof-metal`, '#C5CCD4', 0.95, scene);
      this.placeRoof(roof.shells, metal);
      const glass = createMaterial(`${this.id}-roof-glass-material`, '#9FCFEA', 0.9, scene);
      this.placeRoof(roof.glass, glass);
      return;
    }
    const pitched = this.roofKind === 'pente'
      ? createMonoPitchRoof(this.id, this.width, this.depth, this.slopeHeight, scene)
      : createGableRoof(this.id, this.width, this.depth, this.slopeHeight, scene);
    this.placeRoof(pitched.slopes, roofSurface);
    this.placeRoof(pitched.ends, endSurface);
  }

  private buildTerrace(scene: Scene, deckSurface: StandardMaterial, parapetSurface: StandardMaterial): void {
    const deck = scaledBox(`${this.id}-roof`, this.width - 0.4, 0.14, this.depth - 0.4, scene);
    deck.position.y = 0.07;
    this.placeRoof(deck, deckSurface);
    const parapetHeight = 0.7;
    const thickness = 0.18;
    const front = scaledBox(`${this.id}-parapet-front`, this.width, parapetHeight, thickness, scene);
    front.position.set(0, parapetHeight / 2, this.depth / 2 - thickness / 2);
    this.placeRoof(front, parapetSurface);
    const back = scaledBox(`${this.id}-parapet-back`, this.width, parapetHeight, thickness, scene);
    back.position.set(0, parapetHeight / 2, -this.depth / 2 + thickness / 2);
    this.placeRoof(back, parapetSurface);
    const sideDepth = this.depth - thickness * 2;
    const left = scaledBox(`${this.id}-parapet-left`, thickness, parapetHeight, sideDepth, scene);
    left.position.set(-this.width / 2 + thickness / 2, parapetHeight / 2, 0);
    this.placeRoof(left, parapetSurface);
    const right = scaledBox(`${this.id}-parapet-right`, thickness, parapetHeight, sideDepth, scene);
    right.position.set(this.width / 2 - thickness / 2, parapetHeight / 2, 0);
    this.placeRoof(right, parapetSurface);
  }

  private placeRoof(mesh: Mesh, surface: StandardMaterial): void {
    if (!this.root) {
      return;
    }
    mesh.parent = this.root;
    mesh.position.y += this.height;
    mesh.material = surface;
    markCutaway(mesh, 'roof');
  }

  protected applyHighlight(node: TransformNode, highlighted: boolean): void {
    const scene = node.getScene();
    if (!highlighted) {
      this.disposeOutline();
      setPooledHidden(scene, this.id, false);
      return;
    }
    setPooledHidden(scene, this.id, true);
    if (!this.hasOutline()) {
      this.spawnShell(scene, false);
    }
    for (const mesh of node.getChildMeshes()) {
      if (!(mesh.metadata as { outline?: boolean } | null)?.outline) {
        continue;
      }
      mesh.renderOutline = true;
      mesh.outlineColor = new Color3(1, 0.54, 0);
      mesh.outlineWidth = 0.08;
    }
  }
}

const PANE_WIDTH = 1.7;
const PANE_GAP = 0.55;
const WALL_THICKNESS = 0.32;
const FRAME_BAR = 0.1;

/** Solid strips of each wall. A door cuts a gap the route can walk through. */
function buildingWalls(
  width: number,
  depth: number,
  openings: BuildingOpening[],
): { localX: number; localZ: number; halfX: number; halfZ: number }[] {
  const half = WALL_THICKNESS / 2;
  return [
    ...splitWall('x', depth / 2, -width / 2, width / 2, doorGaps(openings, 'front'), half),
    ...splitWall('x', -depth / 2, -width / 2, width / 2, doorGaps(openings, 'back'), half),
    ...splitWall('z', width / 2, -depth / 2, depth / 2, doorGaps(openings, 'right'), half),
    ...splitWall('z', -width / 2, -depth / 2, depth / 2, doorGaps(openings, 'left'), half),
  ];
}

function doorGaps(openings: BuildingOpening[], wall: BuildingWall): [number, number][] {
  return openings
    .filter((opening) => opening.type === 'door' && opening.wall === wall)
    .map((opening) => [opening.along - opening.width / 2, opening.along + opening.width / 2] as [number, number])
    .sort((left, right) => left[0] - right[0]);
}

const ROOM_PASSAGE = 2.2;
const ROOM_WALL = 0.12;
/** Hauteur gardée au sol quand une salle est en coupe. */
const ROOM_FOUNDATION = 0.25;

/** Salle ouverte : un sol et quatre murs. Chaque porte est un passage. */
function buildRoom(
  parent: TransformNode,
  id: string,
  width: number,
  height: number,
  depth: number,
  openings: BuildingOpening[],
  scene: Scene,
): void {
  const wall = createMaterial(`${id}-room-wall`, '#E7E2D8', 0.05, scene);
  const floorMaterial = createMaterial(`${id}-room-floor`, '#D9C7A6', 0.08, scene);
  const floor = scaledBox(`${id}-floor`, width, 0.06, depth, scene);
  floor.parent = parent;
  floor.position.y = 0.03;
  floor.material = floorMaterial;
  paintRoomWall(parent, `${id}-back`, width, height, openings, 'back', true, -1, depth / 2 - ROOM_WALL / 2, scene, wall);
  paintRoomWall(parent, `${id}-front`, width, height, openings, 'front', true, 1, depth / 2 - ROOM_WALL / 2, scene, wall);
  paintRoomWall(parent, `${id}-left`, depth, height, openings, 'left', false, -1, width / 2 - ROOM_WALL / 2, scene, wall);
  paintRoomWall(parent, `${id}-right`, depth, height, openings, 'right', false, 1, width / 2 - ROOM_WALL / 2, scene, wall);
}

function paintRoomWall(
  parent: TransformNode,
  name: string,
  span: number,
  height: number,
  openings: BuildingOpening[],
  wall: BuildingWall,
  horizontal: boolean,
  sign: number,
  face: number,
  scene: Scene,
  material: StandardMaterial,
): void {
  const holes = openings
    .filter((opening) => opening.type === 'door' && opening.wall === wall)
    .map((opening) => ({ along: opening.along, width: opening.width }));
  const upper = height - ROOM_FOUNDATION;
  roomPieces(span, holes).forEach((piece, index) => {
    placeRoomBand(
      parent,
      `${name}-${index}`,
      piece,
      upper,
      ROOM_FOUNDATION + upper / 2,
      horizontal,
      sign,
      face,
      scene,
      material,
      wall,
      false,
    );
    placeRoomBand(
      parent,
      `${name}-base-${index}`,
      piece,
      ROOM_FOUNDATION,
      ROOM_FOUNDATION / 2,
      horizontal,
      sign,
      face,
      scene,
      material,
      wall,
      true,
    );
  });
  holes.forEach((hole, index) => {
    const lintel = height - ROOM_PASSAGE;
    if (lintel < 0.15 || hole.width >= span - 0.05) {
      return;
    }
    const mesh = scaledBox(
      `${name}-lintel-${index}`,
      horizontal ? hole.width : ROOM_WALL,
      lintel,
      horizontal ? ROOM_WALL : hole.width,
      scene,
    );
    mesh.parent = parent;
    mesh.material = material;
    mesh.position.set(horizontal ? hole.along : sign * face, ROOM_PASSAGE + lintel / 2, horizontal ? sign * face : hole.along);
    markCutaway(mesh, wall);
  });
}

function placeRoomBand(
  parent: TransformNode,
  name: string,
  piece: { center: number; length: number },
  band: number,
  y: number,
  horizontal: boolean,
  sign: number,
  face: number,
  scene: Scene,
  material: StandardMaterial,
  wall: BuildingWall,
  base: boolean,
): void {
  if (band < 0.02) {
    return;
  }
  const mesh = scaledBox(
    name,
    horizontal ? piece.length : ROOM_WALL,
    band,
    horizontal ? ROOM_WALL : piece.length,
    scene,
  );
  mesh.parent = parent;
  mesh.material = material;
  mesh.position.set(horizontal ? piece.center : sign * face, y, horizontal ? sign * face : piece.center);
  markCutaway(mesh, wall, base);
}

function roomPieces(span: number, holes: { along: number; width: number }[]): { center: number; length: number }[] {
  const half = span / 2;
  const cuts = holes
    .map((hole) => ({
      start: Math.max(-half, hole.along - hole.width / 2),
      end: Math.min(half, hole.along + hole.width / 2),
    }))
    .filter((hole) => hole.end - hole.start > 0.05)
    .sort((left, right) => left.start - right.start);
  const pieces: { center: number; length: number }[] = [];
  let cursor = -half;
  for (const cut of cuts) {
    if (cut.start > cursor + 0.04) {
      pieces.push({ center: (cursor + cut.start) / 2, length: cut.start - cursor });
    }
    cursor = Math.max(cursor, cut.end);
  }
  if (half > cursor + 0.04) {
    pieces.push({ center: (cursor + half) / 2, length: half - cursor });
  }
  return pieces;
}

function roomWalls(
  width: number,
  depth: number,
  openings: BuildingOpening[],
): { localX: number; localZ: number; halfX: number; halfZ: number }[] {
  const half = ROOM_WALL / 2;
  return [
    ...roomCollision(width, openings, 'back', true, -1, depth / 2, half),
    ...roomCollision(width, openings, 'front', true, 1, depth / 2, half),
    ...roomCollision(depth, openings, 'left', false, -1, width / 2, half),
    ...roomCollision(depth, openings, 'right', false, 1, width / 2, half),
  ];
}

function roomCollision(
  span: number,
  openings: BuildingOpening[],
  wall: BuildingWall,
  horizontal: boolean,
  sign: number,
  face: number,
  halfThickness: number,
): { localX: number; localZ: number; halfX: number; halfZ: number }[] {
  const holes = openings
    .filter((opening) => opening.type === 'door' && opening.wall === wall)
    .map((opening) => ({ along: opening.along, width: opening.width }));
  return roomPieces(span, holes).map((piece) => (
    horizontal
      ? { localX: piece.center, localZ: sign * face, halfX: piece.length / 2, halfZ: halfThickness }
      : { localX: sign * face, localZ: piece.center, halfX: halfThickness, halfZ: piece.length / 2 }
  ));
}

function splitWall(
  along: 'x' | 'z',
  fixed: number,
  start: number,
  end: number,
  gaps: [number, number][],
  halfThickness: number,
): { localX: number; localZ: number; halfX: number; halfZ: number }[] {
  const pieces: { localX: number; localZ: number; halfX: number; halfZ: number }[] = [];
  let cursor = start;
  for (const [gapStart, gapEnd] of gaps) {
    const cutStart = Math.min(end, Math.max(start, gapStart));
    const cutEnd = Math.min(end, Math.max(start, gapEnd));
    if (cutStart > cursor + 0.05) {
      pieces.push(wallPiece(along, fixed, cursor, cutStart, halfThickness));
    }
    cursor = Math.max(cursor, cutEnd);
  }
  if (end > cursor + 0.05) {
    pieces.push(wallPiece(along, fixed, cursor, end, halfThickness));
  }
  return pieces;
}

function wallPiece(
  along: 'x' | 'z',
  fixed: number,
  from: number,
  to: number,
  halfThickness: number,
): { localX: number; localZ: number; halfX: number; halfZ: number } {
  const middle = (from + to) / 2;
  const half = (to - from) / 2;
  if (along === 'x') {
    return { localX: middle, localZ: fixed, halfX: half, halfZ: halfThickness };
  }
  return { localX: fixed, localZ: middle, halfX: halfThickness, halfZ: half };
}

interface RectOpening {
  along: number;
  bottom: number;
  height: number;
  width: number;
  kind: 'window' | 'door';
}

function buildHollowWalls(
  parent: TransformNode,
  id: string,
  width: number,
  height: number,
  depth: number,
  openings: BuildingOpening[],
  scene: Scene,
  material: StandardMaterial,
): void {
  const trim = createMaterial(`${id}-opening-trim`, '#2C333A', 0.3, scene);
  const front = openingsOnWall(openings, 'front', height);
  const back = openingsOnWall(openings, 'back', height);
  const right = openingsOnWall(openings, 'right', height);
  const left = openingsOnWall(openings, 'left', height);
  buildWallFace(parent, `${id}-wall-front`, width, height, front, 'front', 'z', 1, depth / 2, scene, material);
  buildWallFace(parent, `${id}-wall-back`, width, height, back, 'back', 'z', -1, -depth / 2, scene, material);
  buildWallFace(parent, `${id}-wall-right`, depth, height, right, 'right', 'x', 1, width / 2, scene, material);
  buildWallFace(parent, `${id}-wall-left`, depth, height, left, 'left', 'x', -1, -width / 2, scene, material);
  addOpeningFrames(parent, id, 'front', front, 'z', 1, depth / 2, scene, trim);
  addOpeningFrames(parent, id, 'back', back, 'z', -1, -depth / 2, scene, trim);
  addOpeningFrames(parent, id, 'right', right, 'x', 1, width / 2, scene, trim);
  addOpeningFrames(parent, id, 'left', left, 'x', -1, -width / 2, scene, trim);
}

function openingsOnWall(openings: BuildingOpening[], wall: BuildingWall, wallHeight: number): RectOpening[] {
  return openings
    .filter((opening) => opening.wall === wall)
    .map((opening) => ({
      along: opening.along,
      bottom: opening.type === 'door' ? 0 : opening.sill ?? 0,
      height: opening.height,
      width: opening.width,
      kind: opening.type,
    }))
    .filter((opening) => opening.bottom < wallHeight && opening.bottom + opening.height > 0);
}

function defaultOpenings(width: number, height: number, depth: number, doors: boolean, windows: boolean): BuildingOpening[] {
  const openings: BuildingOpening[] = [];
  if (windows) {
    const paneHeight = Math.min(1.45, height * 0.28);
    const sill = roundTenth(height - paneHeight - Math.min(0.7, height * 0.12));
    if (paneHeight >= 0.7 && sill >= 1.2) {
      for (const wall of ['front', 'back'] as BuildingWall[]) {
        for (const along of placeRow(width, PANE_WIDTH, PANE_GAP, 0.9)) {
          openings.push({ type: 'window', wall, along: roundTenth(along), width: PANE_WIDTH, height: paneHeight, sill });
        }
      }
      for (const wall of ['left', 'right'] as BuildingWall[]) {
        for (const along of placeRow(depth, PANE_WIDTH, PANE_GAP, 0.9)) {
          openings.push({ type: 'window', wall, along: roundTenth(along), width: PANE_WIDTH, height: paneHeight, sill });
        }
      }
    }
  }
  if (doors) {
    const doorHeight = Math.min(3.15, height * 0.55);
    const doorWidth = 2.38;
    if (doorHeight >= 2 && width >= doorWidth + 1) {
      openings.push({ type: 'door', wall: 'front', along: 0, width: doorWidth, height: doorHeight, sill: 0 });
      openings.push({ type: 'door', wall: 'back', along: 0, width: doorWidth, height: doorHeight, sill: 0 });
    }
  }
  return openings;
}

function normalizeOpening(opening: BuildingOpening): BuildingOpening {
  const type = openingKind(opening.type);
  const wall = openingWall(opening.wall);
  return {
    type,
    wall,
    along: requireFinite(opening.along, 'along'),
    width: requirePositive(opening.width, 'width'),
    height: requirePositive(opening.height, 'height'),
    sill: type === 'door' ? 0 : requireNonNegative(opening.sill ?? 0, 'sill'),
  };
}

function openingKind(value: string): BuildingOpeningKind {
  if (value === 'door' || value === 'window') {
    return value;
  }
  throw new Error(`Unknown opening type "${value}". Expected door or window.`);
}

function openingWall(value: string): BuildingWall {
  if (value === 'front' || value === 'back' || value === 'left' || value === 'right') {
    return value;
  }
  throw new Error(`Unknown wall "${value}". Expected front, back, left or right.`);
}

function roundTenth(value: number): number {
  return Math.round(value * 10) / 10;
}

function markCutaway(mesh: Mesh, part: 'roof' | BuildingWall, base = false): void {
  mesh.metadata = { cutaway: base ? `${part}-base` : part };
}

/** A unit box. The size lives on `scaling`, so every copy can share one thin instance. */
function scaledBox(name: string, width: number, height: number, depth: number, scene: Scene): Mesh {
  const mesh = MeshBuilder.CreateBox(name, { width: 1, height: 1, depth: 1 }, scene);
  mesh.scaling.set(width, height, depth);
  return mesh;
}

function buildWallFace(
  parent: TransformNode,
  name: string,
  span: number,
  height: number,
  openings: RectOpening[],
  wall: BuildingWall,
  axis: 'x' | 'z',
  sign: number,
  face: number,
  scene: Scene,
  material: StandardMaterial,
): void {
  const holes = openings.map((opening) => ({
    u0: opening.along - opening.width / 2,
    u1: opening.along + opening.width / 2,
    v0: opening.bottom,
    v1: opening.bottom + opening.height,
  }));
  const centerN = face - sign * WALL_THICKNESS / 2;
  solidBands(span, height, holes).forEach((rect, index) => {
    const along = rect.u1 - rect.u0;
    const vertical = rect.v1 - rect.v0;
    const mesh = scaledBox(
      `${name}-${index}`,
      axis === 'z' ? along : WALL_THICKNESS,
      vertical,
      axis === 'z' ? WALL_THICKNESS : along,
      scene,
    );
    mesh.parent = parent;
    mesh.material = material;
    markCutaway(mesh, wall);
    const centerU = (rect.u0 + rect.u1) / 2;
    const centerV = (rect.v0 + rect.v1) / 2;
    if (axis === 'z') {
      mesh.position.set(centerU, centerV, centerN);
    } else {
      mesh.position.set(centerN, centerV, centerU);
    }
  });
}

function solidBands(
  span: number,
  height: number,
  holes: { u0: number; u1: number; v0: number; v1: number }[],
): { u0: number; u1: number; v0: number; v1: number }[] {
  const levels = [0, height];
  for (const hole of holes) {
    levels.push(clamp(hole.v0, 0, height), clamp(hole.v1, 0, height));
  }
  levels.sort((left, right) => left - right);
  const rects: { u0: number; u1: number; v0: number; v1: number }[] = [];
  const half = span / 2;
  for (let index = 0; index < levels.length - 1; index += 1) {
    const v0 = levels[index];
    const v1 = levels[index + 1];
    if (v1 - v0 < 0.001) {
      continue;
    }
    const mid = (v0 + v1) / 2;
    const cuts = holes
      .filter((hole) => hole.v0 < mid && hole.v1 > mid)
      .map((hole) => ({ u0: Math.max(-half, hole.u0), u1: Math.min(half, hole.u1) }))
      .filter((hole) => hole.u1 - hole.u0 > 0.001)
      .sort((left, right) => left.u0 - right.u0);
    let cursor = -half;
    for (const cut of cuts) {
      if (cut.u0 > cursor + 0.001) {
        rects.push({ u0: cursor, u1: cut.u0, v0, v1 });
      }
      cursor = Math.max(cursor, cut.u1);
    }
    if (cursor < half - 0.001) {
      rects.push({ u0: cursor, u1: half, v0, v1 });
    }
  }
  return rects;
}

function addOpeningFrames(
  parent: TransformNode,
  id: string,
  side: BuildingWall,
  openings: RectOpening[],
  axis: 'x' | 'z',
  sign: number,
  face: number,
  scene: Scene,
  trim: StandardMaterial,
): void {
  openings.forEach((opening, index) => {
    const name = `${id}-${opening.kind}-${side}-${index}`;
    const outward = sign * 0.04;
    const centerY = opening.bottom + opening.height / 2;
    addFrameBar(parent, `${name}-left`, opening.along - opening.width / 2 - FRAME_BAR / 2, centerY, face + outward, FRAME_BAR, opening.height, axis, scene, trim, side);
    addFrameBar(parent, `${name}-right`, opening.along + opening.width / 2 + FRAME_BAR / 2, centerY, face + outward, FRAME_BAR, opening.height, axis, scene, trim, side);
    addFrameBar(parent, `${name}-top`, opening.along, opening.bottom + opening.height + FRAME_BAR / 2, face + outward, opening.width + FRAME_BAR * 2, FRAME_BAR, axis, scene, trim, side);
    if (opening.bottom > 0.05) {
      addFrameBar(parent, `${name}-bottom`, opening.along, opening.bottom - FRAME_BAR / 2, face + outward, opening.width + FRAME_BAR * 2, FRAME_BAR, axis, scene, trim, side);
    }
  });
}

function addFrameBar(
  parent: TransformNode,
  name: string,
  along: number,
  y: number,
  face: number,
  alongSize: number,
  verticalSize: number,
  axis: 'x' | 'z',
  scene: Scene,
  trim: StandardMaterial,
  wall: BuildingWall,
): void {
  const width = axis === 'z' ? alongSize : 0.08;
  const depth = axis === 'z' ? 0.08 : alongSize;
  const bar = scaledBox(name, width, verticalSize, depth, scene);
  bar.parent = parent;
  bar.material = trim;
  markCutaway(bar, wall);
  if (axis === 'z') {
    bar.position.set(along, y, face);
  } else {
    bar.position.set(face, y, along);
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function placeRow(span: number, size: number, gap: number, margin: number): number[] {
  const usable = span - margin * 2;
  if (usable < size) {
    return [];
  }
  const count = Math.max(1, Math.floor((usable + gap) / (size + gap)));
  const total = count * size + (count - 1) * gap;
  const start = -total / 2 + size / 2;
  return Array.from({ length: count }, (_, index) => start + index * (size + gap));
}

function createAerialRoof(
  id: string,
  width: number,
  depth: number,
  rise: number,
  scene: Scene,
): { shells: Mesh; glass: Mesh } {
  const overhang = 0.9;
  const shells = unitAerialShell(`${id}-roof`, scene);
  shells.scaling.set(width + overhang * 2, rise, depth + overhang * 2);
  shells.position.y = AERIAL_EAVE;
  const glass = unitAerialGlass(`${id}-roof-glass`, scene);
  glass.scaling.set(width * 0.76, rise + AERIAL_GLASS_EXTRA, depth * 0.82);
  glass.position.y = AERIAL_EAVE + AERIAL_GLASS_CLEARANCE;
  return { shells, glass };
}

/** Sine vault in a unit box. Rise, span and depth are the instance scale. */
function unitAerialShell(name: string, scene: Scene): Mesh {
  const steps = 18;
  const thickness = 0.04;
  const positions: number[] = [];
  const indices: number[] = [];
  const heightAt = (u: number): number => Math.sin(Math.PI * u);
  for (let step = 0; step < steps; step += 1) {
    const u0 = step / steps;
    const u1 = (step + 1) / steps;
    const xa = -0.5 + u0;
    const xb = -0.5 + u1;
    const ya = heightAt(u0);
    const yb = heightAt(u1);
    pushQuad(positions, indices, [
      xa, ya, 0.5,
      xb, yb, 0.5,
      xb, yb, -0.5,
      xa, ya, -0.5,
    ]);
    pushQuad(positions, indices, [
      xb, yb - thickness, 0.5,
      xa, ya - thickness, 0.5,
      xa, ya - thickness, -0.5,
      xb, yb - thickness, -0.5,
    ]);
    pushQuad(positions, indices, [
      xa, ya - thickness, 0.5,
      xb, yb - thickness, 0.5,
      xb, yb, 0.5,
      xa, ya, 0.5,
    ]);
    pushQuad(positions, indices, [
      xb, yb - thickness, -0.5,
      xa, ya - thickness, -0.5,
      xa, ya, -0.5,
      xb, yb, -0.5,
    ]);
  }
  return meshFromQuads(name, positions, indices, scene);
}

function unitAerialGlass(name: string, scene: Scene): Mesh {
  const steps = 18;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let step = 0; step < steps; step += 1) {
    const u0 = step / steps;
    const u1 = (step + 1) / steps;
    const xa = -0.5 + u0;
    const xb = -0.5 + u1;
    const ya = Math.sin(Math.PI * u0);
    const yb = Math.sin(Math.PI * u1);
    pushQuad(positions, indices, [
      xa, ya, 0.5,
      xb, yb, 0.5,
      xb, yb, -0.5,
      xa, ya, -0.5,
    ]);
  }
  return meshFromQuads(name, positions, indices, scene);
}

function createMonoPitchRoof(
  id: string,
  width: number,
  depth: number,
  rise: number,
  scene: Scene,
): { slopes: Mesh; ends: Mesh } {
  const slopes = unitMonoSlope(`${id}-roof`, scene);
  slopes.scaling.set(width, rise, depth);
  const ends = unitMonoEnds(`${id}-roof-ends`, scene);
  ends.scaling.set(width, rise, depth);
  return { slopes, ends };
}

function unitMonoSlope(name: string, scene: Scene): Mesh {
  const positions: number[] = [];
  const indices: number[] = [];
  pushQuad(positions, indices, [
    -0.5, 0, -0.5,
    0.5, 0, -0.5,
    0.5, 1, 0.5,
    -0.5, 1, 0.5,
  ]);
  return meshFromQuads(name, positions, indices, scene);
}

function unitMonoEnds(name: string, scene: Scene): Mesh {
  const positions: number[] = [];
  const indices: number[] = [];
  pushTriangle(positions, indices, [
    -0.5, 0, -0.5,
    -0.5, 1, 0.5,
    -0.5, 0, 0.5,
  ]);
  pushTriangle(positions, indices, [
    0.5, 0, 0.5,
    0.5, 1, 0.5,
    0.5, 0, -0.5,
  ]);
  return meshFromQuads(name, positions, indices, scene);
}

function createGableRoof(
  id: string,
  width: number,
  depth: number,
  rise: number,
  scene: Scene,
): { slopes: Mesh; ends: Mesh } {
  const slopes = unitGableSlopes(`${id}-roof`, scene);
  slopes.scaling.set(width, rise, depth);
  const ends = unitGableEnds(`${id}-roof-ends`, scene);
  ends.scaling.set(width, rise, depth);
  return { slopes, ends };
}

function unitGableSlopes(name: string, scene: Scene): Mesh {
  const positions: number[] = [];
  const indices: number[] = [];
  pushQuad(positions, indices, [
    -0.5, 0, 0.5,
    0.5, 0, 0.5,
    0.5, 1, 0,
    -0.5, 1, 0,
  ]);
  pushQuad(positions, indices, [
    0.5, 0, -0.5,
    -0.5, 0, -0.5,
    -0.5, 1, 0,
    0.5, 1, 0,
  ]);
  return meshFromQuads(name, positions, indices, scene);
}

function unitGableEnds(name: string, scene: Scene): Mesh {
  const positions: number[] = [];
  const indices: number[] = [];
  pushTriangle(positions, indices, [
    -0.5, 0, 0.5,
    -0.5, 1, 0,
    -0.5, 0, -0.5,
  ]);
  pushTriangle(positions, indices, [
    0.5, 0, -0.5,
    0.5, 1, 0,
    0.5, 0, 0.5,
  ]);
  return meshFromQuads(name, positions, indices, scene);
}

function createSawtoothRoof(
  id: string,
  width: number,
  depth: number,
  toothCount: number,
  slopeHeight: number,
  scene: Scene,
): { slopes: Mesh[]; windows: Mesh[]; ends: Mesh[] } {
  const toothWidth = width / toothCount;
  const startX = -width / 2;
  const slopes: Mesh[] = [];
  const windows: Mesh[] = [];
  const ends: Mesh[] = [];
  for (let index = 0; index < toothCount; index += 1) {
    const slope = unitToothSlope(`${id}-roof-${index}`, scene);
    const window = unitToothWindow(`${id}-roof-window-${index}`, scene);
    const end = unitToothEnds(`${id}-roof-ends-${index}`, scene);
    const x = startX + (index + 0.5) * toothWidth;
    for (const mesh of [slope, window, end]) {
      mesh.scaling.set(toothWidth, slopeHeight, depth);
      mesh.position.x = x;
    }
    slopes.push(slope);
    windows.push(window);
    ends.push(end);
  }
  return { slopes, windows, ends };
}

function unitToothSlope(name: string, scene: Scene): Mesh {
  const positions: number[] = [];
  const indices: number[] = [];
  pushQuad(positions, indices, [
    -0.5, 0, -0.5,
    -0.5, 0, 0.5,
    0.5, 1, 0.5,
    0.5, 1, -0.5,
  ]);
  return meshFromQuads(name, positions, indices, scene);
}

function unitToothWindow(name: string, scene: Scene): Mesh {
  const positions: number[] = [];
  const indices: number[] = [];
  pushQuad(positions, indices, [
    0.5, 1, -0.5,
    0.5, 1, 0.5,
    0.5, 0, 0.5,
    0.5, 0, -0.5,
  ]);
  return meshFromQuads(name, positions, indices, scene);
}

function unitToothEnds(name: string, scene: Scene): Mesh {
  const positions: number[] = [];
  const indices: number[] = [];
  pushTriangle(positions, indices, [
    -0.5, 0, 0.5,
    0.5, 0, 0.5,
    0.5, 1, 0.5,
  ]);
  pushTriangle(positions, indices, [
    -0.5, 0, -0.5,
    0.5, 1, -0.5,
    0.5, 0, -0.5,
  ]);
  return meshFromQuads(name, positions, indices, scene);
}

function pushTriangle(positions: number[], indices: number[], corners: number[]): void {
  const offset = positions.length / 3;
  positions.push(...corners);
  indices.push(offset, offset + 1, offset + 2);
}

function pushQuad(positions: number[], indices: number[], corners: number[]): void {
  const offset = positions.length / 3;
  positions.push(...corners);
  indices.push(
    offset, offset + 1, offset + 2,
    offset, offset + 2, offset + 3,
  );
}

function meshFromQuads(name: string, positions: number[], indices: number[], scene: Scene): Mesh {
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const mesh = new Mesh(name, scene);
  const vertexData = new VertexData();
  vertexData.positions = positions;
  vertexData.indices = indices;
  vertexData.normals = normals;
  vertexData.applyToMesh(mesh);
  return mesh;
}

function createMaterial(name: string, color: string, specular: number, scene: Scene): StandardMaterial {
  void specular;
  return sharedMaterial(scene, color, materialHint(name));
}

function createWindowMaterial(name: string, color: string, scene: Scene): StandardMaterial {
  void name;
  return sharedMaterial(scene, color, 'vitre');
}

function resolveBuildingKind(value: BuildingKind | undefined): BuildingKind {
  const kind = value ?? 'batiment';
  if (!BUILDING_KINDS.some((entry) => entry.id === kind)) {
    throw new Error(`Unknown building kind "${kind}".`);
  }
  return kind;
}

function clampRange(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
}

function resolveRoof(value: RoofKind | undefined): RoofKind {
  const roof = value ?? 'redents';
  if (!ROOF_KINDS.some((entry) => entry.id === roof)) {
    throw new Error(`Unknown roof "${roof}".`);
  }
  return roof;
}

function resolveMaterial(value: BuildingMaterialId | undefined, fallback: BuildingMaterialId): BuildingMaterialId {
  const id = value ?? fallback;
  buildingMaterial(id);
  return id;
}

function darken(color: string, factor: number): string {
  const source = Color3.FromHexString(color);
  const channel = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 255).toString(16).padStart(2, '0');
  return `#${channel(source.r * factor)}${channel(source.g * factor)}${channel(source.b * factor)}`.toUpperCase();
}

function requirePositive(value: number, label: string): number {
  if (!(value > 0)) {
    throw new Error(`${label} must be greater than 0`);
  }
  return value;
}

function requireNonNegative(value: number, label: string): number {
  if (!(value >= 0) || !Number.isFinite(value)) {
    throw new Error(`${label} must be 0 or greater`);
  }
  return value;
}

function requireFinite(value: number, label: string): number {
  if (!Number.isFinite(value)) {
    throw new Error(`${label} must be a finite number`);
  }
  return value;
}

function normalizeHex(color: string): string {
  const value = color.trim();
  const withHash = value.startsWith('#') ? value : `#${value}`;
  if (/^#[0-9a-fA-F]{3}$/.test(withHash)) {
    const red = withHash[1];
    const green = withHash[2];
    const blue = withHash[3];
    return `#${red}${red}${green}${green}${blue}${blue}`.toUpperCase();
  }
  if (/^#[0-9a-fA-F]{6}$/.test(withHash)) {
    return withHash.toUpperCase();
  }
  throw new Error(`Invalid color "${color}". Expected #RGB or #RRGGBB.`);
}
