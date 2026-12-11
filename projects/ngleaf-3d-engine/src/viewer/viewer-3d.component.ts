import {
  AfterViewInit,
  Component,
  ElementRef,
  EventEmitter,
  NgZone,
  OnDestroy,
  Output,
  ViewChild,
} from '@angular/core';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { ArcRotateCameraMouseWheelInput } from '@babylonjs/core/Cameras/Inputs/arcRotateCameraMouseWheelInput';
import '@babylonjs/core/Culling/ray';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Inspector } from '@babylonjs/inspector';
import { PointerEventTypes, PointerInfo } from '@babylonjs/core/Events/pointerEvents';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { GizmoCoordinatesMode } from '@babylonjs/core/Gizmos/gizmo';
import { GizmoManager } from '@babylonjs/core/Gizmos/gizmoManager';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Node } from '@babylonjs/core/node';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Observer } from '@babylonjs/core/Misc/observable';
import { Scene } from '@babylonjs/core/scene';
import { AbstractEntity } from '../entities/abstract-entity';
import { syncPooledInstances } from '../entities/shared-thin';
import { BuildingEntity, VisionBatiment } from '../entities/building-entity';
import { MovableEntity } from '../entities/movable-entity';
import type { BiomeId } from '../entities/scene-file';
import { Vec3 } from '../entities/vec3';
import { sharedMaterial } from '../entities/scene-palette';
import { SkyDome, skyGradient } from './sky-dome';

@Component({
  standalone: false,
  selector: 'lf3d-viewer',
  templateUrl: './viewer-3d.component.html',
  styleUrl: './viewer-3d.component.scss',
})
export class Viewer3dComponent implements AfterViewInit, OnDestroy {
  @ViewChild('canvas', { static: true }) private canvas!: ElementRef<HTMLCanvasElement>;
  @ViewChild('hoverLabel', { static: true }) private hoverLabel!: ElementRef<HTMLDivElement>;
  @Output() selectionChange = new EventEmitter<AbstractEntity | null>();
  @Output() mapPick = new EventEmitter<Vec3>();
  @Output() poseChange = new EventEmitter<void>();
  @Output() hourChange = new EventEmitter<number>();
  @Output() grabPick = new EventEmitter<AbstractEntity>();

  private readonly entities = new Map<string, AbstractEntity>();
  private engine?: Engine;
  private scene?: Scene;
  private resizeObserver?: ResizeObserver;
  private pointerObserver?: Observer<PointerInfo>;
  private selected: AbstractEntity | null = null;
  private pickingMap = false;
  private grabbing = false;
  private destroyed = false;
  private lastFrame = 0;
  private poseNotifyAt = 0;
  private hourNotifyAt = 0;
  private hourNotifyQueued = false;
  private clockAnchorMs = Date.now();
  private hour = realHour();
  private hourAtAnchor = this.hour;
  private dayPlaying = true;
  private sky?: HemisphericLight;
  private sun?: DirectionalLight;
  private dome?: SkyDome;
  private biome: BiomeId | null = null;
  private vision: VisionBatiment = 'zoom';
  private routeMeshes: Mesh[] = [];
  private routeMaterial: StandardMaterial | null = null;
  private gizmo: GizmoManager | null = null;
  private gizmoOn = false;
  private gizmoNotifyAt = 0;
  private tracked: AbstractEntity | null = null;
  private hoverText: string | null = null;
  /** Ground point held under the cursor during a right-drag. */
  private groundAnchor: { x: number; z: number } | null = null;
  private readonly hideHoverLabel = (): void => {
    this.groundAnchor = null;
    const label = this.hoverLabel?.nativeElement;
    if (!label) {
      return;
    }
    label.hidden = true;
    this.hoverText = null;
  };
  private readonly blockContextMenu = (event: Event): void => {
    event.preventDefault();
  };

  constructor(
    private readonly ngZone: NgZone,
    private readonly host: ElementRef<HTMLElement>,
  ) {}

