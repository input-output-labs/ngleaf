import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Axis, Space } from '@babylonjs/core/Maths/math.axis';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Node } from '@babylonjs/core/node';
import '@babylonjs/core/Rendering/outlineRenderer';
import { Scene } from '@babylonjs/core/scene';
import { AbstractEntity, EntityMetadataOptions, isHeldNode } from './abstract-entity';
import { markDriven } from './batch-thin';
import { OFFICE_EQUIPMENT } from './shared-thin';
import { AnimationClip } from './animation-command';
import { materialHint, sharedMaterial } from './scene-palette';
import { Vec3 } from './vec3';

export const EQUIPMENT_KINDS = [
  { id: 'presse', label: 'Press' },
  { id: 'tour', label: 'Lathe' },
  { id: 'fraiseuse', label: 'Mill' },
  { id: 'soudure', label: 'Welding station' },
  { id: 'cabine', label: 'Paint booth' },
  { id: 'robot', label: 'Robot' },
  { id: 'poste', label: 'Assembly station' },
  { id: 'convoyeur', label: 'Conveyor' },
  { id: 'rack', label: 'Rack' },
  { id: 'quai', label: 'Loading dock' },
  { id: 'reception', label: 'Receiving area' },
  { id: 'extincteur', label: 'Extinguisher' },
  { id: 'issue', label: 'Emergency exit' },
  { id: 'barriere', label: 'Barrier' },
  { id: 'ligne', label: 'Floor line' },
  { id: 'armoire', label: 'Electrical cabinet' },
  { id: 'compresseur', label: 'Compressor' },
  { id: 'tuyaux', label: 'Pipes' },
  { id: 'bureau', label: 'Desk' },
  { id: 'chaise', label: 'Chair' },
  { id: 'ecran', label: 'Screen' },
  { id: 'imprimante', label: 'Printer' },
  { id: 'dossiers', label: 'Filing cabinet' },
  { id: 'classeur', label: 'Binders' },
  { id: 'tableau', label: 'Whiteboard' },
  { id: 'plante', label: 'Plant' },
  { id: 'table', label: 'Meeting table' },
  { id: 'cloison', label: 'Partition' },
  { id: 'cafe', label: 'Coffee machine' },
  { id: 'fontaine', label: 'Water cooler' },
  { id: 'chargeur', label: 'Charger' },
  { id: 'casiers', label: 'Lockers' },
  { id: 'vitre', label: 'Glass wall' },
  { id: 'porte', label: 'Door' },
  { id: 'comptoir', label: 'Reception counter' },
  { id: 'gradins', label: 'Bleachers' },
  { id: 'estrade', label: 'Stage' },
  { id: 'archives', label: 'Archive shelf' },
  { id: 'passage', label: 'Pedestrian crossing' },
  { id: 'lampadaire', label: 'Street light' },
  { id: 'plafonnier', label: 'Ceiling light' },
] as const;

export type EquipmentKind = (typeof EQUIPMENT_KINDS)[number]['id'];

/** Apparence d'une chaise. Le type reste `chaise`. */
export const CHAIR_LOOKS = [
  { id: 'bureau', label: 'Office chair' },
  { id: 'fauteuil', label: 'Armchair' },
  { id: 'canape', label: 'Sofa' },
] as const;

export type ChairLook = (typeof CHAIR_LOOKS)[number]['id'];

interface RobotRig {
  waist: TransformNode;
  shoulder: TransformNode;
  elbow: TransformNode;
  grip: TransformNode;
}

/** Point du path d'un convoyeur, en mètres, dans le repère de l'équipement. `y` est le dessus du tapis. */
export interface PathPoint {
  x: number;
  y: number;
  z: number;
}

export interface EquipmentEntityOptions extends EntityMetadataOptions {
  id?: string;
  name?: string;
  kind?: EquipmentKind;
  /** Apparence when le type est `chaise`. */
  chairLook?: ChairLook;
  /** `chargeur` seulement. `false` pose le boîtier au sol, sans colonne. Sinon la borne est sur pied. */
  pied?: boolean;
  /** Largeur en mètres, sur l'axe X. Sert au mur vitré, à la porte, au passage, au rack, à la table et aux classeurs. */
  width?: number;
  /** Nombre d'étages du rack. Ignoré pour les autres équipements. */
  floors?: number;
  /** Profondeur en mètres, sur l'axe Z. Sert au passage, à la table et aux classeurs. */
  depth?: number;
  /** Hauteur en mètres. Sert au mur vitré et à la porte. */
  height?: number;
  position?: Vec3;
  rotation?: Vec3;
  /** Points du tapis. Ignoré si le type n'est pas `convoyeur`. Au moins deux points. */
  path?: { x: number; y?: number; z: number }[];
}

const DEFAULT_KIND: EquipmentKind = 'presse';
const BELT_TOP = 0.64;
const BELT_SPEED = 1.4;
/** Demi-largeur du tapis. Le suivant commence juste après, sans recouvrement. */
const BELT_HALF = 0.31;

export class EquipmentEntity extends AbstractEntity {
  private name: string;
  private kind: EquipmentKind;
  private chairLook: ChairLook;
  private pied: boolean;
  private width: number | undefined;
  private depth: number | undefined;
  private height: number | undefined;
  private floors: number | undefined;
  private root: TransformNode | null = null;
  private surfaces: StandardMaterial[] = [];
  private robotRig: RobotRig | null = null;
  private ram: TransformNode | null = null;
  private chuck: TransformNode | null = null;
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
  /** Battant de la porte, articulé sur le montant gauche. */
  private battant: TransformNode | null = null;
  private angleBattant = 0;
  private dureeBattant = 0.8;
  private retenirBattant = false;

  constructor(options: EquipmentEntityOptions = {}) {
    super(options);
    this.kind = resolveKind(options.kind);
    this.chairLook = resolveAssise(options.chairLook);
    this.pied = options.pied !== false;
    this.width = options.width;
    this.depth = options.depth;
    this.height = options.height;
    this.floors = options.floors;
    this.name = options.name?.trim() || kindLabel(this.kind);
    if (options.path) {
      this.path = normaliserChemin(options.path);
    }
    if (options.position) {
      this.setPosition(options.position.x, options.position.y, options.position.z);
    }
    if (options.rotation) {
      this.setRotation(options.rotation.x, options.rotation.y, options.rotation.z);
    }
    if (this.kind === 'porte') {
      this.adopt({ type: 'porte', name: 'passage' });
    }
  }

  isPortable(): boolean {
    return false;
  }

  override isSolid(): boolean {
    if (this.kind === 'chargeur') {
      return this.pied;
    }
    return obstacleDe(this.kind);
  }

  override solidHeight(): number {
    switch (this.kind) {
      case 'estrade':
        return 0.37;
      case 'vitre':
      case 'porte':
        return this.mesure('height');
      case 'comptoir':
        return 1.12;
      case 'gradins':
        return 2.2;
      case 'archives':
        return 2;
      case 'lampadaire':
        return 3.6;
      case 'quai':
        return 1.05;
      case 'fontaine':
        return 1.45;
      case 'chargeur':
        return 1.4;
      default:
        return 0;
    }
  }

  override solidHalfExtents(): { halfX: number; halfZ: number } | null {
    switch (this.kind) {
      case 'estrade':
        return { halfX: 1.7, halfZ: 1.1 };
      case 'vitre':
      case 'porte':
        return { halfX: this.mesure('width') / 2, halfZ: 0.06 };
      case 'comptoir':
        return { halfX: 1.3, halfZ: 0.43 };
      case 'gradins':
        return { halfX: 2.2, halfZ: 1.7 };
      case 'archives':
        return { halfX: 0.72, halfZ: 0.22 };
      case 'lampadaire':
        return { halfX: 0.45, halfZ: 0.2 };
      case 'quai':
        return { halfX: 3, halfZ: 1.6 };
      case 'fontaine':
        return { halfX: 0.28, halfZ: 0.22 };
      case 'chargeur':
        return { halfX: 0.2, halfZ: 0.16 };
      default:
        return null;
    }
  }

  getName(): string {
    return this.name;
  }

  getKind(): EquipmentKind {
    return this.kind;
  }

  /** Le battant est construit et peut s'animer. */
  portePrete(): boolean {
    return this.kind === 'porte' && this.battant !== null;
  }

  /** Rayon de la zone d'ouverture, en mètres. */
  zonePorte(): number {
    return Math.max(1.6, this.mesure('width') / 2 + 1.4);
  }

