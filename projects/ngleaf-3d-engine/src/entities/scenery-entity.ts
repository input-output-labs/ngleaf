import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { AbstractEntity, EntityMetadataOptions } from './abstract-entity';
import { geometryKey, meshLocalMatrix } from './batch-thin';
import { AnimationClip } from './animation-command';
import { materialHint, sharedMaterial } from './scene-palette';
import { Vec3 } from './vec3';

export const SCENERY_KINDS = [
  'arbre', 'sapin', 'arbuste', 'haie', 'fleurs',
  'cactus', 'rocher', 'rocher-clair', 'buisson-sec', 'dune', 'bois-mort',
  'palmier', 'parasol', 'parasol-bleu', 'parasol-jaune', 'coquillage', 'coquillage-rose', 'barque', 'serviette', 'serviette-rouge',
  'immeuble', 'immeuble-brique', 'tour', 'tour-brique',
  'lampadaire', 'banc', 'voiture', 'voiture-rouge', 'voiture-sombre', 'haie-ville',
  'meule', 'cloture', 'tronc', 'champignon', 'champ',
  'vache', 'puits', 'epouvantail',
  'fougere', 'souche', 'mousse',
  'cactus-tonneau', 'tente', 'crane',
  'bouee', 'chateau-sable', 'planche',
  'poubelle', 'panneau', 'borne',
] as const;

export type SceneryKind = (typeof SCENERY_KINDS)[number];

export interface SceneryProp {
  kind: SceneryKind;
  x: number;
  z: number;
  yaw: number;
  scale: number;
}

export interface SceneryEntityOptions extends EntityMetadataOptions {
  id?: string;
  name?: string;
  props?: SceneryProp[];
  position?: Vec3;
  rotation?: Vec3;
}

const SCENERY_SIZE: Record<SceneryKind, { width: number; depth: number }> = {
  arbre: { width: 5, depth: 5 },
  sapin: { width: 3.4, depth: 3.4 },
  arbuste: { width: 1.8, depth: 1.8 },
  haie: { width: 4.4, depth: 1.2 },
  fleurs: { width: 2, depth: 1.4 },
  cactus: { width: 1.8, depth: 1.8 },
  rocher: { width: 1.5, depth: 1.3 },
  'rocher-clair': { width: 1.3, depth: 1.2 },
  'buisson-sec': { width: 1.6, depth: 1.6 },
  dune: { width: 8.5, depth: 6 },
  'bois-mort': { width: 1.4, depth: 1.2 },
  palmier: { width: 4.2, depth: 4.2 },
  parasol: { width: 2.4, depth: 2.4 },
  'parasol-bleu': { width: 2.4, depth: 2.4 },
  'parasol-jaune': { width: 2.4, depth: 2.4 },
  coquillage: { width: 0.5, depth: 0.5 },
  'coquillage-rose': { width: 0.5, depth: 0.5 },
  barque: { width: 3.2, depth: 1.5 },
  serviette: { width: 1.7, depth: 0.9 },
  'serviette-rouge': { width: 1.7, depth: 0.9 },
  immeuble: { width: 9, depth: 11 },
  'immeuble-brique': { width: 9, depth: 11 },
  tour: { width: 8, depth: 8 },
  'tour-brique': { width: 8, depth: 8 },
  lampadaire: { width: 0.8, depth: 0.8 },
  banc: { width: 1.8, depth: 0.8 },
  voiture: { width: 4.6, depth: 2.1 },
  'voiture-rouge': { width: 4.6, depth: 2.1 },
  'voiture-sombre': { width: 4.6, depth: 2.1 },
  'haie-ville': { width: 3.4, depth: 1 },
  meule: { width: 2, depth: 1.5 },
  cloture: { width: 3.6, depth: 0.6 },
  tronc: { width: 3.2, depth: 0.9 },
  champignon: { width: 0.6, depth: 0.6 },
  champ: { width: 8.2, depth: 5.2 },
  vache: { width: 2.2, depth: 1.2 },
  puits: { width: 1.8, depth: 1.8 },
  epouvantail: { width: 1.6, depth: 0.6 },
  fougere: { width: 1.3, depth: 1.3 },
  souche: { width: 1.2, depth: 1.2 },
  mousse: { width: 1.5, depth: 1.3 },
  'cactus-tonneau': { width: 1.5, depth: 1.5 },
  tente: { width: 2.6, depth: 2.6 },
  crane: { width: 1.3, depth: 0.9 },
  bouee: { width: 1, depth: 1 },
  'chateau-sable': { width: 1.4, depth: 1.4 },
  planche: { width: 2.2, depth: 0.7 },
  poubelle: { width: 0.8, depth: 0.8 },
  panneau: { width: 1.3, depth: 0.4 },
  borne: { width: 0.6, depth: 0.6 },
};