  ngAfterViewInit(): void {
    this.ngZone.runOutsideAngular(() => this.start());
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.resizeObserver?.disconnect();
    this.canvas?.nativeElement.removeEventListener('pointerleave', this.hideHoverLabel);
    this.canvas?.nativeElement.removeEventListener('contextmenu', this.blockContextMenu);
    this.scene?.onPointerObservable.remove(this.pointerObserver);
    this.engine?.stopRenderLoop();
    this.disposeGizmo();
    this.clear();
    this.dome?.dispose();
    this.dome = undefined;
    this.scene?.dispose();
    this.engine?.dispose();
    this.scene = undefined;
    this.engine = undefined;
  }

  addEntity<T extends AbstractEntity>(entity: T): T {
    this.assertAlive();
    if (this.entities.has(entity.id)) {
      throw new Error(`Entity "${entity.id}" is already in the viewer`);
    }
    this.entities.set(entity.id, entity);
    if (this.scene) {
      try {
        entity.attach(this.scene);
      } catch (error) {
        this.entities.delete(entity.id);
        throw error;
      }
    }
    return entity;
  }

  removeEntity(entityOrId: AbstractEntity | string): void {
    const id = typeof entityOrId === 'string' ? entityOrId : entityOrId.id;
    const entity = this.entities.get(id);
    if (!entity) {
      return;
    }
    if (this.selected?.id === id) {
      this.applySelection(null);
    }
    if (this.tracked?.id === id) {
      this.tracked = null;
    }
    if (entity.isAttached) {
      entity.detach();
    }
    this.entities.delete(id);
  }

  getEntity(id: string): AbstractEntity | undefined {
    return this.entities.get(id);
  }

  /** Surligne l'entité et prévient la page. `null` retire la sélection. */
  select(id: string | null): void {
    this.applySelection(id);
  }

  /** Point du sol, en mètres, sous le curseur. `y` vaut 0. */
  groundAt(clientX: number, clientY: number): Vec3 | null {
    if (!this.scene || !this.canvas) {
      return null;
    }
    const rect = this.canvas.nativeElement.getBoundingClientRect();
    const ray = this.scene.createPickingRay(
      clientX - rect.left,
      clientY - rect.top,
      Matrix.Identity(),
      this.scene.activeCamera,
    );
    if (Math.abs(ray.direction.y) < 1e-4) {
      return null;
    }
    const distance = -ray.origin.y / ray.direction.y;
    if (!Number.isFinite(distance) || distance <= 0) {
      return null;
    }
    return {
      x: ray.origin.x + ray.direction.x * distance,
      y: 0,
      z: ray.origin.z + ray.direction.z * distance,
    };
  }

  setMapPicking(enabled: boolean): void {
    this.pickingMap = enabled;
    this.updateCursor();
  }

  setGrabbing(enabled: boolean): void {
    this.grabbing = enabled;
    this.updateCursor();
  }

  /** Flèches pour déplacer, plan horizontal pour glisser au sol, et anneau pour tourner. */
  setGizmo(enabled: boolean): void {
    this.gizmoOn = enabled;
    this.mountGizmo();
  }

  setRoutePreview(points: ReadonlyArray<{ x: number; y?: number; z: number }> | null): void {
    this.disposeRoute();
    if (!this.scene || !points || points.length < 2) {
      return;
    }
    const scene = this.scene;
    const material = sharedMaterial(scene, '#E07A2F');
    this.routeMaterial = material;

    const path = points.map((point) => new Vector3(point.x, (point.y ?? 0) + 0.28, point.z));
    const tube = MeshBuilder.CreateTube('route', { path, radius: 0.22, tessellation: 8 }, scene);
    tube.material = material;
    tube.isPickable = false;
    this.routeMeshes.push(tube);

    for (let index = 1; index < points.length; index += 1) {
      const point = points[index];
      const marker = MeshBuilder.CreateSphere('route-point', { diameter: 0.85, segments: 4 }, scene);
      marker.position.set(point.x, (point.y ?? 0) + 0.5, point.z);
      marker.material = material;
      marker.isPickable = false;
      this.routeMeshes.push(marker);
    }
  }

  clear(): void {
    this.gizmoOn = false;
    this.gizmo?.attachToNode(null);
    this.disposeRoute();
    this.tracked = null;
    this.grabbing = false;
    this.updateCursor();
    this.applySelection(null);
    for (const entity of [...this.entities.values()]) {
      if (entity.isAttached) {
        entity.detach();
      }
    }
    this.entities.clear();
  }

