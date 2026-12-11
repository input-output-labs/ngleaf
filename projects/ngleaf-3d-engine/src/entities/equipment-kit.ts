import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import '@babylonjs/core/Rendering/outlineRenderer';
import { Scene } from '@babylonjs/core/scene';
import { isHeldNode } from './abstract-entity';
import { materialHint, sharedMaterial } from './scene-palette';
import { setPooledHidden } from './shared-thin';

export interface RobotRig {
  waist: TransformNode;
  shoulder: TransformNode;
  elbow: TransformNode;
  grip: TransformNode;
}

/** Shared boxes, cylinders and spheres for the workshop entities. */
export class Kit {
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
    /** Stand-in drawn only while this entity is selected. Reuses the moving pivots. */
    private readonly outline = false,
    /** Pooled copies start invisible so a selected entity does not draw twice before adoption. */
    private readonly hidden = false,
  ) {}

  paint(suffix: string, color: string, specular: number): StandardMaterial {
    void specular;
    void this.surfaces;
    return sharedMaterial(this.scene, color, materialHint(suffix));
  }

  pivot(name: string, x: number, y: number, z: number, parent: TransformNode = this.parent): TransformNode {
    const full = `${this.id}-${name}`;
    if (this.outline) {
      const existing = this.findPivot(full);
      if (existing) {
        return existing;
      }
    }
    const node = new TransformNode(full, this.scene);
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
    return this.present(mesh, false);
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
    return this.present(mesh, true);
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
      diameterTop: 1,
      diameterBottom: 1,
      height: 1,
      tessellation: 12,
    }, this.scene);
    mesh.parent = parent;
    mesh.position.set(x, y, z);
    mesh.scaling.set(diameter, length, diameter);
    if (axis === 'x') {
      mesh.rotation.z = Math.PI / 2;
    } else if (axis === 'z') {
      mesh.rotation.x = Math.PI / 2;
    }
    mesh.material = surface;
    return this.present(mesh, true);
  }

  sphere(name: string, diameter: number, x: number, y: number, z: number, surface: StandardMaterial): Mesh {
    const mesh = MeshBuilder.CreateSphere(`${this.id}-${name}`, { diameter: 1, segments: 4 }, this.scene);
    mesh.parent = this.parent;
    mesh.position.set(x, y, z);
    mesh.scaling.set(diameter, diameter, diameter);
    mesh.material = surface;
    return this.present(mesh, true);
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
    if (this.outline) {
      return;
    }
    const light = new PointLight(`${this.id}-${name}`, new Vector3(0, y, 0), this.scene);
    light.parent = this.parent;
    light.diffuse = Color3.FromHexString(color);
    light.specular = Color3.FromHexString(color).scale(0.25);
    light.intensity = intensity;
    light.range = range;
  }

  /** Unit shapes share one mesh per swatch. A joint keeps its own vertices. */
  private present(mesh: Mesh, unit: boolean): Mesh {
    if (this.outline) {
      mesh.metadata = { outline: true };
      return mesh;
    }
    mesh.metadata = unit ? { pool: true, unit: true } : { pool: true };
    if (this.hidden) {
      mesh.isVisible = false;
    }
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

/** Hides this entity's pooled copies and draws an outline on a private stand-in. */
export function standInHighlight(
  root: TransformNode,
  ownerId: string,
  highlighted: boolean,
  spawnOutline: () => void,
  width = 0.02,
): void {
  const scene = root.getScene();
  if (!highlighted) {
    for (const mesh of [...root.getChildMeshes()]) {
      if (isOutline(mesh)) {
        mesh.dispose(false, false);
      }
    }
    setPooledHidden(scene, ownerId, false);
    return;
  }
  setPooledHidden(scene, ownerId, true);
  if (!root.getChildMeshes().some((mesh) => isOutline(mesh))) {
    spawnOutline();
  }
  for (const mesh of root.getChildMeshes()) {
    if (!isOutline(mesh) || isHeldNode(mesh, ownerId)) {
      continue;
    }
    mesh.renderOutline = true;
    mesh.outlineColor = new Color3(1, 0.54, 0);
    mesh.outlineWidth = width;
  }
}

function isOutline(mesh: { metadata: unknown }): boolean {
  return (mesh.metadata as { outline?: boolean } | null)?.outline === true;
}