export function scenerySize(kind: SceneryKind): { width: number; depth: number } {
  return SCENERY_SIZE[kind];
}

export class SceneryEntity extends AbstractEntity {
  private readonly name: string;
  private readonly props: SceneryProp[];

  constructor(options: SceneryEntityOptions = {}) {
    super(options);
    this.name = options.name?.trim() || 'Environnement';
    this.props = (options.props ?? []).map(normalizeProp);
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

  getProps(): readonly SceneryProp[] {
    return this.props;
  }

  protected createNode(scene: Scene): TransformNode {
    const root = new TransformNode(this.id, scene);
    for (const [kind, list] of groupProps(this.props)) {
      const kit = new Kit(`${this.id}-${kind}`, scene);
      buildKind(kit, kind);
      kit.finish(root, list.map(propMatrix));
    }
    return root;
  }

  protected clips(): AnimationClip[] {
    return [{
      id: 'vent',
      name: 'Wind',
      duration: 4,
      apply: (temps) => this.tilt('z', Math.sin(temps * Math.PI * 2 / 4) * 0.05),
      release: () => this.restorePose(),
    }];
  }
}

function groupProps(props: readonly SceneryProp[]): Map<SceneryKind, SceneryProp[]> {
  const groups = new Map<SceneryKind, SceneryProp[]>();
  for (const prop of props) {
    const list = groups.get(prop.kind);
    if (list) {
      list.push(prop);
    } else {
      groups.set(prop.kind, [prop]);
    }
  }
  return groups;
}

function propMatrix(prop: SceneryProp): Matrix {
  return Matrix.Compose(
    new Vector3(prop.scale, prop.scale, prop.scale),
    Quaternion.RotationYawPitchRoll(prop.yaw, 0, 0),
    new Vector3(prop.x, 0, prop.z),
  );
}

function normalizeProp(prop: SceneryProp): SceneryProp {
  if (!SCENERY_KINDS.includes(prop.kind)) {
    throw new Error(`Unknown scenery kind "${prop.kind}".`);
  }
  if (![prop.x, prop.z, prop.yaw, prop.scale].every(Number.isFinite) || !(prop.scale > 0)) {
    throw new Error('A scenery prop needs finite coordinates and a positive scale.');
  }
  return { kind: prop.kind, x: prop.x, z: prop.z, yaw: prop.yaw, scale: prop.scale };
}

interface Spin {
  x?: number;
  y?: number;
  z?: number;
}

class Kit {
  private readonly meshes: Mesh[] = [];
  private index = 0;

  constructor(
    private readonly id: string,
    private readonly scene: Scene,
  ) {}

  paint(suffix: string, color: string, specular = 0.05, glow = 0): StandardMaterial {
    void specular;
    return sharedMaterial(this.scene, color, materialHint(suffix, glow));
  }

  box(name: string, width: number, height: number, depth: number, x: number, y: number, z: number, surface: StandardMaterial, rotation?: Spin): void {
    const mesh = MeshBuilder.CreateBox(this.next(name), { width, height, depth }, this.scene);
    this.place(mesh, x, y, z, rotation);
    mesh.material = surface;
  }

  cyl(name: string, diameter: number, height: number, x: number, y: number, z: number, surface: StandardMaterial, rotation?: Spin, diameterTop?: number): void {
    const mesh = MeshBuilder.CreateCylinder(this.next(name), {
      diameterTop: diameterTop ?? diameter,
      diameterBottom: diameter,
      height,
      tessellation: 8,
    }, this.scene);
    this.place(mesh, x, y, z, rotation);
    mesh.material = surface;
  }

  sphere(name: string, diameter: number, x: number, y: number, z: number, surface: StandardMaterial, scale?: Vector3): void {
    const mesh = MeshBuilder.CreateSphere(this.next(name), { diameter, segments: 4 }, this.scene);
    mesh.position.set(x, y, z);
    if (scale) {
      mesh.scaling.copyFrom(scale);
    }
    mesh.material = surface;
    this.meshes.push(mesh);
  }