  private start(): void {
    if (this.destroyed) {
      return;
    }
    const canvas = this.canvas.nativeElement;
    this.engine = new Engine(canvas, true, { stencil: true }, true);
    this.scene = this.createScene(canvas);
    Inspector.Show(this.scene, { overlay: true });
    for (const entity of this.entities.values()) {
      if (!entity.isAttached) {
        entity.attach(this.scene);
      }
    }
    const engine = this.engine;
    const scene = this.scene;
    canvas.addEventListener('pointerleave', this.hideHoverLabel);
    canvas.addEventListener('contextmenu', this.blockContextMenu);
    this.pointerObserver = scene.onPointerObservable.add((info) => this.onPointer(info));
    this.lastFrame = 0;
    engine.runRenderLoop(() => {
      const now = performance.now();
      const elapsed = this.lastFrame === 0 ? 0 : Math.min(0.05, (now - this.lastFrame) / 1000);
      this.lastFrame = now;
      this.advanceMovables(elapsed);
      this.advanceHandoffs(elapsed);
      this.advanceAnimations(elapsed);
      this.advanceCommands();
      this.advanceBehaviours(elapsed);
      this.followTracked();
      this.advanceDay();
      this.updateDetailLods();
      this.revealInteriors();
      scene.render();
    });
    this.resizeObserver = new ResizeObserver(() => engine.resize());
    this.resizeObserver.observe(this.host.nativeElement);
    engine.resize();
  }

  private createScene(canvas: HTMLCanvasElement): Scene {
    const scene = new Scene(this.engine!);
    scene.clearColor = new Color4(0.95, 0.96, 0.97, 1);

    const camera = new ArcRotateCamera('camera', Math.PI / 2 - 0.42, 1.05, 58, new Vector3(0, 4, 1), scene);
    camera.attachControl(canvas, true);
    camera.lowerRadiusLimit = 0.2;
    camera.minZ = 0.05;
    camera.panningSensibility = 0;
    const wheel = camera.inputs.attached['mousewheel'];
    if (wheel instanceof ArcRotateCameraMouseWheelInput) {
      wheel.customComputeDeltaFromMouseWheel = (wheelDelta, input) => zoomStep(wheelDelta, input.camera.radius);
    }
    camera.panningAxis = new Vector3(1, 0, 1);
    camera.onAfterCheckInputsObservable.add(() => this.keepCameraAboveGround());
    this.keepCameraAboveGround();

    this.sky = new HemisphericLight('sky', new Vector3(0, 1, 0), scene);
    this.sun = new DirectionalLight('sun', new Vector3(0, -1, 0), scene);
    this.dome = new SkyDome(scene);
    this.applySun();
    this.notifyHour(true);

    return scene;
  }

  private onPointer(info: PointerInfo): void {
    if (!this.scene) {
      return;
    }
    if (info.type === PointerEventTypes.POINTERDOWN) {
      this.beginGroundDrag(info.event as PointerEvent);
      return;
    }
    if (info.type === PointerEventTypes.POINTERUP) {
      if ((info.event as PointerEvent).button === 2) {
        this.groundAnchor = null;
      }
      return;
    }
    if (info.type === PointerEventTypes.POINTERMOVE) {
      this.dragGround();
      this.updateHoverLabel();
      return;
    }
    if (info.type !== PointerEventTypes.POINTERTAP || this.gizmoBusy()) {
      return;
    }
    const button = (info.event as PointerEvent).button;
    if (button !== undefined && button !== 0) {
      return;
    }
    if (this.pickingMap) {
      const point = this.pickMapPoint();
      if (point) {
        this.ngZone.run(() => this.mapPick.emit(point));
      }
      return;
    }
    const entity = this.entityUnderPointer();
    if (this.grabbing) {
      if (entity) {
        this.ngZone.run(() => this.grabPick.emit(entity));
      }
      return;
    }
    this.ngZone.run(() => this.applySelection(entity?.id ?? null));
  }

  private beginGroundDrag(event: PointerEvent): void {
    if (event.button !== 2) {
      return;
    }
    const camera = this.scene?.activeCamera;
    if (camera instanceof ArcRotateCamera) {
      camera.movement.resetPanVelocity();
    }
    this.groundAnchor = this.groundUnderCursor();
  }

