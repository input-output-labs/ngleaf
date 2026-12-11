import { AfterViewInit, Component, HostListener, NgZone, ViewChild } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { forkJoin } from 'rxjs';
import {
  AGENT_CORPULENCES,
  AGENT_HAIR_COLORS,
  AGENT_HAIRS,
  AGENT_OUTFITS,
  AGENT_SKINS,
  AbstractEntity,
  AvailableAnimation,
  AgentEntity,
  CARGO_KINDS,
  CargoEntity,
  CHAIR_LOOKS,
  EQUIPMENT_KINDS,
  EquipmentEntity,
  MACHINE_KINDS,
  MachineEntity,
  ConveyorEntity,
  RobotEntity,
  RackEntity,
  CABINET_KINDS,
  CabinetEntity,
  LIGHT_KINDS,
  LightEntity,
  BIOMES,
  BUILDING_KINDS,
  BUILDING_MATERIALS,
  BUILDING_OPENING_KINDS,
  BUILDING_WALLS,
  ROOF_KINDS,
  BuildingEntity,
  VisionBatiment,
  BuildingMaterialId,
  BiomeId,
  BuildingOpeningKind,
  CubeEntity,
  GROUND_MATERIALS,
  GroundEntity,
  MovableEntity,
  EntityDefinition,
  SceneFile,
  SceneryEntity,
  Vec3,
  biomeLabel,
  extendScene,
  VEHICLE_KINDS,
  VEHICLE_LOOKS,
  SCREEN_KINDS,
  ScreenEntity,
  VEGETATION_KINDS,
  VegetationEntity,
  isTree,
  BIRD_KINDS,
  BirdEntity,
  VehicleEntity,
  Viewer3dComponent,
  createEntity,
} from '@input-output-labs/ngleaf-3d-engine';
import { OrchestrationDocument, OrchestrationFile, resoudreOrchestration } from './orchestration-file';

const COLORS = ['#3D7EFF', '#F0A020', '#2FA36B', '#D4537E', '#7A6FF0', '#E05A3C'];
const DRAG_TYPE = 'application/x-ngleaf';

function vehicleIcon(kind: string): string {
  switch (kind) {
    case 'camion':
      return 'local_shipping';
    case 'voiture':
      return 'directions_car';
    case 'transpalette':
      return 'shopping_cart';
    case 'chariot':
      return 'agriculture';
    case 'helicoptere':
      return 'flight';
    case 'bus':
      return 'directions_bus';
    case 'fourgon':
      return 'airport_shuttle';
    default:
      return 'directions_car';
  }
}

interface CatalogLeaf {
  label: string;
  icon: string;
  type: 'cube' | 'building' | 'ground' | 'vehicle' | 'agent' | 'bird' | 'equipment' | 'machine' | 'conveyor' | 'robot' | 'rack' | 'cabinet' | 'light' | 'cargo' | 'vegetation' | 'screen';
  kind?: string;
}

interface SceneBranch {
  entity: AbstractEntity;
  label: string;
  icon: string;
  children: SceneBranch[];
}

interface Scenette {
  id: string;
  label: string;
  scene: string;
  orchestrations: string;
}

const SCENETTES: readonly Scenette[] = [
  {
    id: 'atelier-1',
    label: 'Atelier 1',
    scene: 'assets/3d/scene.json',
    orchestrations: 'assets/3d/orchestrations.json',
  },
  {
    id: 'quai',
    label: 'Quai',
    scene: 'assets/3d/quai.json',
    orchestrations: 'assets/3d/quai-orchestrations.json',
  },
  {
    id: 'plage',
    label: 'Plage',
    scene: 'assets/3d/plage.json',
    orchestrations: 'assets/3d/plage-orchestrations.json',
  },
  {
    id: 'vide',
    label: 'Vide',
    scene: 'assets/3d/vide.json',
    orchestrations: 'assets/3d/vide-orchestrations.json',
  },
];

@Component({
  standalone: false,
  selector: 'app-viewer-3d-page',
  templateUrl: './viewer-3d-page.component.html',
  styleUrl: './viewer-3d-page.component.scss',
})
export class Viewer3dPageComponent implements AfterViewInit {
  @ViewChild(Viewer3dComponent) private viewer!: Viewer3dComponent;

  readonly materials = BUILDING_MATERIALS;
  readonly roofKinds = ROOF_KINDS;
  readonly groundMaterials = GROUND_MATERIALS;
  readonly walls = BUILDING_WALLS;
  readonly openingKinds = BUILDING_OPENING_KINDS;
  readonly vehicleKinds = VEHICLE_KINDS;
  readonly vehicleLooks = VEHICLE_LOOKS;
  readonly agentSkins = AGENT_SKINS;
  readonly agentOutfits = AGENT_OUTFITS;
  readonly agentHairs = AGENT_HAIRS;
  readonly agentHairColors = AGENT_HAIR_COLORS;
  readonly agentCorpulences = AGENT_CORPULENCES;
  readonly buildingKinds = BUILDING_KINDS;
  readonly equipmentKinds = EQUIPMENT_KINDS;
  readonly machineKinds = MACHINE_KINDS;
  readonly cabinetKinds = CABINET_KINDS;
  readonly lightKinds = LIGHT_KINDS;
  readonly chairLooks = CHAIR_LOOKS;
  readonly cargoKinds = CARGO_KINDS;
  readonly vegetationKinds = VEGETATION_KINDS;
  readonly birdKinds = BIRD_KINDS;
  readonly screenKinds = SCREEN_KINDS;
  readonly biomes = BIOMES;
  readonly visions: { id: VisionBatiment; label: string; icon: string }[] = [
    { id: 'zoom', label: 'Roof visible', icon: 'home' },
    { id: 'toit', label: 'Roof hidden', icon: 'layers_clear' },
    { id: 'coupe', label: 'Roof and wall hidden', icon: 'content_cut' },
  ];
  vision: VisionBatiment = 'zoom';
  dropping = false;
  readonly catalog: { id: string; label: string; icon: string; items: CatalogLeaf[] }[] = [
    { id: 'cube', label: 'Cubes', icon: 'crop_square', items: [{ label: 'Cube', icon: 'crop_square', type: 'cube' }] },
    { id: 'building', label: 'Buildings', icon: 'domain', items: BUILDING_KINDS.map((kind) => ({ label: kind.label, icon: kind.id === 'salle' ? 'meeting_room' : 'domain', type: 'building' as const, kind: kind.id })) },
    { id: 'ground', label: 'Grounds', icon: 'grid_on', items: [{ label: 'Ground', icon: 'grid_on', type: 'ground' }] },
    { id: 'vehicle', label: 'Vehicles', icon: 'directions_car', items: VEHICLE_KINDS.map((kind) => ({ label: kind.label, icon: vehicleIcon(kind.id), type: 'vehicle' as const, kind: kind.id })) },
    { id: 'agent', label: 'Agents', icon: 'person', items: [{ label: 'Agent', icon: 'person', type: 'agent' }] },
    { id: 'bird', label: 'Birds', icon: 'air', items: BIRD_KINDS.map((kind) => ({ label: kind.label, icon: 'air', type: 'bird' as const, kind: kind.id })) },
    { id: 'machine', label: 'Machines', icon: 'precision_manufacturing', items: MACHINE_KINDS.map((kind) => ({ label: kind.label, icon: 'precision_manufacturing', type: 'machine' as const, kind: kind.id })) },
    { id: 'conveyor', label: 'Conveyor', icon: 'linear_scale', items: [{ label: 'Conveyor', icon: 'linear_scale', type: 'conveyor' as const }] },
    { id: 'robot', label: 'Robot', icon: 'smart_toy', items: [{ label: 'Robot', icon: 'smart_toy', type: 'robot' as const }] },
    { id: 'rack', label: 'Rack', icon: 'view_week', items: [{ label: 'Rack', icon: 'view_week', type: 'rack' as const }] },
    { id: 'cabinet', label: 'Cabinets', icon: 'inventory', items: CABINET_KINDS.map((kind) => ({ label: kind.label, icon: 'inventory', type: 'cabinet' as const, kind: kind.id })) },
    { id: 'light', label: 'Lights', icon: 'lightbulb', items: LIGHT_KINDS.map((kind) => ({ label: kind.label, icon: 'lightbulb', type: 'light' as const, kind: kind.id })) },
    { id: 'equipment', label: 'Equipment', icon: 'build', items: EQUIPMENT_KINDS.map((kind) => ({ label: kind.label, icon: 'build', type: 'equipment' as const, kind: kind.id })) },
    { id: 'cargo', label: 'Cargo', icon: 'inventory_2', items: CARGO_KINDS.map((kind) => ({ label: kind.label, icon: 'inventory_2', type: 'cargo' as const, kind: kind.id })) },
    { id: 'vegetation', label: 'Plants', icon: 'park', items: VEGETATION_KINDS.map((kind) => ({ label: kind.label, icon: 'park', type: 'vegetation' as const, kind: kind.id })) },
    { id: 'screen', label: 'Screens', icon: 'tv', items: SCREEN_KINDS.map((kind) => ({ label: kind.label, icon: 'tv', type: 'screen' as const, kind: kind.id })) },
  ];
  private readonly sceneOpen = new Set<string>();
  private readonly catalogOpen = new Set<string>();
  private readonly orchestrationOpen = new Set<string>();
  private dragDepth = 0;
  readonly scenettes = SCENETTES;
  scenetteId = SCENETTES[0].id;
  private scenetteRequest = 0;
  readonly entities: AbstractEntity[] = [];
  hour = realHour();
  dayPlaying = true;
  decorLabel = '';
  currentBiome: BiomeId | null = null;
  orchestrations: OrchestrationDocument[] = [];
  private readonly orchestrationsEnCours = new Set<string>();
  private readonly orchestrationsBoucle = new Set<string>();
  private readonly orchestrationMessages: Record<string, string> = {};
  private readonly animationsEnCours = new Set<string>();
  private readonly animationsBoucle = new Set<string>();
  private readonly animationMessages: Record<string, string> = {};
  private sceneFile: SceneFile | null = null;
  selected: AbstractEntity | null = null;
  placing: MovableEntity | null = null;
  grabbing = false;
  gizmo = false;
  seeking = false;
  transferring = false;
  readonly transferPicks: AbstractEntity[] = [];
  routePoints: { x: number; z: number }[] = [];
  private moving: MovableEntity | null = null;
  private tracked: AbstractEntity | null = null;

