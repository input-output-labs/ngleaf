import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { AbstractEntity, EntityMetadataOptions, isHeldNode } from './abstract-entity';
import { markDriven } from './batch-thin';
import { AnimationClip } from './animation-command';
import { Kit, standInHighlight } from './equipment-kit';
import { Vec3 } from './vec3';

export const EQUIPMENT_KINDS = [
  { id: 'quai', label: 'Loading dock' },
  { id: 'reception', label: 'Receiving area' },
  { id: 'extincteur', label: 'Extinguisher' },
  { id: 'issue', label: 'Emergency exit' },
  { id: 'barriere', label: 'Barrier' },
  { id: 'ligne', label: 'Floor line' },
  { id: 'tuyaux', label: 'Pipes' },
  { id: 'bureau', label: 'Desk' },
  { id: 'chaise', label: 'Chair' },
  { id: 'ecran', label: 'Screen' },
  { id: 'imprimante', label: 'Printer' },
  { id: 'classeur', label: 'Binders' },
  { id: 'tableau', label: 'Whiteboard' },
  { id: 'plante', label: 'Plant' },
  { id: 'table', label: 'Meeting table' },
  { id: 'cloison', label: 'Partition' },
  { id: 'cafe', label: 'Coffee machine' },
  { id: 'fontaine', label: 'Water cooler' },
  { id: 'chargeur', label: 'Charger' },
  { id: 'vitre', label: 'Glass wall' },
  { id: 'porte', label: 'Door' },
  { id: 'comptoir', label: 'Reception counter' },
  { id: 'gradins', label: 'Bleachers' },
  { id: 'estrade', label: 'Stage' },
  { id: 'archives', label: 'Archive shelf' },
  { id: 'passage', label: 'Pedestrian crossing' },
] as const;

export type EquipmentKind = (typeof EQUIPMENT_KINDS)[number]['id'];

/** Apparence d'une chaise. Le type reste `chaise`. */
export const CHAIR_LOOKS = [
  { id: 'bureau', label: 'Office chair' },
  { id: 'fauteuil', label: 'Armchair' },
  { id: 'canape', label: 'Sofa' },
] as const;

export type ChairLook = (typeof CHAIR_LOOKS)[number]['id'];


export interface EquipmentEntityOptions extends EntityMetadataOptions {
  id?: string;
  name?: string;
  kind?: EquipmentKind;
  /** Apparence when le type est `chaise`. */
  chairLook?: ChairLook;
  /** `chargeur` seulement. `false` pose le boîtier au sol, sans colonne. Sinon la borne est sur pied. */
  pied?: boolean;
  /** Largeur en mètres, sur l'axe X. Sert au mur vitré, à la porte, au passage, à la table et aux classeurs. */
  width?: number;
  /** Profondeur en mètres, sur l'axe Z. Sert au passage, à la table et aux classeurs. */
  depth?: number;
  /** Hauteur en mètres. Sert au mur vitré et à la porte. */
  height?: number;
  position?: Vec3;
  rotation?: Vec3;
}

const DEFAULT_KIND: EquipmentKind = 'bureau';

export class EquipmentEntity extends AbstractEntity {
  private name: string;
  private kind: EquipmentKind;
  private chairLook: ChairLook;
  private pied: boolean;
  private width: number | undefined;
  private depth: number | undefined;
  private height: number | undefined;
  private root: TransformNode | null = null;
  private surfaces: StandardMaterial[] = [];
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
    this.name = options.name?.trim() || kindLabel(this.kind);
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


  protected clips(): AnimationClip[] {
    if (this.kind === 'porte') {
      return this.clipsPorte();
    }
    if (SANS_VIBRATION.has(this.kind)) {
      return [];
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
    this.battant = null;
    this.surfaces = [];
  }

  protected applyHighlight(node: TransformNode, highlighted: boolean): void {
    standInHighlight(node, this.id, highlighted, () => this.build(node.getScene(), true));
  }

  private rebuild(): void {
    if (!this.root) {
      return;
    }
    const scene = this.root.getScene();
    this.holdCarriedDuringRebuild(() => {
      this.battant = null;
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

  private build(scene: Scene, outline = false): void {
    if (!this.root) {
      return;
    }
    const kit = new Kit(this.id, this.root, scene, this.surfaces, outline, !outline && this.isHighlighted);
    buildEquipment(kit, this.kind, {
      chairLook: this.chairLook,
      width: this.mesure('width'),
      depth: this.mesure('depth'),
      height: this.mesure('height'),
      pied: this.pied,
    });
    this.battant = kit.battant;
    if (this.battant) {
      markDriven(this.battant);
      this.battant.rotation.y = this.angleBattant;
    }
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

}

interface Gabarit {
  chairLook: ChairLook;
  width: number;
  depth: number;
  height: number;
  pied: boolean;
}

function buildEquipment(kit: Kit, kind: EquipmentKind, gabarit: Gabarit): void {
  switch (kind) {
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
  }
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


const SANS_VIBRATION = new Set<EquipmentKind>([
  'vitre',
  'comptoir',
  'gradins',
  'estrade',
  'archives',
  'passage',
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
    || kind === 'quai'
    || kind === 'fontaine';
}

function clampMesure(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
}
