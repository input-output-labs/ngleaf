import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { AbstractEntity, EntityMetadataOptions, isHeldNode } from './abstract-entity';
import { AnimationClip } from './animation-command';
import { markDriven } from './batch-thin';
import { Kit, RobotRig, standInHighlight } from './equipment-kit';
import { Vec3 } from './vec3';

export interface RobotEntityOptions extends EntityMetadataOptions {
  id?: string;
  name?: string;
  position?: Vec3;
  rotation?: Vec3;
}

export class RobotEntity extends AbstractEntity {
  private name: string;
  private root: TransformNode | null = null;
  private surfaces: StandardMaterial[] = [];
  private rig: RobotRig | null = null;

  constructor(options: RobotEntityOptions = {}) {
    super(options);
    this.name = options.name?.trim() || 'Robot';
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

  protected carryHost(): TransformNode | null {
    return this.rig?.grip ?? super.carryHost();
  }

  protected carryAnchor(): { x: number; y: number; z: number; columns: number; rows: number; cellX: number; cellZ: number } {
    if (this.rig) {
      return { x: 0, y: 0.05, z: 0, columns: 1, rows: 1, cellX: 0, cellZ: 0 };
    }
    return { x: -1.15, y: 0.62, z: 0, columns: 1, rows: 1, cellX: 0, cellZ: 0 };
  }

  protected clips(): AnimationClip[] {
    const rig = this.rig;
    if (!rig) {
      return [];
    }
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
        release: () => this.reposer(),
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
        release: () => this.reposer(),
      },
    ];
  }

  protected createNode(scene: Scene): TransformNode {
    this.root = new TransformNode(this.id, scene);
    this.build(scene);
    return this.root;
  }

  protected onDetached(): void {
    this.root = null;
    this.rig = null;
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
      this.rig = null;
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
    buildRobot(kit);
    this.rig = kit.robot;
  }

  private reposer(): void {
    const rig = this.rig;
    if (!rig) {
      return;
    }
    rig.waist.rotation.set(0, 0, 0);
    rig.shoulder.rotation.set(0, 0, 0);
    rig.elbow.rotation.set(0, 0, 0);
    rig.grip.rotation.set(0, 0, 0);
  }
}

function buildRobot(kit: Kit): void {
  const yellow = kit.paint('yellow', '#F0C400', 0.18);
  const dark = kit.paint('dark', '#2A3036', 0.15);
  kit.cyl('base', 0.7, 0.28, 0, 0.14, 0, dark, 'y');
  const waist = kit.pivot('waist', 0, 0.42, 0);
  markDriven(waist);
  kit.cyl('waist', 0.4, 0.35, 0, 0, 0, yellow, 'y', waist);
  const shoulder = kit.pivot('shoulder', 0, 0.43, 0, waist);
  markDriven(shoulder);
  kit.box('arm', 0.7, 0.22, 0.22, -0.35, 0, 0, yellow, shoulder);
  const elbow = kit.pivot('elbow', -0.7, 0, 0, shoulder);
  markDriven(elbow);
  kit.box('fore', 0.55, 0.16, 0.16, -0.28, -0.15, 0, yellow, elbow);
  const grip = kit.pivot('grip', -0.55, -0.2, 0, elbow);
  markDriven(grip);
  kit.box('grip', 0.12, 0.16, 0.2, 0, 0, 0, dark, grip);
  kit.robot = { waist, shoulder, elbow, grip };
}
