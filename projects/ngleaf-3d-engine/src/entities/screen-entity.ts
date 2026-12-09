import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import '@babylonjs/core/Rendering/outlineRenderer';
import { Scene } from '@babylonjs/core/scene';
import { AbstractEntity, EntityMetadataOptions, isHeldNode } from './abstract-entity';
import { AnimationClip } from './animation-command';
import { Vec3 } from './vec3';

export const SCREEN_KINDS = [
  { id: 'ordinateur', label: 'Computer' },
  { id: 'poster', label: 'Poster' },
  { id: 'hologramme', label: 'Hologram' },
] as const;

export type ScreenKind = (typeof SCREEN_KINDS)[number]['id'];

export interface ScreenEntityOptions extends EntityMetadataOptions {
  id?: string;
  name?: string;
  kind?: ScreenKind;
  text?: string;
  fontSize?: number;
  ink?: string;
  /** Largeur de la dalle, en mètres. Sinon celle du type. */
  width?: number;
  /** Hauteur de la dalle, en mètres. Sinon celle du type. */
  height?: number;
  /** Couleur de background. Sinon celle du type. */
  background?: string;
  position?: Vec3;
  rotation?: Vec3;
}

const DEFAULT_KIND: ScreenKind = 'ordinateur';
const DEFAULT_TEXT = 'Texte';
const DEFAULT_SIZE = 42;
const MIN_SIZE = 12;
const MAX_SIZE = 120;
const MIN_LARGEUR = 0.3;
const MAX_LARGEUR = 8;
const MIN_HAUTEUR = 0.2;
const MAX_HAUTEUR = 4.5;

export class ScreenEntity extends AbstractEntity {
  private name: string;
  private kind: ScreenKind;
  private text: string;
  private fontSize: number;
  private ink: string;
  private width: number | undefined;
  private height: number | undefined;
  private background: string | undefined;
  private root: TransformNode | null = null;
  private surfaces: StandardMaterial[] = [];
  private texture: DynamicTexture | null = null;
  private dalle: Mesh | null = null;
  private encreMateriau: StandardMaterial | null = null;

