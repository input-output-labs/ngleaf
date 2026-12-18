import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Axis, Space } from '@babylonjs/core/Maths/math.axis';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import '@babylonjs/core/Rendering/outlineRenderer';
import { Scene } from '@babylonjs/core/scene';
import { EntityMetadataOptions, isHeldNode } from './abstract-entity';
import { markDriven } from './batch-thin';
import { setPooledHidden } from './shared-thin';
import { AnimationClip } from './animation-command';
import { MovableEntity } from './movable-entity';
import { materialHint, sharedMaterial } from './scene-palette';
import { Vec3 } from './vec3';

export const VEHICLE_KINDS = [
  { id: 'camion', label: 'Truck' },
  { id: 'voiture', label: 'Car' },
  { id: 'transpalette', label: 'Pallet jack' },
  { id: 'chariot', label: 'Forklift' },
  { id: 'helicoptere', label: 'Helicopter' },
  { id: 'bus', label: 'Bus' },
  { id: 'fourgon', label: 'Van' },
] as const;

export type VehicleKind = (typeof VEHICLE_KINDS)[number]['id'];

/** Apparence seulement : couleurs et silhouette. Le déplacement, le portage et la collision ne changent pas. */
export const VEHICLE_LOOKS = [
  { id: 'atelier', label: 'Workshop', body: '#2C5F8A', accent: '#E4E0D6', dark: '#2A3036', glass: '#9EC9DE', shine: 0.18, forme: 'barre' },
  { id: 'secours', label: 'Rescue', body: '#F4F6F8', accent: '#D64545', dark: '#1C2126', glass: '#8EB8CC', shine: 0.22, forme: 'haute' },
  { id: 'nuit', label: 'Night', body: '#1B2430', accent: '#3D7EFF', dark: '#0E1218', glass: '#6E8CA8', shine: 0.4, forme: 'basse' },
  { id: 'foret', label: 'Forest', body: '#2F6B4F', accent: '#D5E2C4', dark: '#1C2A22', glass: '#9EC9B0', shine: 0.16, forme: 'haute' },
  { id: 'chantier', label: 'Site', body: '#E2A30A', accent: '#2A3036', dark: '#3A2E12', glass: '#C9D7B0', shine: 0.16, forme: 'barre' },
  { id: 'noir', label: 'Black', body: '#16181C', accent: '#C5C8CC', dark: '#0C0D10', glass: '#8AA0B0', shine: 0.48, forme: 'basse' },
  { id: 'argent', label: 'Silver', body: '#C5CCD4', accent: '#5C656E', dark: '#3A4046', glass: '#B7D4E2', shine: 0.42, forme: 'longue' },
  { id: 'livraison', label: 'Delivery', body: '#E07A2F', accent: '#F4F1EA', dark: '#3A2418', glass: '#E7C7A8', shine: 0.16, forme: 'barre' },
  { id: 'creme', label: 'Cream', body: '#F3EDE2', accent: '#8D6A43', dark: '#4A3728', glass: '#D5E4EA', shine: 0.2, forme: 'toit' },
  { id: 'lagon', label: 'Lagoon', body: '#1F7A8C', accent: '#F2C200', dark: '#12343C', glass: '#B7E0DC', shine: 0.24, forme: 'longue' },
] as const;

export type VehicleLook = (typeof VEHICLE_LOOKS)[number]['id'];

type VehicleLookDef = (typeof VEHICLE_LOOKS)[number];

export interface VehicleEntityOptions extends EntityMetadataOptions {
  id?: string;
  name?: string;
  kind?: VehicleKind;
  look?: VehicleLook;
  position?: Vec3;
  rotation?: Vec3;
}

const DEFAULT_KIND: VehicleKind = 'camion';
const DEFAULT_LOOK: VehicleLook = 'atelier';

const MOTION: Record<VehicleKind, { speed: number; turn: number }> = {
  camion: { speed: 3, turn: 1.1 },
  voiture: { speed: 6, turn: 2.4 },
  transpalette: { speed: 1.2, turn: 2.2 },
  chariot: { speed: 2, turn: 1.6 },
  helicoptere: { speed: 6, turn: 1.5 },
  bus: { speed: 4.5, turn: 1.15 },
  fourgon: { speed: 5, turn: 1.7 },
};

export class VehicleEntity extends MovableEntity {
  private readonly name: string;
  private kind: VehicleKind;
  private look: VehicleLook;
  private root: TransformNode | null = null;
  private surfaces: StandardMaterial[] = [];
  private readonly wheels: { node: TransformNode; radius: number }[] = [];
  private mainRotor: TransformNode | null = null;
  private tailRotor: TransformNode | null = null;
  private carriage: TransformNode | null = null;
  private carriageRestY = 0;
  private sling: TransformNode | null = null;

  constructor(options: VehicleEntityOptions = {}) {
    super(options);
    this.kind = resolveKind(options.kind);
    this.look = resolveLook(options.look);
    this.name = options.name?.trim() || vehicleKindLabel(this.kind);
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
    return this.getPosition().y < 3;
  }