  finish(parent: TransformNode, matrices: Matrix[]): void {
    if (matrices.length === 0 || this.meshes.length === 0) {
      return;
    }
    const groups = new Map<string, Mesh[]>();
    for (const mesh of this.meshes) {
      const key = geometryKey(mesh);
      if (!key) {
        mesh.dispose(false, false);
        continue;
      }
      const list = groups.get(key);
      if (list) {
        list.push(mesh);
      } else {
        groups.set(key, [mesh]);
      }
    }
    for (const list of groups.values()) {
      const source = list[0];
      const locals = list.map(meshLocalMatrix);
      const instances: Matrix[] = [];
      for (const prop of matrices) {
        for (const local of locals) {
          instances.push(local.multiply(prop));
        }
      }
      source.parent = parent;
      source.position.set(0, 0, 0);
      source.rotation.set(0, 0, 0);
      source.rotationQuaternion = null;
      source.scaling.set(1, 1, 1);
      source.isPickable = false;
      source.alwaysSelectAsActiveMesh = true;
      source.thinInstanceAdd(instances, true);
      source.thinInstanceRefreshBoundingInfo(false);
      for (let index = 1; index < list.length; index += 1) {
        list[index].dispose(false, false);
      }
    }
  }

  private place(mesh: Mesh, x: number, y: number, z: number, rotation?: Spin): void {
    mesh.position.set(x, y, z);
    if (rotation) {
      mesh.rotation.set(rotation.x ?? 0, rotation.y ?? 0, rotation.z ?? 0);
    }
    this.meshes.push(mesh);
  }