  constructor(options: ScreenEntityOptions = {}) {
    super(options);
    this.kind = resolveKind(options.kind);
    this.text = options.text ?? DEFAULT_TEXT;
    this.fontSize = clampSize(options.fontSize ?? DEFAULT_SIZE);
    this.ink = normalizeHex(options.ink ?? defaultInk(this.kind));
    this.width = finiteOrUndefined(options.width);
    this.height = finiteOrUndefined(options.height);
    this.background = options.background ? normalizeHex(options.background, defaultFond(this.kind)) : undefined;
    this.name = options.name?.trim() || kindLabel(this.kind);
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

  getKind(): ScreenKind {
    return this.kind;
  }

  setKind(kind: ScreenKind): this {
    const next = resolveKind(kind);
    if (next === this.kind) {
      return this;
    }
    this.kind = next;
    this.width = undefined;
    this.height = undefined;
    this.background = undefined;
    this.rebuild();
    return this;
  }

  getText(): string {
    return this.text;
  }

  setText(text: string): this {
    this.text = text;
    if (!this.isAnimationPlaying()) {
      this.peindre({ alpha: 1 });
    }
    return this;
  }

  getFontSize(): number {
    return this.fontSize;
  }

  setFontSize(fontSize: number): this {
    this.fontSize = clampSize(fontSize);
    if (!this.isAnimationPlaying()) {
      this.peindre({ alpha: 1 });
    }
    return this;
  }

  getInk(): string {
    return this.ink;
  }

  setInk(ink: string): this {
    this.ink = normalizeHex(ink);
    if (!this.isAnimationPlaying()) {
      this.peindre({ alpha: 1 });
    }
    return this;
  }

  /** Largeur de la dalle, en mètres. */
  getWidth(): number {
    return this.largeurDalle();
  }

  setWidth(width: number): this {
    const next = clampRange(width, MIN_LARGEUR, MAX_LARGEUR, this.largeurDalle());
    if (next === this.width) {
      return this;
    }
    this.width = next;
    this.rebuild();
    return this;
  }

  /** Hauteur de la dalle, en mètres. */
  getHeight(): number {
    return this.hauteurDalle();
  }

  setHeight(height: number): this {
    const next = clampRange(height, MIN_HAUTEUR, MAX_HAUTEUR, this.hauteurDalle());
    if (next === this.height) {
      return this;
    }
    this.height = next;
    this.rebuild();
    return this;
  }

  /** Couleur de background de la dalle. */
  getBackground(): string {
    return this.background ?? defaultFond(this.kind);
  }

  setBackground(background: string): this {
    const next = normalizeHex(background, this.getBackground());
    if (next === this.background) {
      return this;
    }
    this.background = next;
    if (!this.isAnimationPlaying()) {
      this.peindre({ alpha: 1 });
    }
    return this;
  }

  protected createNode(scene: Scene): TransformNode {
    this.root = new TransformNode(this.id, scene);
    this.build(scene);
    return this.root;
  }

  protected onDetached(): void {
    this.texture?.dispose();
    this.texture = null;
    this.dalle = null;
    this.encreMateriau = null;
    this.root = null;
    this.surfaces = [];
    super.onDetached();
  }

  protected clips(): AnimationClip[] {
    return [
      {
        id: 'defilement',
        name: 'Scroll',
        duration: 6,
        apply: (temps) => this.peindre({ defilement: temps / 6, alpha: 1 }),
        release: () => this.peindre({ alpha: 1 }),
      },
      {
        id: 'scintillement',
        name: 'Flicker',
        duration: 2,
        apply: (temps) => {
          const allume = Math.sin(temps * 36) > -0.35;
          this.peindre({ alpha: allume ? 1 : 0.18 });
        },
        release: () => this.peindre({ alpha: 1 }),
      },
      {
        id: 'frappe',
        name: 'Typing',
        duration: 4.5,
        apply: (temps) => this.peindre({ revela: temps / 4.5, alpha: 1 }),
        release: () => this.peindre({ alpha: 1 }),
      },
      {
        id: 'balayage',
        name: 'Sweep',
        duration: 2.8,
        apply: (temps) => this.peindre({ balayage: (temps / 2.8) % 1, alpha: 1 }),
        release: () => this.peindre({ alpha: 1 }),
      },
    ];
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
      this.texture?.dispose();
      this.texture = null;
      this.dalle = null;
      this.encreMateriau = null;
      for (const child of [...this.root!.getChildren()]) {
        if (isHeldNode(child, this.id)) {
          continue;
        }
        child.dispose(false, false);
      }
      for (const surface of this.surfaces) {
        surface.dispose();
      }
      this.surfaces = [];
      this.build(scene);
      if (this.root && this.isHighlighted) {
        this.applyHighlight(this.root, true);
      }
    });
  }

  private largeurDalle(): number {
    return clampRange(this.width ?? formatOf(this.kind).width, MIN_LARGEUR, MAX_LARGEUR, formatOf(this.kind).width);
  }

  private hauteurDalle(): number {
    return clampRange(this.height ?? formatOf(this.kind).height, MIN_HAUTEUR, MAX_HAUTEUR, formatOf(this.kind).height);
  }

  private formatActuel(): Format {
    const base = formatOf(this.kind);
    const width = this.largeurDalle();
    const height = this.hauteurDalle();
    const textureX = Math.round(Math.min(2048, Math.max(512, width * 480)));
    const textureY = Math.round(Math.min(2048, Math.max(256, textureX * (height / width))));
    return { width, height, textureX, textureY: textureY || base.textureY };
  }

  private build(scene: Scene): void {
    if (!this.root) {
      return;
    }
    const format = this.formatActuel();
    const texture = new DynamicTexture(`${this.id}-text`, { width: format.textureX, height: format.textureY }, scene, false);
    texture.hasAlpha = this.kind === 'hologramme';
    this.texture = texture;
    const ink = new StandardMaterial(`${this.id}-ink`, scene);
    ink.diffuseTexture = texture;
    ink.emissiveTexture = texture;
    ink.opacityTexture = this.kind === 'hologramme' ? texture : null;
    ink.diffuseColor = Color3.White();
    ink.emissiveColor = new Color3(0.45, 0.45, 0.45);
    ink.specularColor = Color3.Black();
    ink.backFaceCulling = this.kind !== 'hologramme';
    this.surfaces.push(ink);
    this.encreMateriau = ink;

    if (this.kind === 'ordinateur') {
      this.buildOrdinateur(scene, format, ink);
    } else if (this.kind === 'poster') {
      this.buildPoster(scene, format, ink);
    } else {
      this.buildHologramme(scene, format, ink);
    }
    this.peindre({ alpha: 1 });
  }

  private buildOrdinateur(scene: Scene, format: Format, ink: StandardMaterial): void {
    const coque = this.paint('coque', '#1C2126', 0.2);
    const pied = this.paint('pied', '#2A3036', 0.16);
    const dalle = MeshBuilder.CreatePlane(`${this.id}-dalle`, { width: format.width, height: format.height }, scene);
    dalle.parent = this.root;
    dalle.position.set(0, 1.15, 0.04);
    dalle.rotation.y = Math.PI;
    dalle.material = ink;
    this.dalle = dalle;
    this.box('cadre', format.width + 0.08, format.height + 0.08, 0.05, 0, 1.15, 0, coque);
    this.box('pied', 0.08, 0.86, 0.08, 0, 0.49, 0, pied);
    this.box('socle', 0.36, 0.06, 0.26, 0, 0.03, 0, pied);
  }

  private buildPoster(scene: Scene, format: Format, ink: StandardMaterial): void {
    const cadre = this.paint('cadre', '#4A3728', 0.08);
    const dalle = MeshBuilder.CreatePlane(`${this.id}-dalle`, { width: format.width, height: format.height }, scene);
    dalle.parent = this.root;
    dalle.position.set(0, 0, 0.06);
    dalle.rotation.y = Math.PI;
    dalle.material = ink;
    this.dalle = dalle;
    this.box('planche', format.width + 0.08, format.height + 0.08, 0.04, 0, 0, 0, cadre);
  }

  private buildHologramme(scene: Scene, format: Format, ink: StandardMaterial): void {
    const lueur = this.paint('lueur', '#1F7A8C', 0.4);
    lueur.emissiveColor = new Color3(0.15, 0.7, 0.75);
    const dalle = MeshBuilder.CreatePlane(`${this.id}-dalle`, { width: format.width, height: format.height }, scene);
    dalle.parent = this.root;
    dalle.position.set(0, 1.35, 0);
    dalle.rotation.y = Math.PI;
    dalle.material = ink;
    this.dalle = dalle;
    this.box('socle', 0.7, 0.06, 0.4, 0, 0.04, 0, lueur);
    this.box('rayon-gauche', 0.02, 1.1, 0.02, -0.22, 0.6, 0, lueur);
    this.box('rayon-droit', 0.02, 1.1, 0.02, 0.22, 0.6, 0, lueur);
  }

  private peindre(etat: { defilement?: number; revela?: number; balayage?: number; alpha: number }): void {
    const texture = this.texture;
    const materiau = this.encreMateriau;
    if (!texture || !materiau) {
      return;
    }
    const size = texture.getSize();
    const ctx = texture.getContext() as CanvasRenderingContext2D;
    const width = size.width;
    const height = size.height;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = this.getBackground();
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = this.ink;
    ctx.textBaseline = 'top';
    ctx.font = `${Math.round(this.fontSize)}px Segoe UI, Arial, sans-serif`;
    const marge = 36;
    const interligne = this.fontSize * 1.28;
    if (etat.defilement !== undefined) {
      const message = this.text.replace(/\s*\n\s*/g, '    ').trim() || ' ';
      const span = ctx.measureText(message).width + 80;
      const decalage = (etat.defilement % 1) * span;
      const y = height / 2 - this.fontSize / 2;
      ctx.fillText(message, marge - decalage, y);
      ctx.fillText(message, marge - decalage + span, y);
    } else {
      const visible = etat.revela === undefined ? this.text : this.text.slice(0, Math.round(this.text.length * etat.revela));
      const lignes = couper(ctx, visible, width - marge * 2);
      let y = marge;
      for (const ligne of lignes) {
        ctx.fillText(ligne, marge, y);
        y += interligne;
      }
    }
    if (etat.balayage !== undefined) {
      const y = etat.balayage * height;
      ctx.fillStyle = this.kind === 'hologramme' ? 'rgba(180, 255, 245, 0.45)' : 'rgba(255, 255, 255, 0.28)';
      ctx.fillRect(0, y, width, Math.max(8, height * 0.04));
    }
    texture.update();
    materiau.alpha = this.kind === 'hologramme' ? 0.55 + etat.alpha * 0.45 : etat.alpha;
    if (this.dalle) {
      this.dalle.visibility = etat.alpha < 0.25 ? 0.35 : 1;
    }
  }

  private paint(suffix: string, color: string, specular: number): StandardMaterial {
    const surface = new StandardMaterial(`${this.id}-${suffix}`, this.root!.getScene());
    surface.diffuseColor = Color3.FromHexString(color);
    surface.specularColor = new Color3(specular, specular, specular);
    this.surfaces.push(surface);
    return surface;
  }

  private box(
    name: string,
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
    surface: StandardMaterial,
  ): Mesh {
    const mesh = MeshBuilder.CreateBox(`${this.id}-${name}`, { width, height, depth }, this.root!.getScene());
    mesh.parent = this.root;
    mesh.position.set(x, y, z);
    mesh.material = surface;
    return mesh;
  }
}