  constructor(
    private readonly http: HttpClient,
    private readonly ngZone: NgZone,
  ) {}

  ngAfterViewInit(): void {
    this.loadScenette(this.scenetteId);
  }

  chooseScenette(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const id = select.value;
    if (!this.scenettes.some((item) => item.id === id) || id === this.scenetteId) {
      select.value = this.scenetteId;
      return;
    }
    this.scenetteId = id;
    this.loadScenette(id);
  }

  estEnCours(document: OrchestrationDocument): boolean {
    return this.orchestrationsEnCours.has(document.id);
  }

  estEnBoucle(document: OrchestrationDocument): boolean {
    return this.orchestrationsBoucle.has(document.id);
  }

  messageOrchestration(document: OrchestrationDocument): string {
    return this.orchestrationMessages[document.id] ?? '';
  }

  playOrchestration(document: OrchestrationDocument, cadrer = true): void {
    if (this.orchestrationsEnCours.has(document.id)) {
      return;
    }
    const actor = this.entityById(document.actor);
    if (!actor) {
      this.orchestrationMessages[document.id] = `${document.name}: the actor was not found.`;
      return;
    }
    const resolu = resoudreOrchestration(document, (id) => this.entityById(id));
    if ('error' in resolu) {
      this.orchestrationMessages[document.id] = `${document.name}: ${resolu.error}`;
      return;
    }
    this.stopGrab();
    this.stopTransfer();
    const seule = this.orchestrationsEnCours.size === 0;
    this.orchestrationsEnCours.add(document.id);
    this.orchestrationMessages[document.id] = `${document.name} in progress.`;
    if (cadrer && seule) {
      const framing = document.framing;
      if (framing) {
        this.viewer.focus(framing.x, framing.y, framing.z, framing.radius, framing.alpha);
      } else {
        const position = actor.getPosition();
        this.viewer.focus(position.x, Math.max(2, position.y), position.z, 24);
      }
    }
    const execution = actor.orchestrate({
      steps: resolu.steps,
      onfinish: (terminee) => {
        this.orchestrationsEnCours.delete(document.id);
        const encore = terminee.status === 'finished' && this.orchestrationsBoucle.has(document.id);
        if (terminee.status !== 'finished') {
          this.orchestrationsBoucle.delete(document.id);
        }
        if (encore) {
          this.orchestrationMessages[document.id] = `${document.name}: starting again.`;
          this.ngZone.run(() => {
            setTimeout(() => {
              if (this.orchestrationsBoucle.has(document.id) && !this.orchestrationsEnCours.has(document.id)) {
                this.playOrchestration(document, false);
              }
            });
          });
          return;
        }
        this.orchestrationMessages[document.id] = terminee.status === 'finished'
          ? `${document.name}: finished.`
          : `${document.name}: ${terminee.reason ?? 'failed.'}`;
      },
    });
    if (execution.status !== 'running' && execution.status !== 'finished') {
      this.orchestrationsEnCours.delete(document.id);
      this.orchestrationsBoucle.delete(document.id);
      this.orchestrationMessages[document.id] = `${document.name}: ${execution.reason ?? 'refused.'}`;
    }
  }

  repetezOrchestration(document: OrchestrationDocument): void {
    if (this.orchestrationsBoucle.has(document.id)) {
      this.orchestrationsBoucle.delete(document.id);
      if (this.orchestrationsEnCours.has(document.id)) {
        this.orchestrationMessages[document.id] = `${document.name}: the loop stops at the end of this round.`;
      }
      return;
    }
    this.orchestrationsBoucle.add(document.id);
    if (!this.orchestrationsEnCours.has(document.id)) {
      this.playOrchestration(document);
    }
  }

  animationsOf(entity: AbstractEntity): AvailableAnimation[] {
    return entity.listAnimations();
  }

  comportementsOf(entity: AbstractEntity): { name: string }[] {
    return entity.listBehaviours();
  }

  activiteOf(entity: AbstractEntity): string {
    return entity.behaviourActivity() ?? '';
  }

  animationEnCours(entity: AbstractEntity, clip: AvailableAnimation): boolean {
    const lecture = entity.getAnimation();
    if (lecture?.status === 'running' && lecture.model.animation === clip.id) {
      return true;
    }
    return this.animationsEnCours.has(this.animationKey(entity, clip));
  }

  animationEnBoucle(entity: AbstractEntity, clip: AvailableAnimation): boolean {
    return this.animationsBoucle.has(this.animationKey(entity, clip));
  }

  animationMessage(entity: AbstractEntity, clip: AvailableAnimation): string {
    return this.animationMessages[this.animationKey(entity, clip)] ?? '';
  }

  playAnimation(entity: AbstractEntity, clip: AvailableAnimation): void {
    const key = this.animationKey(entity, clip);
    if (this.animationsEnCours.has(key)) {
      return;
    }
    this.animationsEnCours.add(key);
    this.animationMessages[key] = `${clip.name} in progress.`;
    const execution = entity.animate({
      animation: clip.id,
      animationStart: () => {
        this.ngZone.run(() => {
          this.animationMessages[key] = `${clip.name} in progress.`;
        });
      },
      onfinish: (terminee) => {
        this.ngZone.run(() => {
          if (terminee.reason === 'Another animation took its place.') {
            this.animationsEnCours.delete(key);
            this.animationsBoucle.delete(key);
            this.animationMessages[key] = '';
            return;
          }
          this.animationsEnCours.delete(key);
          const encore = terminee.status === 'finished' && this.animationsBoucle.has(key);
          if (terminee.status !== 'finished') {
            this.animationsBoucle.delete(key);
          }
          if (encore) {
            this.animationMessages[key] = `${clip.name}: starting again.`;
            setTimeout(() => {
              if (this.animationsBoucle.has(key) && !this.animationsEnCours.has(key)) {
                this.playAnimation(entity, clip);
              }
            });
            return;
          }
          this.animationMessages[key] = terminee.status === 'finished'
            ? `${clip.name}: finished.`
            : `${clip.name}: ${terminee.reason ?? 'failed.'}`;
        });
      },
    });
    if (execution.status !== 'running' && execution.status !== 'finished') {
      this.animationsEnCours.delete(key);
      this.animationsBoucle.delete(key);
      this.animationMessages[key] = `${clip.name}: ${execution.reason ?? 'refused.'}`;
    }
  }

  repetezAnimation(entity: AbstractEntity, clip: AvailableAnimation): void {
    const key = this.animationKey(entity, clip);
    if (this.animationsBoucle.has(key)) {
      this.animationsBoucle.delete(key);
      if (this.animationsEnCours.has(key)) {
        this.animationMessages[key] = `${clip.name}: the loop stops at the end of this round.`;
      }
      return;
    }
    this.animationsBoucle.add(key);
    if (!this.animationsEnCours.has(key)) {
      this.playAnimation(entity, clip);
    }
  }

  private animationKey(entity: AbstractEntity, clip: AvailableAnimation): string {
    return `${entity.id}:${clip.id}`;
  }

  get selectedBiome(): { id: BiomeId; label: string; icon: string } | null {
    return this.biomes.find((entry) => entry.id === this.currentBiome) ?? null;
  }

  get biomeSides(): { id: BiomeId; label: string; icon: string }[] {
    return this.biomes.filter((entry) => entry.id !== this.currentBiome);
  }