  override solidHalfExtents(): { halfX: number; halfZ: number } {
    switch (this.kind) {
      case 'camion':
        return { halfX: 4.9, halfZ: 1.25 };
      case 'voiture':
        return { halfX: 2.15, halfZ: 0.9 };
      case 'chariot':
        return { halfX: 1.65, halfZ: 0.55 };
      case 'transpalette':
        return { halfX: 0.9, halfZ: 0.35 };
      case 'helicoptere':
        return { halfX: 2.9, halfZ: 2.9 };
      case 'bus':
        return { halfX: 4.5, halfZ: 1.35 };
      case 'fourgon':
        return { halfX: 2.8, halfZ: 1.05 };
      default:
        return { halfX: 1.2, halfZ: 0.7 };
    }
  }

  override pathClearance(): number {
    const size = this.solidHalfExtents();
    return Math.min(size.halfX, size.halfZ) + 0.2;
  }

  override solidHeight(): number {
    switch (this.kind) {
      case 'camion':
        return 2.9;
      case 'voiture':
        return 1.45;
      case 'bus':
        return 3.2;
      case 'fourgon':
        return 2.3;
      case 'chariot':
        return 2.15;
      case 'transpalette':
        return 1.15;
      case 'helicoptere':
        return 2.6;
      default:
        return 1.5;
    }
  }

  override maxStep(): number {
    switch (this.kind) {
      case 'camion':
        return 0.35;
      case 'voiture':
        return 0.2;
      case 'bus':
        return 0.3;
      case 'fourgon':
        return 0.25;
      case 'chariot':
        return 0.2;
      case 'transpalette':
        return 0.08;
      default:
        return 0;
    }
  }

  getName(): string {
    return this.name;
  }

  getKind(): VehicleKind {
    return this.kind;
  }

  override profile(): { agent: boolean; vehicle: string | null } {
    return { agent: false, vehicle: this.kind };
  }

  setKind(kind: VehicleKind): this {
    const next = resolveKind(kind);
    if (next === this.kind) {
      return this;
    }
    this.kind = next;
    this.rebuild();
    return this;
  }

  getLook(): VehicleLook {
    return this.look;
  }

  setLook(look: VehicleLook): this {
    const next = resolveLook(look);
    if (next === this.look) {
      return this;
    }
    this.look = next;
    this.rebuild();
    return this;
  }

  protected createNode(scene: Scene): TransformNode {
    this.root = new TransformNode(this.id, scene);
    this.spawnBody(scene, true);
    return this.root;
  }

  protected onDetached(): void {
    super.onDetached();
    this.root = null;
    this.surfaces = [];
    this.wheels.length = 0;
    this.mainRotor = null;
    this.tailRotor = null;
    this.carriage = null;
    this.sling = null;
  }

  protected getSpeed(): number {
    return MOTION[this.kind].speed;
  }

  protected getTurnRate(): number {
    return MOTION[this.kind].turn;
  }

  protected rollWheels(distance: number): void {
    for (const wheel of this.wheels) {
      wheel.node.rotate(Axis.Y, -distance / wheel.radius, Space.LOCAL);
    }
  }

  protected usesFlight(): boolean {
    return this.kind === 'helicoptere';
  }

  protected flightHover(): number {
    return 7;
  }

  protected onTravelTick(deltaSeconds: number): void {
    this.spinRotors(deltaSeconds);
  }

  protected onHandoff(_role: 'give' | 'receive' | 'grab', _t: number, deltaSeconds: number): void {
    this.spinRotors(deltaSeconds);
  }

  handoffStyle(): 'bed' | 'forks' | 'lift' | 'sling' | 'roof' | 'cabin' | 'hop' {
    switch (this.kind) {
      case 'camion':
        return 'bed';
      case 'transpalette':
        return 'forks';
      case 'chariot':
        return 'lift';
      case 'helicoptere':
        return 'sling';
      case 'voiture':
        return 'roof';
      case 'bus':
        return 'cabin';
      case 'fourgon':
        return 'bed';
      default:
        return 'hop';
    }
  }