interface Format {
  width: number;
  height: number;
  textureX: number;
  textureY: number;
}

function formatOf(kind: ScreenKind): Format {
  if (kind === 'poster') {
    return { width: 1.15, height: 1.6, textureX: 720, textureY: 1024 };
  }
  if (kind === 'hologramme') {
    return { width: 1.5, height: 0.85, textureX: 1024, textureY: 576 };
  }
  return { width: 0.72, height: 0.46, textureX: 1024, textureY: 640 };
}

function defaultFond(kind: ScreenKind): string {
  if (kind === 'poster') {
    return '#F3EDE2';
  }
  if (kind === 'hologramme') {
    return '#082830';
  }
  return '#071018';
}

function defaultInk(kind: ScreenKind): string {
  if (kind === 'poster') {
    return '#1C2430';
  }
  if (kind === 'hologramme') {
    return '#9AF6EA';
  }
  return '#D6FFE8';
}

function kindLabel(kind: ScreenKind): string {
  return SCREEN_KINDS.find((entry) => entry.id === kind)?.label ?? 'Écran';
}

function resolveKind(value: ScreenKind | undefined): ScreenKind {
  const kind = value ?? DEFAULT_KIND;
  if (!SCREEN_KINDS.some((entry) => entry.id === kind)) {
    throw new Error(`Unknown screen kind "${kind}".`);
  }
  return kind;
}

function clampSize(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_SIZE;
  }
  return Math.min(MAX_SIZE, Math.max(MIN_SIZE, value));
}

function normalizeHex(value: string, fallback = '#D6FFE8'): string {
  const hex = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(hex)) {
    return hex.toUpperCase();
  }
  return fallback;
}

function clampRange(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
}

function finiteOrUndefined(value: number | undefined): number | undefined {
  return value !== undefined && Number.isFinite(value) ? value : undefined;
}

function couper(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const resultat: string[] = [];
  for (const paragraphe of text.split('\n')) {
    const mots = paragraphe.split(/\s+/).filter((mot) => mot.length > 0);
    if (mots.length === 0) {
      resultat.push('');
      continue;
    }
    let ligne = '';
    for (const mot of mots) {
      const essai = ligne ? `${ligne} ${mot}` : mot;
      if (ligne && ctx.measureText(essai).width > width) {
        resultat.push(ligne);
        ligne = mot;
      } else {
        ligne = essai;
      }
    }
    resultat.push(ligne);
  }
  return resultat;
}