  get selectedVision(): { id: VisionBatiment; label: string; icon: string } {
    return this.visions.find((entry) => entry.id === this.vision) ?? this.visions[0];
  }

  get visionSides(): { id: VisionBatiment; label: string; icon: string }[] {
    return this.visions.filter((entry) => entry.id !== this.vision);
  }

  chooseVision(mode: VisionBatiment): void {
    if (!this.visions.some((entry) => entry.id === mode) || mode === this.vision) {
      return;
    }
    this.vision = mode;
    this.viewer.setVision(mode);
  }

  get sceneGroups(): { id: string; label: string; icon: string; items: SceneBranch[] }[] {
    const folders = [
      { id: 'building', label: 'Buildings', icon: 'domain' },
      { id: 'ground', label: 'Grounds', icon: 'grid_on' },
      { id: 'vehicle', label: 'Vehicles', icon: 'directions_car' },
      { id: 'agent', label: 'Agents', icon: 'person' },
      { id: 'bird', label: 'Birds', icon: 'air' },
      { id: 'machine', label: 'Machines', icon: 'precision_manufacturing' },
      { id: 'conveyor', label: 'Conveyors', icon: 'linear_scale' },
      { id: 'robot', label: 'Robots', icon: 'smart_toy' },
      { id: 'rack', label: 'Racks', icon: 'view_week' },
      { id: 'cabinet', label: 'Cabinets', icon: 'inventory' },
      { id: 'light', label: 'Lights', icon: 'lightbulb' },
      { id: 'equipment', label: 'Equipment', icon: 'build' },
      { id: 'cargo', label: 'Cargo', icon: 'inventory_2' },
      { id: 'vegetation', label: 'Plants', icon: 'park' },
      { id: 'screen', label: 'Screens', icon: 'tv' },
      { id: 'cube', label: 'Cubes', icon: 'crop_square' },
      { id: 'decor', label: 'Scenery', icon: 'forest' },
    ];
    const byHolder = new Map<AbstractEntity, AbstractEntity[]>();
    const held = new Set<AbstractEntity>();
    for (const entity of this.entities) {
      const holder = entity.getHolder();
      if (!holder || !this.entities.includes(holder)) {
        continue;
      }
      held.add(entity);
      const list = byHolder.get(holder) ?? [];
      list.push(entity);
      byHolder.set(holder, list);
    }
    const branch = (entity: AbstractEntity): SceneBranch => ({
      entity,
      label: this.sceneName(entity),
      icon: this.sceneIcon(entity),
      children: (byHolder.get(entity) ?? []).map(branch).sort((a, b) => a.label.localeCompare(b.label, 'fr')),
    });
    return folders
      .map((folder) => ({
        ...folder,
        items: this.entities
          .filter((entity) => !held.has(entity) && this.sceneFolder(entity) === folder.id)
          .map(branch)
          .sort((a, b) => a.label.localeCompare(b.label, 'fr')),
      }))
      .filter((folder) => folder.items.length > 0);
  }

  isSceneOpen(id: string): boolean {
    return this.sceneOpen.has(id);
  }

  isCatalogOpen(id: string): boolean {
    return this.catalogOpen.has(id);
  }

  toggleScene(id: string): void {
    if (this.sceneOpen.has(id)) {
      this.sceneOpen.delete(id);
    } else {
      this.sceneOpen.add(id);
    }
  }

  toggleCatalog(id: string): void {
    if (this.catalogOpen.has(id)) {
      this.catalogOpen.delete(id);
    } else {
      this.catalogOpen.add(id);
    }
  }

  isOrchestrationOpen(id: string): boolean {
    return this.orchestrationOpen.has(id);
  }

  toggleOrchestration(id: string): void {
    if (this.orchestrationOpen.has(id)) {
      this.orchestrationOpen.delete(id);
    } else {
      this.orchestrationOpen.add(id);
    }
  }

  chooseScene(entity: AbstractEntity): void {
    this.viewer.select(entity.id);
  }

  dragScene(event: DragEvent, entity: AbstractEntity): void {
    if (entity.id.startsWith('decor-')) {
      event.preventDefault();
      return;
    }
    this.writeDrag(event, { source: 'scene', id: entity.id });
  }

  dragCatalog(event: DragEvent, item: CatalogLeaf): void {
    this.writeDrag(event, { source: 'catalog', type: item.type, kind: item.kind });
  }

