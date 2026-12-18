import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import '@babylonjs/core/Rendering/outlineRenderer';
import { Scene } from '@babylonjs/core/scene';
import { markDriven } from './batch-thin';
import { setPooledHidden, setPooledPartHidden } from './shared-thin';
import { materialHint, sharedMaterial } from './scene-palette';
import { EntityMetadataOptions, isHeldNode } from './abstract-entity';
import { AnimationClip } from './animation-command';
import { MovableEntity } from './movable-entity';
import { Vec3 } from './vec3';

export const AGENT_SKINS = [
  { id: 'claire', label: 'Fair', color: '#F6D7BE' },
  { id: 'doree', label: 'Golden', color: '#E0A56A' },
  { id: 'mate', label: 'Medium', color: '#C68642' },
  { id: 'brune', label: 'Brown', color: '#8D5524' },
  { id: 'ebene', label: 'Deep', color: '#3B2418' },
] as const;

export const AGENT_OUTFITS = [
  { id: 'travail', label: 'Work blue', color: '#2A4B7C' },
  { id: 'visible', label: 'High visibility', color: '#F2C200' },
  { id: 'chemise', label: 'Shirt', color: '#F3F0E8' },
  { id: 'blouse', label: 'Coat', color: '#F7F4EE' },
] as const;

export const AGENT_HAIRS = [
  { id: 'court', label: 'Short' },
  { id: 'long', label: 'Long' },
  { id: 'chignon', label: 'Bun' },
  { id: 'boucles', label: 'Curly' },
  { id: 'chauve', label: 'Bald' },
] as const;

export const AGENT_HAIR_COLORS = [
  { id: 'noir', label: 'Black', color: '#1A1A1A' },
  { id: 'chatain', label: 'Brown', color: '#6B4423' },
  { id: 'blond', label: 'Blond', color: '#E6C36A' },
  { id: 'roux', label: 'Red', color: '#B7410E' },
  { id: 'gris', label: 'Grey', color: '#C5C8CC' },
] as const;

export const AGENT_CORPULENCES = [
  { id: 'fluette', label: 'Slight' },
  { id: 'mince', label: 'Slim' },
  { id: 'moyenne', label: 'Average' },
  { id: 'ronde', label: 'Round' },
  { id: 'forte', label: 'Heavy' },
] as const;

export type AgentSkin = (typeof AGENT_SKINS)[number]['id'];
export type AgentOutfit = (typeof AGENT_OUTFITS)[number]['id'];
export type AgentHair = (typeof AGENT_HAIRS)[number]['id'];
export type AgentHairColor = (typeof AGENT_HAIR_COLORS)[number]['id'];
export type AgentCorpulence = (typeof AGENT_CORPULENCES)[number]['id'];

export interface AgentEntityOptions extends EntityMetadataOptions {
  id?: string;
  name?: string;
  skin?: AgentSkin;
  outfit?: AgentOutfit;
  hair?: AgentHair;
  hairColor?: AgentHairColor;
  corpulence?: AgentCorpulence;
  position?: Vec3;
  rotation?: Vec3;
}

const DEFAULT_SKIN: AgentSkin = 'mate';
const DEFAULT_OUTFIT: AgentOutfit = 'travail';
const DEFAULT_HAIR: AgentHair = 'court';
const DEFAULT_HAIR_COLOR: AgentHairColor = 'noir';
const DEFAULT_CORPULENCE: AgentCorpulence = 'moyenne';

const CORPULENCE: Record<AgentCorpulence, { width: number; depth: number; membres: number }> = {
  fluette: { width: 0.76, depth: 0.74, membres: 0.7 },
  mince: { width: 0.88, depth: 0.86, membres: 0.84 },
  moyenne: { width: 1, depth: 1, membres: 1 },
  ronde: { width: 1.16, depth: 1.42, membres: 1.14 },
  forte: { width: 1.34, depth: 1.2, membres: 1.32 },
};

interface LimbRig {
  leftLeg: TransformNode;
  rightLeg: TransformNode;
  leftArm: TransformNode;
  rightArm: TransformNode;
}