  anglePorte(): number {
    return this.angleBattant;
  }

  /** Angle d'ouverture, vers le +Z local. */
  angleOuvert(): number {
    return -Math.PI / 2;
  }

  preparerPorte(duree: number): void {
    if (Number.isFinite(duree) && duree > 0) {
      this.dureeBattant = Math.min(4, Math.max(0.2, duree));
    }
  }

  /** Garde l'angle actuel si une autre animation coupe celle en cours. */
  retenirPorte(): void {
    if (this.isAnimationPlaying()) {
      this.retenirBattant = true;
    }
  }

  /** Apparence de la chaise. Les autres équipements la conservent sans l'afficher. */
  getChairLook(): ChairLook {
    return this.chairLook;
  }

  setChairLook(look: ChairLook): this {
    const next = resolveAssise(look);
    if (next === this.chairLook) {
      return this;
    }
    this.chairLook = next;
    if (this.kind === 'chaise') {
      this.rebuild();
    }
    return this;
  }

  getWidth(): number {
    return this.mesure('width');
  }

  setWidth(width: number): this {
    return this.regler('width', width);
  }

  getDepth(): number {
    return this.mesure('depth');
  }

  setDepth(depth: number): this {
    return this.regler('depth', depth);
  }

  getHeight(): number {
    return this.mesure('height');
  }

  setHeight(height: number): this {
    return this.regler('height', height);
  }

  /** Nombre d'étages du rack. Les autres équipements gardent la valeur sans l'afficher. */
  getFloors(): number {
    return this.floorCount();
  }