  /** Slides the view so the point grabbed at the start of the drag stays under the cursor. */
  private dragGround(): void {
    const anchor = this.groundAnchor;
    const camera = this.scene?.activeCamera;
    if (!anchor || !(camera instanceof ArcRotateCamera)) {
      return;
    }
    const hit = this.groundUnderCursor();
    if (!hit) {
      return;
    }
    camera.target.x += anchor.x - hit.x;
    camera.target.z += anchor.z - hit.z;
    camera.getViewMatrix(true);
  }

  private groundUnderCursor(): { x: number; z: number } | null {
    const scene = this.scene;
    const camera = scene?.activeCamera;
    if (!scene || !camera) {
      return null;
    }
    const ray = scene.createPickingRay(scene.pointerX, scene.pointerY, Matrix.Identity(), camera, false);
    if (ray.direction.y > -1e-4) {
      return null;
    }
    const distance = -ray.origin.y / ray.direction.y;
    if (!Number.isFinite(distance) || distance <= 0 || distance > 4000) {
      return null;
    }
    return {
      x: ray.origin.x + ray.direction.x * distance,
      z: ray.origin.z + ray.direction.z * distance,
    };
  }

  private updateHoverLabel(): void {
    const label = this.hoverLabel.nativeElement;
    if (!this.scene || this.gizmoBusy()) {
      label.hidden = true;
      this.hoverText = null;
      return;
    }
    const text = this.entityUnderPointer()?.getHoverLabel() ?? null;
    if (!text) {
      label.hidden = true;
      this.hoverText = null;
      return;
    }
    if (text !== this.hoverText) {
      label.textContent = text;
      this.hoverText = text;
    }
    label.hidden = false;
    const canvas = this.canvas.nativeElement;
    const offset = 14;
    const left = Math.min(this.scene.pointerX + offset, Math.max(8, canvas.clientWidth - label.offsetWidth - 8));
    const top = Math.min(this.scene.pointerY + offset, Math.max(8, canvas.clientHeight - label.offsetHeight - 8));
    label.style.left = `${left}px`;
    label.style.top = `${top}px`;
  }