export class AgentEntity extends MovableEntity {
  private readonly name: string;
  private skin: AgentSkin;
  private outfit: AgentOutfit;
  private hair: AgentHair;
  private hairColor: AgentHairColor;
  private corpulence: AgentCorpulence;
  private root: TransformNode | null = null;
  private surfaces: StandardMaterial[] = [];
  private limbs: LimbRig | null = null;
  private hold: TransformNode | null = null;
  private stride = 0;
  private armReach = -1;

  constructor(options: AgentEntityOptions = {}) {
    super(options);
    this.skin = resolveOption(AGENT_SKINS, options.skin, DEFAULT_SKIN, 'skin');
    this.outfit = resolveOption(AGENT_OUTFITS, options.outfit, DEFAULT_OUTFIT, 'outfit');
    this.hair = resolveOption(AGENT_HAIRS, options.hair, DEFAULT_HAIR, 'hair');
    this.hairColor = resolveOption(AGENT_HAIR_COLORS, options.hairColor, DEFAULT_HAIR_COLOR, 'hair color');
    this.corpulence = resolveOption(AGENT_CORPULENCES, options.corpulence, DEFAULT_CORPULENCE, 'corpulence');
    this.name = options.name?.trim() || 'Agent';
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

  getName(): string {
    return this.name;
  }

  getSkin(): AgentSkin {
    return this.skin;
  }

  getSkinColor(): string {
    return colorOf(AGENT_SKINS, this.skin);
  }

  setSkin(skin: AgentSkin): this {
    return this.replace('skin', skin, AGENT_SKINS, () => this.skin, (value) => {
      this.skin = value;
    });
  }

  getOutfit(): AgentOutfit {
    return this.outfit;
  }

  getOutfitColor(): string {
    return colorOf(AGENT_OUTFITS, this.outfit);
  }

  setOutfit(outfit: AgentOutfit): this {
    return this.replace('outfit', outfit, AGENT_OUTFITS, () => this.outfit, (value) => {
      this.outfit = value;
    });
  }

  getHair(): AgentHair {
    return this.hair;
  }

  setHair(hair: AgentHair): this {
    return this.replace('hair', hair, AGENT_HAIRS, () => this.hair, (value) => {
      this.hair = value;
    });
  }

  getHairColorId(): AgentHairColor {
    return this.hairColor;
  }

  getHairColor(): string {
    return colorOf(AGENT_HAIR_COLORS, this.hairColor);
  }

  getCorpulence(): AgentCorpulence {
    return this.corpulence;
  }

  setCorpulence(corpulence: AgentCorpulence): this {
    return this.replace('corpulence', corpulence, AGENT_CORPULENCES, () => this.corpulence, (value) => {
      this.corpulence = value;
    });
  }

  setHairColor(color: AgentHairColor): this {
    return this.replace('hair color', color, AGENT_HAIR_COLORS, () => this.hairColor, (value) => {
      this.hairColor = value;
    });
  }

  protected createNode(scene: Scene): TransformNode {
    this.root = new TransformNode(this.id, scene);
    this.spawnBody(scene, true);
    return this.root;
  }

  protected onDetached(): void {
    this.limbs = null;
    this.hold = null;
    this.root = null;
    this.surfaces = [];
    super.onDetached();
  }

  override maxStep(): number {
    return 1.2;
  }

  protected getSpeed(): number {
    return 1.4;
  }

  protected getTurnRate(): number {
    return 2.4;
  }

  protected rollWheels(distance: number): void {
    if (!this.limbs) {
      return;
    }
    this.stride += distance / 0.62 * Math.PI * 2;
    const swing = Math.sin(this.stride) * 0.55;
    this.limbs.leftLeg.rotation.z = swing;
    this.limbs.rightLeg.rotation.z = -swing;
    this.poseArms(swing);
  }

  protected onTravelIdle(): void {
    this.stride = 0;
    if (!this.limbs) {
      return;
    }
    this.limbs.leftLeg.rotation.z = 0;
    this.limbs.rightLeg.rotation.z = 0;
    this.poseArms(0);
  }

  protected onCarryChanged(): void {
    if (this.getCarried().length === 0) {
      this.armReach = -1;
    }
    this.poseArms(0);
  }

  protected onHandoff(role: 'give' | 'receive' | 'grab', t: number): void {
    if (role === 'give') {
      this.armReach = t >= 1 ? -1 : 1 - t;
    } else {
      this.armReach = t;
    }
    this.poseArms(0);
  }

  handoffStyle(): 'arms' {
    return 'arms';
  }

  override profile(): { agent: boolean; vehicle: string | null } {
    return { agent: true, vehicle: null };
  }

  protected carryHost(): TransformNode | null {
    return this.hold ?? super.carryHost();
  }

  protected carryAnchor(): { x: number; y: number; z: number; columns: number; rows: number; cellX: number; cellZ: number } {
    if (this.hold) {
      return { x: 0, y: 0, z: 0, columns: 1, rows: 1, cellX: 0, cellZ: 0 };
    }
    return { x: -0.58, y: 1.4, z: 0, columns: 1, rows: 1, cellX: 0, cellZ: 0 };
  }

  protected clips(): AnimationClip[] {
    return [
      {
        id: 'repos',
        name: 'Idle',
        duration: 3.2,
        apply: (temps) => this.poserRepos(temps),
        release: () => this.reposerAgent(),
      },
      {
        id: 'attente',
        name: 'Queue',
        duration: 6.8,
        apply: (temps) => this.poserAttente(temps),
        release: () => this.reposerAgent(),
      },
      {
        id: 'gratte-tete',
        name: 'Scratch head',
        duration: 2.8,
        apply: (temps) => this.poserGratteTete(temps),
        release: () => this.reposerAgent(),
      },
      {
        id: 'gratte-mollet',
        name: 'Scratch calf',
        duration: 2.6,
        apply: (temps) => this.poserGratteMollet(temps),
        release: () => this.reposerAgent(),
      },
      {
        id: 'salut',
        name: 'Wave',
        duration: 1.8,
        apply: (temps) => this.poserSalut(temps),
        release: () => this.reposerAgent(),
      },
      {
        id: 'assis',
        name: 'Seated',
        duration: 5.2,
        apply: (temps) => this.poserAssis(temps),
        release: () => this.reposerGeste(),
      },
      {
        id: 'cafe',
        name: 'Coffee',
        duration: 4.2,
        apply: (temps) => this.poserCafe(temps),
        release: () => this.reposerGeste(),
      },
      {
        id: 'peur',
        name: 'Fear',
        duration: 1.6,
        apply: (temps) => this.poserPeur(temps),
        release: () => this.reposerGeste(),
      },
      {
        id: 'photo',
        name: 'Photo',
        duration: 2.8,
        apply: (temps) => this.poserPhoto(temps),
        release: () => this.reposerGeste(),
      },
    ];
  }

  protected unloadOffset(index: number, total: number): { x: number; z: number } {
    return { x: -1.15, z: (index - (total - 1) / 2) * 0.75 };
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
      mesh.outlineWidth = 0.02;
    }
  }