  private next(name: string): string {
    this.index += 1;
    return `${this.id}-${name}-${this.index}`;
  }
}

function buildKind(kit: Kit, kind: SceneryKind): void {
  switch (kind) {
    case 'arbre':
      buildTree(kit);
      return;
    case 'sapin':
      buildFir(kit);
      return;
    case 'arbuste':
      buildShrub(kit);
      return;
    case 'haie':
      buildHedge(kit, 4, 1.15, 0.75, '#2F6B3A', '#4C8C4A');
      return;
    case 'fleurs':
      buildFlowers(kit);
      return;
    case 'cactus':
      buildCactus(kit);
      return;
    case 'rocher':
      buildRock(kit, '#A89070');
      return;
    case 'rocher-clair':
      buildRock(kit, '#C4A574');
      return;
    case 'buisson-sec':
      buildDryBush(kit);
      return;
    case 'dune':
      buildDune(kit);
      return;
    case 'bois-mort':
      buildDeadTree(kit);
      return;
    case 'palmier':
      buildPalm(kit);
      return;
    case 'parasol':
      buildParasol(kit, '#E24B4B');
      return;
    case 'parasol-bleu':
      buildParasol(kit, '#3A7BD5');
      return;
    case 'parasol-jaune':
      buildParasol(kit, '#F0C400');
      return;
    case 'coquillage':
      buildShell(kit, '#F7F1E6');
      return;
    case 'coquillage-rose':
      buildShell(kit, '#F0C2C8');
      return;
    case 'barque':
      buildBoat(kit);
      return;
    case 'serviette':
      buildTowel(kit, '#3A7BD5');
      return;
    case 'serviette-rouge':
      buildTowel(kit, '#E24B4B');
      return;
    case 'immeuble':
      buildBlock(kit, '#C5C1B6', '#8E8A82', 8, 10, 3);
      return;
    case 'immeuble-brique':
      buildBlock(kit, '#A45C49', '#6E3E34', 8, 10, 3);
      return;
    case 'tour':
      buildBlock(kit, '#C5C1B6', '#8E8A82', 7, 7, 7);
      return;
    case 'tour-brique':
      buildBlock(kit, '#A45C49', '#6E3E34', 7, 7, 7);
      return;
    case 'lampadaire':
      buildLamp(kit);
      return;
    case 'banc':
      buildBench(kit);
      return;
    case 'voiture':
      buildCar(kit, '#F4F1EA');
      return;
    case 'voiture-rouge':
      buildCar(kit, '#B42318');
      return;
    case 'voiture-sombre':
      buildCar(kit, '#2C333A');
      return;
    case 'haie-ville':
      buildHedge(kit, 3.2, 0.95, 0.7, '#245C32', '#3E7A45');
      return;
    case 'meule':
      buildHay(kit);
      return;
    case 'cloture':
      buildFence(kit);
      return;
    case 'tronc':
      buildLog(kit);
      return;
    case 'champignon':
      buildMushroom(kit);
      return;
    case 'champ':
      buildField(kit);
      return;
    case 'vache':
      buildCow(kit);
      return;
    case 'puits':
      buildWell(kit);
      return;
    case 'epouvantail':
      buildScarecrow(kit);
      return;
    case 'fougere':
      buildFern(kit);
      return;
    case 'souche':
      buildStump(kit);
      return;
    case 'mousse':
      buildMoss(kit);
      return;
    case 'cactus-tonneau':
      buildBarrelCactus(kit);
      return;
    case 'tente':
      buildTent(kit);
      return;
    case 'crane':
      buildSkull(kit);
      return;
    case 'bouee':
      buildBuoy(kit);
      return;
    case 'chateau-sable':
      buildSandcastle(kit);
      return;
    case 'planche':
      buildSurfboard(kit);
      return;
    case 'poubelle':
      buildBin(kit);
      return;
    case 'panneau':
      buildSign(kit);
      return;
    case 'borne':
      buildHydrant(kit);
      return;
    default: {
      const unknown: never = kind;
      throw new Error(`Unknown scenery kind "${unknown}".`);
    }
  }
}

function buildTree(kit: Kit): void {
  const bark = kit.paint('bark', '#6B4423', 0.05);
  const leaf = kit.paint('leaf', '#3E7A45', 0.04);
  const light = kit.paint('light', '#5C9A55', 0.04);
  kit.cyl('trunk', 0.28, 2.1, 0, 1.05, 0, bark);
  kit.sphere('crown', 2.3, 0, 2.7, 0, leaf);
  kit.sphere('left', 1.5, -0.7, 2.5, 0.3, light);
  kit.sphere('right', 1.3, 0.6, 3.1, -0.2, light);
}

function buildFir(kit: Kit): void {
  const bark = kit.paint('bark', '#5C4030', 0.05);
  const dark = kit.paint('dark', '#1E4D32', 0.04);
  const mid = kit.paint('mid', '#2F6B45', 0.04);
  kit.cyl('trunk', 0.22, 0.7, 0, 0.35, 0, bark);
  kit.cyl('low', 2.3, 1.5, 0, 1.35, 0, dark, undefined, 0);
  kit.cyl('mid', 1.7, 1.3, 0, 2.35, 0, mid, undefined, 0);
  kit.cyl('top', 1.05, 1.15, 0, 3.3, 0, dark, undefined, 0);
}

function buildShrub(kit: Kit): void {
  const leaf = kit.paint('leaf', '#3F8F4A', 0.04);
  const dark = kit.paint('dark', '#2A6B38', 0.04);
  kit.sphere('a', 0.9, 0, 0.45, 0, leaf);
  kit.sphere('b', 0.7, -0.35, 0.4, 0.15, dark);
  kit.sphere('c', 0.65, 0.32, 0.42, -0.12, leaf);
}

function buildHedge(kit: Kit, width: number, height: number, depth: number, body: string, crest: string): void {
  const leaf = kit.paint('leaf', body, 0.04);
  const top = kit.paint('top', crest, 0.04);
  kit.box('body', width, height, depth, 0, height / 2, 0, leaf);
  kit.box('crest', width - 0.2, 0.14, depth - 0.15, 0, height + 0.04, 0, top);
}

function buildFlowers(kit: Kit): void {
  const soil = kit.paint('soil', '#5C4030', 0.04);
  const leaf = kit.paint('leaf', '#3E7A45', 0.04);
  kit.box('bed', 1.6, 0.12, 1.1, 0, 0.06, 0, soil);
  kit.box('foliage', 1.45, 0.16, 0.95, 0, 0.16, 0, leaf);
  const colors = ['#D4537E', '#F0C400', '#F4F1EA', '#E05A3C', '#7A6FF0'];
  const spots: [number, number][] = [[-0.45, 0.2], [-0.1, -0.25], [0.15, 0.28], [0.45, -0.1], [0, 0], [0.35, 0.15]];
  for (let index = 0; index < spots.length; index += 1) {
    const bloom = kit.paint(`bloom-${index}`, colors[index % colors.length], 0.08);
    kit.sphere(`bloom-${index}`, 0.16, spots[index][0], 0.32, spots[index][1], bloom);
  }
}

function buildCactus(kit: Kit): void {
  const green = kit.paint('green', '#2E7D46', 0.04);
  const light = kit.paint('light', '#3F9A56', 0.04);
  kit.cyl('trunk', 0.46, 2.15, 0, 1.08, 0, green);
  kit.cyl('arm', 0.28, 0.72, -0.5, 1.25, 0, green, { z: Math.PI / 2 });
  kit.cyl('tip', 0.26, 0.85, -0.86, 1.75, 0, light);
}

function buildRock(kit: Kit, color: string): void {
  const stone = kit.paint('stone', color, 0.08);
  kit.sphere('a', 1.15, 0, 0.4, 0, stone, new Vector3(1.15, 0.7, 0.9));
  kit.box('b', 0.7, 0.42, 0.55, 0.28, 0.28, 0.12, stone, { x: 0.3, y: 0.4, z: 0.1 });
}

function buildDryBush(kit: Kit): void {
  const dry = kit.paint('dry', '#8A7A45', 0.04);
  const twig = kit.paint('twig', '#6B5430', 0.04);
  kit.sphere('a', 0.7, 0, 0.35, 0, dry);
  kit.sphere('b', 0.5, 0.32, 0.28, 0.1, twig);
  kit.sphere('c', 0.42, -0.28, 0.26, -0.08, dry);
}

function buildDune(kit: Kit): void {
  const sand = kit.paint('sand', '#E4C98A', 0.02);
  kit.sphere('a', 7.2, 0, 0.55, 0, sand, new Vector3(1, 0.22, 0.85));
  kit.sphere('b', 4.8, 2.1, 0.4, 0.5, sand, new Vector3(1, 0.2, 0.9));
}

function buildDeadTree(kit: Kit): void {
  const wood = kit.paint('wood', '#7A6A58', 0.04);
  kit.cyl('trunk', 0.28, 2.4, 0, 1.2, 0, wood);
  kit.cyl('branch', 0.12, 0.9, 0.4, 1.75, 0, wood, { z: 0.9 });
}

function buildPalm(kit: Kit): void {
  const bark = kit.paint('bark', '#8A6244', 0.05);
  const leaf = kit.paint('leaf', '#2F8F45', 0.04);
  kit.cyl('trunk', 0.38, 3.3, 0, 1.65, 0, bark, undefined, 0.18);
  for (let index = 0; index < 7; index += 1) {
    const yaw = (index / 7) * Math.PI * 2;
    kit.box(
      'frond',
      1.7,
      0.05,
      0.32,
      Math.sin(yaw) * 0.85,
      3.25,
      Math.cos(yaw) * 0.85,
      leaf,
      { x: 0.5, y: yaw, z: 0 },
    );
  }
}

function buildParasol(kit: Kit, color: string): void {
  const cloth = kit.paint('cloth', color, 0.06);
  const pole = kit.paint('pole', '#F4F1EA', 0.1);
  kit.cyl('pole', 0.08, 2.05, 0, 1.02, 0, pole);
  kit.cyl('top', 2.15, 0.38, 0, 2.15, 0, cloth, undefined, 0.05);
}

function buildShell(kit: Kit, color: string): void {
  kit.sphere('shell', 0.36, 0, 0.05, 0, kit.paint('shell', color, 0.12), new Vector3(1, 0.35, 0.75));
}

function buildBoat(kit: Kit): void {
  const hull = kit.paint('hull', '#8D6A43', 0.06);
  const inner = kit.paint('inner', '#C4A574', 0.05);
  kit.box('hull', 2.8, 0.4, 1.15, 0, 0.28, 0, hull);
  kit.box('floor', 2.2, 0.08, 0.7, 0, 0.42, 0, inner);
}

function buildTowel(kit: Kit, color: string): void {
  kit.box('towel', 1.5, 0.04, 0.7, 0, 0.02, 0, kit.paint('towel', color, 0.04));
}

function buildBlock(kit: Kit, wallColor: string, roofColor: string, width: number, depth: number, floors: number): void {
  const wall = kit.paint('wall', wallColor, 0.05);
  const roof = kit.paint('roof', roofColor, 0.04);
  const glass = kit.paint('glass', '#1B2830', 0.25);
  const door = kit.paint('door', '#2C333A', 0.08);
  const height = floors * 3.05;
  kit.box('body', width, height, depth, 0, height / 2, 0, wall);
  kit.box('roof', width + 0.45, 0.28, depth + 0.45, 0, height + 0.12, 0, roof);
  kit.box('door', 1.15, 2.15, 0.08, 0, 1.08, depth / 2 + 0.03, door);
  for (let floor = 0; floor < floors; floor += 1) {
    stampWindows(kit, glass, width, depth, 1.55 + floor * 3.05);
  }
}

function stampWindows(kit: Kit, glass: StandardMaterial, width: number, depth: number, y: number): void {
  for (const along of spread(width, 2.15, 0.9)) {
    kit.box('win', 0.7, 0.95, 0.06, along, y, depth / 2 + 0.03, glass);
    kit.box('win', 0.7, 0.95, 0.06, along, y, -depth / 2 - 0.03, glass);
  }
  for (const along of spread(depth, 2.15, 0.9)) {
    kit.box('win', 0.06, 0.95, 0.7, width / 2 + 0.03, y, along, glass);
    kit.box('win', 0.06, 0.95, 0.7, -width / 2 - 0.03, y, along, glass);
  }
}

function spread(span: number, gap: number, margin: number): number[] {
  const count = Math.max(1, Math.floor((span - margin * 2) / gap));
  const start = -((count - 1) * gap) / 2;
  const values: number[] = [];
  for (let index = 0; index < count; index += 1) {
    values.push(start + index * gap);
  }
  return values;
}

function buildLamp(kit: Kit): void {
  const metal = kit.paint('metal', '#C5C8CC', 0.3);
  const glow = kit.paint('glow', '#F8E7A0', 0.1, 0.65);
  kit.cyl('pole', 0.1, 3.4, 0, 1.7, 0, metal);
  kit.box('head', 0.42, 0.14, 0.22, 0, 3.45, 0, glow);
}

function buildBench(kit: Kit): void {
  const wood = kit.paint('wood', '#8D6A43', 0.06);
  const metal = kit.paint('metal', '#4E555B', 0.2);
  kit.box('seat', 1.6, 0.08, 0.46, 0, 0.48, 0, wood);
  kit.box('back', 1.6, 0.4, 0.06, 0, 0.76, 0.2, wood);
  kit.box('leg', 0.08, 0.48, 0.4, -0.68, 0.24, 0, metal);
  kit.box('leg', 0.08, 0.48, 0.4, 0.68, 0.24, 0, metal);
}

function buildCar(kit: Kit, color: string): void {
  const body = kit.paint('body', color, 0.3);
  const glass = kit.paint('glass', '#B7C9D4', 0.35);
  const tire = kit.paint('tire', '#1A1A1A', 0.04);
  kit.box('body', 3.9, 0.7, 1.7, 0, 0.58, 0, body);
  kit.box('cabin', 1.85, 0.55, 1.45, -0.15, 1.15, 0, glass);
  for (const [x, z] of [[-1.2, 0.78], [-1.2, -0.78], [1.15, 0.78], [1.15, -0.78]] as const) {
    kit.cyl('wheel', 0.56, 0.22, x, 0.28, z, tire, { x: Math.PI / 2 });
  }
}

function buildHay(kit: Kit): void {
  kit.cyl('bale', 1.25, 1.7, 0, 0.62, 0, kit.paint('straw', '#D2B15A', 0.04), { z: Math.PI / 2 });
}

function buildFence(kit: Kit): void {
  const wood = kit.paint('wood', '#C4A574', 0.05);
  kit.box('post', 0.12, 1.05, 0.12, -1.55, 0.52, 0, wood);
  kit.box('post', 0.12, 1.05, 0.12, 1.55, 0.52, 0, wood);
  kit.box('rail', 3.15, 0.08, 0.06, 0, 0.42, 0, wood);
  kit.box('rail', 3.15, 0.08, 0.06, 0, 0.82, 0, wood);
}

function buildLog(kit: Kit): void {
  const bark = kit.paint('bark', '#6B4423', 0.04);
  kit.cyl('log', 0.48, 2.9, 0, 0.24, 0, bark, { z: Math.PI / 2 });
}

function buildMushroom(kit: Kit): void {
  kit.cyl('stem', 0.14, 0.32, 0, 0.16, 0, kit.paint('stem', '#F3E6C8', 0.05));
  kit.sphere('cap', 0.42, 0, 0.36, 0, kit.paint('cap', '#C45C4A', 0.05), new Vector3(1, 0.55, 1));
}

function buildField(kit: Kit): void {
  kit.box('soil', 8, 0.1, 5, 0, 0.05, 0, kit.paint('soil', '#A6843C', 0.03));
  kit.box('crop', 7.6, 0.28, 4.6, 0, 0.22, 0, kit.paint('crop', '#C6B23A', 0.03));
}

function buildCow(kit: Kit): void {
  const hide = kit.paint('hide', '#F4F1EA', 0.05);
  const spot = kit.paint('spot', '#1A1D21', 0.04);
  kit.box('body', 1.55, 0.7, 0.72, 0, 0.82, 0, hide);
  kit.box('head', 0.42, 0.4, 0.42, -0.9, 1.02, 0, hide);
  kit.box('patch', 0.45, 0.28, 0.5, 0.15, 1.05, 0.12, spot);
  kit.box('ear', 0.12, 0.16, 0.1, -0.78, 1.18, 0.18, spot);
  for (const [x, z] of [[-0.45, 0.22], [-0.45, -0.22], [0.48, 0.22], [0.48, -0.22]] as const) {
    kit.cyl('leg', 0.12, 0.5, x, 0.25, z, spot);
  }
}

function buildWell(kit: Kit): void {
  const stone = kit.paint('stone', '#B7B1A6', 0.08);
  const wood = kit.paint('wood', '#8D6A43', 0.05);
  const water = kit.paint('water', '#3A6F8A', 0.2);
  kit.cyl('wall', 1.25, 0.85, 0, 0.42, 0, stone);
  kit.cyl('water', 0.85, 0.08, 0, 0.7, 0, water);
  kit.box('post', 0.1, 1.15, 0.1, 0, 1.35, 0.48, wood);
  kit.box('post', 0.1, 1.15, 0.1, 0, 1.35, -0.48, wood);
  kit.box('roof', 0.9, 0.08, 1.15, 0, 1.95, 0, wood);
}

function buildScarecrow(kit: Kit): void {
  const wood = kit.paint('wood', '#8D6A43', 0.05);
  const cloth = kit.paint('cloth', '#C4482A', 0.04);
  const straw = kit.paint('straw', '#E0C56A', 0.04);
  kit.cyl('pole', 0.08, 1.8, 0, 0.9, 0, wood);
  kit.box('arms', 1.35, 0.08, 0.08, 0, 1.35, 0, wood);
  kit.box('shirt', 0.55, 0.45, 0.28, 0, 1.15, 0, cloth);
  kit.sphere('head', 0.32, 0, 1.7, 0, straw);
  kit.cyl('hat', 0.42, 0.16, 0, 1.95, 0, kit.paint('hat', '#2C333A', 0.05), undefined, 0.22);
}

function buildFern(kit: Kit): void {
  const leaf = kit.paint('leaf', '#2F6B3A', 0.04);
  const light = kit.paint('light', '#4C8C4A', 0.04);
  for (let index = 0; index < 6; index += 1) {
    const yaw = (index / 6) * Math.PI * 2;
    kit.box('frond', 0.55, 0.04, 0.16, Math.sin(yaw) * 0.28, 0.22, Math.cos(yaw) * 0.28, index % 2 ? leaf : light, { x: 0.7, y: yaw });
  }
}

function buildStump(kit: Kit): void {
  const bark = kit.paint('bark', '#6B4423', 0.04);
  const cut = kit.paint('cut', '#C4A574', 0.05);
  kit.cyl('stump', 0.85, 0.55, 0, 0.28, 0, bark);
  kit.cyl('top', 0.72, 0.06, 0, 0.56, 0, cut);
}

function buildMoss(kit: Kit): void {
  const stone = kit.paint('stone', '#7A7368', 0.06);
  const moss = kit.paint('moss', '#3E7A45', 0.03);
  kit.sphere('rock', 1.15, 0, 0.32, 0, stone, new Vector3(1.1, 0.55, 0.9));
  kit.sphere('cap', 0.85, 0.05, 0.55, 0, moss, new Vector3(1, 0.35, 0.85));
}

function buildBarrelCactus(kit: Kit): void {
  const green = kit.paint('green', '#2E7D46', 0.04);
  const flower = kit.paint('flower', '#E07A9A', 0.08);
  kit.cyl('body', 0.95, 0.85, 0, 0.42, 0, green);
  kit.sphere('side', 0.42, 0.38, 0.45, 0, green);
  kit.sphere('side', 0.38, -0.32, 0.4, 0.18, green);
  kit.sphere('bloom', 0.18, 0.05, 0.9, 0, flower);
}

function buildTent(kit: Kit): void {
  const cloth = kit.paint('cloth', '#E4C98A', 0.04);
  const dark = kit.paint('dark', '#8A6244', 0.05);
  kit.cyl('cone', 2.3, 1.55, 0, 0.78, 0, cloth, undefined, 0);
  kit.box('door', 0.45, 0.7, 0.06, 0, 0.4, 0.55, dark);
}

function buildSkull(kit: Kit): void {
  const bone = kit.paint('bone', '#F4F1EA', 0.08);
  const dark = kit.paint('dark', '#2A3036', 0.04);
  kit.sphere('skull', 0.55, 0, 0.28, 0, bone, new Vector3(1.1, 0.85, 0.8));
  kit.sphere('eye', 0.1, -0.12, 0.32, 0.16, dark);
  kit.sphere('eye', 0.1, -0.12, 0.32, -0.16, dark);
  kit.cyl('horn', 0.08, 0.45, 0.05, 0.55, 0.18, bone, { z: -0.6 });
  kit.cyl('horn', 0.08, 0.45, 0.05, 0.55, -0.18, bone, { z: -0.6 });
}

function buildBuoy(kit: Kit): void {
  const red = kit.paint('red', '#E24B4B', 0.08);
  const white = kit.paint('white', '#F7F4EE', 0.08);
  kit.cyl('ring', 0.85, 0.16, 0, 0.12, 0, red);
  kit.cyl('band', 0.62, 0.18, 0, 0.12, 0, white);
  kit.cyl('hole', 0.32, 0.2, 0, 0.12, 0, kit.paint('hole', '#3A7BD5', 0.1));
}

function buildSandcastle(kit: Kit): void {
  const sand = kit.paint('sand', '#E4C98A', 0.03);
  const flag = kit.paint('flag', '#E24B4B', 0.05);
  kit.box('base', 1.15, 0.35, 1.15, 0, 0.18, 0, sand);
  kit.cyl('tower', 0.38, 0.55, -0.28, 0.55, -0.28, sand);
  kit.cyl('tower', 0.32, 0.42, 0.32, 0.48, 0.28, sand);
  kit.cyl('pole', 0.03, 0.35, -0.28, 0.95, -0.28, flag);
  kit.box('flag', 0.16, 0.1, 0.02, -0.18, 1.08, -0.28, flag);
}

function buildSurfboard(kit: Kit): void {
  const board = kit.paint('board', '#3A7BD5', 0.12);
  const stripe = kit.paint('stripe', '#F4F1EA', 0.08);
  kit.box('board', 1.9, 0.06, 0.48, 0, 0.08, 0, board, { z: 0.15 });
  kit.box('stripe', 1.5, 0.02, 0.08, 0, 0.12, 0, stripe, { z: 0.15 });
}

function buildBin(kit: Kit): void {
  const body = kit.paint('body', '#2F6B4F', 0.08);
  const lid = kit.paint('lid', '#1E4D32', 0.08);
  kit.box('body', 0.62, 0.85, 0.62, 0, 0.42, 0, body);
  kit.box('lid', 0.7, 0.08, 0.7, 0, 0.88, 0, lid);
}

function buildSign(kit: Kit): void {
  const metal = kit.paint('metal', '#C5C8CC', 0.25);
  const face = kit.paint('face', '#1F4E89', 0.08);
  kit.cyl('pole', 0.08, 2.2, 0, 1.1, 0, metal);
  kit.box('board', 0.95, 0.55, 0.06, 0, 2.05, 0, face);
}

function buildHydrant(kit: Kit): void {
  const red = kit.paint('red', '#C0392B', 0.12);
  const metal = kit.paint('metal', '#C5C8CC', 0.25);
  kit.cyl('body', 0.32, 0.7, 0, 0.4, 0, red);
  kit.cyl('cap', 0.22, 0.12, 0, 0.8, 0, metal);
  kit.cyl('arm', 0.1, 0.28, 0.18, 0.48, 0, metal, { z: Math.PI / 2 });
}