  private spinRotors(deltaSeconds: number): void {
    if (this.kind !== 'helicoptere') {
      return;
    }
    const spin = deltaSeconds * 26;
    this.mainRotor?.rotate(Axis.Y, spin, Space.LOCAL);
    this.tailRotor?.rotate(Axis.X, spin * 1.7, Space.LOCAL);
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
      this.spawnBody(scene, false);
    }
    for (const mesh of node.getChildMeshes()) {
      if (!(mesh.metadata as { outline?: boolean } | null)?.outline) {
        continue;
      }
      mesh.renderOutline = true;
      mesh.outlineColor = new Color3(1, 0.54, 0);
      mesh.outlineWidth = 0.025;
    }
  }

  /** The shared body, or a private copy used only while the vehicle is selected. */
  private spawnBody(scene: Scene, pool: boolean): void {
    if (!this.root) {
      return;
    }
    const before = new Set(this.root.getChildMeshes());
    this.build(scene, !pool);
    for (const mesh of this.root.getChildMeshes()) {
      if (before.has(mesh) || isHeldNode(mesh, this.id)) {
        continue;
      }
      if (pool) {
        mesh.metadata = { pool: true, unit: true };
        mesh.isVisible = !this.isHighlighted;
      } else {
        mesh.metadata = { outline: true };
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

  private rebuild(): void {
    if (!this.root) {
      return;
    }
    const scene = this.root.getScene();
    this.holdCarriedDuringRebuild(() => {
      this.wheels.length = 0;
      this.mainRotor = null;
      this.tailRotor = null;
      this.carriage = null;
      this.sling = null;
      for (const child of [...this.root!.getChildren()]) {
        if (isHeldNode(child, this.id)) {
          continue;
        }
        child.dispose(false, false);
      }
      this.surfaces = [];
      this.spawnBody(scene, true);
      for (const entity of this.getCarried()) {
        entity.setVisible(entity.isVisible);
      }
      if (this.root && this.isHighlighted) {
        this.applyHighlight(this.root, true);
      }
    });
  }

  protected carryHost(): TransformNode | null {
    return this.carriage ?? this.sling ?? super.carryHost();
  }

  protected carryAnchor(): { x: number; y: number; z: number; columns: number; rows: number; cellX: number; cellZ: number } {
    const layout = this.carryLayout();
    if (this.carriage || this.sling) {
      return { ...layout, x: 0, y: 0, z: 0 };
    }
    return layout;
  }

  protected clips(): AnimationClip[] {
    if (this.carriage) {
      const carriage = this.carriage;
      const lift = this.kind === 'chariot' ? 1.05 : 0.22;
      const rest = this.carriageRestY;
      return [{
        id: 'fourches',
        name: 'Forks',
        duration: 2.4,
        apply: (temps) => {
          carriage.position.y = rest + Math.sin((temps / 2.4) * Math.PI) * lift;
        },
        release: () => {
          carriage.position.y = rest;
        },
      }];
    }
    if (this.kind === 'helicoptere') {
      return [{
        id: 'stationnaire',
        name: 'Hover',
        duration: 3,
        apply: (temps) => {
          if (this.sling) {
            this.sling.position.y = 0.12 + Math.sin(temps * Math.PI * 2 / 1.5) * 0.28;
          }
          this.mainRotor?.rotate(Axis.Y, 0.45, Space.LOCAL);
          this.tailRotor?.rotate(Axis.X, 0.75, Space.LOCAL);
        },
        release: () => {
          if (this.sling) {
            this.sling.position.y = 0.12;
          }
        },
      }];
    }
    return [{
      id: 'ralenti',
      name: 'Idle',
      duration: 2.2,
      apply: (temps) => this.raise(Math.sin(temps * 6) * 0.18),
      release: () => this.restorePose(),
    }];
  }

  private carryLayout(): { x: number; y: number; z: number; columns: number; rows: number; cellX: number; cellZ: number } {
    switch (this.kind) {
      case 'camion': {
        const bed = truckBed();
        return { x: bed.x, y: bed.floor, z: 0, columns: 4, rows: 2, cellX: 1.4, cellZ: 1 };
      }
      case 'transpalette':
        return { x: -0.2, y: 0.1, z: 0, columns: 1, rows: 1, cellX: 0, cellZ: 0 };
      case 'chariot':
        return { x: -1.12, y: 0.19, z: 0, columns: 1, rows: 1, cellX: 0, cellZ: 0 };
      case 'helicoptere':
        return { x: 0, y: 0.12, z: 0, columns: 1, rows: 3, cellX: 0, cellZ: 0.85 };
      case 'bus':
        return busSeats();
      case 'fourgon':
        return { x: 0.7, y: 0.55, z: 0, columns: 2, rows: 1, cellX: 1.1, cellZ: 0 };
      default:
        return { x: 0.2, y: 1.52, z: 0, columns: 2, rows: 1, cellX: 0.55, cellZ: 0 };
    }
  }

  protected unloadOffset(index: number, total: number): { x: number; z: number } {
    const spread = (index - (total - 1) / 2) * 0.9;
    switch (this.kind) {
      case 'camion':
        return { x: truckBed().rear + 0.9, z: spread };
      case 'transpalette':
        return { x: -1.45, z: spread };
      case 'chariot':
        return { x: -2.2, z: spread };
      case 'helicoptere':
        return { x: -2.2, z: spread };
      case 'bus':
        return { x: -2.3 + index * 0.75, z: 2.2 };
      case 'fourgon':
        return { x: 2.9, z: spread };
      default:
        return { x: -2.6, z: spread };
    }
  }

  private build(scene: Scene, outline = false): void {
    if (!this.root) {
      return;
    }
    const parts = new Parts(this.id, this.root, scene, this.surfaces, this.wheels, lookDef(this.look), outline);
    switch (this.kind) {
      case 'camion':
        buildTruck(parts);
        break;
      case 'voiture':
        buildCar(parts);
        break;
      case 'transpalette': {
        const carriage = buildPalletJack(parts);
        if (!outline) {
          this.attacherPortage(carriage);
        }
        break;
      }
      case 'chariot': {
        const carriage = buildForklift(parts);
        if (!outline) {
          this.attacherPortage(carriage);
        }
        break;
      }
      case 'helicoptere': {
        const rotors = buildHelicopter(parts);
        if (!outline) {
          this.mainRotor = rotors.main;
          this.tailRotor = rotors.tail;
          this.sling = parts.pivot('sling', 0, 0.12, 0);
        }
        break;
      }
      case 'bus':
        buildBus(parts);
        break;
      case 'fourgon':
        buildVan(parts);
        break;
    }
  }

  private attacherPortage(carriage: TransformNode): void {
    this.carriage = carriage;
    this.carriageRestY = carriage.position.y;
  }
}

const TIRE_SIDES = 16;
const HUB_SIDES = 12;

class Parts {
  constructor(
    readonly id: string,
    readonly parent: TransformNode,
    readonly scene: Scene,
    readonly surfaces: StandardMaterial[],
    readonly wheels: { node: TransformNode; radius: number }[],
    readonly look: VehicleLookDef,
    private readonly outline = false,
  ) {}

  paint(suffix: string, color: string, specular: number): StandardMaterial {
    void specular;
    return sharedMaterial(this.scene, color, materialHint(suffix));
  }

  box(
    name: string,
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
    surface: StandardMaterial,
    parent?: TransformNode,
  ): Mesh {
    const mesh = MeshBuilder.CreateBox(`${this.id}-${name}`, { width: 1, height: 1, depth: 1 }, this.scene);
    mesh.parent = parent ?? this.parent;
    mesh.position.set(x, y, z);
    mesh.scaling.set(width, height, depth);
    mesh.material = surface;
    return mesh;
  }

  pivot(name: string, x: number, y: number, z: number): TransformNode {
    return this.anchor(name, x, y, z);
  }

  /** Reuses the pivot while drawing a selection outline, so forks and blades keep moving. */
  anchor(name: string, x: number, y: number, z: number): TransformNode {
    const full = `${this.id}-${name}`;
    if (this.outline) {
      const existing = this.findPivot(full);
      if (existing) {
        return existing;
      }
    }
    const node = new TransformNode(full, this.scene);
    node.parent = this.parent;
    node.position.set(x, y, z);
    markDriven(node);
    return node;
  }

  wheel(name: string, x: number, z: number, radius: number, width: number, tire: StandardMaterial, hub: StandardMaterial): void {
    const axleName = `${name}-axle`;
    let axle = this.outline ? this.findPivot(`${this.id}-${axleName}`) : null;
    const created = !axle;
    if (!axle) {
      axle = new TransformNode(`${this.id}-${axleName}`, this.scene);
      axle.parent = this.parent;
      axle.position.set(x, radius, z);
      axle.rotation.x = Math.PI / 2;
      markDriven(axle);
    }
    this.cylinder(name, axle, radius * 2, width, tire, TIRE_SIDES);
    this.cylinder(`${name}-hub`, axle, radius * 0.62, width + 0.03, hub, HUB_SIDES);
    this.box(
      `${name}-mark`,
      Math.max(0.015, radius * 0.28),
      width + 0.02,
      Math.max(0.02, radius * 0.85),
      0,
      0,
      radius * 0.55,
      hub,
      axle,
    );
    if (created) {
      this.wheels.push({ node: axle, radius });
    }
  }

  private cylinder(
    name: string,
    parent: TransformNode,
    diameter: number,
    height: number,
    surface: StandardMaterial,
    sides: number,
  ): Mesh {
    const mesh = MeshBuilder.CreateCylinder(`${this.id}-${name}`, {
      diameter: 1,
      height: 1,
      tessellation: sides,
    }, this.scene);
    mesh.parent = parent;
    mesh.scaling.set(diameter, height, diameter);
    mesh.material = surface;
    return mesh;
  }

  private findPivot(full: string): TransformNode | null {
    for (const node of this.parent.getDescendants(false)) {
      if (node.name === full && node instanceof TransformNode && !(node instanceof Mesh)) {
        return node;
      }
    }
    return null;
  }
}

function buildTruck(parts: Parts): void {
  const wheelRadius = 0.52;
  const cabLength = 2.4;
  const cabWidth = 2.35;
  const cabHeight = 2.3;
  const cargoLength = 6.8;
  const cargoWidth = 2.5;
  const gap = 0.28;
  const total = cabLength + gap + cargoLength;
  const origin = -total / 2;
  const cabX = origin + cabLength / 2;
  const cargoX = origin + cabLength + gap + cargoLength / 2;
  const cabBottom = wheelRadius + 0.32;
  const cargoBottom = 1.08;
  const look = parts.look;
  const raised = look.forme === 'haute' ? 0.22 : look.forme === 'basse' ? -0.22 : 0;

  const cab = parts.paint('cab', look.body, look.shine);
  const cargo = parts.paint('cargo', look.accent, 0.08);
  const chassis = parts.paint('chassis', look.dark, 0.12);
  const tire = parts.paint('tire', '#1A1D21', 0.04);
  const hub = parts.paint('hub', '#C5C8CC', 0.35);
  const glass = parts.paint('glass', look.glass, 0.4);
  const lamp = parts.paint('lamp', '#F4E7C5', 0.45);

  parts.box('chassis', total - 0.5, 0.34, 1.2, 0.1, 0.72, 0, chassis);
  parts.box('cab', cabLength, cabHeight + raised, cabWidth, cabX, cabBottom + (cabHeight + raised) / 2, 0, cab);
  const floor = 0.08;
  const wall = look.forme === 'haute' ? 1.05 : look.forme === 'basse' ? 0.7 : 0.9;
  const thickness = 0.08;
  parts.box('bed-floor', cargoLength, floor, cargoWidth, cargoX, cargoBottom + floor / 2, 0, cargo);
  parts.box('bed-left', cargoLength, wall, thickness, cargoX, cargoBottom + floor + wall / 2, cargoWidth / 2 - thickness / 2, cargo);
  parts.box('bed-right', cargoLength, wall, thickness, cargoX, cargoBottom + floor + wall / 2, -cargoWidth / 2 + thickness / 2, cargo);
  parts.box('bed-head', thickness, wall, cargoWidth, cargoX - cargoLength / 2 + thickness / 2, cargoBottom + floor + wall / 2, 0, cargo);
  parts.box('bumper', 0.16, 0.38, cabWidth, origin - 0.08, 0.78, 0, chassis);
  parts.box('windshield', 0.06, 0.9, 1.7, origin - 0.02, cabBottom + (cabHeight + raised) * 0.62, 0, glass);
  if (look.forme === 'longue') {
    parts.box('visor', 0.34, 0.08, cabWidth, origin + 0.28, cabBottom + cabHeight + raised + 0.04, 0, chassis);
  }
  if (look.forme === 'toit') {
    parts.box('beacon', 0.16, 0.12, 0.16, cabX, cabBottom + cabHeight + raised + 0.06, 0, lamp);
  }
  if (look.forme === 'barre') {
    parts.box('stripe-left', cabLength, 0.12, 0.04, cabX, cabBottom + 0.7, cabWidth / 2 + 0.01, cargo);
    parts.box('stripe-right', cabLength, 0.12, 0.04, cabX, cabBottom + 0.7, -cabWidth / 2 - 0.01, cargo);
  }
  parts.box('window-left', 1.15, 0.62, 0.05, cabX + 0.15, cabBottom + (cabHeight + raised) * 0.62, cabWidth / 2 + 0.01, glass);
  parts.box('window-right', 1.15, 0.62, 0.05, cabX + 0.15, cabBottom + (cabHeight + raised) * 0.62, -cabWidth / 2 - 0.01, glass);
  parts.box('lamp-left', 0.08, 0.16, 0.28, origin - 0.14, 0.9, 0.7, lamp);
  parts.box('lamp-right', 0.08, 0.16, 0.28, origin - 0.14, 0.9, -0.7, lamp);

  const frontAxle = cabX - 0.15;
  const rearAxle = cargoX + 0.85;
  let index = 0;
  for (const axle of [frontAxle, rearAxle - 0.85, rearAxle + 0.55]) {
    parts.wheel(`wheel-${index}-left`, axle, 0.98, wheelRadius, 0.3, tire, hub);
    parts.wheel(`wheel-${index}-right`, axle, -0.98, wheelRadius, 0.3, tire, hub);
    index += 1;
  }
}

function buildCar(parts: Parts): void {
  const radius = 0.32;
  const bodyBottom = 0.32;
  const bodyHeight = 0.48;
  const look = parts.look;
  const cabinHeight = look.forme === 'basse' ? 0.46 : look.forme === 'haute' ? 0.78 : 0.62;
  const cabinLength = look.forme === 'longue' ? 2.55 : 2.05;
  const cabinX = look.forme === 'longue' ? 0.08 : 0.28;
  const paint = parts.paint('body', look.body, look.shine);
  const trim = parts.paint('trim', look.accent, look.shine);
  const glass = parts.paint('glass', look.glass, 0.45);
  const tire = parts.paint('tire', '#1A1D21', 0.04);
  const hub = parts.paint('hub', '#C5C8CC', 0.4);
  const lamp = parts.paint('lamp', '#F4E7C5', 0.45);

  parts.box('body', 4.2, bodyHeight, 1.72, 0, bodyBottom + bodyHeight / 2, 0, paint);
  parts.box('cabin', cabinLength, cabinHeight, look.forme === 'haute' ? 1.42 : 1.58, cabinX, bodyBottom + bodyHeight + cabinHeight / 2, 0, paint);
  parts.box('windshield', 0.06, Math.min(0.48, cabinHeight * 0.75), 1.4, cabinX - cabinLength / 2, bodyBottom + bodyHeight + cabinHeight * 0.55, 0, glass);
  parts.box('rear-window', 0.06, Math.min(0.4, cabinHeight * 0.65), 1.35, cabinX + cabinLength / 2, bodyBottom + bodyHeight + cabinHeight * 0.55, 0, glass);
  if (look.forme === 'barre') {
    parts.box('stripe', 3.4, 0.1, 0.04, 0, bodyBottom + 0.28, 0.88, trim);
  }
  if (look.forme === 'toit') {
    parts.box('rack-left', 1.5, 0.05, 0.06, cabinX, bodyBottom + bodyHeight + cabinHeight + 0.04, 0.42, trim);
    parts.box('rack-right', 1.5, 0.05, 0.06, cabinX, bodyBottom + bodyHeight + cabinHeight + 0.04, -0.42, trim);
  }
  if (look.forme === 'basse') {
    parts.box('spoiler', 0.16, 0.1, 1.4, 1.95, bodyBottom + bodyHeight + 0.08, 0, trim);
  }
  parts.box('lamp-left', 0.06, 0.12, 0.28, -2.12, bodyBottom + 0.22, 0.55, lamp);
  parts.box('lamp-right', 0.06, 0.12, 0.28, -2.12, bodyBottom + 0.22, -0.55, lamp);
  parts.wheel('wheel-front-left', -1.35, 0.78, radius, 0.2, tire, hub);
  parts.wheel('wheel-front-right', -1.35, -0.78, radius, 0.2, tire, hub);
  parts.wheel('wheel-rear-left', 1.25, 0.78, radius, 0.2, tire, hub);
  parts.wheel('wheel-rear-right', 1.25, -0.78, radius, 0.2, tire, hub);
}

function buildVan(parts: Parts): void {
  const radius = 0.36;
  const look = parts.look;
  const paint = parts.paint('body', look.body, look.shine);
  const trim = parts.paint('trim', look.accent, 0.12);
  const glass = parts.paint('glass', look.glass, 0.45);
  const tire = parts.paint('tire', '#1A1D21', 0.04);
  const hub = parts.paint('hub', '#C5C8CC', 0.4);
  const lamp = parts.paint('lamp', '#F4E7C5', 0.45);
  const dark = parts.paint('dark', look.dark, 0.08);
  parts.box('cargo', 3.35, 1.85, 1.9, 0.55, 1.35, 0, paint);
  parts.box('cab', 1.55, 1.35, 1.82, -1.55, 1.1, 0, paint);
  parts.box('hood', 0.7, 0.42, 1.7, -2.35, 0.72, 0, paint);
  parts.box('windshield', 0.08, 0.7, 1.55, -2.28, 1.35, 0, glass);
  parts.box('side-window', 0.04, 0.42, 0.7, -1.55, 1.45, 0.92, glass);
  parts.box('rear-door-left', 0.04, 1.35, 0.78, 2.24, 1.4, 0.42, trim);
  parts.box('rear-door-right', 0.04, 1.35, 0.78, 2.24, 1.4, -0.42, trim);
  parts.box('lamp-left', 0.06, 0.12, 0.22, -2.72, 0.62, 0.55, lamp);
  parts.box('lamp-right', 0.06, 0.12, 0.22, -2.72, 0.62, -0.55, lamp);
  parts.box('bumper', 0.12, 0.16, 1.75, -2.78, 0.4, 0, dark);
  parts.wheel('wheel-front-left', -1.7, 0.92, radius, 0.22, tire, hub);
  parts.wheel('wheel-front-right', -1.7, -0.92, radius, 0.22, tire, hub);
  parts.wheel('wheel-rear-left', 1.45, 0.92, radius, 0.22, tire, hub);
  parts.wheel('wheel-rear-right', 1.45, -0.92, radius, 0.22, tire, hub);
}

function buildPalletJack(parts: Parts): TransformNode {
  const look = parts.look;
  const yellow = parts.paint('body', look.body, look.shine);
  const steel = parts.paint('steel', look.dark, 0.2);
  const tire = parts.paint('tire', '#1A1D21', 0.04);
  const hub = parts.paint('hub', '#8D9298', 0.3);

  const carriage = parts.pivot('carriage', -0.2, 0.08, 0);
  parts.box('fork-left', 1.15, 0.04, 0.1, 0, 0, 0.16, steel, carriage);
  parts.box('fork-right', 1.15, 0.04, 0.1, 0, 0, -0.16, steel, carriage);
  parts.box('body', 0.52, 0.28, 0.46, 0.62, 0.22, 0, yellow);
  const handle = look.forme === 'haute' || look.forme === 'longue' ? 1.25 : 1.05;
  parts.box('handle', 0.06, handle, 0.06, 0.86, 0.22 + handle / 2, 0, steel);
  parts.box('grip', 0.22, 0.05, 0.14, 0.86, 1.22, 0, yellow);
  parts.wheel('roller-left', -0.68, 0.16, 0.04, 0.06, tire, hub);
  parts.wheel('roller-right', -0.68, -0.16, 0.04, 0.06, tire, hub);
  parts.wheel('steer-left', 0.72, 0.14, 0.09, 0.06, tire, hub);
  parts.wheel('steer-right', 0.72, -0.14, 0.09, 0.06, tire, hub);
  return carriage;
}

function buildForklift(parts: Parts): TransformNode {
  const look = parts.look;
  const yellow = parts.paint('body', look.body, look.shine);
  const dark = parts.paint('mast', look.dark, 0.15);
  const steel = parts.paint('fork', '#C5C8CC', 0.3);
  const seat = parts.paint('seat', look.accent, 0.08);
  const tire = parts.paint('tire', '#1A1D21', 0.04);
  const hub = parts.paint('hub', '#C5C8CC', 0.35);

  parts.box('body', 1.55, 0.85, 1.05, 0.35, 0.78, 0, yellow);
  parts.box('seat', 0.4, 0.28, 0.42, 0.45, 1.32, 0, seat);
  parts.box('counterweight', 0.38, 0.7, 0.95, 1.05, 0.7, 0, dark);
  parts.box('mast', 0.14, 2.45, 0.9, -0.55, 1.35, 0, dark);
  const carriage = parts.pivot('carriage', -1.12, 0.16, 0);
  parts.box('fork-left', 1.05, 0.05, 0.1, 0, 0, 0.22, steel, carriage);
  parts.box('fork-right', 1.05, 0.05, 0.1, 0, 0, -0.22, steel, carriage);
  parts.box('guard', 1.15, 0.06, 0.95, 0.15, look.forme === 'haute' ? 2.28 : 2.15, 0, dark);
  if (look.forme === 'barre') {
    parts.box('stripe', 1.2, 0.08, 0.03, 0.35, 0.95, 0.54, seat);
  }
  if (look.forme === 'toit') {
    parts.box('beacon', 0.12, 0.1, 0.12, 0.15, 2.26, 0, yellow);
  }
  parts.box('post-left', 0.06, 0.7, 0.06, -0.35, 1.75, 0.42, dark);
  parts.box('post-right', 0.06, 0.7, 0.06, -0.35, 1.75, -0.42, dark);
  parts.wheel('front-left', -0.2, 0.58, 0.3, 0.22, tire, hub);
  parts.wheel('front-right', -0.2, -0.58, 0.3, 0.22, tire, hub);
  parts.wheel('rear-left', 0.9, 0.42, 0.16, 0.14, tire, hub);
  parts.wheel('rear-right', 0.9, -0.42, 0.16, 0.14, tire, hub);
  return carriage;
}

function buildHelicopter(parts: Parts): { main: TransformNode; tail: TransformNode } {
  const look = parts.look;
  const body = parts.paint('body', look.body, look.shine);
  const accent = parts.paint('accent', look.accent, 0.16);
  const dark = parts.paint('dark', look.dark, 0.08);
  const glass = parts.paint('glass', look.glass, 0.45);
  const steel = parts.paint('skid', '#3A4046', 0.18);

  parts.box('cabin', 1.7, 0.72, 1.15, -0.15, 1.32, 0, body);
  parts.box('nose', 0.48, 0.46, 0.92, -1.18, 1.22, 0, body);
  parts.box('stripe', 1.7, 0.08, 1.18, -0.15, 1.08, 0, accent);
  parts.box('windshield', 0.06, 0.38, 0.84, -1.4, 1.28, 0, glass);
  parts.box('window-left', 0.7, 0.32, 0.05, -0.2, 1.42, 0.6, glass);
  parts.box('window-right', 0.7, 0.32, 0.05, -0.2, 1.42, -0.6, glass);
  parts.box('boom', 2.35, 0.16, 0.16, 1.45, 1.28, 0, body);
  parts.box('fin', 0.1, look.forme === 'haute' ? 0.66 : look.forme === 'basse' ? 0.36 : 0.48, look.forme === 'longue' ? 0.62 : 0.5, 2.55, 1.5, 0, body);
  if (look.forme === 'toit') {
    parts.box('lightbar', 0.4, 0.06, 0.08, -0.15, 1.72, 0, accent);
  }
  parts.box('tailplane', 0.32, 0.05, 0.7, 2.35, 1.28, 0, body);
  parts.box('skid-left', 2.3, 0.05, 0.07, -0.15, 0.1, 0.62, steel);
  parts.box('skid-right', 2.3, 0.05, 0.07, -0.15, 0.1, -0.62, steel);
  parts.box('strut-front-left', 0.05, 0.82, 0.05, -0.7, 0.54, 0.62, steel);
  parts.box('strut-front-right', 0.05, 0.82, 0.05, -0.7, 0.54, -0.62, steel);
  parts.box('strut-rear-left', 0.05, 0.82, 0.05, 0.4, 0.54, 0.62, steel);
  parts.box('strut-rear-right', 0.05, 0.82, 0.05, 0.4, 0.54, -0.62, steel);
  parts.box('mast', 0.08, 0.28, 0.08, -0.15, 1.78, 0, dark);

  const main = parts.anchor('rotor', -0.15, 1.96, 0);
  parts.box('blade-a', 5.6, 0.035, 0.16, 0, 0, 0, dark, main);
  parts.box('blade-b', 0.16, 0.035, 5.6, 0, 0, 0, dark, main);
  parts.box('tip-a', 0.22, 0.04, 0.18, 2.7, 0, 0, accent, main);
  parts.box('tip-b', 0.22, 0.04, 0.18, -2.7, 0, 0, accent, main);
  parts.box('tip-c', 0.18, 0.04, 0.22, 0, 0, 2.7, accent, main);
  parts.box('tip-d', 0.18, 0.04, 0.22, 0, 0, -2.7, accent, main);

  const tail = parts.anchor('tail-rotor', 2.55, 1.52, 0.28);
  parts.box('tail-blade-a', 0.05, 0.7, 0.08, 0, 0, 0, dark, tail);
  parts.box('tail-blade-b', 0.05, 0.08, 0.7, 0, 0, 0, dark, tail);
  return { main, tail };
}

/** Huit places, deux de front. Le y est la height des pieds sur le plancher. */
function busSeats(): { x: number; y: number; z: number; columns: number; rows: number; cellX: number; cellZ: number } {
  return { x: 0.35, y: 1.06, z: 0, columns: 4, rows: 2, cellX: 1.15, cellZ: 0.95 };
}

function buildBus(parts: Parts): void {
  const length = 8.8;
  const width = 2.45;
  const floor = 1.02;
  const radius = 0.46;
  const look = parts.look;
  const roofY = 3.25 + (look.forme === 'haute' ? 0.18 : 0);
  const body = parts.paint('body', look.body, look.shine);
  const stripe = parts.paint('stripe', look.accent, 0.22);
  const dark = parts.paint('dark', look.dark, 0.1);
  const glass = parts.paint('glass', look.glass, 0.4);
  const seat = parts.paint('seat', look.accent, 0.08);
  const tire = parts.paint('tire', '#1A1D21', 0.04);
  const hub = parts.paint('hub', '#C5C8CC', 0.35);
  const lamp = parts.paint('lamp', '#F4E7C5', 0.5);
  const places = busSeats();
  const wallY = floor + 0.04 + 0.28;
  const sideZ = width / 2 - 0.04;

  parts.box('chassis', length - 1.4, 0.3, 1.35, 0.15, 0.58, 0, dark);
  parts.box('floor', length - 0.45, 0.08, width - 0.16, 0.05, floor, 0, dark);
  parts.box('roof', length, 0.1, width, 0, roofY, 0, body);
  parts.box('front', 0.14, roofY - floor - 0.2, width - 0.16, -length / 2 + 0.08, (floor + roofY) / 2, 0, body);
  parts.box('rear', 0.12, roofY - floor - 0.25, width - 0.12, length / 2 - 0.06, (floor + roofY) / 2, 0, body);
  parts.box('windshield', 0.06, 1.2, width - 0.7, -length / 2 - 0.02, floor + 1.45, 0, glass);
  parts.box('wall-north', length - 0.4, 0.55, 0.08, 0.05, wallY, -sideZ, body);
  parts.box('wall-door-front', 1.32, 0.55, 0.08, -3.59, wallY, sideZ, body);
  parts.box('wall-door-rear', 5.92, 0.55, 0.08, 1.29, wallY, sideZ, body);
  parts.box('window-north', length - 1.7, 1.22, 0.05, 0.35, floor + 1.7, -sideZ - 0.02, glass);
  parts.box('window-door-front', 1.05, 1.22, 0.05, -3.59, floor + 1.7, sideZ + 0.02, glass);
  parts.box('window-door-rear', 5.4, 1.22, 0.05, 1.15, floor + 1.7, sideZ + 0.02, glass);
  parts.box('door', 0.08, 1.7, 1.05, -2.3, floor + 0.95, sideZ + 0.02, glass);
  parts.box('stripe-north', length - 0.5, 0.14, 0.04, 0, floor + 0.95, -sideZ - 0.04, stripe);
  parts.box('stripe-south', length - 0.5, 0.14, 0.04, 0, floor + 0.95, sideZ + 0.04, stripe);
  parts.box('dest', 0.08, 0.28, 1.15, -length / 2 - 0.02, roofY - 0.28, 0, dark);
  parts.box('lamp-left', 0.08, 0.16, 0.32, -length / 2 - 0.06, floor + 0.28, 0.7, lamp);
  parts.box('lamp-right', 0.08, 0.16, 0.32, -length / 2 - 0.06, floor + 0.28, -0.7, lamp);
  if (look.forme === 'barre') {
    parts.box('stripe-low', length - 0.8, 0.08, 0.04, 0, floor + 0.45, sideZ + 0.05, stripe);
  }
  if (look.forme === 'longue') {
    parts.box('luggage', 1.6, 0.28, 1.3, 1.4, roofY + 0.2, 0, dark);
  }
  if (look.forme === 'toit') {
    parts.box('marker-left', 0.12, 0.08, 0.12, -1.2, roofY + 0.08, 0.7, lamp);
    parts.box('marker-right', 0.12, 0.08, 0.12, -1.2, roofY + 0.08, -0.7, lamp);
  }

  for (let row = 0; row < places.rows; row += 1) {
    const z = places.z + (row - (places.rows - 1) / 2) * places.cellZ;
    const outward = z >= 0 ? 0.2 : -0.2;
    parts.box(`bench-${row}`, places.cellX * places.columns - 0.35, 0.1, 0.34, places.x, floor + 0.32, z + outward, seat);
    parts.box(`backrest-${row}`, places.cellX * places.columns - 0.35, 0.32, 0.08, places.x, floor + 0.52, z + outward * 1.7, seat);
  }

  parts.wheel('wheel-front-left', -2.75, 1.05, radius, 0.28, tire, hub);
  parts.wheel('wheel-front-right', -2.75, -1.05, radius, 0.28, tire, hub);
  parts.wheel('wheel-rear-left', 2.55, 1.05, radius, 0.28, tire, hub);
  parts.wheel('wheel-rear-right', 2.55, -1.05, radius, 0.28, tire, hub);
}

function truckBed(): { x: number; floor: number; rear: number } {
  const cabLength = 2.4;
  const cargoLength = 6.8;
  const gap = 0.28;
  const total = cabLength + gap + cargoLength;
  const x = -total / 2 + cabLength + gap + cargoLength / 2;
  return { x, floor: 1.16, rear: x + cargoLength / 2 };
}

function vehicleKindLabel(kind: VehicleKind): string {
  return VEHICLE_KINDS.find((entry) => entry.id === kind)?.label ?? 'Véhicule';
}

function resolveKind(value: VehicleKind | undefined): VehicleKind {
  const kind = value ?? DEFAULT_KIND;
  if (!VEHICLE_KINDS.some((entry) => entry.id === kind)) {
    throw new Error(`Unknown vehicle kind "${kind}".`);
  }
  return kind;
}

function resolveLook(value: VehicleLook | undefined): VehicleLook {
  const look = value ?? DEFAULT_LOOK;
  if (!VEHICLE_LOOKS.some((entry) => entry.id === look)) {
    throw new Error(`Unknown vehicle look "${look}".`);
  }
  return look;
}

function lookDef(id: VehicleLook): VehicleLookDef {
  return VEHICLE_LOOKS.find((entry) => entry.id === id) ?? VEHICLE_LOOKS[0];
}