  private entityUnderPointer(): AbstractEntity | null {
    if (!this.scene) {
      return null;
    }
    const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY);
    if (!pick.hit) {
      return null;
    }
    const id = this.entityIdFrom(pick.pickedMesh, pick.thinInstanceIndex);
    if (!id) {
      return null;
    }
    const entity = this.entities.get(id) ?? null;
    return entity?.isSelectable() ? entity : null;
  }

  private applySelection(id: string | null): void {
    const next = id ? this.entities.get(id) ?? null : null;
    if (this.selected === next) {
      return;
    }
    this.selected?.setHighlighted(false);
    this.selected = next;
    next?.setHighlighted(true);
    if (this.gizmoOn) {
      this.gizmoOn = false;
      this.mountGizmo();
    }
    if (!this.destroyed) {
      this.selectionChange.emit(next);
    }
  }

  private pickMapPoint(): Vec3 | null {
    if (!this.scene) {
      return null;
    }
    const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY);
    const onMap = (pick.pickedMesh?.metadata as { map?: unknown } | null)?.map === true;
    if (!pick.hit || !pick.pickedPoint || !onMap) {
      return null;
    }
    const relief = (pick.pickedMesh?.metadata as { relief?: boolean } | null)?.relief === true;
    return { x: pick.pickedPoint.x, y: relief ? pick.pickedPoint.y : 0, z: pick.pickedPoint.z };
  }

  private mountGizmo(): void {
    const node = this.gizmoOn && this.scene ? this.selected?.gizmoAnchor() ?? null : null;
    if (!node || !this.scene) {
      this.gizmo?.attachToNode(null);
      return;
    }
    this.ensureGizmo(this.scene).attachToNode(node);
  }

  private ensureGizmo(scene: Scene): GizmoManager {
    if (this.gizmo) {
      return this.gizmo;
    }
    const manager = new GizmoManager(scene, 2);
    manager.usePointerToAttachGizmos = false;
    manager.clearGizmoOnEmptyPointerEvent = false;
    manager.enableAutoPicking = false;
    manager.scaleRatio = 1.15;
    manager.positionGizmoEnabled = true;
    manager.rotationGizmoEnabled = true;
    manager.coordinatesMode = GizmoCoordinatesMode.World;
    const purple = Color3.FromHexString('#7C5CFF');
    const position = manager.gizmos.positionGizmo;
    if (position) {
      position.planarGizmoEnabled = false;
      position.xGizmo.isEnabled = true;
      position.zGizmo.isEnabled = true;
      position.yPlaneGizmo.isEnabled = true;
      for (const axis of [position.xGizmo, position.yGizmo, position.zGizmo, position.yPlaneGizmo]) {
        axis.dragBehavior.detachCameraControls = true;
        this.tintAxis(axis.coloredMaterial, purple);
      }
      position.onDragObservable.add(() => this.commitGizmo(false));
      position.onDragEndObservable.add(() => this.commitGizmo(true));
    }
    const rotation = manager.gizmos.rotationGizmo;
    if (rotation) {
      rotation.coordinatesMode = GizmoCoordinatesMode.Local;
      rotation.xGizmo.isEnabled = false;
      rotation.zGizmo.isEnabled = false;
      rotation.yGizmo.dragBehavior.detachCameraControls = true;
      this.tintAxis(rotation.yGizmo.coloredMaterial, purple);
      rotation.onDragObservable.add(() => this.commitGizmo(false));
      rotation.onDragEndObservable.add(() => this.commitGizmo(true));
    }
    this.gizmo = manager;
    return manager;
  }

  private tintAxis(material: StandardMaterial, color: Color3): void {
    material.disableLighting = true;
    material.diffuseColor = color;
    material.emissiveColor = color;
    material.specularColor = Color3.Black();
  }

  private commitGizmo(immediate: boolean): void {
    this.selected?.commitGizmoPose();
    const now = performance.now();
    if (!immediate && now - this.gizmoNotifyAt < 100) {
      return;
    }
    this.gizmoNotifyAt = now;
    if (!this.destroyed) {
      this.ngZone.run(() => undefined);
    }
  }

  private gizmoBusy(): boolean {
    return !!this.gizmo && (this.gizmo.isHovered || this.gizmo.isDragging);
  }

  private disposeGizmo(): void {
    this.gizmoOn = false;
    this.gizmo?.dispose();
    this.gizmo = null;
  }

  private updateCursor(): void {
    const canvas = this.canvas?.nativeElement;
    if (!canvas) {
      return;
    }
    canvas.style.cursor = this.pickingMap ? 'crosshair' : this.grabbing ? 'grab' : '';
  }

  private entityIdFrom(mesh: AbstractMesh | null, thinInstanceIndex = -1): string | undefined {
    const owners = (mesh?.metadata as { thinOwners?: string[] } | null)?.thinOwners;
    if (owners && thinInstanceIndex >= 0 && thinInstanceIndex < owners.length) {
      return owners[thinInstanceIndex];
    }
    let current: Node | null = mesh;
    while (current) {
      const id = (current.metadata as { entityId?: unknown } | null)?.entityId;
      if (typeof id === 'string') {
        return id;
      }
      current = current.parent;
    }
    return undefined;
  }

  /** `zoom` cache le toit de près, `toit` le cache toujours, `coupe` cache aussi le mur face à la caméra. Une salle en `coupe` ne garde que les 25 cm au sol de chaque mur. */
  setVision(mode: VisionBatiment): void {
    if (mode !== 'zoom' && mode !== 'toit' && mode !== 'coupe') {
      return;
    }
    this.vision = mode;
  }

  getVision(): VisionBatiment {
    return this.vision;
  }

  setBiome(biome: BiomeId | null): void {
    this.biome = biome;
    this.applySun();
  }

  setHour(hour: number): void {
    if (!Number.isFinite(hour)) {
      return;
    }
    this.hour = ((hour % 24) + 24) % 24;
    this.hourAtAnchor = this.hour;
    this.clockAnchorMs = Date.now();
    this.applySun();
    this.notifyHour(true);
  }

  setDayPlaying(playing: boolean): void {
    if (playing && !this.dayPlaying) {
      this.hourAtAnchor = this.hour;
      this.clockAnchorMs = Date.now();
    }
    this.dayPlaying = playing;
  }

  private keepCameraAboveGround(): void {
    const camera = this.scene?.activeCamera;
    if (!(camera instanceof ArcRotateCamera)) {
      return;
    }
    const ground = 0.3;
    if (camera.target.y < 0) {
      camera.target.y = 0;
    }
    const radius = Math.max(camera.radius, 0.01);
    const cosine = (ground - camera.target.y) / radius;
    const limit = cosine >= 1 ? 0.01 : cosine <= -1 ? Math.PI - 0.01 : Math.acos(cosine);
    camera.upperBetaLimit = limit;
    if (camera.beta > limit) {
      camera.beta = limit;
    }
    if (camera.beta >= limit - 0.001) {
      camera.inertialBetaOffset = Math.min(0, camera.inertialBetaOffset);
    }
  }

  lookAt(x: number, y: number, z: number, radius = 68): void {
    const camera = this.scene?.activeCamera;
    if (!(camera instanceof ArcRotateCamera)) {
      return;
    }
    camera.target.set(x, y, z);
    camera.alpha = Math.PI / 2 - 0.42;
    camera.beta = 1.05;
    camera.radius = radius;
  }

  focus(x: number, y: number, z: number, radius: number, alpha?: number): void {
    const camera = this.scene?.activeCamera;
    if (!(camera instanceof ArcRotateCamera) || ![x, y, z, radius].every(Number.isFinite) || !(radius > 0)) {
      return;
    }
    camera.target.set(x, y, z);
    camera.beta = Math.PI / 4;
    camera.radius = radius;
    if (typeof alpha === 'number' && Number.isFinite(alpha)) {
      camera.alpha = alpha;
      camera.inertialAlphaOffset = 0;
    }
    camera.inertialBetaOffset = 0;
    camera.inertialRadiusOffset = 0;
  }

  track(entity: AbstractEntity | null): void {
    this.tracked = entity;
  }

  private followTracked(): void {
    const entity = this.tracked;
    if (!entity) {
      return;
    }
    if (!this.entities.has(entity.id) || !entity.isAttached) {
      this.tracked = null;
      return;
    }
    if (!(entity instanceof MovableEntity) || !entity.isTraveling) {
      return;
    }
    const camera = this.scene?.activeCamera;
    if (!(camera instanceof ArcRotateCamera)) {
      return;
    }
    const focus = entity.getFocus();
    camera.target.set(focus.x, focus.y, focus.z);
    camera.beta = Math.PI / 4;
  }

  private advanceDay(): void {
    if (this.dayPlaying) {
      const elapsedHours = (Date.now() - this.clockAnchorMs) / 3_600_000;
      this.hour = this.hourAtAnchor + elapsedHours;
      this.hour = ((this.hour % 24) + 24) % 24;
    }
    this.applySun();
    this.notifyHour(false);
  }

  private applySun(): void {
    if (!this.sun || !this.sky || !this.scene) {
      return;
    }
    const cycle = ((this.hour - 6) / 12) * Math.PI;
    const sunPosition = new Vector3(-Math.cos(cycle), Math.sin(cycle), 0.35).normalize();
    const elevation = clamp01(sunPosition.y);
    const warmth = elevation === 0 ? 1 : clamp01(1 - elevation * 1.6);
    const sunColor = Color3.Lerp(new Color3(1, 0.97, 0.9), new Color3(1, 0.55, 0.28), warmth);
    const key = Math.pow(elevation, 0.65);
    this.sun.direction = sunPosition.scale(-1);
    this.sun.diffuse = sunColor;
    this.sun.specular = sunColor.scale(0.45 + key * 0.85);
    this.sun.intensity = key * 1.05;

    const daylight = clamp01((sunPosition.y + 0.08) / 1.08);
    this.sky.intensity = 0.5;
    this.sky.diffuse = Color3.Lerp(new Color3(0.72, 0.76, 0.88), new Color3(1, 0.98, 0.94), daylight);
    this.sky.groundColor = Color3.Lerp(new Color3(0.34, 0.36, 0.42), new Color3(0.55, 0.48, 0.38), daylight);
    this.sky.specular = new Color3(0.02, 0.02, 0.02);

    const gradient = skyGradient(this.biome, daylight, elevation);
    this.dome?.setGradient(gradient);
    this.scene.clearColor = new Color4(gradient.horizon.r, gradient.horizon.g, gradient.horizon.b, 1);
  }

  private notifyHour(immediate: boolean): void {
    const now = performance.now();
    if (!immediate && now - this.hourNotifyAt < 200) {
      return;
    }
    this.hourNotifyAt = now;
    if (this.destroyed || this.hourNotifyQueued) {
      return;
    }
    this.hourNotifyQueued = true;
    setTimeout(() => {
      this.hourNotifyQueued = false;
      if (!this.destroyed) {
        this.ngZone.run(() => this.hourChange.emit(this.hour));
      }
    });
  }

  private updateDetailLods(): void {
    const scene = this.scene;
    const camera = scene?.activeCamera;
    if (!scene || !camera) {
      return;
    }
    const position = camera.globalPosition;
    for (const entity of this.entities.values()) {
      entity.updateDetailLod(position);
    }
    syncPooledInstances(scene, position);
  }

  private revealInteriors(): void {
    const camera = this.scene?.activeCamera;
    if (!camera) {
      return;
    }
    for (const entity of this.entities.values()) {
      if (entity instanceof BuildingEntity && entity.isAttached) {
        entity.revealInterior(camera.position, this.vision);
      }
    }
  }

  private advanceHandoffs(deltaSeconds: number): void {
    let finished = false;
    for (const entity of this.entities.values()) {
      if (entity.advanceHandoff(deltaSeconds)) {
        finished = true;
      }
    }
    if (!finished || this.destroyed) {
      return;
    }
    this.ngZone.run(() => {
      if (!this.destroyed) {
        this.poseChange.emit();
      }
    });
  }

  private advanceAnimations(deltaSeconds: number): void {
    let finished = false;
    for (const entity of this.entities.values()) {
      if (entity.advanceAnimation(deltaSeconds)) {
        finished = true;
      }
    }
    if (!finished || this.destroyed) {
      return;
    }
    this.ngZone.run(() => {
      if (!this.destroyed) {
        this.poseChange.emit();
      }
    });
  }

  private advanceBehaviours(deltaSeconds: number): void {
    const entities = [...this.entities.values()];
    let changed = false;
    for (const entity of entities) {
      if (entity.advanceBehaviours(deltaSeconds, entities)) {
        changed = true;
      }
    }
    if (!changed || this.destroyed) {
      return;
    }
    this.ngZone.run(() => {
      if (!this.destroyed) {
        this.poseChange.emit();
      }
    });
  }

  private advanceCommands(): void {
    let finished = false;
    for (const entity of this.entities.values()) {
      if (entity.advanceCommand() || entity.advanceOrchestration()) {
        finished = true;
      }
    }
    if (!finished || this.destroyed) {
      return;
    }
    this.ngZone.run(() => {
      if (!this.destroyed) {
        this.poseChange.emit();
      }
    });
  }

  private advanceMovables(deltaSeconds: number): void {
    let moving = false;
    let arrived = false;
    for (const entity of this.entities.values()) {
      if (!(entity instanceof MovableEntity) || !entity.isTraveling) {
        continue;
      }
      const still = entity.advance(deltaSeconds);
      if (still) {
        moving = true;
      } else {
        arrived = true;
      }
    }
    if (!moving && !arrived) {
      return;
    }
    const now = performance.now();
    if (!arrived && now < this.poseNotifyAt) {
      return;
    }
    this.poseNotifyAt = now + 100;
    this.ngZone.run(() => {
      if (!this.destroyed) {
        this.poseChange.emit();
      }
    });
  }

  private disposeRoute(): void {
    for (const mesh of this.routeMeshes) {
      mesh.dispose(false, false);
    }
    this.routeMeshes = [];
    this.routeMaterial = null;
  }

  private assertAlive(): void {
    if (this.destroyed) {
      throw new Error('Viewer is destroyed');
    }
  }
}

function realHour(date = new Date()): number {
  return date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600 + date.getMilliseconds() / 3_600_000;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** One wheel notch is a delta of 100. It moves 5% of the radius, and at least 50 cm. */
function zoomStep(wheelDelta: number, radius: number): number {
  const notches = wheelDelta * 0.01;
  const span = Math.abs(notches);
  if (span === 0) {
    return 0;
  }
  const distance = Math.max(span * radius * 0.03, span * 0.25);
  return Math.sign(notches) * distance;
}