  allowDrop(event: DragEvent): void {
    if (!this.dragAllowed(event)) {
      return;
    }
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'copy';
    }
  }

  enterView(event: DragEvent): void {
    if (!this.dragAllowed(event)) {
      return;
    }
    this.dragDepth += 1;
    this.dropping = true;
  }

  leaveView(): void {
    this.dragDepth = Math.max(0, this.dragDepth - 1);
    this.dropping = this.dragDepth > 0;
  }

  dropOnView(event: DragEvent): void {
    this.dragDepth = 0;
    this.dropping = false;
    if (!this.dragAllowed(event)) {
      return;
    }
    event.preventDefault();
    const raw = event.dataTransfer?.getData(DRAG_TYPE);
    const point = this.viewer.groundAt(event.clientX, event.clientY);
    if (!raw || !point) {
      return;
    }
    const payload = JSON.parse(raw) as { source?: string; id?: string; type?: CatalogLeaf['type']; kind?: string };
    if (payload.source === 'scene' && payload.id) {
      this.moveSceneEntity(payload.id, point);
      return;
    }
    if (payload.source === 'catalog' && payload.type) {
      const entity = this.spawnCatalog(payload.type, payload.kind, point);
      if (entity) {
        entity.setSelectable(true);
        this.place(entity);
        this.viewer.select(entity.id);
      }
    }
  }

  chooseBiome(biome: BiomeId): void {
    if (!this.sceneFile || biome === this.currentBiome) {
      return;
    }
    this.dropDecor();
    this.currentBiome = biome;
    this.decorLabel = biomeLabel(biome);
    const file: SceneFile = {
      ...this.sceneFile,
      decor: { biome, seed: this.sceneFile.decor?.seed },
    };
    for (const definition of extendScene(file)) {
      if (definition.id?.startsWith('decor-')) {
        this.place(createEntity(definition));
      }
    }
    this.frameFactory();
    this.viewer.setBiome(biome);
  }

  clearSelection(): void {
    this.viewer.select(null);
  }

  onSelection(entity: AbstractEntity | null): void {
    if (entity !== this.selected) {
      this.stopGizmo();
    }
    if (this.grabbing && entity !== this.selected) {
      this.stopGrab();
    }
    if (this.transferring && entity !== this.selected) {
      this.stopTransfer();
    }
    this.selected = entity;
    if (this.tracked && entity !== this.tracked) {
      this.tracked = null;
      this.viewer.track(null);
    }
    if (this.placing && this.placing !== entity) {
      this.cancelRouteDraft();
    }
  }

  onMapPick(point: Vec3): void {
    const entity = this.placing;
    if (!entity) {
      return;
    }
    const x = point.x;
    const z = point.z;
    const previous = this.routePoints.length > 0
      ? this.routePoints[this.routePoints.length - 1]
      : entity.getPosition();
    if (Math.hypot(x - previous.x, z - previous.z) < 0.3 && Math.abs(entity.getPosition().y) < 0.4) {
      return;
    }
    this.routePoints.push({ x, z });
    this.drawRoute(entity);
  }

  onPose(): void {
    if (this.grabTrip && !this.grabTrip.isTraveling) {
      this.completeGrab();
      return;
    }
    if (this.moving && !this.moving.isTraveling) {
      const arrived = this.moving;
      this.moving = null;
      if (!this.placing) {
        this.viewer.setRoutePreview(null);
      }
      this.dropIfAutomatic(arrived);
    }
  }

  @HostListener('document:keydown.escape')
  cancelPlacing(): void {
    this.cancelRouteDraft();
    this.stopGrab();
    this.stopTransfer();
    this.stopGizmo();
  }

  onGrab(target: AbstractEntity): void {
    if (this.transferring) {
      this.giveCarried(target);
      return;
    }
    const carrier = this.selected;
    if (!this.grabbing || !carrier || !carrier.addToGrab(target)) {
      return;
    }
    if (!this.seeking) {
      this.pursueGrab();
    }
  }

  toggleGrab(): void {
    this.stopGizmo();
    if (this.grabbing) {
      this.stopGrab();
      return;
    }
    this.stopTransfer();
    this.cancelRouteDraft();
    this.grabbing = true;
    this.viewer.setGrabbing(true);
    if (this.selected && this.selected.getToGrab().length > 0) {
      this.pursueGrab();
    }
  }

  toggleTransfer(): void {
    this.stopGizmo();
    if (this.transferring) {
      this.stopTransfer();
      return;
    }
    const carrier = this.selected;
    if (!carrier || carrier.getCarried().length === 0) {
      return;
    }
    this.stopGrab();
    this.cancelRouteDraft();
    this.transferPicks.splice(0, this.transferPicks.length);
    for (const item of carrier.getCarried()) {
      this.transferPicks.push(item);
    }
    this.transferring = true;
    this.viewer.setGrabbing(true);
  }

  isTransferPick(item: AbstractEntity): boolean {
    return this.transferPicks.includes(item);
  }

  transferItemLabel(item: AbstractEntity): string {
    const name = this.grabItemLabel(item);
    const carried = this.selected?.getCarried() ?? [];
    const shared = carried.filter((other) => this.grabItemLabel(other) === name).length > 1;
    return shared ? `${name} (${item.id})` : name;
  }

  toggleTransferPick(item: AbstractEntity, event: Event): void {
    const input = event.target as HTMLInputElement;
    const index = this.transferPicks.indexOf(item);
    if (input.checked) {
      if (index < 0 && this.selected?.getCarried().includes(item)) {
        this.transferPicks.push(item);
      }
    } else if (index >= 0) {
      this.transferPicks.splice(index, 1);
    }
    input.checked = this.transferPicks.includes(item);
  }

  private giveCarried(target: AbstractEntity): void {
    const source = this.selected;
    const picks = this.transferPicks.filter((item) => source?.getCarried().includes(item));
    if (!source || picks.length === 0 || target === source || source.getCarried().includes(target)) {
      return;
    }
    if (!source.passCarriedTo(target, picks)) {
      return;
    }
    this.transferPicks.splice(0, this.transferPicks.length);
    this.transferring = false;
    if (!this.grabbing) {
      this.viewer.setGrabbing(false);
    }
  }

  removeToGrab(item: AbstractEntity): void {
    const carrier = this.selected;
    if (!carrier) {
      return;
    }
    const current = this.grabTarget === item;
    carrier.removeToGrab(item);
    if (!current) {
      return;
    }
    this.grabTrip?.halt();
    this.grabTarget = null;
    this.grabTrip = null;
    this.seeking = false;
    if (!this.placing) {
      this.viewer.setRoutePreview(null);
    }
    this.pursueGrab();
  }

  grabItemLabel(entity: AbstractEntity): string {
    const named = entity as AbstractEntity & { getName?: () => string };
    if (typeof named.getName === 'function') {
      const name = named.getName().trim();
      if (name) {
        return name;
      }
    }
    return entity.id;
  }

  dropSelection(): void {
    this.selected?.dropCarried();
  }

  carriedLabel(entity: AbstractEntity): string {
    const count = entity.getCarried().length;
    return count > 1 ? `${count} objects` : '1 object';
  }

  get selectedCube(): CubeEntity | null {
    return this.selected instanceof CubeEntity ? this.selected : null;
  }

  asCube(entity: AbstractEntity): CubeEntity | null {
    return entity instanceof CubeEntity ? entity : null;
  }

  asBuilding(entity: AbstractEntity): BuildingEntity | null {
    return entity instanceof BuildingEntity ? entity : null;
  }

  asGround(entity: AbstractEntity): GroundEntity | null {
    return entity instanceof GroundEntity ? entity : null;
  }

  asVehicle(entity: AbstractEntity): VehicleEntity | null {
    return entity instanceof VehicleEntity ? entity : null;
  }

  asAgent(entity: AbstractEntity): AgentEntity | null {
    return entity instanceof AgentEntity ? entity : null;
  }

  asEquipment(entity: AbstractEntity): EquipmentEntity | null {
    return entity instanceof EquipmentEntity ? entity : null;
  }

  asMachine(entity: AbstractEntity): MachineEntity | null {
    return entity instanceof MachineEntity ? entity : null;
  }

  asConveyor(entity: AbstractEntity): ConveyorEntity | null {
    return entity instanceof ConveyorEntity ? entity : null;
  }

  asRobot(entity: AbstractEntity): RobotEntity | null {
    return entity instanceof RobotEntity ? entity : null;
  }

  asRack(entity: AbstractEntity): RackEntity | null {
    return entity instanceof RackEntity ? entity : null;
  }

  asCabinet(entity: AbstractEntity): CabinetEntity | null {
    return entity instanceof CabinetEntity ? entity : null;
  }

  asLight(entity: AbstractEntity): LightEntity | null {
    return entity instanceof LightEntity ? entity : null;
  }

  asCargo(entity: AbstractEntity): CargoEntity | null {
    return entity instanceof CargoEntity ? entity : null;
  }

  asVegetation(entity: AbstractEntity): VegetationEntity | null {
    return entity instanceof VegetationEntity ? entity : null;
  }

  asBird(entity: AbstractEntity): BirdEntity | null {
    return entity instanceof BirdEntity ? entity : null;
  }

  asScreen(entity: AbstractEntity): ScreenEntity | null {
    return entity instanceof ScreenEntity ? entity : null;
  }

  asMovable(entity: AbstractEntity): MovableEntity | null {
    return entity instanceof MovableEntity ? entity : null;
  }

  helicopterGrabbing(): boolean {
    return this.grabbing && this.isHelicopter(this.selected);
  }

  isPlacing(entity: MovableEntity): boolean {
    return this.placing === entity;
  }

  placeTooltip(entity: MovableEntity): string {
    if (this.placing === entity && this.routePoints.length > 0) {
      return 'Start the route';
    }
    return 'Move on the map';
  }

  setHoverLabel(entity: AbstractEntity, event: Event): void {
    entity.setHoverLabel((event.target as HTMLInputElement).value);
  }

  entityLabel(entity: AbstractEntity): string {
    if (entity instanceof BuildingEntity) {
      return 'Building';
    }
    if (entity instanceof GroundEntity) {
      return 'Ground';
    }
    if (entity instanceof VehicleEntity) {
      return 'Vehicle';
    }
    if (entity instanceof AgentEntity) {
      return 'Agent';
    }
    if (entity instanceof EquipmentEntity) {
      return 'Equipment';
    }
    if (entity instanceof MachineEntity) {
      return 'Machine';
    }
    if (entity instanceof ConveyorEntity) {
      return 'Conveyor';
    }
    if (entity instanceof RobotEntity) {
      return 'Robot';
    }
    if (entity instanceof RackEntity) {
      return 'Rack';
    }
    if (entity instanceof CabinetEntity) {
      return 'Cabinet';
    }
    if (entity instanceof LightEntity) {
      return 'Light';
    }
    if (entity instanceof CargoEntity) {
      return 'Cargo';
    }
    if (entity instanceof VegetationEntity) {
      return 'Plant';
    }
    if (entity instanceof BirdEntity) {
      return 'Bird';
    }
    if (entity instanceof CubeEntity) {
      return 'Cube';
    }
    return 'Entity';
  }

  onHour(hour: number): void {
    this.hour = hour;
  }

  setHour(event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    if (!Number.isFinite(value)) {
      return;
    }
    this.hour = value;
    this.viewer.setHour(value);
  }

  toggleDay(): void {
    this.dayPlaying = !this.dayPlaying;
    this.viewer.setDayPlaying(this.dayPlaying);
  }

  formatHour(hour: number): string {
    const whole = ((Math.floor(hour) % 24) + 24) % 24;
    const minutes = Math.floor((hour - Math.floor(hour)) * 60);
    return `${String(whole).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  }

  formatPosition(value: Vec3): string {
    return `${value.x.toFixed(2)}, ${value.y.toFixed(2)}, ${value.z.toFixed(2)}`;
  }

  formatRotation(value: Vec3): string {
    const degrees = (radians: number) => Math.round(radians * 180 / Math.PI);
    return `${degrees(value.x)}°, ${degrees(value.y)}°, ${degrees(value.z)}°`;
  }

  setSlopeWidth(building: BuildingEntity, event: Event): void {
    this.updateSlope(building, event, building.getSlopeWidth(), (value) => building.setSlopeWidth(value), true);
  }

  setSlopeHeight(building: BuildingEntity, event: Event): void {
    this.updateSlope(building, event, building.getSlopeHeight(), (value) => building.setSlopeHeight(value), true);
  }

  setWallMaterial(building: BuildingEntity, event: Event): void {
    this.updateMaterial(event, building.getWallMaterial(), (value) => building.setWallMaterial(value));
  }

  setRoofMaterial(building: BuildingEntity, event: Event): void {
    this.updateMaterial(event, building.getRoofMaterial(), (value) => building.setRoofMaterial(value));
  }

  setRoof(building: BuildingEntity, event: Event): void {
    this.updateOption(event, this.roofKinds, building.getRoof(), (value) => building.setRoof(value));
  }

  setBuildingKind(building: BuildingEntity, event: Event): void {
    this.updateOption(event, this.buildingKinds, building.getKind(), (value) => building.setKind(value));
  }

  setBuildingWidth(building: BuildingEntity, event: Event): void {
    this.updatePositive(event, building.getWidth(), (value) => building.setWidth(value));
    (event.target as HTMLInputElement).value = String(building.getWidth());
  }

  setBuildingDepth(building: BuildingEntity, event: Event): void {
    this.updatePositive(event, building.getDepth(), (value) => building.setDepth(value));
    (event.target as HTMLInputElement).value = String(building.getDepth());
  }

  setBuildingHeight(building: BuildingEntity, event: Event): void {
    this.updatePositive(event, building.getHeight(), (value) => building.setHeight(value));
    (event.target as HTMLInputElement).value = String(building.getHeight());
  }

  setGroundWidth(ground: GroundEntity, event: Event): void {
    this.updatePositive(event, ground.getWidth(), (value) => ground.setWidth(value));
  }

  setGroundDepth(ground: GroundEntity, event: Event): void {
    this.updatePositive(event, ground.getDepth(), (value) => ground.setDepth(value));
  }

  setVehicleKind(vehicle: VehicleEntity, event: Event): void {
    const input = event.target as HTMLSelectElement;
    const kind = this.vehicleKinds.find((entry) => entry.id === input.value);
    if (!kind) {
      input.value = vehicle.getKind();
      return;
    }
    vehicle.setKind(kind.id);
  }

  setVehicleLook(vehicle: VehicleEntity, event: Event): void {
    const input = event.target as HTMLSelectElement;
    const look = this.vehicleLooks.find((entry) => entry.id === input.value);
    if (!look) {
      input.value = vehicle.getLook();
      return;
    }
    vehicle.setLook(look.id);
  }

  setAgentSkin(agent: AgentEntity, event: Event): void {
    this.updateOption(event, this.agentSkins, agent.getSkin(), (value) => agent.setSkin(value));
  }

  setAgentOutfit(agent: AgentEntity, event: Event): void {
    this.updateOption(event, this.agentOutfits, agent.getOutfit(), (value) => agent.setOutfit(value));
  }

  setAgentHair(agent: AgentEntity, event: Event): void {
    this.updateOption(event, this.agentHairs, agent.getHair(), (value) => agent.setHair(value));
  }

  setAgentCorpulence(agent: AgentEntity, event: Event): void {
    this.updateOption(event, this.agentCorpulences, agent.getCorpulence(), (value) => agent.setCorpulence(value));
  }

  setAgentHairColor(agent: AgentEntity, event: Event): void {
    this.updateOption(event, this.agentHairColors, agent.getHairColorId(), (value) => agent.setHairColor(value));
  }

  setMachineKind(machine: MachineEntity, event: Event): void {
    this.updateOption(event, this.machineKinds, machine.getKind(), (value) => machine.setKind(value));
  }

  setCabinetKind(cabinet: CabinetEntity, event: Event): void {
    this.updateOption(event, this.cabinetKinds, cabinet.getKind(), (value) => cabinet.setKind(value));
  }

  setLightKind(light: LightEntity, event: Event): void {
    this.updateOption(event, this.lightKinds, light.getKind(), (value) => light.setKind(value));
  }

  setChairLook(equipment: EquipmentEntity, event: Event): void {
    this.updateOption(event, this.chairLooks, equipment.getChairLook(), (value) => equipment.setChairLook(value));
  }

  setEquipmentWidth(equipment: EquipmentEntity, event: Event): void {
    this.updatePositive(event, equipment.getWidth(), (value) => equipment.setWidth(value));
    (event.target as HTMLInputElement).value = String(equipment.getWidth());
  }

  setEquipmentDepth(equipment: EquipmentEntity, event: Event): void {
    this.updatePositive(event, equipment.getDepth(), (value) => equipment.setDepth(value));
    (event.target as HTMLInputElement).value = String(equipment.getDepth());
  }

  setEquipmentHeight(equipment: EquipmentEntity, event: Event): void {
    this.updatePositive(event, equipment.getHeight(), (value) => equipment.setHeight(value));
    (event.target as HTMLInputElement).value = String(equipment.getHeight());
  }

  setEquipmentKind(equipment: EquipmentEntity, event: Event): void {
    this.updateOption(event, this.equipmentKinds, equipment.getKind(), (value) => equipment.setKind(value));
  }

  setRackWidth(rack: RackEntity, event: Event): void {
    this.updatePositive(event, rack.getWidth(), (value) => rack.setWidth(value));
    (event.target as HTMLInputElement).value = String(rack.getWidth());
  }

  setRackFloors(rack: RackEntity, event: Event): void {
    this.updatePositive(event, rack.getFloors(), (value) => rack.setFloors(value));
    (event.target as HTMLInputElement).value = String(rack.getFloors());
  }

  trackPoint(index: number): number {
    return index;
  }

  trackSceneGroup(_index: number, group: { id: string }): string {
    return group.id;
  }

  trackSceneNode(_index: number, node: SceneBranch): string {
    return node.entity.id;
  }

  trackAnimation(_index: number, clip: AvailableAnimation): string {
    return clip.id;
  }

  setConveyorPoint(conveyor: ConveyorEntity, index: number, axis: 'x' | 'y' | 'z', event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = Number(input.value);
    const path = conveyor.getPath();
    const point = path[index];
    if (!point || !Number.isFinite(value)) {
      if (point) {
        input.value = String(point[axis]);
      }
      return;
    }
    path[index] = { ...point, [axis]: value };
    conveyor.setPath(path);
  }

  setCargoKind(cargo: CargoEntity, event: Event): void {
    this.updateOption(event, this.cargoKinds, cargo.getKind(), (value) => cargo.setKind(value));
  }

  setScreenKind(screen: ScreenEntity, event: Event): void {
    this.updateOption(event, this.screenKinds, screen.getKind(), (value) => screen.setKind(value));
  }

  setScreenText(screen: ScreenEntity, event: Event): void {
    screen.setText((event.target as HTMLTextAreaElement).value);
  }

  setScreenSize(screen: ScreenEntity, event: Event): void {
    const input = event.target as HTMLInputElement;
    const fontSize = Number(input.value);
    if (!Number.isFinite(fontSize)) {
      input.value = String(screen.getFontSize());
      return;
    }
    screen.setFontSize(fontSize);
    input.value = String(screen.getFontSize());
  }

  setScreenInk(screen: ScreenEntity, event: Event): void {
    screen.setInk((event.target as HTMLInputElement).value);
  }

  setScreenWidth(screen: ScreenEntity, event: Event): void {
    this.updatePositive(event, screen.getWidth(), (value) => screen.setWidth(value));
    (event.target as HTMLInputElement).value = String(screen.getWidth());
  }

  setScreenHeight(screen: ScreenEntity, event: Event): void {
    this.updatePositive(event, screen.getHeight(), (value) => screen.setHeight(value));
    (event.target as HTMLInputElement).value = String(screen.getHeight());
  }

  setScreenBackground(screen: ScreenEntity, event: Event): void {
    screen.setBackground((event.target as HTMLInputElement).value);
  }

  setVegetationKind(plant: VegetationEntity, event: Event): void {
    this.updateOption(event, this.vegetationKinds, plant.getKind(), (value) => plant.setKind(value));
  }

  isTreeKind(kind: string): boolean {
    return isTree(kind);
  }

  setVegetationSize(plant: VegetationEntity, event: Event): void {
    const input = event.target as HTMLInputElement;
    const size = Number(input.value);
    if (!Number.isFinite(size)) {
      input.value = String(plant.getSize());
      return;
    }
    plant.setSize(size);
    input.value = String(plant.getSize());
  }

  setBirdKind(bird: BirdEntity, event: Event): void {
    this.updateOption(event, this.birdKinds, bird.getKind(), (value) => bird.setKind(value));
  }

  setGroundZIndex(ground: GroundEntity, event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = Number(input.value);
    if (!Number.isFinite(value)) {
      input.value = String(ground.getZIndex());
      return;
    }
    ground.setZIndex(value);
  }

  setGroundMaterial(ground: GroundEntity, event: Event): void {
    const input = event.target as HTMLSelectElement;
    const material = this.groundMaterials.find((entry) => entry.id === input.value);
    if (!material) {
      input.value = ground.getMaterial();
      return;
    }
    ground.setMaterial(material.id);
  }

  addOpening(building: BuildingEntity, type: BuildingOpeningKind): void {
    building.addOpening(type);
  }

  removeOpening(building: BuildingEntity, index: number): void {
    building.removeOpening(index);
  }

  setOpeningKind(building: BuildingEntity, index: number, event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    const kind = this.openingKinds.find((entry) => entry.id === value);
    if (!kind) {
      return;
    }
    building.setOpening(index, { type: kind.id });
  }

  setOpeningWall(building: BuildingEntity, index: number, event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    const wall = this.walls.find((entry) => entry.id === value);
    if (!wall) {
      return;
    }
    building.setOpening(index, { wall: wall.id });
  }

  setOpeningNumber(building: BuildingEntity, index: number, field: 'along' | 'width' | 'height' | 'sill', event: Event): void {
    const input = event.target as HTMLInputElement;
    const opening = building.getOpenings()[index];
    const value = Number(input.value);
    const valid = Number.isFinite(value) && (field === 'along' || (field === 'sill' ? value >= 0 : value > 0));
    if (!opening || !valid) {
      if (opening) {
        input.value = String(opening[field] ?? 0);
      }
      return;
    }
    building.setOpening(index, { [field]: value });
  }

  toggleGizmo(): void {
    const entity = this.selected;
    if (!entity || entity.getHolder()) {
      return;
    }
    this.stopGrab();
    this.stopTransfer();
    this.cancelRouteDraft();
    this.gizmo = !this.gizmo;
    this.viewer.setGizmo(this.gizmo);
  }

  stopGizmo(): void {
    if (!this.gizmo) {
      return;
    }
    this.gizmo = false;
    this.viewer.setGizmo(false);
  }

  moveSelected(entity: AbstractEntity): void {
    const movable = this.asMovable(entity);
    if (!movable || movable.isTraveling) {
      return;
    }
    this.togglePlace(movable);
  }

  togglePlace(entity: MovableEntity): void {
    this.stopGizmo();
    this.stopGrab();
    if (entity.isTraveling) {
      return;
    }
    if (this.placing === entity) {
      this.startRoute(entity);
      return;
    }
    this.cancelRouteDraft();
    this.placing = entity;
    this.viewer.setMapPicking(true);
  }

  zoomSelected(): void {
    const entity = this.selected;
    if (!entity) {
      return;
    }
    const focus = entity.getFocus();
    this.viewer.focus(focus.x, focus.y, focus.z, focus.radius);
    this.tracked = entity;
    this.viewer.track(entity);
  }

  multiplySelected(): void {
    const entity = this.selected;
    if (!entity) {
      return;
    }
    const origin = entity.getPosition();
    const copies = 9;
    const span = this.footprint(entity) + 0.8;
    const radius = span / (2 * Math.sin(Math.PI / copies));
    for (let index = 0; index < copies; index += 1) {
      const angle = (index / copies) * Math.PI * 2;
      this.place(createEntity(this.definitionOf(entity, {
        x: origin.x + Math.cos(angle) * radius,
        y: origin.y,
        z: origin.z + Math.sin(angle) * radius,
      })));
    }
  }

  recolorSelected(): void {
    const cube = this.selectedCube;
    if (!cube) {
      return;
    }
    const next = COLORS[(COLORS.indexOf(cube.getColor()) + 1) % COLORS.length];
    cube.setColor(next);
  }

  removeSelected(): void {
    const entity = this.selected;
    if (!entity) {
      return;
    }
    if (this.placing === entity) {
      this.cancelRouteDraft();
    }
    if (this.moving === entity) {
      this.moving = null;
      if (!this.placing) {
        this.viewer.setRoutePreview(null);
      }
    }
    const wasCarrier = this.selected === entity || this.grabTrip === entity;
    const wasTarget = this.grabTarget === entity;
    for (const other of this.entities) {
      other.removeToGrab(entity);
    }
    if (wasCarrier) {
      this.stopGrab();
      this.stopTransfer();
    } else if (wasTarget) {
      this.grabTrip?.halt();
      this.grabTarget = null;
      this.grabTrip = null;
      this.seeking = false;
      if (!this.placing) {
        this.viewer.setRoutePreview(null);
      }
      this.pursueGrab();
    }
    const index = this.entities.indexOf(entity);
    if (index >= 0) {
      this.entities.splice(index, 1);
    }
    this.viewer.removeEntity(entity);
  }

  private isHelicopter(entity: AbstractEntity | null): boolean {
    return entity instanceof VehicleEntity && entity.getKind() === 'helicoptere';
  }

  private startRoute(entity: MovableEntity): void {
    const points = this.routePoints.slice();
    if (points.length === 0 || !entity.follow(points)) {
      this.cancelRouteDraft();
      return;
    }
    this.moving = entity;
    this.placing = null;
    this.routePoints = [];
    this.viewer.setMapPicking(false);
    this.viewer.setRoutePreview(null);
  }

  private grabTarget: AbstractEntity | null = null;
  private grabTrip: MovableEntity | null = null;

  private completeGrab(): void {
    const carrier = this.selected;
    const target = this.grabTarget;
    this.grabTarget = null;
    this.grabTrip = null;
    this.seeking = false;
    if (carrier && target && (!this.entities.includes(target) || !carrier.carry(target))) {
      carrier.removeToGrab(target);
    }
    this.pursueGrab();
  }

  private pursueGrab(): void {
    const carrier = this.selected;
    if (!carrier || !this.grabbing) {
      return;
    }
    while (carrier.getToGrab().length > 0) {
      const target = carrier.getToGrab()[0];
      if (!this.entities.includes(target)) {
        carrier.removeToGrab(target);
        continue;
      }
      const movable = this.asMovable(carrier);
      if (!movable) {
        if (!carrier.carry(target)) {
          carrier.removeToGrab(target);
        }
        continue;
      }
      const here = movable.getPosition();
      const there = target.getPosition();
      const distance = Math.hypot(there.x - here.x, there.z - here.z);
      const helicopter = this.isHelicopter(movable);
      const reach = helicopter ? 2 : 1.3;
      this.grabTarget = target;
      if (distance <= reach && (!helicopter || here.y > 3)) {
        if (!carrier.carry(target)) {
          carrier.removeToGrab(target);
        }
        this.grabTarget = null;
        continue;
      }
      const scale = distance === 0 ? 0 : (distance - reach) / distance;
      const point = helicopter
        ? { x: there.x, z: there.z, land: false }
        : { x: here.x + (there.x - here.x) * scale, z: here.z + (there.z - here.z) * scale };
      if (!movable.follow([point])) {
        if (!carrier.carry(target)) {
          carrier.removeToGrab(target);
        }
        this.grabTarget = null;
        continue;
      }
      this.grabTrip = movable;
      this.seeking = true;
      this.moving = movable;
      this.viewer.setRoutePreview(null);
      return;
    }
    this.grabTarget = null;
    this.grabTrip = null;
    this.seeking = false;
    if (this.moving && !this.moving.isTraveling) {
      this.moving = null;
    }
    if (!this.placing) {
      this.viewer?.setRoutePreview(null);
    }
  }

  private dropIfAutomatic(carrier: AbstractEntity | null): void {
    if (carrier && carrier.dropsAutomatically() && carrier.getCarried().length > 0) {
      carrier.dropCarried();
    }
  }

  private stopTransfer(): void {
    if (!this.transferring) {
      return;
    }
    this.transferring = false;
    this.transferPicks.splice(0, this.transferPicks.length);
    if (!this.grabbing) {
      this.viewer?.setGrabbing(false);
    }
  }

  private stopGrab(): void {
    if (!this.grabbing && !this.grabTarget) {
      return;
    }
    this.grabTarget = null;
    const trip = this.grabTrip;
    this.grabTrip = null;
    this.seeking = false;
    trip?.halt();
    this.grabbing = false;
    this.viewer?.setGrabbing(false);
    if (!this.placing) {
      this.viewer?.setRoutePreview(null);
    }
  }

  private cancelRouteDraft(): void {
    const hadDraft = this.placing !== null && this.routePoints.length > 0;
    this.placing = null;
    this.routePoints = [];
    this.viewer?.setMapPicking(false);
    if (hadDraft || !this.moving) {
      this.viewer?.setRoutePreview(null);
    }
  }

  private drawRoute(entity: MovableEntity): void {
    const position = entity.getPosition();
    this.viewer.setRoutePreview([
      { x: position.x, z: position.z },
      ...this.routePoints,
    ]);
  }

  setConveyorTransfer(conveyor: ConveyorEntity, event: Event): void {
    const id = (event.target as HTMLSelectElement).value;
    conveyor.setAutoTransfer(id ? this.entityById(id) : null);
  }

  transferTargets(conveyor: ConveyorEntity): AbstractEntity[] {
    return this.entities
      .filter((entity) => entity !== conveyor && entity.isSelectable() && !entity.id.startsWith('decor-'))
      .sort((a, b) => this.transferTargetLabel(a).localeCompare(this.transferTargetLabel(b)));
  }

  transferTargetLabel(entity: AbstractEntity): string {
    const named = entity as AbstractEntity & { getName?: () => string };
    if (typeof named.getName === 'function') {
      const name = named.getName().trim();
      if (name) {
        return name;
      }
    }
    return entity.id;
  }

  private loadScenette(id: string): void {
    const scenette = this.scenettes.find((item) => item.id === id);
    if (!scenette) {
      return;
    }
    const request = ++this.scenetteRequest;
    forkJoin({
      scene: this.http.get<SceneFile>(scenette.scene),
      orchestrations: this.http.get<OrchestrationFile>(scenette.orchestrations),
    }).subscribe(({ scene, orchestrations }) => {
      if (request !== this.scenetteRequest) {
        return;
      }
      this.applyScene(scene, orchestrations.orchestrations ?? []);
    });
  }

  private applyScene(scene: SceneFile, documents: OrchestrationDocument[]): void {
    this.orchestrationsBoucle.clear();
    this.animationsBoucle.clear();
    this.stopGrab();
    this.stopTransfer();
    this.stopGizmo();
    this.cancelRouteDraft();
    this.moving = null;
    this.tracked = null;
    this.viewer.track(null);
    this.viewer.clear();
    this.entities.splice(0, this.entities.length);
    this.orchestrationsEnCours.clear();
    this.animationsEnCours.clear();
    this.clearRecord(this.orchestrationMessages);
    this.clearRecord(this.animationMessages);
    this.selected = null;
    this.sceneFile = scene;
    this.orchestrations = documents;
    this.currentBiome = scene.decor?.biome ?? null;
    this.decorLabel = biomeLabel(scene.decor?.biome);
    for (const definition of extendScene(scene)) {
      this.place(createEntity(definition));
    }
    this.installerPassagers(scene);
    this.installerTransferts(scene);
    this.frameFactory();
    this.viewer.setBiome(this.currentBiome);
  }

  private clearRecord(record: Record<string, string>): void {
    for (const key of Object.keys(record)) {
      delete record[key];
    }
  }

  private installerTransferts(file: SceneFile): void {
    for (const definition of file.entities ?? []) {
      const legacy = definition as { type: string; kind?: string; transferTo?: string; id?: string };
      const isConveyor = legacy.type === 'conveyor' || (legacy.type === 'equipment' && legacy.kind === 'convoyeur');
      if (!isConveyor || !legacy.transferTo || !legacy.id) {
        continue;
      }
      const conveyor = this.entityById(legacy.id);
      const target = this.entityById(legacy.transferTo);
      if (conveyor instanceof ConveyorEntity && target) {
        conveyor.setAutoTransfer(target);
      }
    }
  }

  private installerPassagers(file: SceneFile): void {
    for (const definition of file.entities ?? []) {
      if ((definition.type !== 'agent' && definition.type !== 'cargo') || !definition.aboard || !definition.id) {
        continue;
      }
      const passager = this.entityById(definition.id);
      const support = this.entityById(definition.aboard);
      if (!passager || !support) {
        continue;
      }
      if (definition.type === 'agent') {
        support.board(passager);
      } else {
        support.carry(passager, false);
      }
    }
  }

  private entityById(id: string): AbstractEntity | null {
    return this.entities.find((entity) => entity.id === id) ?? null;
  }

  private frameFactory(): void {
    const buildings = this.entities.filter((entity) => entity instanceof BuildingEntity && !entity.id.startsWith('decor-'));
    if (buildings.length === 0) {
      this.viewer.lookAt(0, 4, 1);
      return;
    }
    const center = buildings.reduce((total, building) => {
      const position = building.getPosition();
      return { x: total.x + position.x, z: total.z + position.z };
    }, { x: 0, z: 0 });
    this.viewer.lookAt(center.x / buildings.length, 4, center.z / buildings.length, 72);
  }

  private dropDecor(): void {
    for (const entity of this.entities.filter((entry) => entry.id.startsWith('decor-'))) {
      if (this.placing === entity) {
        this.cancelRouteDraft();
      }
      if (this.moving === entity) {
        this.moving = null;
        this.viewer.setRoutePreview(null);
      }
      const index = this.entities.indexOf(entity);
      if (index >= 0) {
        this.entities.splice(index, 1);
      }
      this.viewer.removeEntity(entity);
    }
  }

  private sceneFolder(entity: AbstractEntity): string {
    if (entity.id.startsWith('decor-')) {
      return 'decor';
    }
    if (entity instanceof BuildingEntity) {
      return 'building';
    }
    if (entity instanceof GroundEntity) {
      return 'ground';
    }
    if (entity instanceof VehicleEntity) {
      return 'vehicle';
    }
    if (entity instanceof AgentEntity) {
      return 'agent';
    }
    if (entity instanceof BirdEntity) {
      return 'bird';
    }
    if (entity instanceof EquipmentEntity) {
      return 'equipment';
    }
    if (entity instanceof MachineEntity) {
      return 'machine';
    }
    if (entity instanceof ConveyorEntity) {
      return 'conveyor';
    }
    if (entity instanceof RobotEntity) {
      return 'robot';
    }
    if (entity instanceof RackEntity) {
      return 'rack';
    }
    if (entity instanceof CabinetEntity) {
      return 'cabinet';
    }
    if (entity instanceof LightEntity) {
      return 'light';
    }
    if (entity instanceof CargoEntity) {
      return 'cargo';
    }
    if (entity instanceof VegetationEntity) {
      return 'vegetation';
    }
    if (entity instanceof ScreenEntity) {
      return 'screen';
    }
    if (entity instanceof CubeEntity) {
      return 'cube';
    }
    return 'decor';
  }

  sceneName(entity: AbstractEntity): string {
    if (entity instanceof CubeEntity) {
      return 'Cube';
    }
    if (
      entity instanceof BuildingEntity
      || entity instanceof GroundEntity
      || entity instanceof VehicleEntity
      || entity instanceof AgentEntity
      || entity instanceof BirdEntity
      || entity instanceof EquipmentEntity
      || entity instanceof MachineEntity
      || entity instanceof ConveyorEntity
      || entity instanceof RobotEntity
      || entity instanceof RackEntity
      || entity instanceof CabinetEntity
      || entity instanceof LightEntity
      || entity instanceof CargoEntity
      || entity instanceof VegetationEntity
      || entity instanceof ScreenEntity
    ) {
      const name = entity.getName().trim();
      return name || entity.id;
    }
    return entity.id;
  }

  private sceneIcon(entity: AbstractEntity): string {
    if (entity instanceof VehicleEntity) {
      return vehicleIcon(entity.getKind());
    }
    switch (this.sceneFolder(entity)) {
      case 'building':
        return entity instanceof BuildingEntity && entity.getKind() === 'salle' ? 'meeting_room' : 'domain';
      case 'ground':
        return 'grid_on';
      case 'agent':
        return 'person';
      case 'bird':
        return 'air';
      case 'machine':
        return 'precision_manufacturing';
      case 'conveyor':
        return 'linear_scale';
      case 'robot':
        return 'smart_toy';
      case 'rack':
        return 'view_week';
      case 'cabinet':
        return 'inventory';
      case 'light':
        return 'lightbulb';
      case 'equipment':
        return 'build';
      case 'cargo':
        return 'inventory_2';
      case 'vegetation':
        return 'park';
      case 'screen':
        return 'tv';
      case 'cube':
        return 'crop_square';
      default:
        return 'forest';
    }
  }

  private writeDrag(event: DragEvent, payload: { source: 'scene'; id: string } | { source: 'catalog'; type: CatalogLeaf['type']; kind?: string }): void {
    if (!event.dataTransfer) {
      return;
    }
    event.dataTransfer.setData(DRAG_TYPE, JSON.stringify(payload));
    event.dataTransfer.effectAllowed = 'copy';
  }

  private dragAllowed(event: DragEvent): boolean {
    const types = event.dataTransfer?.types;
    return !!types && Array.from(types).includes(DRAG_TYPE);
  }

  private moveSceneEntity(id: string, point: Vec3): void {
    const entity = this.entityById(id);
    if (!entity || entity.id.startsWith('decor-')) {
      return;
    }
    const holder = entity.getHolder();
    if (holder) {
      holder.dropCarried([entity]);
    }
    const y = entity instanceof BirdEntity ? 3.2 : entity instanceof CubeEntity ? entity.getSize() / 2 : 0;
    entity.setPosition(point.x, y, point.z);
    this.viewer.select(entity.id);
  }

  private spawnCatalog(type: CatalogLeaf['type'], kind: string | undefined, point: Vec3): AbstractEntity | null {
    const position = { x: point.x, y: 0, z: point.z };
    switch (type) {
      case 'cube':
        return new CubeEntity({ position: { ...position, y: 0.5 }, color: COLORS[this.entities.length % COLORS.length] });
      case 'building': {
        const found = BUILDING_KINDS.find((entry) => entry.id === kind);
        if (!found) {
          return null;
        }
        if (found.id === 'salle') {
          return new BuildingEntity({ kind: 'salle', name: 'Room', width: 6, depth: 5, height: 2.6, position });
        }
        return new BuildingEntity({ kind: 'batiment', name: 'Building', width: 10, depth: 8, height: 4, roof: 'plat', position });
      }
      case 'ground':
        return new GroundEntity({ name: 'Sol', width: 16, depth: 12, position });
      case 'vehicle': {
        const found = VEHICLE_KINDS.find((entry) => entry.id === kind);
        return found ? new VehicleEntity({ kind: found.id, position }) : null;
      }
      case 'agent':
        return new AgentEntity({ position });
      case 'bird': {
        const found = BIRD_KINDS.find((entry) => entry.id === kind);
        return found ? new BirdEntity({ kind: found.id, position: { ...position, y: 3.2 } }) : null;
      }
      case 'equipment': {
        const found = EQUIPMENT_KINDS.find((entry) => entry.id === kind);
        return found ? new EquipmentEntity({ kind: found.id, position }) : null;
      }
      case 'machine': {
        const found = MACHINE_KINDS.find((entry) => entry.id === kind);
        return found ? new MachineEntity({ kind: found.id, position }) : null;
      }
      case 'conveyor':
        return new ConveyorEntity({ position });
      case 'robot':
        return new RobotEntity({ position });
      case 'rack':
        return new RackEntity({ position });
      case 'cabinet': {
        const found = CABINET_KINDS.find((entry) => entry.id === kind);
        return found ? new CabinetEntity({ kind: found.id, position }) : null;
      }
      case 'light': {
        const found = LIGHT_KINDS.find((entry) => entry.id === kind);
        return found ? new LightEntity({ kind: found.id, position }) : null;
      }
      case 'cargo': {
        const found = CARGO_KINDS.find((entry) => entry.id === kind);
        return found ? new CargoEntity({ kind: found.id, position }) : null;
      }
      case 'vegetation': {
        const found = VEGETATION_KINDS.find((entry) => entry.id === kind);
        return found ? new VegetationEntity({ kind: found.id, position }) : null;
      }
      case 'screen': {
        const found = SCREEN_KINDS.find((entry) => entry.id === kind);
        return found ? new ScreenEntity({ kind: found.id, position }) : null;
      }
      default:
        return null;
    }
  }

  private place(entity: AbstractEntity): void {
    this.viewer.addEntity(entity);
    this.entities.push(entity);
  }

  /** Ground size used to keep the ten copies from overlapping. */
  private footprint(entity: AbstractEntity): number {
    if (entity instanceof CubeEntity) {
      return entity.getSize();
    }
    if (entity instanceof BuildingEntity) {
      return Math.max(entity.getWidth(), entity.getDepth());
    }
    if (entity instanceof GroundEntity) {
      return Math.max(entity.getWidth(), entity.getDepth());
    }
    if (entity instanceof EquipmentEntity) {
      return Math.max(entity.getWidth(), entity.getDepth(), 1);
    }
    if (entity instanceof RackEntity) {
      return Math.max(entity.getWidth(), 1.6);
    }
    if (entity instanceof ConveyorEntity) {
      const path = entity.getPath();
      let span = 1.6;
      for (const point of path) {
        span = Math.max(span, Math.abs(point.x), Math.abs(point.z));
      }
      return span;
    }
    if (entity instanceof ScreenEntity) {
      return Math.max(entity.getWidth(), 0.6);
    }
    return Math.max(1.2, entity.getFocus().radius / 1.6);
  }

  private definitionOf(entity: AbstractEntity, position: Vec3): EntityDefinition {
    const pose = {
      position,
      rotation: entity.getRotation(),
      selectable: entity.isSelectable(),
      showLabel: entity.showsHoverLabel(),
      label: entity.getHoverLabelText(),
    };
    if (entity instanceof CubeEntity) {
      return { ...pose, type: 'cube', size: entity.getSize(), color: entity.getColor() };
    }
    if (entity instanceof BuildingEntity) {
      return {
        ...pose,
        type: 'building',
        name: entity.getName(),
        kind: entity.getKind(),
        width: entity.getWidth(),
        height: entity.getHeight(),
        depth: entity.getDepth(),
        slopeWidth: entity.getSlopeWidth(),
        slopeHeight: entity.getSlopeHeight(),
        wallMaterial: entity.getWallMaterial(),
        roofMaterial: entity.getRoofMaterial(),
        roof: entity.getRoof(),
        chimney: entity.hasChimney(),
        openings: entity.getOpenings().map((opening) => ({ ...opening })),
        windowColor: entity.getWindowColor(),
      };
    }
    if (entity instanceof GroundEntity) {
      const heightmap = entity.getHeightmap();
      return {
        ...pose,
        type: 'ground',
        name: entity.getName(),
        width: entity.getWidth(),
        depth: entity.getDepth(),
        material: entity.getMaterial(),
        zIndex: entity.getZIndex(),
        ...(heightmap ? { heightmap } : {}),
      };
    }
    if (entity instanceof VehicleEntity) {
      return { ...pose, type: 'vehicle', name: entity.getName(), kind: entity.getKind(), look: entity.getLook() };
    }
    if (entity instanceof AgentEntity) {
      return {
        ...pose,
        type: 'agent',
        name: entity.getName(),
        skin: entity.getSkin(),
        outfit: entity.getOutfit(),
        hair: entity.getHair(),
        hairColor: entity.getHairColorId(),
        corpulence: entity.getCorpulence(),
      };
    }
    if (entity instanceof BirdEntity) {
      return { ...pose, type: 'bird', name: entity.getName(), kind: entity.getKind() };
    }
    if (entity instanceof EquipmentEntity) {
      return {
        ...pose,
        type: 'equipment',
        name: entity.getName(),
        kind: entity.getKind(),
        chairLook: entity.getChairLook(),
        width: entity.getWidth(),
        depth: entity.getDepth(),
        height: entity.getHeight(),
        pied: entity.getKind() === 'chargeur' ? entity.isSolid() : undefined,
      };
    }
    if (entity instanceof MachineEntity) {
      return { ...pose, type: 'machine', name: entity.getName(), kind: entity.getKind() };
    }
    if (entity instanceof ConveyorEntity) {
      return {
        ...pose,
        type: 'conveyor',
        name: entity.getName(),
        path: entity.getPath().map((point) => ({ ...point })),
        transferTo: entity.getAutoTransfer()?.id,
      };
    }
    if (entity instanceof RobotEntity) {
      return { ...pose, type: 'robot', name: entity.getName() };
    }
    if (entity instanceof RackEntity) {
      return { ...pose, type: 'rack', name: entity.getName(), width: entity.getWidth(), floors: entity.getFloors() };
    }
    if (entity instanceof CabinetEntity) {
      return { ...pose, type: 'cabinet', name: entity.getName(), kind: entity.getKind() };
    }
    if (entity instanceof LightEntity) {
      return { ...pose, type: 'light', name: entity.getName(), kind: entity.getKind() };
    }
    if (entity instanceof CargoEntity) {
      return { ...pose, type: 'cargo', name: entity.getName(), kind: entity.getKind() };
    }
    if (entity instanceof VegetationEntity) {
      return {
        ...pose,
        type: 'vegetation',
        name: entity.getName(),
        kind: entity.getKind(),
        ...(isTree(entity.getKind()) && entity.getSize() !== 1 ? { size: entity.getSize() } : {}),
      };
    }
    if (entity instanceof ScreenEntity) {
      return {
        ...pose,
        type: 'screen',
        name: entity.getName(),
        kind: entity.getKind(),
        text: entity.getText(),
        fontSize: entity.getFontSize(),
        ink: entity.getInk(),
        width: entity.getWidth(),
        height: entity.getHeight(),
        background: entity.getBackground(),
      };
    }
    if (entity instanceof SceneryEntity) {
      return {
        ...pose,
        type: 'scenery',
        name: entity.getName(),
        props: entity.getProps().map((prop) => ({ ...prop })),
      };
    }
    return { ...pose, type: 'cube', size: 1 };
  }

  private updateOption<T extends string>(
    event: Event,
    options: readonly { id: T }[],
    current: T,
    apply: (value: T) => void,
  ): void {
    const input = event.target as HTMLSelectElement;
    const match = options.find((entry) => entry.id === input.value);
    if (!match) {
      input.value = current;
      return;
    }
    apply(match.id);
  }

  private updatePositive(event: Event, current: number, apply: (value: number) => void): void {
    const input = event.target as HTMLInputElement;
    const value = Number(input.value);
    if (!Number.isFinite(value) || !(value > 0)) {
      input.value = String(current);
      return;
    }
    apply(value);
  }

  private updateSlope(
    building: BuildingEntity,
    event: Event,
    current: number,
    apply: (value: number) => void,
    mustBePositive: boolean,
  ): void {
    const input = event.target as HTMLInputElement;
    const value = Number(input.value);
    const valid = Number.isFinite(value) && (mustBePositive ? value > 0 : value >= 0);
    if (!valid) {
      input.value = String(current);
      return;
    }
    apply(value);
  }

  private updateMaterial(
    event: Event,
    current: BuildingMaterialId,
    apply: (value: BuildingMaterialId) => void,
  ): void {
    const input = event.target as HTMLSelectElement;
    const value = input.value;
    const material = this.materials.find((entry) => entry.id === value);
    if (!material) {
      input.value = current;
      return;
    }
    apply(material.id);
  }
}

function realHour(date = new Date()): number {
  return date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600 + date.getMilliseconds() / 3_600_000;
}