  setFloors(floors: number): this {
    if (this.kind !== 'rack') {
      return this;
    }
    const next = clampFloors(floors, this.floorCount());
    if (this.floors === next) {
      return this;
    }
    this.floors = next;
    this.rebuild();
    return this;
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

  protected carryHost(): TransformNode | null {
    return this.robotRig?.grip ?? super.carryHost();
  }

  protected carryAnchor(): { x: number; y: number; z: number; columns: number; rows: number; cellX: number; cellZ: number } {
    if (this.kind === 'robot' && this.robotRig) {
      return { x: 0, y: 0.05, z: 0, columns: 1, rows: 1, cellX: 0, cellZ: 0 };
    }
    if (this.kind === 'robot') {
      return { x: -1.15, y: 0.62, z: 0, columns: 1, rows: 1, cellX: 0, cellZ: 0 };
    }
    return super.carryAnchor();
  }

  protected onCarryChanged(): void {
    if (this.kind === 'convoyeur') {
      const kept = new Set(this.getCarried().map((item) => item.id));
      for (const id of this.beltOffset.keys()) {
        if (!kept.has(id)) {
          this.beltOffset.delete(id);
        }
      }
      this.placeCarried();
      return;
    }
    if (this.kind === 'rack') {
      this.placeCarried();
    }
  }

  protected carryPoint(entity: AbstractEntity, index: number): { x: number; y: number; z: number } {
    if (this.kind === 'rack') {
      const items = [...this.getCarried()];
      if (!items.includes(entity)) {
        items.push(entity);
      }
      const slots = rangerSurRack(items, this.getWidth(), this.floorCount());
      return slots[Math.max(0, items.indexOf(entity))] ?? { x: 0, y: 0.74, z: 0 };
    }
    if (this.kind === 'convoyeur') {
      const items = [...this.getCarried()];
      if (!items.includes(entity)) {
        items.push(entity);
      }
      return this.beltSlot(items, Math.max(0, items.indexOf(entity)));
    }
    return super.carryPoint(entity, index);
  }

  protected carrySlot(index: number): { x: number; y: number; z: number } {
    if (this.kind !== 'convoyeur') {
      return super.carrySlot(index);
    }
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
    if (this.kind === 'porte') {
      return this.clipsPorte();
    }
    if (SANS_VIBRATION.has(this.kind)) {
      return [];
    }
    const rig = this.robotRig;
    if (this.kind === 'robot' && rig) {
      return [
        {
          id: 'bras',
          name: 'Arm',
          duration: 2.6,
          apply: (temps) => {
            const tour = temps / 2.6;
            const lift = Math.sin(tour * Math.PI);
            rig.waist.rotation.y = Math.sin(tour * Math.PI * 2) * 0.45;
            rig.shoulder.rotation.z = lift * 0.95;
            rig.elbow.rotation.z = -lift * 1.15;
          },
          release: () => this.reposerRobot(),
        },
        {
          id: 'repos',
          name: 'Idle',
          duration: 3.2,
          apply: (temps) => {
            rig.waist.rotation.y = Math.sin(temps * Math.PI * 2 / 3.2) * 0.18;
            rig.shoulder.rotation.z = 0;
            rig.elbow.rotation.z = 0;
          },
          release: () => this.reposerRobot(),
        },
      ];
    }
    if (this.ram) {
      const ram = this.ram;
      return [{
        id: 'frappe',
        name: 'Stroke',
        duration: 1.8,
        apply: (temps) => {
          const tour = temps / 1.8;
          const down = tour < 0.45 ? tour / 0.45 : tour > 0.7 ? (1 - tour) / 0.3 : 1;
          ram.position.y = 1.45 - down * 0.62;
        },
        release: () => {
          ram.position.y = 1.45;
        },
      }];
    }
    if (this.rollers.length > 0) {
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
    if (this.chuck) {
      const chuck = this.chuck;
      return [{
        id: 'tournage',
        name: 'Spin',
        duration: 2.2,
        apply: () => chuck.rotate(Axis.Y, 0.35, Space.LOCAL),
        release: () => {
          chuck.rotation.x = 0;
          chuck.rotation.y = 0;
          chuck.rotation.z = Math.PI / 2;
        },
      }];
    }
    return [{
      id: 'vibration',
      name: this.kind === 'plante' ? 'Wind' : 'Vibration',
      duration: 1.8,
      apply: (temps) => this.tilt('z', Math.sin(temps * 10) * (this.kind === 'plante' ? 0.28 : 0.22)),
      release: () => this.restorePose(),
    }];
  }

  setKind(kind: EquipmentKind): this {
    const next = resolveKind(kind);
    if (next === this.kind) {
      return this;
    }
    this.kind = next;
    this.rebuild();
    return this;
  }

  protected createNode(scene: Scene): TransformNode {
    this.root = new TransformNode(this.id, scene);
    this.build(scene);
    return this.root;
  }

  protected onDetached(): void {
    this.root = null;
    this.robotRig = null;
    this.ram = null;
    this.chuck = null;
    this.rollers = [];
    this.surfaces = [];
  }

  protected applyHighlight(node: TransformNode, highlighted: boolean): void {
    for (const mesh of node.getChildMeshes()) {
      if (isHeldNode(mesh, this.id)) {
        continue;
      }
      mesh.renderOutline = highlighted;
      mesh.outlineColor = new Color3(1, 0.54, 0);
      mesh.outlineWidth = 0.02;
    }
  }

  private rebuild(): void {
    if (!this.root) {
      return;
    }
    const scene = this.root.getScene();
    this.holdCarriedDuringRebuild(() => {
      this.robotRig = null;
      this.ram = null;
      this.chuck = null;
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

  private build(scene: Scene): void {
    if (!this.root) {
      return;
    }
    const kit = new Kit(this.id, this.root, scene, this.surfaces);
    buildEquipment(kit, this.kind, this.path, {
      chairLook: this.chairLook,
      width: this.mesure('width'),
      depth: this.mesure('depth'),
      height: this.mesure('height'),
      floors: this.floorCount(),
      pied: this.pied,
    });
    this.robotRig = kit.robot;
    this.ram = kit.ram;
    this.chuck = kit.chuck;
    this.rollers = kit.rollers;
    this.battant = kit.battant;
    if (this.battant) {
      markDriven(this.battant);
      this.battant.rotation.y = this.angleBattant;
    }
    if (OFFICE_EQUIPMENT.has(this.kind)) {
      this.markOfficeMeshes(this.root);
    }
  }

  private markOfficeMeshes(root: TransformNode): void {
    const visit = (node: Node): void => {
      for (const child of node.getChildren()) {
        if (isHeldNode(child, this.id)) {
          continue;
        }
        if (child instanceof Mesh) {
          const metadata = child.metadata && typeof child.metadata === 'object' ? child.metadata : {};
          child.metadata = { ...metadata, pool: true };
        }
        visit(child);
      }
    };
    visit(root);
  }

  private poserBattant(angle: number): void {
    this.angleBattant = angle;
    if (this.battant) {
      this.battant.rotation.y = angle;
    }
  }

  private clipsPorte(): AnimationClip[] {
    if (!this.battant) {
      return [];
    }
    const duree = this.dureeBattant;
    const vers = (id: string, name: string, but: number): AnimationClip => {
      let depart = this.angleBattant;
      return {
        id,
        name,
        duration: duree,
        apply: (temps: number) => {
          if (temps <= 0) {
            depart = this.angleBattant;
          }
          const p = duree <= 0 ? 1 : Math.min(1, temps / duree);
          const eased = p * p * (3 - 2 * p);
          this.poserBattant(depart + (but - depart) * eased);
        },
        release: () => {
          if (this.retenirBattant) {
            this.retenirBattant = false;
            return;
          }
          this.poserBattant(but);
        },
      };
    };
    return [
      vers('ouverture', 'Ouverture', this.angleOuvert()),
      vers('fermeture', 'Fermeture', 0),
    ];
  }

  private mesure(axe: AxeMesure): number {
    const stockee = this[axe];
    const defaut = mesureParDefaut(this.kind)[axe];
    if (stockee === undefined || !Number.isFinite(stockee)) {
      return defaut;
    }
    const [min, max] = bornes(this.kind, axe);
    return Math.min(max, Math.max(min, stockee));
  }

  private floorCount(): number {
    const stored = this.floors;
    if (stored === undefined || !Number.isFinite(stored)) {
      return RACK_FLOORS;
    }
    return clampFloors(stored, RACK_FLOORS);
  }

  private regler(axe: AxeMesure, value: number): this {
    if (!axeUtilise(this.kind, axe)) {
      return this;
    }
    const [min, max] = bornes(this.kind, axe);
    const next = clampMesure(value, min, max, this.mesure(axe));
    if (this[axe] === next) {
      return this;
    }
    this[axe] = next;
    this.rebuild();
    return this;
  }

  private reposerRobot(): void {
    const rig = this.robotRig;
    if (!rig) {
      return;
    }
    rig.waist.rotation.set(0, 0, 0);
    rig.shoulder.rotation.set(0, 0, 0);
    rig.elbow.rotation.set(0, 0, 0);
    rig.grip.rotation.set(0, 0, 0);
  }
}

interface Gabarit {
  chairLook: ChairLook;
  width: number;
  depth: number;
  height: number;
  floors: number;
  pied: boolean;
}

function buildEquipment(kit: Kit, kind: EquipmentKind, path: PathPoint[], gabarit: Gabarit): void {
  switch (kind) {
    case 'presse':
      buildPress(kit);
      break;
    case 'tour':
      buildLathe(kit);
      break;
    case 'fraiseuse':
      buildMill(kit);
      break;
    case 'soudure':
      buildWelder(kit);
      break;
    case 'cabine':
      buildBooth(kit);
      break;
    case 'robot':
      buildRobot(kit);
      break;
    case 'poste':
      buildStation(kit);
      break;
    case 'convoyeur':
      buildConveyor(kit, path);
      break;
    case 'rack':
      buildRack(kit, gabarit.width, gabarit.floors);
      break;
    case 'quai':
      buildDock(kit);
      break;
    case 'reception':
      buildReceiving(kit);
      break;
    case 'extincteur':
      buildExtinguisher(kit);
      break;
    case 'issue':
      buildExit(kit);
      break;
    case 'barriere':
      buildBarrier(kit);
      break;
    case 'ligne':
      buildLine(kit);
      break;
    case 'armoire':
      buildCabinet(kit);
      break;
    case 'compresseur':
      buildCompressor(kit);
      break;
    case 'tuyaux':
      buildPipes(kit);
      break;
    case 'bureau':
      buildDesk(kit, 1.4, 0.7, '#C4A36A');
      break;
    case 'chaise':
      buildChair(kit, gabarit.chairLook);
      break;
    case 'ecran':
      buildScreen(kit);
      break;
    case 'imprimante':
      buildPrinter(kit);
      break;
    case 'dossiers':
      buildFiles(kit);
      break;
    case 'classeur':
      buildBinders(kit, gabarit.width, gabarit.depth);
      break;
    case 'tableau':
      buildBoard(kit);
      break;
    case 'plante':
      buildPlant(kit);
      break;
    case 'table':
      buildDesk(kit, gabarit.width, gabarit.depth, '#8D6A43');
      break;
    case 'cloison':
      buildPartition(kit);
      break;
    case 'cafe':
      buildCoffee(kit);
      break;
    case 'fontaine':
      buildFontaine(kit);
      break;
    case 'chargeur':
      buildCharger(kit, gabarit.pied);
      break;
    case 'casiers':
      buildLockers(kit);
      break;
    case 'vitre':
      buildGlassWall(kit, gabarit.width, gabarit.height);
      break;
    case 'porte':
      buildDoor(kit, gabarit.width, gabarit.height);
      break;
    case 'comptoir':
      buildCounter(kit);
      break;
    case 'gradins':
      buildSeating(kit);
      break;
    case 'estrade':
      buildStage(kit);
      break;
    case 'archives':
      buildArchive(kit);
      break;
    case 'passage':
      buildCrosswalk(kit, gabarit.width, gabarit.depth);
      break;
    case 'lampadaire':
      buildStreetLight(kit);
      break;
    case 'plafonnier':
      buildPlafonnier(kit);
      break;
  }
}

function buildPress(kit: Kit): void {
  const steel = kit.paint('steel', '#8E969E', 0.25);
  const yellow = kit.paint('yellow', '#E2A30A', 0.16);
  const dark = kit.paint('dark', '#2A3036', 0.1);
  kit.box('base', 1.6, 0.28, 1.15, 0, 0.14, 0, dark);
  kit.box('column-left', 0.18, 1.7, 0.18, 0, 1.1, 0.42, steel);
  kit.box('column-right', 0.18, 1.7, 0.18, 0, 1.1, -0.42, steel);
  kit.box('crown', 0.5, 0.22, 1.15, 0, 1.95, 0, steel);
  const ram = kit.pivot('ram-pivot', 0, 1.45, 0);
  kit.box('ram', 0.28, 0.7, 0.28, 0, 0, 0, yellow, ram);
  kit.ram = ram;
  kit.box('bed', 1.1, 0.12, 0.7, 0, 0.34, 0, steel);
}

function buildLathe(kit: Kit): void {
  const steel = kit.paint('steel', '#B7BDC4', 0.3);
  const dark = kit.paint('dark', '#2C333A', 0.12);
  const blue = kit.paint('blue', '#2C5F8A', 0.16);
  kit.box('bed', 2.2, 0.28, 0.55, 0.1, 0.55, 0, steel);
  kit.box('head', 0.55, 0.7, 0.7, -0.75, 0.7, 0, blue);
  kit.chuck = kit.cyl('chuck', 0.36, 0.28, -0.4, 0.78, 0, dark, 'x');
  kit.box('tail', 0.28, 0.4, 0.4, 0.85, 0.7, 0, dark);
  kit.box('leg-a', 0.16, 0.4, 0.4, -0.7, 0.2, 0, dark);
  kit.box('leg-b', 0.16, 0.4, 0.4, 0.8, 0.2, 0, dark);
}

function buildMill(kit: Kit): void {
  const steel = kit.paint('steel', '#C5C8CC', 0.28);
  const blue = kit.paint('blue', '#3D5A80', 0.14);
  const dark = kit.paint('dark', '#2A3036', 0.1);
  kit.box('base', 1.3, 0.2, 1.05, 0, 0.1, 0, dark);
  kit.box('column', 0.35, 1.5, 0.4, 0.4, 0.95, 0, blue);
  kit.box('table', 1.15, 0.1, 0.55, -0.15, 0.72, 0, steel);
  kit.box('head', 0.4, 0.35, 0.4, -0.05, 1.45, 0, steel);
  kit.cyl('tool', 0.08, 0.35, -0.05, 1.15, 0, dark, 'y');
}

function buildWelder(kit: Kit): void {
  const dark = kit.paint('dark', '#2C333A', 0.1);
  const steel = kit.paint('steel', '#8E969E', 0.2);
  const screen = kit.paint('screen', '#1E3A34', 0.05);
  kit.box('table', 1.3, 0.08, 0.75, 0, 0.85, 0, steel);
  kit.box('leg-a', 0.08, 0.85, 0.08, -0.55, 0.42, 0.28, dark);
  kit.box('leg-b', 0.08, 0.85, 0.08, 0.55, 0.42, 0.28, dark);
  kit.box('leg-c', 0.08, 0.85, 0.08, -0.55, 0.42, -0.28, dark);
  kit.box('leg-d', 0.08, 0.85, 0.08, 0.55, 0.42, -0.28, dark);
  kit.box('shield', 0.08, 0.7, 0.9, 0.55, 1.25, 0, screen);
  kit.box('pack', 0.35, 0.4, 0.25, -0.7, 0.4, 0, dark);
}

function buildBooth(kit: Kit): void {
  const wall = kit.paint('wall', '#F4F1EA', 0.05);
  const trim = kit.paint('trim', '#E07A2F', 0.1);
  const dark = kit.paint('dark', '#2A3036', 0.1);
  kit.box('back', 0.08, 2.4, 2.4, 1.5, 1.2, 0, wall);
  kit.box('left', 3, 2.4, 0.08, 0, 1.2, 1.16, wall);
  kit.box('right', 3, 2.4, 0.08, 0, 1.2, -1.16, wall);
  kit.box('roof', 3, 0.08, 2.4, 0, 2.4, 0, wall);
  kit.box('stripe', 0.06, 0.18, 2.4, -1.45, 1.3, 0, trim);
  kit.cyl('vent', 0.35, 0.4, 0.4, 2.6, 0, dark, 'y');
}

function buildRobot(kit: Kit): void {
  const yellow = kit.paint('yellow', '#F0C400', 0.18);
  const dark = kit.paint('dark', '#2A3036', 0.15);
  kit.cyl('base', 0.7, 0.28, 0, 0.14, 0, dark, 'y');
  const waist = kit.pivot('waist', 0, 0.42, 0);
  kit.cyl('waist', 0.4, 0.35, 0, 0, 0, yellow, 'y', waist);
  const shoulder = kit.pivot('shoulder', 0, 0.43, 0, waist);
  kit.box('arm', 0.7, 0.22, 0.22, -0.35, 0, 0, yellow, shoulder);
  const elbow = kit.pivot('elbow', -0.7, 0, 0, shoulder);
  kit.box('fore', 0.55, 0.16, 0.16, -0.28, -0.15, 0, yellow, elbow);
  const grip = kit.pivot('grip', -0.55, -0.2, 0, elbow);
  kit.box('grip', 0.12, 0.16, 0.2, 0, 0, 0, dark, grip);
  kit.robot = { waist, shoulder, elbow, grip };
}

function buildStation(kit: Kit): void {
  const top = kit.paint('top', '#D9D4C8', 0.08);
  const steel = kit.paint('steel', '#5C656E', 0.16);
  const lamp = kit.paint('lamp', '#F4E7C5', 0.3);
  kit.box('top', 1.2, 0.06, 0.7, 0, 0.9, 0, top);
  kit.box('leg-a', 0.06, 0.9, 0.06, -0.52, 0.45, 0.28, steel);
  kit.box('leg-b', 0.06, 0.9, 0.06, 0.52, 0.45, 0.28, steel);
  kit.box('leg-c', 0.06, 0.9, 0.06, -0.52, 0.45, -0.28, steel);
  kit.box('leg-d', 0.06, 0.9, 0.06, 0.52, 0.45, -0.28, steel);
  kit.box('jig', 0.2, 0.12, 0.16, -0.3, 0.99, 0, steel);
  kit.box('lamp', 0.16, 0.05, 0.16, 0.35, 1.45, 0, lamp);
  kit.box('neck', 0.04, 0.45, 0.04, 0.35, 1.2, 0, steel);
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

function buildRack(kit: Kit, width: number, floors: number): void {
  const orange = kit.paint('upright', '#E07A2F', 0.12);
  const blue = kit.paint('beam', '#2C5F8A', 0.14);
  const levels = clampFloors(floors, RACK_FLOORS);
  const postHeight = 0.7 + (levels - 1) * RACK_SHELF + 0.35;
  const half = width / 2 - RACK_POST / 2;
  const bays = Math.max(1, Math.ceil((half * 2) / RACK_BAY));
  const frames = bays + 1;
  for (let frame = 0; frame < frames; frame += 1) {
    const x = -half + (half * 2 * frame) / (frames - 1);
    kit.box(`post-f-${frame}`, RACK_POST, postHeight, RACK_POST, x, postHeight / 2, 0.45, orange);
    kit.box(`post-b-${frame}`, RACK_POST, postHeight, RACK_POST, x, postHeight / 2, -0.45, orange);
    kit.box(`foot-${frame}`, RACK_POST, RACK_POST, 0.9, x, 0.12, 0, orange);
  }
  for (let level = 0; level < levels; level += 1) {
    const y = 0.7 + level * RACK_SHELF;
    kit.box(`beam-f-${level}`, width, RACK_BEAM, 0.06, 0, y, 0.45, blue);
    kit.box(`beam-b-${level}`, width, RACK_BEAM, 0.06, 0, y, -0.45, blue);
  }
}

/** Pose chaque charge sur une étagère : bas d'abord, puis de gauche à droite, centré dans la travée. */
function rangerSurRack(
  items: AbstractEntity[],
  width: number,
  floors: number,
): { x: number; y: number; z: number }[] {
  const levels = clampFloors(floors, RACK_FLOORS);
  const half = width / 2 - RACK_POST / 2;
  const span = Math.max(RACK_POST, half * 2);
  const bays = Math.max(1, Math.ceil(span / RACK_BAY));
  const baySpan = span / bays;
  const clear = Math.max(0.2, baySpan - RACK_POST);
  const gap = RACK_SHELF - RACK_BEAM;
  const boxes = items.map(mesurePortee);
  const shelf = new Array<number>(items.length);
  const bay = new Array<number>(items.length);
  const used = Array.from({ length: levels }, () => new Array<number>(bays).fill(0));
  for (let index = 0; index < items.length; index += 1) {
    const need = boxes[index].width;
    const tall = boxes[index].height > gap + 0.02;
    let placed = false;
    for (let level = tall ? levels - 1 : 0; level < levels && !placed; level += 1) {
      if (tall && level < levels - 1) {
        continue;
      }
      for (let place = 0; place < bays && !placed; place += 1) {
        const before = used[level][place] > 0 ? RACK_GAP : 0;
        if (used[level][place] + before + need <= clear + 0.001) {
          used[level][place] += before + need;
          shelf[index] = level;
          bay[index] = place;
          placed = true;
        }
      }
    }
    if (!placed) {
      const level = levels - 1;
      let chosen = 0;
      for (let place = 1; place < bays; place += 1) {
        if (used[level][place] < used[level][chosen]) {
          chosen = place;
        }
      }
      const before = used[level][chosen] > 0 ? RACK_GAP : 0;
      used[level][chosen] += before + need;
      shelf[index] = level;
      bay[index] = chosen;
    }
  }
  const groups = Array.from({ length: levels }, () => Array.from({ length: bays }, () => [] as number[]));
  for (let index = 0; index < items.length; index += 1) {
    groups[shelf[index]][bay[index]].push(index);
  }
  const slots = items.map(() => ({ x: 0, y: 0.7 + RACK_BEAM / 2, z: 0 }));
  for (let level = 0; level < levels; level += 1) {
    const y = 0.7 + level * RACK_SHELF + RACK_BEAM / 2;
    for (let place = 0; place < bays; place += 1) {
      const group = groups[level][place];
      if (group.length === 0) {
        continue;
      }
      let total = 0;
      for (let nth = 0; nth < group.length; nth += 1) {
        total += boxes[group[nth]].width + (nth > 0 ? RACK_GAP : 0);
      }
      const center = -half + baySpan * (place + 0.5);
      let cursor = center - total / 2;
      for (const index of group) {
        const itemWidth = boxes[index].width;
        slots[index] = { x: cursor + itemWidth / 2, y, z: 0 };
        cursor += itemWidth + RACK_GAP;
      }
    }
  }
  return slots;
}

function mesurePortee(entity: AbstractEntity): { width: number; height: number } {
  return entity.localSize();
}

function buildDock(kit: Kit): void {
  const concrete = kit.paint('concrete', '#C5C1B6', 0.04);
  const yellow = kit.paint('yellow', '#F0C400', 0.1);
  const black = kit.paint('black', '#1A1D21', 0.08);
  kit.box('slab', 6, 1.05, 3.2, 0, 0.525, 0, concrete);
  kit.box('edge-a', 0.7, 0.12, 0.12, -2.2, 1.02, -1.55, yellow);
  kit.box('edge-b', 0.7, 0.12, 0.12, -0.8, 1.02, -1.55, black);
  kit.box('edge-c', 0.7, 0.12, 0.12, 0.8, 1.02, -1.55, yellow);
  kit.box('edge-d', 0.7, 0.12, 0.12, 2.2, 1.02, -1.55, black);
  kit.box('bumper-a', 0.4, 0.28, 0.16, -1.4, 0.7, -1.68, black);
  kit.box('bumper-b', 0.4, 0.28, 0.16, 1.4, 0.7, -1.68, black);
}

function buildReceiving(kit: Kit): void {
  const pad = kit.paint('pad', '#3D5A80', 0.04);
  const sign = kit.paint('sign', '#F4F1EA', 0.08);
  kit.box('pad', 4.2, 0.02, 3.2, 0, 0.02, 0, pad);
  kit.box('post', 0.06, 1.1, 0.06, 1.7, 0.55, 1.2, sign);
  kit.box('board', 0.5, 0.28, 0.04, 1.7, 1.15, 1.2, sign);
}

function buildExtinguisher(kit: Kit): void {
  const red = kit.paint('red', '#C0392B', 0.2);
  const black = kit.paint('black', '#1A1D21', 0.1);
  kit.box('back', 0.28, 0.7, 0.04, 0.08, 0.45, 0, black);
  kit.cyl('body', 0.16, 0.5, 0, 0.42, 0, red, 'y');
  kit.box('hose', 0.04, 0.22, 0.04, -0.08, 0.55, 0, black);
}

function buildExit(kit: Kit): void {
  const green = kit.paint('green', '#1F8A4C', 0.08);
  const white = kit.paint('white', '#F7F4EE', 0.1);
  const dark = kit.paint('dark', '#2A3036', 0.1);
  kit.box('post', 0.08, 2.1, 0.08, 0, 1.05, 0, dark);
  kit.box('sign', 0.7, 0.32, 0.05, 0, 2, 0, green);
  kit.box('arrow', 0.28, 0.08, 0.02, 0, 2, -0.03, white);
}

function buildBarrier(kit: Kit): void {
  const yellow = kit.paint('yellow', '#F0C400', 0.12);
  const black = kit.paint('black', '#1A1D21', 0.1);
  kit.box('post-a', 0.08, 1.05, 0.08, -1, 0.52, 0, black);
  kit.box('post-b', 0.08, 1.05, 0.08, 1, 0.52, 0, black);
  kit.box('rail-a', 0.55, 0.1, 0.06, -0.45, 0.85, 0, yellow);
  kit.box('rail-b', 0.55, 0.1, 0.06, 0.15, 0.85, 0, black);
  kit.box('rail-c', 0.4, 0.1, 0.06, 0.7, 0.85, 0, yellow);
}

function buildLine(kit: Kit): void {
  const yellow = kit.paint('yellow', '#F0C400', 0.05);
  kit.box('stripe', 0.15, 0.02, 12, 0, 0.02, 0, yellow);
}

function buildCabinet(kit: Kit): void {
  const gray = kit.paint('gray', '#8E969E', 0.16);
  const dark = kit.paint('dark', '#2A3036', 0.1);
  const yellow = kit.paint('yellow', '#F0C400', 0.15);
  kit.box('body', 0.85, 2, 0.45, 0, 1, 0, gray);
  kit.box('seam', 0.02, 1.7, 0.02, 0, 1.05, -0.23, dark);
  kit.box('mark', 0.16, 0.16, 0.02, 0.22, 1.55, -0.24, yellow);
}

function buildCompressor(kit: Kit): void {
  const tank = kit.paint('tank', '#3D7A9C', 0.25);
  const dark = kit.paint('dark', '#2A3036', 0.12);
  const steel = kit.paint('steel', '#C5C8CC', 0.3);
  kit.cyl('tank', 0.55, 1.5, 0, 0.55, 0, tank, 'x');
  kit.box('motor', 0.45, 0.4, 0.4, 0.85, 0.55, 0, dark);
  kit.box('leg-a', 0.08, 0.28, 0.4, -0.5, 0.14, 0, steel);
  kit.box('leg-b', 0.08, 0.28, 0.4, 0.5, 0.14, 0, steel);
}

function buildPipes(kit: Kit): void {
  const blue = kit.paint('blue', '#3D7A9C', 0.2);
  const gray = kit.paint('gray', '#8E969E', 0.18);
  const dark = kit.paint('dark', '#2A3036', 0.1);
  kit.cyl('pipe-a', 0.1, 6, 0, 2.6, 0, blue, 'z');
  kit.cyl('pipe-b', 0.08, 6, 0, 2.35, 0.16, gray, 'z');
  for (const z of [-2.4, 0, 2.4]) {
    kit.box(`bracket-${z}`, 0.08, 0.7, 0.08, 0, 2.2, z, dark);
  }
}

function buildDesk(kit: Kit, width: number, depth: number, color: string): void {
  const top = kit.paint('top', color, 0.1);
  const leg = kit.paint('leg', '#3A4148', 0.12);
  kit.box('top', width, 0.05, depth, 0, 0.74, 0, top);
  const xs = supports(width, 2.5);
  const zs = supports(depth, 1.8);
  let index = 0;
  for (const x of xs) {
    for (const z of zs) {
      kit.box(`leg-${index}`, 0.06, 0.72, 0.06, x, 0.36, z, leg);
      index += 1;
    }
  }
}

function supports(span: number, maxGap: number): number[] {
  const inset = Math.min(0.08, Math.max(0.03, span * 0.12));
  const start = -span / 2 + inset;
  const end = span / 2 - inset;
  const gaps = Math.max(1, Math.ceil((end - start) / maxGap));
  const step = (end - start) / gaps;
  const positions: number[] = [];
  for (let index = 0; index <= gaps; index += 1) {
    positions.push(start + step * index);
  }
  return positions;
}

function buildChair(kit: Kit, look: ChairLook): void {
  if (look === 'fauteuil') {
    buildArmchair(kit);
    return;
  }
  if (look === 'canape') {
    buildSofa(kit);
    return;
  }
  const seat = kit.paint('seat', '#2C333A', 0.08);
  const steel = kit.paint('steel', '#8E969E', 0.25);
  kit.box('seat', 0.46, 0.06, 0.46, -0.02, 0.46, 0, seat);
  kit.box('back', 0.06, 0.45, 0.42, 0.2, 0.72, 0, seat);
  kit.cyl('post', 0.06, 0.28, 0, 0.28, 0, steel, 'y');
  kit.box('foot-a', 0.46, 0.04, 0.06, 0, 0.08, 0, steel);
  kit.box('foot-b', 0.06, 0.04, 0.46, 0, 0.08, 0, steel);
}

function buildArmchair(kit: Kit): void {
  const cloth = kit.paint('cloth', '#3E5166', 0.06);
  const wood = kit.paint('wood', '#6B4423', 0.08);
  kit.box('seat', 0.72, 0.14, 0.7, 0, 0.42, 0, cloth);
  kit.box('back', 0.72, 0.55, 0.1, 0, 0.78, 0.3, cloth);
  kit.box('arm-left', 0.1, 0.28, 0.62, -0.38, 0.58, 0.02, cloth);
  kit.box('arm-right', 0.1, 0.28, 0.62, 0.38, 0.58, 0.02, cloth);
  kit.box('leg-a', 0.06, 0.35, 0.06, -0.28, 0.17, 0.26, wood);
  kit.box('leg-b', 0.06, 0.35, 0.06, 0.28, 0.17, 0.26, wood);
  kit.box('leg-c', 0.06, 0.35, 0.06, -0.28, 0.17, -0.26, wood);
  kit.box('leg-d', 0.06, 0.35, 0.06, 0.28, 0.17, -0.26, wood);
}

function buildSofa(kit: Kit): void {
  const cloth = kit.paint('cloth', '#4C5D73', 0.06);
  const cushion = kit.paint('cushion', '#5E738C', 0.05);
  const wood = kit.paint('wood', '#5C4632', 0.08);
  kit.box('seat', 1.9, 0.16, 0.72, 0, 0.4, 0, cloth);
  kit.box('back', 1.9, 0.55, 0.12, 0, 0.78, 0.3, cloth);
  kit.box('arm-left', 0.14, 0.32, 0.72, -0.95, 0.56, 0, cloth);
  kit.box('arm-right', 0.14, 0.32, 0.72, 0.95, 0.56, 0, cloth);
  kit.box('cushion-a', 0.52, 0.08, 0.5, -0.58, 0.52, -0.02, cushion);
  kit.box('cushion-b', 0.52, 0.08, 0.5, 0, 0.52, -0.02, cushion);
  kit.box('cushion-c', 0.52, 0.08, 0.5, 0.58, 0.52, -0.02, cushion);
  kit.box('leg-a', 0.08, 0.28, 0.08, -0.82, 0.14, 0.26, wood);
  kit.box('leg-b', 0.08, 0.28, 0.08, 0.82, 0.14, 0.26, wood);
  kit.box('leg-c', 0.08, 0.28, 0.08, -0.82, 0.14, -0.26, wood);
  kit.box('leg-d', 0.08, 0.28, 0.08, 0.82, 0.14, -0.26, wood);
}

function buildGlassWall(kit: Kit, width: number, height: number): void {
  const frame = kit.paint('frame', '#8E969E', 0.35);
  const glass = kit.verre('glass', '#B7D4E8', 0.38);
  const thickness = 0.08;
  kit.box('pane', width - 0.12, height - 0.16, 0.03, 0, height / 2, 0, glass);
  kit.box('post-left', 0.08, height, thickness, -width / 2 + 0.04, height / 2, 0, frame);
  kit.box('post-right', 0.08, height, thickness, width / 2 - 0.04, height / 2, 0, frame);
  kit.box('rail-top', width, 0.08, thickness, 0, height - 0.04, 0, frame);
  kit.box('rail-bottom', width, 0.08, thickness, 0, 0.04, 0, frame);
}

function buildDoor(kit: Kit, width: number, height: number): void {
  const frame = kit.paint('frame', '#E7E2D8', 0.08);
  const leaf = kit.paint('leaf', '#F4F1EA', 0.1);
  const handle = kit.paint('handle', '#8E969E', 0.4);
  const glass = kit.verre('glass', '#C5D8E6', 0.45);
  const thickness = 0.08;
  const hinge = -width / 2 + 0.09;
  kit.box('jamb-left', 0.08, height, thickness, -width / 2 + 0.04, height / 2, 0, frame);
  kit.box('jamb-right', 0.08, height, thickness, width / 2 - 0.04, height / 2, 0, frame);
  kit.box('head', width, 0.08, thickness, 0, height - 0.04, 0, frame);
  const battant = kit.pivot('battant', hinge, 0, 0);
  kit.battant = battant;
  kit.box('leaf', width - 0.18, height - 0.14, 0.04, (width - 0.18) / 2, (height - 0.14) / 2 + 0.02, 0, leaf, battant);
  kit.box('window', width * 0.42, height * 0.28, 0.02, -hinge, height * 0.68, -0.025, glass, battant);
  kit.box('handle', 0.04, 0.12, 0.08, width * 0.28 - hinge, height * 0.48, -0.06, handle, battant);
}

function buildCounter(kit: Kit): void {
  const top = kit.paint('top', '#F7F4EE', 0.16);
  const front = kit.paint('front', '#E4DDD2', 0.08);
  const dark = kit.paint('dark', '#2A3036', 0.12);
  kit.box('top', 2.6, 0.08, 0.85, 0, 1.08, 0, top);
  kit.box('front', 2.6, 1.02, 0.08, 0, 0.51, 0.38, front);
  kit.box('side-left', 0.08, 1.02, 0.85, -1.26, 0.51, 0, front);
  kit.box('side-right', 0.08, 1.02, 0.85, 1.26, 0.51, 0, front);
  kit.box('screen', 0.7, 0.42, 0.04, 0.7, 1.36, -0.28, dark);
}

function buildSeating(kit: Kit): void {
  const step = kit.paint('step', '#C5B8A4', 0.05);
  const seat = kit.paint('seat', '#2C3E50', 0.06);
  const back = kit.paint('back', '#243140', 0.06);
  const width = 4.4;
  for (let row = 0; row < 4; row += 1) {
    const z = -1.5 + row * 0.85;
    const y = 0.16 + row * 0.28;
    kit.box(`step-${row}`, width, y * 2, 0.8, 0, y, z, step);
    kit.box(`seat-${row}`, width - 0.3, 0.08, 0.42, 0, y * 2 + 0.04, z - 0.08, seat);
    kit.box(`back-${row}`, width - 0.3, 0.32, 0.06, 0, y * 2 + 0.24, z + 0.22, back);
  }
}

function buildStage(kit: Kit): void {
  const wood = kit.paint('wood', '#8D6A43', 0.08);
  const skirt = kit.paint('skirt', '#5C4632', 0.06);
  kit.box('top', 3.4, 0.1, 2.2, 0, 0.32, 0, wood);
  kit.box('front', 3.4, 0.28, 0.08, 0, 0.14, 1.06, skirt);
  kit.box('left', 0.08, 0.28, 2.2, -1.66, 0.14, 0, skirt);
  kit.box('right', 0.08, 0.28, 2.2, 1.66, 0.14, 0, skirt);
}

function buildArchive(kit: Kit): void {
  const steel = kit.paint('steel', '#5C656E', 0.16);
  const shelf = kit.paint('shelf', '#8E969E', 0.12);
  const boxA = kit.paint('box-a', '#C4A574', 0.06);
  const boxB = kit.paint('box-b', '#8D6A43', 0.06);
  const boxC = kit.paint('box-c', '#D6CBB8', 0.06);
  kit.box('side-left', 0.04, 2, 0.4, -0.7, 1, 0, steel);
  kit.box('side-right', 0.04, 2, 0.4, 0.7, 1, 0, steel);
  kit.box('back', 1.44, 2, 0.03, 0, 1, 0.18, steel);
  const boxes = [boxA, boxB, boxC, boxA];
  for (let level = 0; level < 4; level += 1) {
    const y = 0.35 + level * 0.48;
    kit.box(`shelf-${level}`, 1.36, 0.04, 0.36, 0, y, 0, shelf);
    for (let column = 0; column < 4; column += 1) {
      kit.box(`file-${level}-${column}`, 0.26, 0.28, 0.22, -0.48 + column * 0.32, y + 0.18, -0.02, boxes[(level + column) % boxes.length]);
    }
  }
}

function buildCrosswalk(kit: Kit, width: number, depth: number): void {
  const asphalt = kit.paint('asphalt', '#3A3E43', 0.04);
  const stripe = kit.paint('stripe', '#F4F1EA', 0.08);
  kit.box('pad', width, 0.02, depth, 0, 0.01, 0, asphalt);
  const band = Math.min(0.45, depth * 0.22);
  const gap = band * 0.7;
  const count = Math.max(3, Math.floor((width - 0.3) / (band + gap)));
  const span = count * band + (count - 1) * gap;
  for (let index = 0; index < count; index += 1) {
    const x = -span / 2 + band / 2 + index * (band + gap);
    kit.box(`stripe-${index}`, band, 0.025, depth * 0.82, x, 0.02, 0, stripe);
  }
}

function buildStreetLight(kit: Kit): void {
  const pole = kit.paint('pole', '#2A3036', 0.2);
  const lamp = kit.eclat('lamp', '#F4E7C5');
  kit.cyl('pole', 0.1, 3.6, 0, 1.8, 0, pole, 'y');
  kit.box('base', 0.36, 0.08, 0.36, 0, 0.04, 0, pole);
  kit.box('arm', 0.7, 0.06, 0.06, 0.32, 3.55, 0, pole);
  kit.box('head', 0.42, 0.1, 0.22, 0.62, 3.46, 0, lamp);
}

/** Grand plafonnier jaune. La dalle éclaire la pièce en dessous. */
function buildPlafonnier(kit: Kit): void {
  const cord = kit.paint('cord', '#E7D7A8', 0.2);
  const shade = kit.eclat('shade', '#FFC107');
  const halo = kit.eclat('halo', '#FFE08A');
  kit.cyl('cord', 0.05, 0.55, 0, 3.95, 0, cord, 'y');
  kit.box('canopy', 0.36, 0.05, 0.36, 0, 4.2, 0, cord);
  kit.box('shade', 3.1, 0.16, 1.7, 0, 3.58, 0, shade);
  kit.box('halo', 3.4, 0.05, 2, 0, 3.46, 0, halo);
  kit.warmth('glow', 3.35, '#FFC107', 6, 7);
}

function buildScreen(kit: Kit): void {
  const bezel = kit.paint('bezel', '#1A1D21', 0.2);
  const glass = kit.paint('glass', '#7EB6D9', 0.4);
  const steel = kit.paint('steel', '#8E969E', 0.2);
  kit.box('bezel', 0.06, 0.38, 0.62, 0, 0.38, 0, bezel);
  kit.box('glass', 0.02, 0.3, 0.52, -0.035, 0.38, 0, glass);
  kit.box('neck', 0.04, 0.16, 0.04, 0, 0.12, 0, steel);
  kit.box('foot', 0.22, 0.02, 0.16, 0, 0.02, 0, steel);
}

function buildPrinter(kit: Kit): void {
  const body = kit.paint('body', '#F4F1EA', 0.1);
  const dark = kit.paint('dark', '#2A3036', 0.12);
  kit.box('body', 0.55, 0.32, 0.42, 0, 0.28, 0, body);
  kit.box('tray', 0.4, 0.04, 0.28, -0.2, 0.1, 0, dark);
  kit.box('slot', 0.02, 0.06, 0.28, -0.27, 0.32, 0, dark);
}

const BINDER_COLORS = ['#1F4E79', '#8C2F2F', '#2F6B4F', '#1A1D21', '#B8860B', '#3D5A80'];
const BINDER_PITCH = 0.055;
const BINDER_HEIGHT = 0.32;

function buildBinders(kit: Kit, width: number, depth: number): void {
  const count = Math.max(1, Math.round(width / BINDER_PITCH));
  const each = width / count;
  const boards = BINDER_COLORS.map((color, index) => kit.paint(`board-${index}`, color, 0.08));
  const paper = kit.paint('paper', '#F7F4EE', 0.05);
  const label = kit.paint('label', '#F4E7C5', 0.06);
  const ring = kit.paint('ring', '#C5C8CC', 0.35);
  for (let index = 0; index < count; index += 1) {
    const x = -width / 2 + each * (index + 0.5);
    const board = boards[index % boards.length];
    const body = Math.max(0.02, each - Math.min(0.008, each * 0.08));
    kit.box(`cover-${index}`, body, BINDER_HEIGHT, depth, x, BINDER_HEIGHT / 2, 0, board);
    kit.box(`pages-${index}`, body * 0.62, BINDER_HEIGHT * 0.88, 0.01, x + body * 0.1, BINDER_HEIGHT / 2, -depth / 2, paper);
    kit.box(`label-${index}`, body * 0.55, 0.04, 0.008, x, BINDER_HEIGHT * 0.7, -depth / 2 - 0.004, label);
    kit.box(`ring-${index}`, 0.012, BINDER_HEIGHT * 0.42, 0.016, x - body * 0.28, BINDER_HEIGHT * 0.55, -depth / 2 - 0.006, ring);
  }
}

function buildFiles(kit: Kit): void {
  const wood = kit.paint('wood', '#8D6A43', 0.08);
  const dark = kit.paint('dark', '#3A2A24', 0.06);
  kit.box('body', 0.9, 1.8, 0.4, 0, 0.9, 0, wood);
  kit.box('line-a', 0.7, 0.02, 0.02, 0, 0.6, -0.2, dark);
  kit.box('line-b', 0.7, 0.02, 0.02, 0, 1.15, -0.2, dark);
}

function buildBoard(kit: Kit): void {
  const white = kit.paint('white', '#F7F7F5', 0.08);
  const frame = kit.paint('frame', '#2A3036', 0.1);
  kit.box('board', 1.8, 1, 0.05, 0, 1.45, 0, white);
  kit.box('frame', 1.9, 1.08, 0.04, 0, 1.45, 0.02, frame);
  kit.box('foot-a', 0.06, 0.9, 0.4, -0.7, 0.45, 0, frame);
  kit.box('foot-b', 0.06, 0.9, 0.4, 0.7, 0.45, 0, frame);
  kit.box('tray', 1.5, 0.04, 0.1, 0, 0.92, -0.04, frame);
}

function buildPlant(kit: Kit): void {
  const pot = kit.paint('pot', '#8D5524', 0.08);
  const leaf = kit.paint('leaf', '#2F6B4F', 0.05);
  kit.cyl('pot', 0.28, 0.32, 0, 0.16, 0, pot, 'y');
  kit.sphere('leaf-a', 0.34, 0, 0.5, 0, leaf);
  kit.sphere('leaf-b', 0.26, 0.1, 0.68, 0.08, leaf);
  kit.sphere('leaf-c', 0.22, -0.1, 0.62, -0.06, leaf);
}

function buildPartition(kit: Kit): void {
  const cloth = kit.paint('cloth', '#C5D0D8', 0.04);
  const frame = kit.paint('frame', '#5C656E', 0.12);
  kit.box('panel', 1.6, 1.2, 0.04, 0, 0.85, 0, cloth);
  kit.box('trim', 1.64, 1.24, 0.03, 0, 0.85, 0, frame);
  kit.box('foot-a', 0.08, 0.25, 0.35, -0.65, 0.12, 0, frame);
  kit.box('foot-b', 0.08, 0.25, 0.35, 0.65, 0.12, 0, frame);
}

function buildCoffee(kit: Kit): void {
  const counter = kit.paint('counter', '#E7E2D6', 0.08);
  const machine = kit.paint('machine', '#2A3036', 0.2);
  const cup = kit.paint('cup', '#F4F1EA', 0.15);
  kit.box('counter', 0.8, 0.9, 0.5, 0, 0.45, 0, counter);
  kit.box('machine', 0.35, 0.4, 0.32, 0.05, 1.1, 0, machine);
  kit.cyl('cup', 0.08, 0.08, -0.22, 0.98, 0, cup, 'y');
}

/** Fontaine à eau : bonbonne, robinet et gobelet. Le côté service est le −X local. */
function buildFontaine(kit: Kit): void {
  const body = kit.paint('body', '#F7F8F6', 0.12);
  const blue = kit.paint('blue', '#2E7BD6', 0.2);
  const water = kit.paint('water', '#1F7FDB', 0.25);
  const steel = kit.paint('steel', '#8E969E', 0.35);
  const cup = kit.paint('cup', '#F4F1EA', 0.15);
  kit.box('body', 0.42, 1.05, 0.4, 0, 0.58, 0, body);
  kit.box('panel', 0.02, 0.42, 0.28, -0.21, 0.78, 0, blue);
  kit.cyl('bottle', 0.26, 0.34, 0, 1.28, 0, water, 'y');
  kit.cyl('cap', 0.12, 0.05, 0, 1.47, 0, body, 'y');
  kit.box('neck', 0.1, 0.08, 0.1, 0, 1.08, 0, steel);
  kit.box('tap', 0.12, 0.04, 0.04, -0.27, 0.48, 0, steel);
  kit.cyl('cup', 0.07, 0.08, -0.34, 0.4, 0, cup, 'y');
}

/** Borne de recharge. Le côté service est le −X local. Sans pied, le boîtier pose son dessous à y = 0. */
function buildCharger(kit: Kit, pied: boolean): void {
  const body = kit.paint('body', '#F4F6F8', 0.16);
  const blue = kit.paint('blue', '#1F6FD6', 0.22);
  const dark = kit.paint('dark', '#1A1D21', 0.2);
  const cable = kit.paint('cable', '#2A3036', 0.08);
  const steel = kit.paint('steel', '#8E969E', 0.35);
  const glow = kit.eclat('glow', '#3DDC97');
  const lift = pied ? 0.92 : 0;
  if (pied) {
    kit.box('base', 0.38, 0.06, 0.3, 0, 0.03, 0, steel);
    kit.box('pole', 0.1, 0.86, 0.1, 0, 0.46, 0, body);
  }
  const y = 0.2 + lift;
  kit.box('head', 0.28, 0.4, 0.16, 0, y, 0, body);
  kit.box('band', 0.02, 0.4, 0.16, -0.15, y, 0, blue);
  kit.box('screen', 0.012, 0.14, 0.1, -0.166, y + 0.06, 0, dark);
  kit.box('socket', 0.03, 0.06, 0.06, -0.16, y - 0.08, 0, dark);
  kit.cyl('led', 0.03, 0.012, -0.15, y + 0.16, 0.04, glow, 'x');
  const drop = pied ? 0.5 : 0.1;
  kit.box('cable-drop', 0.025, drop, 0.025, -0.2, y - 0.08 - drop / 2, 0, cable);
  kit.box('plug', 0.06, 0.035, 0.035, -0.24, y - 0.08 - drop, 0, steel);
}

function buildLockers(kit: Kit): void {
  const body = kit.paint('body', '#5C656E', 0.14);
  const door = kit.paint('door', '#8E969E', 0.16);
  const dark = kit.paint('dark', '#1A1D21', 0.2);
  kit.box('body', 1.6, 1.85, 0.45, 0, 0.925, 0, body);
  for (let column = 0; column < 2; column += 1) {
    for (let row = 0; row < 3; row += 1) {
      const x = column === 0 ? -0.38 : 0.38;
      const y = 0.4 + row * 0.55;
      kit.box(`door-${column}-${row}`, 0.68, 0.48, 0.03, x, y, -0.24, door);
      kit.box(`handle-${column}-${row}`, 0.06, 0.03, 0.03, x + 0.22, y, -0.27, dark);
    }
  }
}

class Kit {
  robot: RobotRig | null = null;
  ram: TransformNode | null = null;
  chuck: TransformNode | null = null;
  rollers: TransformNode[] = [];
  battant: TransformNode | null = null;

  constructor(
    private readonly id: string,
    private readonly parent: TransformNode,
    private readonly scene: Scene,
    private readonly surfaces: StandardMaterial[],
  ) {}

  paint(suffix: string, color: string, specular: number): StandardMaterial {
    void specular;
    return sharedMaterial(this.scene, color, materialHint(suffix));
  }

  pivot(name: string, x: number, y: number, z: number, parent: TransformNode = this.parent): TransformNode {
    const node = new TransformNode(`${this.id}-${name}`, this.scene);
    node.parent = parent;
    node.position.set(x, y, z);
    return node;
  }

  solid(name: string, positions: number[], surface: StandardMaterial): Mesh {
    const mesh = new Mesh(`${this.id}-${name}`, this.scene);
    const data = new VertexData();
    data.positions = positions;
    const indices: number[] = [];
    for (let index = 0; index < positions.length / 3; index += 1) {
      indices.push(index);
    }
    data.indices = indices;
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    data.normals = normals;
    data.applyToMesh(mesh);
    mesh.material = surface;
    mesh.parent = this.parent;
    return mesh;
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
    parent: TransformNode = this.parent,
  ): Mesh {
    const mesh = MeshBuilder.CreateBox(`${this.id}-${name}`, { width, height, depth }, this.scene);
    mesh.parent = parent;
    mesh.position.set(x, y, z);
    mesh.material = surface;
    return mesh;
  }

  cyl(
    name: string,
    diameter: number,
    length: number,
    x: number,
    y: number,
    z: number,
    surface: StandardMaterial,
    axis: 'x' | 'y' | 'z',
    parent: TransformNode = this.parent,
  ): Mesh {
    const mesh = MeshBuilder.CreateCylinder(`${this.id}-${name}`, {
      diameter,
      height: length,
      tessellation: diameter < 0.2 ? 12 : 18,
    }, this.scene);
    mesh.parent = parent;
    mesh.position.set(x, y, z);
    if (axis === 'x') {
      mesh.rotation.z = Math.PI / 2;
    } else if (axis === 'z') {
      mesh.rotation.x = Math.PI / 2;
    }
    mesh.material = surface;
    return mesh;
  }

  sphere(name: string, diameter: number, x: number, y: number, z: number, surface: StandardMaterial): Mesh {
    const mesh = MeshBuilder.CreateSphere(`${this.id}-${name}`, { diameter, segments: 4 }, this.scene);
    mesh.parent = this.parent;
    mesh.position.set(x, y, z);
    mesh.material = surface;
    return mesh;
  }

  verre(suffix: string, color: string, alpha: number): StandardMaterial {
    void suffix;
    void alpha;
    return sharedMaterial(this.scene, color, 'vitre');
  }

  eclat(suffix: string, color: string): StandardMaterial {
    void suffix;
    void color;
    return sharedMaterial(this.scene, '#F4E7C5', 'eclat');
  }

  warmth(name: string, y: number, color: string, intensity: number, range: number): void {
    const light = new PointLight(`${this.id}-${name}`, new Vector3(0, y, 0), this.scene);
    light.parent = this.parent;
    light.diffuse = Color3.FromHexString(color);
    light.specular = Color3.FromHexString(color).scale(0.25);
    light.intensity = intensity;
    light.range = range;
  }
}

function kindLabel(kind: EquipmentKind): string {
  return EQUIPMENT_KINDS.find((entry) => entry.id === kind)?.label ?? 'Équipement';
}

function resolveKind(value: EquipmentKind | undefined): EquipmentKind {
  const kind = value ?? DEFAULT_KIND;
  if (!EQUIPMENT_KINDS.some((entry) => entry.id === kind)) {
    throw new Error(`Unknown equipment kind "${kind}".`);
  }
  return kind;
}

function resolveAssise(value: ChairLook | undefined): ChairLook {
  const seat = value ?? 'bureau';
  if (!CHAIR_LOOKS.some((entry) => entry.id === seat)) {
    throw new Error(`Unknown chair look "${seat}".`);
  }
  return seat;
}

type AxeMesure = 'width' | 'depth' | 'height';

const RACK_FLOORS = 3;
const RACK_POST = 0.08;
const RACK_BAY = 2.7;
const RACK_SHELF = 0.75;
const RACK_BEAM = 0.08;
const RACK_GAP = 0.08;

const SANS_VIBRATION = new Set<EquipmentKind>([
  'vitre',
  'comptoir',
  'gradins',
  'estrade',
  'archives',
  'passage',
  'lampadaire',
  'plafonnier',
  'fontaine',
  'classeur',
  'chargeur',
]);

function mesureParDefaut(kind: EquipmentKind): Record<AxeMesure, number> {
  if (kind === 'vitre') {
    return { width: 3, depth: 0.08, height: 2.6 };
  }
  if (kind === 'porte') {
    return { width: 1.05, depth: 0.12, height: 2.15 };
  }
  if (kind === 'passage') {
    return { width: 4, depth: 2.6, height: 0.02 };
  }
  if (kind === 'rack') {
    return { width: 2.7, depth: 0.9, height: 2.5 };
  }
  if (kind === 'table') {
    return { width: 2.4, depth: 1.2, height: 0.76 };
  }
  if (kind === 'classeur') {
    return { width: 0.44, depth: 0.28, height: 0.32 };
  }
  return { width: 1, depth: 1, height: 1 };
}

function axeUtilise(kind: EquipmentKind, axe: AxeMesure): boolean {
  if (kind === 'vitre') {
    return axe === 'width' || axe === 'height';
  }
  if (kind === 'porte') {
    return axe === 'width' || axe === 'height';
  }
  if (kind === 'passage') {
    return axe === 'width' || axe === 'depth';
  }
  if (kind === 'rack') {
    return axe === 'width';
  }
  if (kind === 'table' || kind === 'classeur') {
    return axe === 'width' || axe === 'depth';
  }
  return false;
}

function bornes(kind: EquipmentKind, axe: AxeMesure): [number, number] {
  if (kind === 'vitre' && axe === 'width') {
    return [0.8, 12];
  }
  if (kind === 'vitre' && axe === 'height') {
    return [1.2, 4];
  }
  if (kind === 'porte' && axe === 'width') {
    return [0.7, 2.4];
  }
  if (kind === 'porte' && axe === 'height') {
    return [1.8, 3];
  }
  if (kind === 'passage' && axe === 'width') {
    return [1.2, 14];
  }
  if (kind === 'passage' && axe === 'depth') {
    return [1, 8];
  }
  if (kind === 'rack' && axe === 'width') {
    return [1.2, 24];
  }
  if (kind === 'table' && axe === 'width') {
    return [0.6, 8];
  }
  if (kind === 'table' && axe === 'depth') {
    return [0.5, 4];
  }
  if (kind === 'classeur' && axe === 'width') {
    return [0.05, 4];
  }
  if (kind === 'classeur' && axe === 'depth') {
    return [0.18, 0.6];
  }
  return [0.2, 30];
}

function obstacleDe(kind: EquipmentKind): boolean {
  return kind === 'estrade'
    || kind === 'vitre'
    || kind === 'comptoir'
    || kind === 'gradins'
    || kind === 'archives'
    || kind === 'lampadaire'
    || kind === 'quai'
    || kind === 'fontaine';
}

function clampFloors(value: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(8, Math.max(1, Math.round(value)));
}

function clampMesure(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
}