  /** The shared body, or a private copy used only while the agent is selected. */
  private spawnBody(scene: Scene, pool: boolean): void {
    if (!this.root) {
      return;
    }
    const before = new Set(this.root.getChildMeshes());
    this.build(scene, !pool);
    const prefix = `${this.id}-`;
    for (const mesh of this.root.getChildMeshes()) {
      if (before.has(mesh) || isHeldNode(mesh, this.id)) {
        continue;
      }
      const part = mesh.name.startsWith(prefix) ? mesh.name.slice(prefix.length) : mesh.name;
      const conceal = part === 'appareil' || part === 'flash';
      if (pool) {
        mesh.metadata = conceal
          ? { pool: true, unit: true, cutaway: part, concealed: true }
          : { pool: true, unit: true };
        mesh.isVisible = !this.isHighlighted && !conceal;
      } else {
        mesh.metadata = { outline: true };
        mesh.isVisible = !conceal;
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

  /** Shows or hides the camera. The shared copy and the selection stand-in stay in step. */
  private setPiece(part: 'appareil' | 'flash', shown: boolean): void {
    const root = this.root;
    if (!root) {
      return;
    }
    setPooledPartHidden(root.getScene(), this.id, part, !shown);
    const name = `${this.id}-${part}`;
    for (const mesh of root.getChildMeshes()) {
      if (mesh.name !== name) {
        continue;
      }
      const metadata = mesh.metadata as { pool?: boolean; outline?: boolean } | null;
      if (metadata?.pool) {
        mesh.metadata = { ...metadata, concealed: !shown };
        mesh.isVisible = shown && !this.isHighlighted;
      } else if (metadata?.outline) {
        mesh.isVisible = shown;
      }
    }
  }

  private replace<T extends string>(
    label: string,
    value: T,
    options: readonly { id: T }[],
    current: () => T,
    apply: (value: T) => void,
  ): this {
    const next = resolveOption(options, value, current(), label);
    if (next === current()) {
      return this;
    }
    apply(next);
    this.rebuild();
    return this;
  }

  private rebuild(): void {
    if (!this.root) {
      return;
    }
    const scene = this.root.getScene();
    this.holdCarriedDuringRebuild(() => {
      this.limbs = null;
      this.hold = null;
      for (const child of [...this.root!.getChildren()]) {
        if (isHeldNode(child, this.id)) {
          continue;
        }
        child.dispose(false, false);
      }
      this.surfaces = [];
      this.spawnBody(scene, true);
      if (this.root && this.isHighlighted) {
        this.applyHighlight(this.root, true);
      }
    });
  }

  private build(scene: Scene, outline = false): void {
    if (!this.root) {
      return;
    }
    const parts = new FigureParts(this.id, this.root, scene, this.surfaces, outline);
    const skin = parts.paint('skin', this.getSkinColor(), 0.08);
    const hair = parts.paint('hair', this.getHairColor(), 0.15);
    const look = OUTFITS[this.outfit];
    const top = parts.paint('top', look.top, 0.06);
    const bottom = parts.paint('bottom', look.bottom, 0.05);
    const shoe = parts.paint('shoe', look.shoe, 0.08);
    const eye = parts.paint('eye', '#1C1F24', 0.3);
    const sleeve = look.sleeve === 'long' ? top : skin;
    const body = CORPULENCE[this.corpulence];
    const torsoDepth = 0.2 * body.depth;
    const torsoWidth = look.torsoWidth * body.width;
    const torsoX = -(torsoDepth - 0.2) / 2;
    const pelvisDepth = 0.18 * body.depth;
    const pelvisWidth = 0.28 * body.width;
    const limb = body.membres;

    parts.box('pelvis', pelvisDepth, 0.16, pelvisWidth, -(pelvisDepth - 0.18) / 2, 0.9, 0, bottom);
    parts.box('torso', torsoDepth, look.torsoHeight, torsoWidth, torsoX, look.torsoY, 0, top);
    if (look.stripe) {
      const band = parts.paint('band', '#F4F6F8', 0.2);
      parts.box('stripe', 0.03, 0.07, torsoWidth + 0.02, torsoX - torsoDepth / 2 - 0.01, look.torsoY, 0, band);
    }
    parts.box('neck', 0.08 * limb, 0.08, 0.08 * body.width, 0, 1.48, 0, skin);
    parts.sphere('head', 0.25, 0, 1.64, 0, skin);
    parts.sphere('eye-left', 0.04, -0.14, 1.67, 0.045, eye);
    parts.sphere('eye-right', 0.04, -0.14, 1.67, -0.045, eye);
    addHair(parts, this.hair, hair);

    const leg = (side: string, z: number) => {
      const pivot = parts.pivot(side, 0, 0.86, z);
      parts.box(`${side}-thigh`, 0.12 * limb, 0.4, 0.12 * limb, 0, -0.2, 0, bottom, pivot);
      parts.box(`${side}-shin`, 0.11 * limb, 0.36, 0.11 * limb, 0, -0.54, 0, bottom, pivot);
      parts.box(`${side}-shoe`, 0.22, 0.08, 0.12 * limb, -0.03, -0.76, 0, shoe, pivot);
      return pivot;
    };
    const arm = (side: string, z: number) => {
      const pivot = parts.pivot(side, 0, 1.36, z);
      const upper = look.sleeve === 'short' ? top : sleeve;
      parts.box(`${side}-upper`, 0.09 * limb, 0.28, 0.09 * limb, 0, -0.14, 0, upper, pivot);
      parts.box(`${side}-forearm`, 0.08 * limb, 0.24, 0.08 * limb, 0, -0.38, 0, sleeve, pivot);
      parts.box(`${side}-hand`, 0.08 * limb, 0.08, 0.08 * limb, 0, -0.52, 0, skin, pivot);
      return pivot;
    };
    const hip = Math.max(0.08, pelvisWidth * 0.32);
    const shoulder = torsoWidth / 2 + 0.06;

    const rig = {
      leftLeg: leg('leg-left', hip),
      rightLeg: leg('leg-right', -hip),
      leftArm: arm('arm-left', shoulder),
      rightArm: arm('arm-right', -shoulder),
    };
    if (!outline) {
      this.limbs = rig;
      this.hold = parts.pivot('hold', this.holdPoint(), 1.4, 0);
    }
    const boitier = parts.paint('camera', '#1C2126', 0.25);
    const eclat = parts.paint('flash', '#F4E7C5', 0.2);
    parts.box('appareil', 0.14, 0.08, 0.06, -0.05, -0.5, 0, boitier, rig.rightArm);
    parts.box('flash', 0.04, 0.035, 0.02, -0.12, -0.46, 0.02, eclat, rig.rightArm);
    if (!outline) {
      this.poseArms(0);
    }
  }

  private holdPoint(): number {
    const depth = 0.2 * CORPULENCE[this.corpulence].depth;
    const front = -(depth - 0.2) / 2 - depth / 2;
    return Math.min(-0.58, front - 0.4);
  }

  /** Le bras monte sur le crâne et frotte. */
  private poserGratteTete(temps: number): void {
    const gratte = Math.sin(temps * 22);
    if (!this.limbs || this.getCarried().length > 0) {
      return;
    }
    this.limbs.rightArm.rotation.z = -2.9;
    this.limbs.rightArm.rotation.y = -0.55;
    this.limbs.rightArm.rotation.x = 0.25 + gratte * 0.28;
    this.limbs.leftArm.rotation.z = -0.2;
    this.limbs.leftLeg.rotation.z = 0.04;
    this.limbs.rightLeg.rotation.z = -0.04;
  }

  /** Le pied droit se lève et frotte l'arrière du mollet gauche. */
  private poserGratteMollet(temps: number): void {
    const gratte = Math.sin(temps * 16);
    if (!this.limbs || this.getCarried().length > 0) {
      return;
    }
    this.limbs.leftLeg.rotation.set(0, 0, 0.06);
    this.limbs.rightLeg.rotation.z = 1.25 + gratte * 0.16;
    this.limbs.rightLeg.rotation.x = 0.7;
    this.limbs.rightLeg.rotation.y = 0.35;
    this.limbs.leftArm.rotation.z = -0.35;
    this.limbs.rightArm.rotation.z = 0.2;
  }

  /** File d'attente : le poids passe d'un pied à l'autre, les bras restent bas. */
  private poserAttente(temps: number): void {
    const poids = Math.sin(temps * Math.PI * 2 / 3.4);
    const regard = Math.sin(temps * Math.PI * 2 / 6.8);
    if (this.limbs && this.getCarried().length === 0) {
      this.limbs.leftLeg.rotation.z = poids * 0.05;
      this.limbs.rightLeg.rotation.z = -poids * 0.04;
      this.limbs.leftArm.rotation.z = -0.12 + regard * 0.06;
      this.limbs.rightArm.rotation.z = -0.28;
      this.limbs.rightArm.rotation.x = 0.12;
    }
  }

  private poserRepos(temps: number): void {
    const cycle = Math.sin(temps * Math.PI * 2 / 1.6);
    if (this.limbs && this.getCarried().length === 0) {
      this.limbs.leftLeg.rotation.z = cycle * 0.22;
      this.limbs.rightLeg.rotation.z = -cycle * 0.18;
      this.limbs.leftArm.rotation.z = -cycle * 0.45;
      this.limbs.rightArm.rotation.z = cycle * 0.45;
    } else if (this.hold) {
      this.hold.position.y = 1.4 + cycle * 0.045;
    }
  }

  private poserSalut(temps: number): void {
    const wave = Math.sin(temps * Math.PI * 5);
    if (this.getCarried().length === 0 && this.limbs) {
      this.limbs.rightArm.rotation.z = -2.2;
      this.limbs.rightArm.rotation.x = wave * 0.55;
      return;
    }
    if (this.hold) {
      this.hold.rotation.z = wave * 0.22;
    }
  }

  private poserAssis(temps: number): void {
    const frappe = Math.sin(temps * 16) * 0.12;
    if (this.limbs && this.getCarried().length === 0) {
      this.limbs.leftLeg.rotation.z = -1.15;
      this.limbs.rightLeg.rotation.z = -1.15;
      this.limbs.leftArm.rotation.z = -1.15;
      this.limbs.rightArm.rotation.z = -1.15;
      this.limbs.leftArm.rotation.y = frappe;
      this.limbs.rightArm.rotation.y = -frappe;
    }
    this.raise(-0.34);
  }

  private poserCafe(temps: number): void {
    const gorgee = Math.sin(temps * Math.PI * 2 / 1.3);
    if (this.limbs && this.getCarried().length === 0) {
      this.limbs.rightArm.rotation.z = -2.2;
      this.limbs.rightArm.rotation.x = 0.35 + gorgee * 0.18;
      this.limbs.leftArm.rotation.z = -0.35;
    }
  }

  private poserPhoto(temps: number): void {
    const visee = Math.sin(temps * Math.PI * 2 / 1.3) * 0.05;
    if (this.limbs && this.getCarried().length === 0) {
      this.limbs.leftArm.rotation.z = -1.45;
      this.limbs.rightArm.rotation.z = -1.7;
      this.limbs.leftArm.rotation.y = 0.55;
      this.limbs.rightArm.rotation.y = -0.25 + visee;
      this.limbs.leftArm.rotation.x = -0.15;
      this.limbs.rightArm.rotation.x = 0.2;
    }
    const free = this.getCarried().length === 0;
    this.setPiece('appareil', free);
    this.setPiece('flash', free && Math.sin(temps * 22) > 0.72);
  }

  private poserPeur(temps: number): void {
    const tremble = Math.sin(temps * 24) * 0.05;
    if (this.limbs && this.getCarried().length === 0) {
      this.limbs.leftArm.rotation.z = -2.45;
      this.limbs.rightArm.rotation.z = -2.45;
      this.limbs.leftArm.rotation.y = 0.55;
      this.limbs.rightArm.rotation.y = -0.55;
    }
    this.tilt('x', -0.22 + tremble);
  }

  private reposerGeste(): void {
    this.reposerAgent();
    this.restorePose();
  }

  private reposerAgent(): void {
    if (this.limbs) {
      this.limbs.leftLeg.rotation.set(0, 0, 0);
      this.limbs.rightLeg.rotation.set(0, 0, 0);
      this.limbs.leftArm.rotation.set(0, 0, 0);
      this.limbs.rightArm.rotation.set(0, 0, 0);
    }
    if (this.hold) {
      this.hold.position.set(this.holdPoint(), 1.4, 0);
      this.hold.rotation.set(0, 0, 0);
    }
    this.setPiece('appareil', false);
    this.setPiece('flash', false);
    this.appliquerBras(0);
  }

  private poseArms(swing: number): void {
    if (this.isAnimationPlaying()) {
      return;
    }
    this.appliquerBras(swing);
  }

  private appliquerBras(swing: number): void {
    if (!this.limbs) {
      return;
    }
    if (this.getCarried().length > 0 || this.armReach >= 0) {
      const pose = this.armReach < 0 ? 1 : this.armReach;
      this.limbs.leftArm.rotation.z = -Math.PI / 2 * pose;
      this.limbs.rightArm.rotation.z = -Math.PI / 2 * pose;
      return;
    }
    this.limbs.leftArm.rotation.z = -swing * 0.7;
    this.limbs.rightArm.rotation.z = swing * 0.7;
  }
}

const OUTFITS: Record<AgentOutfit, {
  top: string;
  bottom: string;
  shoe: string;
  sleeve: 'long' | 'short';
  torsoHeight: number;
  torsoWidth: number;
  torsoY: number;
  stripe: boolean;
}> = {
  travail: { top: '#2A4B7C', bottom: '#1C3358', shoe: '#1A1D21', sleeve: 'long', torsoHeight: 0.5, torsoWidth: 0.36, torsoY: 1.18, stripe: false },
  visible: { top: '#F2C200', bottom: '#2A3036', shoe: '#1A1D21', sleeve: 'long', torsoHeight: 0.48, torsoWidth: 0.38, torsoY: 1.18, stripe: true },
  chemise: { top: '#F3F0E8', bottom: '#2C333A', shoe: '#4A3728', sleeve: 'short', torsoHeight: 0.46, torsoWidth: 0.34, torsoY: 1.2, stripe: false },
  blouse: { top: '#F7F4EE', bottom: '#3D4A57', shoe: '#1A1D21', sleeve: 'long', torsoHeight: 0.7, torsoWidth: 0.4, torsoY: 1.08, stripe: false },
};

const SPHERE_SEGMENTS = 4;

class FigureParts {
  constructor(
    readonly id: string,
    readonly parent: TransformNode,
    readonly scene: Scene,
    readonly surfaces: StandardMaterial[],
    private readonly outline = false,
  ) {}

  paint(suffix: string, color: string, specular: number): StandardMaterial {
    void specular;
    return sharedMaterial(this.scene, color, materialHint(suffix));
  }

  /** Reuses the pivot while drawing a selection outline, so the limbs keep moving. */
  pivot(name: string, x: number, y: number, z: number): TransformNode {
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
    const mesh = MeshBuilder.CreateBox(`${this.id}-${name}`, { width: 1, height: 1, depth: 1 }, this.scene);
    mesh.parent = parent;
    mesh.position.set(x, y, z);
    mesh.scaling.set(width, height, depth);
    mesh.material = surface;
    return mesh;
  }

  sphere(
    name: string,
    diameter: number,
    x: number,
    y: number,
    z: number,
    surface: StandardMaterial,
    squashY = 1,
  ): Mesh {
    const mesh = MeshBuilder.CreateSphere(`${this.id}-${name}`, {
      diameter: 1,
      segments: SPHERE_SEGMENTS,
    }, this.scene);
    mesh.parent = this.parent;
    mesh.position.set(x, y, z);
    mesh.scaling.set(diameter, diameter * squashY, diameter);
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

function addHair(parts: FigureParts, style: AgentHair, hair: StandardMaterial): void {
  switch (style) {
    case 'court':
      parts.sphere('hair-cap', 0.27, 0.02, 1.76, 0, hair, 0.45);
      break;
    case 'long':
      parts.box('hair-back', 0.08, 0.42, 0.24, 0.1, 1.48, 0, hair);
      parts.box('hair-left', 0.08, 0.32, 0.06, 0.02, 1.5, 0.13, hair);
      parts.box('hair-right', 0.08, 0.32, 0.06, 0.02, 1.5, -0.13, hair);
      break;
    case 'chignon':
      parts.sphere('hair-cap', 0.26, 0.02, 1.76, 0, hair, 0.42);
      parts.sphere('hair-bun', 0.12, 0.1, 1.8, 0, hair);
      break;
    case 'boucles':
      parts.sphere('curl-top', 0.1, 0, 1.78, 0, hair);
      parts.sphere('curl-front-left', 0.09, -0.06, 1.74, 0.09, hair);
      parts.sphere('curl-front-right', 0.09, -0.06, 1.74, -0.09, hair);
      parts.sphere('curl-back-left', 0.09, 0.08, 1.72, 0.08, hair);
      parts.sphere('curl-back-right', 0.09, 0.08, 1.72, -0.08, hair);
      parts.sphere('curl-back', 0.09, 0.1, 1.7, 0, hair);
      break;
    case 'chauve':
      break;
  }
}

function colorOf<T extends string>(options: readonly { id: T; color: string }[], id: T): string {
  return options.find((entry) => entry.id === id)?.color ?? '#888888';
}

function resolveOption<T extends string>(
  options: readonly { id: T }[],
  value: T | undefined,
  fallback: T,
  label: string,
): T {
  const picked = value ?? fallback;
  if (!options.some((entry) => entry.id === picked)) {
    throw new Error(`Unknown agent ${label} "${picked}".`);
  }
  return picked;
}
