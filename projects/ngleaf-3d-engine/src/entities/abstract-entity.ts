import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Node } from '@babylonjs/core/node';
import { Scene } from '@babylonjs/core/scene';
import { AnimationClip, AvailableAnimation, ExecutionAnimation, AnimationRequest } from './animation-command';
import { Behaviour, BehaviourSummary, BehaviourEngine, Profile } from './behaviour';
import { EntityCommand, CommandExecution, startMovement, advanceMovement, checkMovement } from './movement-command';
import { ExecutionOrchestration, Orchestration, checkOrchestration } from './orchestration';
import { batchIdenticalMeshes, syncThinFollowers, ThinFollower } from './batch-thin';
import { detailDistance, meshExtent } from './detail-lod';
import { adoptPooledMeshes, releasePooled } from './shared-thin';
import { trackEntity, untrackEntity } from './solid-map';
import { Vec3 } from './vec3';

/** How an entity picks up an object, and how that object travels when it is handed over. */
export type HandoffStyle = 'arms' | 'bed' | 'forks' | 'lift' | 'sling' | 'roof' | 'cabin' | 'hop';

/** Free data kept on an entity. The engine does not read `metadata`. */
export interface EntityMetadataOptions {
  metadata?: any;
  /** A click selects this entity only when this is true. Omitted means not selectable. */
  selectable?: boolean;
}

export abstract class AbstractEntity {
  readonly id: string;

  private metadata: any = undefined;

  private scene: Scene | null = null;
  private node: TransformNode | null = null;
  private position: Vec3 = { x: 0, y: 0, z: 0 };
  private rotation: Vec3 = { x: 0, y: 0, z: 0 };
  private visible = true;
  private highlighted = false;
  private hoverLabel: string | null = null;
  private hoverLabelEnabled = true;
  private selectable = false;
  private holder: AbstractEntity | null = null;
  private readonly carried: AbstractEntity[] = [];
  private readonly toGrab: AbstractEntity[] = [];
  private autoDrop = false;
  private motion: HandoffMotion | null = null;
  private readonly passQueue: AbstractEntity[] = [];
  private passReceiver: AbstractEntity | null = null;
  private passBusy = false;
  private commande: CommandExecution | null = null;
  private deplacementEmprunte = false;
  private orchestration: ExecutionOrchestration | null = null;
  private lecture: { execution: ExecutionAnimation; clip: AnimationClip; temps: number } | null = null;
  private readonly behaviours = new BehaviourEngine();
  private readonly details: { mesh: AbstractMesh; distance: number; shown: boolean }[] = [];
  private detailsReady = false;
  private followers: ThinFollower[] = [];
  private silhouette: { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number } | null = null;

  protected constructor(source?: string | (EntityMetadataOptions & { id?: string })) {
    const id = typeof source === 'string' ? source : source?.id;
    this.id = id?.trim() ? id.trim() : createEntityId();
    if (source && typeof source === 'object') {
      this.metadata = source.metadata;
      this.selectable = source.selectable === true;
    }
  }

  /** Free value. The engine does not read it. */
  getMetadata(): any {
    return this.metadata;
  }

  /** Replaces the free value. `undefined` clears it. */
  setMetadata(metadata: any): this {
    this.metadata = metadata;
    return this;
  }

  get isAttached(): boolean {
    return this.scene !== null;
  }

  /**
   * Inserts the entity into a scene. Called by the viewer.
   */
  attach(scene: Scene): void {
    if (this.scene) {
      throw new Error(`Entity "${this.id}" is already attached`);
    }
    this.scene = scene;
    this.node = this.createNode(scene);
    this.markSelectable(this.node);
    if (!this.selectable) {
      this.mutePicking(this.node);
    }
    this.applyTransform();
    if (this.highlighted) {
      this.applyHighlight(this.node, true);
    }
    trackEntity(this);
  }

  /**
   * Removes the entity from its scene and disposes its node.
   */
  detach(): void {
    this.couperAnimation("The entity left the scene.");
    untrackEntity(this);
    this.dropCarried();
    this.toGrab.length = 0;
    this.unlink();
    this.forgetDetails();
    this.node?.dispose(false, false);
    this.node = null;
    this.onDetached();
    this.scene = null;
  }

  setPosition(x: number, y: number, z: number): this {
    assertFinite(x, 'x');
    assertFinite(y, 'y');
    assertFinite(z, 'z');
    this.position = { x, y, z };
    this.applyTransform();
    return this;
  }

  setRotation(x: number, y: number, z: number): this {
    assertFinite(x, 'x');
    assertFinite(y, 'y');
    assertFinite(z, 'z');
    this.rotation = { x, y, z };
    this.applyTransform();
    return this;
  }

  setVisible(visible: boolean): this {
    this.visible = visible;
    this.applyTransform();
    return this;
  }

  getPosition(): Vec3 {
    return { ...this.position };
  }

  getFocus(): { x: number; y: number; z: number; radius: number } {
    const bounds = this.measureBounds();
    if (!bounds) {
      return { x: this.position.x, y: this.position.y + 1, z: this.position.z, radius: 8 };
    }
    const span = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY, bounds.maxZ - bounds.minZ);
    return {
      x: (bounds.minX + bounds.maxX) / 2,
      y: (bounds.minY + bounds.maxY) / 2,
      z: (bounds.minZ + bounds.maxZ) / 2,
      radius: Math.min(160, Math.max(4, span * 1.6)),
    };
  }

  getRotation(): Vec3 {
    return { ...this.rotation };
  }

  /** Nœud à manipuler, ou null si l'entité est détachée ou portée. */
  gizmoAnchor(): TransformNode | null {
    if (!this.node || this.holder) {
      return null;
    }
    return this.node;
  }

  /** Recopie la pose affichée dans la position et la rotation. */
  commitGizmoPose(): void {
    const node = this.node;
    if (!node || this.holder) {
      return;
    }
    const position = node.position;
    const x = position.x;
    const y = position.y;
    const z = position.z;
    const euler = node.rotationQuaternion ? node.rotationQuaternion.toEulerAngles() : node.rotation;
    const rx = euler.x;
    const ry = euler.y;
    const rz = euler.z;
    this.setPosition(x, y, z);
    this.setRotation(rx, ry, rz);
    node.rotationQuaternion = null;
  }

  get isHighlighted(): boolean {
    return this.highlighted;
  }

  get isVisible(): boolean {
    return this.visible;
  }

  /**
   * Hides small parts when the camera is far, and shows them again up close.
   * The viewer calls this every frame.
   */
  updateDetailLod(camera: Vector3): void {
    if (!this.node || !this.visible) {
      return;
    }
    if (!this.detailsReady || this.details.some((detail) => detail.mesh.isDisposed())) {
      this.collectDetails();
    }
    for (const detail of this.details) {
      const distance = Vector3.Distance(camera, detail.mesh.getAbsolutePosition());
      const show = detail.shown ? distance < detail.distance * 1.18 : distance < detail.distance;
      if (show === detail.shown) {
        continue;
      }
      detail.shown = show;
      detail.mesh.setEnabled(show);
    }
    syncThinFollowers(this.node, this.followers);
  }

  /**
   * Oublie les thin instances de cette entité. À appeler avant de reconstruire ses meshes.
   */
  protected forgetDetails(): void {
    releasePooled(this.scene, this.id);
    this.followers = [];
    this.details.length = 0;
    this.detailsReady = false;
    this.silhouette = null;
  }

  private collectDetails(): void {
    this.details.length = 0;
    this.detailsReady = true;
    this.followers = [];
    if (this.node) {
      const skip = (node: Node): boolean => isHeldNode(node, this.id);
      this.captureSilhouette(skip);
      const meshes = this.ownMeshes();
      let largest = 0;
      for (const mesh of meshes) {
        largest = Math.max(largest, meshExtent(mesh).max);
      }
      adoptPooledMeshes(this.id, this.node, skip, largest);
      this.followers = batchIdenticalMeshes(this.node, skip);
    }
    const meshes = this.ownMeshes();
    let largest = 0;
    const extents = meshes.map((mesh) => {
      const extent = meshExtent(mesh);
      largest = Math.max(largest, extent.max);
      return extent;
    });
    const prefix = `${this.id}-`;
    for (let index = 0; index < meshes.length; index += 1) {
      const mesh = meshes[index];
      const part = mesh.name === this.id ? '' : mesh.name.startsWith(prefix) ? mesh.name.slice(prefix.length) : mesh.name;
      const distance = detailDistance(part, extents[index], largest);
      if (distance === null) {
        continue;
      }
      this.details.push({ mesh, distance, shown: mesh.isEnabled() });
    }
  }

  private ownMeshes(): AbstractMesh[] {
    const node = this.node;
    if (!node) {
      return [];
    }
    const meshes: AbstractMesh[] = [];
    const visit = (current: Node): void => {
      for (const child of current.getChildren()) {
        if (isHeldNode(child, this.id)) {
          continue;
        }
        if (child instanceof AbstractMesh) {
          meshes.push(child);
        }
        visit(child);
      }
    };
    visit(node);
    return meshes;
  }

  isSelectable(): boolean {
    return this.selectable;
  }

  isPortable(): boolean {
    return false;
  }

  /** Buildings, trucks, cars and the other vehicles block ground routes. */
  isSolid(): boolean {
    return false;
  }

  /** Half-size of the solid footprint, in the entity's local X and Z. */
  solidHalfExtents(): { halfX: number; halfZ: number } | null {
    return null;
  }

  /** Local solid pieces. One centered box, unless a building splits its walls around the doors. */
  solidParts(): { localX: number; localZ: number; halfX: number; halfZ: number }[] {
    const extents = this.solidHalfExtents();
    if (!extents || extents.halfX <= 0 || extents.halfZ <= 0) {
      return [];
    }
    return [{ localX: 0, localZ: 0, halfX: extents.halfX, halfZ: extents.halfZ }];
  }

  /** How far the center of a route must stay from a solid edge. */
  pathClearance(): number {
    return 0.45;
  }

  /** Height of this obstacle, in meters, from its base. The top is at position.y plus this height. */
  solidHeight(): number {
    return 0;
  }

  /** Tallest obstacle, in meters above the floor, that this entity may walk or drive over. */
  maxStep(): number {
    return 0;
  }

  getCarried(): readonly AbstractEntity[] {
    return this.carried;
  }

  /** Objects this entity should go and pick up, in order. */
  getToGrab(): readonly AbstractEntity[] {
    return this.toGrab;
  }

  addToGrab(entity: AbstractEntity): boolean {
    if (!entity.isPortable() || entity === this || this.toGrab.includes(entity) || this.carried.includes(entity) || this.isCarriedBy(entity)) {
      return false;
    }
    this.toGrab.push(entity);
    return true;
  }

  removeToGrab(entity: AbstractEntity): void {
    const index = this.toGrab.indexOf(entity);
    if (index >= 0) {
      this.toGrab.splice(index, 1);
    }
  }

  /** When set, a finished trip puts down whatever this entity is carrying. */
  dropsAutomatically(): boolean {
    return this.autoDrop;
  }

  setDropsAutomatically(enabled: boolean): this {
    this.autoDrop = enabled;
    return this;
  }

  carry(entity: AbstractEntity, animate = true): boolean {
    if (!entity.isPortable()) {
      return false;
    }
    return this.installer(entity, animate);
  }

  /** Assoit un agent sur ce véhicule, sans le rendre saisissable. */
  board(passager: AbstractEntity): boolean {
    if (!passager.profile().agent || !this.profile().vehicle || passager === this) {
      return false;
    }
    if (passager.getHolder() === this) {
      return true;
    }
    return this.installer(passager, false);
  }

  /** Hands the chosen carried objects to another entity, one after another. Without a choice, every carried object goes. */
  passCarriedTo(receiver: AbstractEntity, chosen?: readonly AbstractEntity[]): boolean {
    if (receiver === this || !this.node || !receiver.node || this.carried.includes(receiver) || this.isCarriedBy(receiver)) {
      return false;
    }
    const pool = chosen ?? this.carried;
    const items = pool.filter((item) => this.carried.includes(item) && item !== receiver);
    if (items.length === 0) {
      return false;
    }
    this.passReceiver = receiver;
    for (const item of items) {
      if (!this.passQueue.includes(item)) {
        this.passQueue.push(item);
      }
    }
    this.pumpPass();
    return true;
  }

  handoffStyle(): HandoffStyle {
    return 'hop';
  }

  isHandingOff(): boolean {
    return this.motion !== null;
  }

  /**
   * Advances a grab or transfer motion.
   * Returns true when a motion finishes on this frame.
   */
  advanceHandoff(deltaSeconds: number): boolean {
    const motion = this.motion;
    const node = this.node;
    if (!motion || !node) {
      this.motion = null;
      return false;
    }
    motion.elapsed += Math.max(deltaSeconds, 0);
    const t = Math.min(1, motion.elapsed / motion.duration);
    const point = motion.kind === 'grab'
      ? sampleLocal(motion.start, motion.end, t, motion.from)
      : samplePass(motion.start, motion.end, t, motion.from, motion.to);
    if (motion.kind === 'grab') {
      node.position.set(point.x, point.y, point.z);
      this.captureWorldPose();
      motion.receiver?.onHandoff('grab', t, deltaSeconds);
    } else {
      this.position = point;
      node.position.set(point.x, point.y, point.z);
      motion.giver?.onHandoff('give', t, deltaSeconds);
      motion.receiver?.onHandoff('receive', t, deltaSeconds);
    }
    if (t < 1) {
      return false;
    }
    const giver = motion.giver;
    const receiver = motion.receiver;
    this.motion = null;
    if (motion.kind === 'pass' && receiver?.node) {
      receiver.carry(this, false);
    } else if (motion.kind === 'grab') {
      this.holder?.seat(this);
    }
    giver?.notifyPassDone();
    return true;
  }

  /**
   * Vérifie que cette entité sait exécuter le modèle, then lance une CommandExecution.
   * Une commande refusée ne remplace pas celle déjà en cours.
   */
  execute(model: EntityCommand): CommandExecution {
    const reason = checkMovement(this, model);
    if (reason) {
      const refus = new CommandExecution(model, 'refused', reason);
      refus.announceEnd();
      return refus;
    }
    const precedente = this.commande;
    if (precedente?.status === 'running') {
      precedente.fail('Another command took its place.');
    }
    if (this.canMove() && this.isMoving() && model.action !== 'go' && model.action !== 'pickUp') {
      this.stopMoving();
    }
    const commande = new CommandExecution(model, 'running');
    this.commande = commande;
    startMovement(this, commande);
    if (commande.status !== 'running') {
      this.commande = null;
    }
    precedente?.announceEnd();
    commande.announceEnd();
    return commande;
  }

  getCommand(): CommandExecution | null {
    return this.commande;
  }

  /**
   * Vérifie la forme de l'orchestration, then enchaîne ses étapes.
   * Une orchestration refusée ne remplace pas celle déjà en cours.
   */
  orchestrate(model: Orchestration): ExecutionOrchestration {
    const reason = checkOrchestration(model);
    if (reason) {
      const refus = new ExecutionOrchestration(model, 'refused', reason);
      refus.announceEnd();
      return refus;
    }
    const precedente = this.orchestration;
    if (precedente?.status === 'running') {
      precedente.fail('Another orchestration took its place.');
      precedente.abandonner();
      if (this.orchestration === precedente) {
        this.orchestration = null;
      }
      precedente.announceEnd();
    }
    const execution = new ExecutionOrchestration(model, 'running');
    this.orchestration = execution;
    execution.lier(this, () => {
      if (this.orchestration === execution) {
        this.orchestration = null;
      }
    });
    execution.continuer();
    return execution;
  }

  getOrchestration(): ExecutionOrchestration | null {
    return this.orchestration;
  }

  /** Reprend une orchestration qui a éthené son quota d'étapes sur l'image précédente. */
  advanceOrchestration(): boolean {
    const execution = this.orchestration;
    if (!execution?.doitReprendre()) {
      return false;
    }
    execution.continuer();
    return execution.status !== 'running';
  }

  /** Animations que cette entité sait jouer. */
  listAnimations(): AvailableAnimation[] {
    return this.clips().map((clip) => ({ id: clip.id, name: clip.name }));
  }

  /**
   * Vérifie que cette entité connaît l'animation, then la joue.
   * Une animation refusée ne remplace pas celle déjà en cours.
   * animationStart part au début, animationStop à l'arrêt, onfinish une times le status final connu.
   */
  animate(model: AnimationRequest): ExecutionAnimation {
    if (!this.isAttached) {
      return this.refuserAnimation(model, "The entity is not in the scene.");
    }
    const clip = this.clips().find((candidate) => candidate.id === model.animation);
    if (!clip || !(clip.duration > 0)) {
      return this.refuserAnimation(model, 'This entity does not know this animation.');
    }
    this.couperAnimation('Another animation took its place.');
    const execution = new ExecutionAnimation(model, 'running');
    this.lecture = { execution, clip, temps: 0 };
    clip.apply(0);
    execution.start();
    return execution;
  }

  getAnimation(): ExecutionAnimation | null {
    return this.lecture?.execution ?? null;
  }

  /** Avance l'animation en cours. Retourne vrai when elle se termine ou échoue. */
  advanceAnimation(deltaSeconds: number): boolean {
    const lecture = this.lecture;
    if (!lecture || lecture.execution.status !== 'running') {
      return false;
    }
    lecture.temps += Math.max(0, deltaSeconds);
    if (lecture.execution.model.repeat && lecture.temps >= lecture.clip.duration) {
      lecture.temps %= lecture.clip.duration;
      lecture.clip.apply(lecture.temps);
      return false;
    }
    if (lecture.temps >= lecture.clip.duration) {
      lecture.temps = lecture.clip.duration;
      lecture.clip.release();
      lecture.execution.finish();
      lecture.execution.stop();
      this.lecture = null;
      lecture.execution.announceEnd();
      return true;
    }
    lecture.clip.apply(lecture.temps);
    return false;
  }

  isAnimationPlaying(): boolean {
    return this.lecture?.execution.status === 'running';
  }

  /** Coupe l'animation en cours et revient à la pose de repos. Une animation refusée n'est pas concernée. */
  stopAnimation(): void {
    const lecture = this.lecture;
    if (!lecture || lecture.execution.status !== 'running') {
      return;
    }
    lecture.clip.release();
    lecture.execution.finish();
    lecture.execution.stop();
    this.lecture = null;
    lecture.execution.announceEnd();
  }

  /**
   * Associe un behaviour. Il vit tant que l'entité existe : personne n'a à le lancer.
   * Un behaviour du même name remplace le précédent. Renvoie faux si la description est invalide.
   */
  adopt(behaviour: Behaviour): boolean {
    return this.behaviours.adopt(behaviour);
  }

  forget(name: string): void {
    this.behaviours.forget(name);
  }

  listBehaviours(): BehaviourSummary[] {
    return this.behaviours.lister();
  }

  /** Phrase de ce que le behaviour est en train de faire, ou null s'il attend. */
  behaviourActivity(): string | null {
    return this.behaviours.activiteCourante();
  }

  /**
   * Point d'un gesture `arbre` ou `usine`.
   * L'oiseau s'en sert pour changer de perchoir ou s'approcher d'un bâtiment.
   */
  gesturePlace(_act: 'tree' | 'factory', _autres: readonly AbstractEntity[]): { x: number; z: number } | null {
    return null;
  }

  /** Ce que les behaviours des autres peuvent remarquer. */
  profile(): Profile {
    return { agent: false, vehicle: null };
  }

  /** Avance les behaviours. Vrai when l'activité affichée change. */
  advanceBehaviours(deltaSeconds: number, autres: readonly AbstractEntity[]): boolean {
    return this.behaviours.poursuivre(this, deltaSeconds, autres);
  }

  /**
   * Le behaviour emprunte les pieds : la commande en cours reste ouverte
   * et ne suit plus la route tant que `returnMovement` n'a pas rendu la main.
   */
  borrowMovement(): void {
    this.deplacementEmprunte = true;
  }

  /** Rend la route à la commande en cours, ou arrête le déplacement. */
  returnMovement(): void {
    if (!this.deplacementEmprunte) {
      return;
    }
    this.deplacementEmprunte = false;
    const commande = this.commande;
    if (commande?.status === 'running') {
      const model = commande.model;
      if (model.action === 'go') {
        this.moveToward(model.to.x, model.to.z, model.land !== false);
        return;
      }
      if (model.action === 'pickUp') {
        this.beginPickup(model.target);
        return;
      }
    }
    this.stopMoving();
  }

  /** Avance la commande en cours. Retourne vrai when elle se termine ou échoue. */
  advanceCommand(): boolean {
    const commande = this.commande;
    if (!commande || commande.status !== 'running' || this.deplacementEmprunte) {
      return false;
    }
    advanceMovement(this, commande);
    if (commande.status === 'running') {
      return false;
    }
    this.commande = null;
    commande.announceEnd();
    return true;
  }

  protected clips(): AnimationClip[] {
    return [];
  }

  /** Pièce qui porte les objects saisis. Une animation de cette pièce les déplace avec elle. */
  protected carryHost(): TransformNode | null {
    return this.node;
  }

  /** Décale la height affichée sans changer la position logique. */
  protected raise(offset: number): void {
    const node = this.node;
    if (!node || this.holder) {
      return;
    }
    node.position.y = this.position.y + offset;
  }

  /** Ajoute un angle affiché sans changer la rotation logique. */
  protected tilt(axe: 'x' | 'y' | 'z', offset: number): void {
    const node = this.node;
    if (!node) {
      return;
    }
    node.rotation.set(
      axe === 'x' ? this.rotation.x + offset : this.rotation.x,
      axe === 'y' ? this.rotation.y + offset : this.rotation.y,
      axe === 'z' ? this.rotation.z + offset : this.rotation.z,
    );
  }

  protected restorePose(): void {
    this.applyTransform();
  }

  /**
   * Garde les objects saisis pendant une reconstruction, then les rattache à la pièce porteuse.
   */
  protected holdCarriedDuringRebuild(rebuild: () => void): void {
    this.forgetDetails();
    const root = this.node;
    for (const item of this.carried) {
      if (item.node && root && item.node.parent !== root) {
        item.node.parent = root;
      }
    }
    rebuild();
    for (const item of this.carried) {
      this.seat(item);
    }
  }

  private refuserAnimation(model: AnimationRequest, reason: string): ExecutionAnimation {
    const refus = new ExecutionAnimation(model, 'refused', reason);
    refus.announceEnd();
    return refus;
  }

  private couperAnimation(reason: string): void {
    const lecture = this.lecture;
    if (!lecture || lecture.execution.status !== 'running') {
      return;
    }
    lecture.clip.release();
    lecture.execution.fail(reason);
    lecture.execution.stop();
    this.lecture = null;
    lecture.execution.announceEnd();
  }

  canMove(): boolean {
    return false;
  }

  isMoving(): boolean {
    return false;
  }

  moveToward(_x: number, _z: number, _land = true): boolean {
    return false;
  }

  beginPickup(target: AbstractEntity): 'taken' | 'traveling' | 'impossible' {
    return this.carry(target) ? 'taken' : 'impossible';
  }

  stopMoving(): void {}

  isPassing(): boolean {
    return this.passBusy || this.passQueue.length > 0;
  }

  getHolder(): AbstractEntity | null {
    return this.holder;
  }

  dropCarried(chosen?: readonly AbstractEntity[]): void {
    const items = chosen ? chosen.filter((item) => this.carried.includes(item)) : [...this.carried];
    const origin = this.position;
    const yaw = this.rotation.y;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const total = Math.max(this.carried.length, 1);
    const places = items.map((entity) => this.unloadOffset(Math.max(0, this.carried.indexOf(entity)), total));
    for (let index = 0; index < items.length; index += 1) {
      const entity = items[index];
      const local = places[index];
      const foot = entity.localFootprint();
      entity.releaseOnto({
        x: origin.x + local.x * cos + local.z * sin,
        y: entity.profile().agent ? 0 : -foot.minY,
        z: origin.z - local.x * sin + local.z * cos,
        yaw,
      });
    }
    this.onCarryChanged();
  }

  setSelectable(enabled: boolean): this {
    this.selectable = enabled;
    return this;
  }

  showsHoverLabel(): boolean {
    return this.hoverLabelEnabled;
  }

  setHoverLabelEnabled(enabled: boolean): this {
    this.hoverLabelEnabled = enabled;
    return this;
  }

  getHoverLabelText(): string {
    return this.hoverLabel ?? this.defaultHoverLabel();
  }

  setHoverLabel(label: string | null): this {
    const next = label?.trim() ?? '';
    this.hoverLabel = next && next !== this.defaultHoverLabel() ? next : null;
    return this;
  }

  getHoverLabel(): string | null {
    if (!this.selectable || !this.hoverLabelEnabled || !this.visible) {
      return null;
    }
    const text = this.getHoverLabelText().trim();
    return text || null;
  }

  setHighlighted(highlighted: boolean): this {
    this.highlighted = highlighted;
    if (this.node) {
      this.applyHighlight(this.node, highlighted);
    }
    return this;
  }

  protected abstract createNode(scene: Scene): TransformNode;

  protected applyHighlight(_node: TransformNode, _highlighted: boolean): void {}

  protected onDetached(): void {}

  protected onPickedUp(): void {}

  protected onCarryChanged(): void {}

  /** t goes from 0 to 1 while this entity gives, receives, or grabs an object. */
  protected onHandoff(_role: 'give' | 'receive' | 'grab', _t: number, _deltaSeconds: number): void {}

  protected carryAnchor(): { x: number; y: number; z: number; columns: number; rows: number; cellX: number; cellZ: number } {
    return { x: 0, y: 1, z: 0, columns: 1, rows: 1, cellX: 0, cellZ: 0 };
  }

  protected unloadOffset(index: number, total: number): { x: number; z: number } {
    return { x: -1.2, z: (index - (total - 1) / 2) * 0.9 };
  }

  /** Pose un objet porté à un endroit du monde, les pieds au sol. */
  protected releaseCarriedAt(entity: AbstractEntity, place: { x: number; z: number; yaw: number }): void {
    if (!this.carried.includes(entity)) {
      return;
    }
    const foot = entity.localFootprint();
    entity.releaseOnto({
      x: place.x,
      y: entity.profile().agent ? 0 : -foot.minY,
      z: place.z,
      yaw: place.yaw,
    });
  }

  private defaultHoverLabel(): string {
    const named = this as AbstractEntity & { getName?: () => string };
    if (typeof named.getName === 'function') {
      const name = named.getName().trim();
      if (name) {
        return name;
      }
    }
    return 'Cube';
  }

  private markSelectable(node: TransformNode): void {
    const metadata = node.metadata && typeof node.metadata === 'object' ? node.metadata : {};
    node.metadata = { ...metadata, entityId: this.id };
  }

  private captureSilhouette(skip: (node: Node) => boolean): void {
    const node = this.node;
    if (!node) {
      this.silhouette = null;
      return;
    }
    node.computeWorldMatrix(true);
    const inverse = Matrix.Invert(node.getWorldMatrix());
    const meshes = this.ownMeshes().filter((mesh) => !skip(mesh));
    if (meshes.length === 0) {
      this.silhouette = null;
      return;
    }
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    const point = new Vector3();
    for (const mesh of meshes) {
      mesh.computeWorldMatrix(true);
      for (const corner of mesh.getBoundingInfo().boundingBox.vectorsWorld) {
        Vector3.TransformCoordinatesToRef(corner, inverse, point);
        minX = Math.min(minX, point.x);
        minY = Math.min(minY, point.y);
        minZ = Math.min(minZ, point.z);
        maxX = Math.max(maxX, point.x);
        maxY = Math.max(maxY, point.y);
        maxZ = Math.max(maxZ, point.z);
      }
    }
    this.silhouette = minX <= maxX ? { minX, maxX, minY, maxY, minZ, maxZ } : null;
  }

  private worldBoxFromSilhouette(): { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number } | null {
    const box = this.silhouette;
    const node = this.node;
    if (!box || !node) {
      return null;
    }
    node.computeWorldMatrix(true);
    const world = node.getWorldMatrix();
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    const point = new Vector3();
    for (const x of [box.minX, box.maxX]) {
      for (const y of [box.minY, box.maxY]) {
        for (const z of [box.minZ, box.maxZ]) {
          point.set(x, y, z);
          Vector3.TransformCoordinatesToRef(point, world, point);
          minX = Math.min(minX, point.x);
          minY = Math.min(minY, point.y);
          minZ = Math.min(minZ, point.z);
          maxX = Math.max(maxX, point.x);
          maxY = Math.max(maxY, point.y);
          maxZ = Math.max(maxZ, point.z);
        }
      }
    }
    return { minX, maxX, minY, maxY, minZ, maxZ };
  }

  private measureBounds(): { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number } | null {
    const placed = this.worldBoxFromSilhouette();
    if (placed) {
      return placed;
    }
    if (!this.node) {
      return null;
    }
    const meshes: AbstractMesh[] = this.node instanceof AbstractMesh ? [this.node] : [];
    for (const mesh of this.node.getChildMeshes(false)) {
      if (!isHeldNode(mesh, this.id)) {
        meshes.push(mesh);
      }
    }
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    for (const mesh of meshes) {
      mesh.computeWorldMatrix(true);
      const corners = mesh.getBoundingInfo().boundingBox.vectorsWorld;
      for (const corner of corners) {
        minX = Math.min(minX, corner.x);
        minY = Math.min(minY, corner.y);
        minZ = Math.min(minZ, corner.z);
        maxX = Math.max(maxX, corner.x);
        maxY = Math.max(maxY, corner.y);
        maxZ = Math.max(maxZ, corner.z);
      }
    }
    if (!Number.isFinite(minX) || minX > maxX) {
      return null;
    }
    return { minX, maxX, minY, maxY, minZ, maxZ };
  }

  private mutePicking(node: TransformNode): void {
    const meshes: AbstractMesh[] = node instanceof AbstractMesh ? [node] : [];
    meshes.push(...node.getChildMeshes(false));
    for (const mesh of meshes) {
      const metadata = mesh.metadata as { map?: unknown } | null;
      mesh.isPickable = metadata?.map === true;
    }
  }

  private applyTransform(): void {
    if (!this.node) {
      return;
    }
    if (this.holder) {
      this.holder.seat(this);
      this.node.setEnabled(this.visible);
      this.captureWorldPose();
      this.syncCarriedPoses();
      return;
    }
    this.node.position.set(this.position.x, this.position.y, this.position.z);
    this.node.rotation.set(this.rotation.x, this.rotation.y, this.rotation.z);
    this.node.setEnabled(this.visible);
    this.syncCarriedPoses();
  }

  private beginGrab(holder: AbstractEntity): void {
    const node = this.node;
    if (!node) {
      return;
    }
    const end = { x: node.position.x, y: node.position.y, z: node.position.z };
    const offset = approachOffset(holder.handoffStyle());
    const start = { x: end.x + offset.x, y: end.y + offset.y, z: end.z + offset.z };
    node.position.set(start.x, start.y, start.z);
    this.motion = {
      kind: 'grab',
      from: holder.handoffStyle(),
      to: holder.handoffStyle(),
      duration: motionDuration(holder.handoffStyle()),
      elapsed: 0,
      start,
      end,
      giver: null,
      receiver: holder,
    };
    holder.onHandoff('grab', 0, 0);
  }

  private beginPass(giver: AbstractEntity, receiver: AbstractEntity): void {
    const end = receiver.previewSeat(this);
    this.captureWorldPose();
    const start = { ...this.position };
    this.unlink();
    this.applyTransform();
    this.motion = {
      kind: 'pass',
      from: giver.handoffStyle(),
      to: receiver.handoffStyle(),
      duration: Math.max(motionDuration(giver.handoffStyle()), motionDuration(receiver.handoffStyle())),
      elapsed: 0,
      start,
      end,
      giver,
      receiver,
    };
    giver.onHandoff('give', 0, 0);
    receiver.onHandoff('receive', 0, 0);
  }

  private previewSeat(entity: AbstractEntity): Vec3 {
    const slot = this.carryPoint(entity, this.carried.length);
    const foot = entity.localFootprint();
    const local = new Vector3(slot.x, slot.y - foot.minY, slot.z);
    const node = this.carryHost();
    if (!node) {
      return { x: local.x, y: local.y, z: local.z };
    }
    const world = Vector3.TransformCoordinates(local, node.getWorldMatrix());
    return { x: world.x, y: world.y, z: world.z };
  }

  private pumpPass(): void {
    if (this.passBusy) {
      return;
    }
    const receiver = this.passReceiver;
    const item = this.passQueue.shift();
    if (!item || !receiver?.node) {
      this.passReceiver = this.passQueue.length > 0 ? receiver : null;
      if (this.passQueue.length > 0) {
        this.pumpPass();
      }
      return;
    }
    if (!this.carried.includes(item) || item === receiver) {
      this.pumpPass();
      return;
    }
    this.passBusy = true;
    try {
      item.beginPass(this, receiver);
    } catch (error) {
      this.passBusy = false;
      throw error;
    }
  }

  private installer(entity: AbstractEntity, animate: boolean): boolean {
    const parent = this.node;
    const child = entity.node;
    if (entity === this || !parent || !child || entity.holder === this || this.isCarriedBy(entity) || entity.motion?.kind === 'pass') {
      return false;
    }
    entity.onPickedUp();
    entity.unlink();
    child.parent = parent;
    entity.holder = this;
    this.carried.push(entity);
    this.removeToGrab(entity);
    this.seat(entity);
    if (animate) {
      entity.beginGrab(this);
    }
    entity.captureWorldPose();
    entity.syncCarriedPoses();
    this.onCarryChanged();
    return true;
  }

  private notifyPassDone(): void {
    this.passBusy = false;
    this.pumpPass();
  }

  private unlink(): void {
    this.motion = null;
    const holder = this.holder;
    if (!holder) {
      return;
    }
    this.holder = null;
    const index = holder.carried.indexOf(this);
    if (index >= 0) {
      holder.carried.splice(index, 1);
    }
    if (this.node) {
      this.node.parent = null;
    }
    holder.onCarryChanged();
  }

  private releaseOnto(place: { x: number; y: number; z: number; yaw: number }): void {
    this.unlink();
    this.position = { x: place.x, y: place.y, z: place.z };
    this.rotation = { x: 0, y: place.yaw, z: 0 };
    this.applyTransform();
    this.setHighlighted(this.isHighlighted);
  }

  private seat(entity: AbstractEntity): void {
    const node = entity.node;
    const parent = this.carryHost();
    if (!node || !parent || entity.motion?.kind === 'grab') {
      return;
    }
    if (node.parent !== parent) {
      node.parent = parent;
    }
    const index = Math.max(0, this.carried.indexOf(entity));
    const slot = this.carryPoint(entity, index);
    const foot = entity.localFootprint();
    const soles = entity.profile().agent ? 0.06 : foot.minY;
    node.rotation.set(0, 0, 0);
    node.position.set(slot.x, slot.y - soles, slot.z);
  }

  /** Replace la charge. Une animation de tapis s'en sert pour la faire avancer. */
  protected placeCarried(): void {
    for (const item of this.carried) {
      this.seat(item);
    }
  }

  /** Position locale du rang `index` parmi les objects portés. */
  protected carrySlot(index: number): { x: number; y: number; z: number } {
    return this.slotOrigin(index);
  }

  /** Position locale de `entity`, déjà portée ou sur le point de l'être. */
  protected carryPoint(entity: AbstractEntity, index: number): { x: number; y: number; z: number } {
    return this.carrySlot(index);
  }

  private slotOrigin(index: number): { x: number; y: number; z: number } {
    const anchor = this.carryAnchor();
    const columns = Math.max(1, anchor.columns);
    const rows = Math.max(1, anchor.rows);
    const perLayer = columns * rows;
    const layer = Math.floor(index / perLayer);
    const slot = index % perLayer;
    const col = slot % columns;
    const row = Math.floor(slot / columns);
    let y = anchor.y;
    if (perLayer === 1) {
      for (let previous = 0; previous < index; previous += 1) {
        y += Math.max(this.carried[previous].localFootprint().height, 0.05);
      }
    } else if (layer > 0 && this.carried[0]) {
      y += layer * Math.max(this.carried[0].localFootprint().height, 0.2);
    }
    return {
      x: anchor.x + (col - (columns - 1) / 2) * anchor.cellX,
      y,
      z: anchor.z + (row - (rows - 1) / 2) * anchor.cellZ,
    };
  }

  /** Width and height of this entity's own meshes, in metres. Carried objects are ignored. */
  localSize(): { width: number; height: number } {
    if (this.silhouette) {
      return {
        width: Math.max(0.05, this.silhouette.maxX - this.silhouette.minX),
        height: Math.max(0.05, this.silhouette.maxY - this.silhouette.minY),
      };
    }
    const node = this.node;
    if (!node) {
      return { width: 0.6, height: 0.5 };
    }
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    const absorb = (mesh: AbstractMesh, x: number, y: number): void => {
      if (isHeldNode(mesh, this.id)) {
        return;
      }
      const bounds = mesh.getBoundingInfo().boundingBox;
      minX = Math.min(minX, x + bounds.minimum.x * mesh.scaling.x);
      maxX = Math.max(maxX, x + bounds.maximum.x * mesh.scaling.x);
      minY = Math.min(minY, y + bounds.minimum.y * mesh.scaling.y);
      maxY = Math.max(maxY, y + bounds.maximum.y * mesh.scaling.y);
    };
    if (node instanceof AbstractMesh) {
      absorb(node, 0, 0);
    }
    for (const mesh of node.getChildMeshes(true)) {
      absorb(mesh, mesh.position.x, mesh.position.y);
    }
    if (!Number.isFinite(minX) || minX > maxX) {
      return { width: 0.6, height: 0.5 };
    }
    return {
      width: Math.max(0.05, maxX - minX),
      height: Math.max(0.05, maxY - minY),
    };
  }

  private localFootprint(): { minY: number; height: number } {
    if (this.silhouette) {
      return {
        minY: this.silhouette.minY,
        height: Math.max(0.05, this.silhouette.maxY - this.silhouette.minY),
      };
    }
    const node = this.node;
    if (!node) {
      return { minY: 0, height: 1 };
    }
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    const absorb = (mesh: AbstractMesh, offsetY: number): void => {
      if (isHeldNode(mesh, this.id)) {
        return;
      }
      const bounds = mesh.getBoundingInfo().boundingBox;
      const bottom = offsetY + bounds.minimum.y * mesh.scaling.y;
      const top = offsetY + bounds.maximum.y * mesh.scaling.y;
      minY = Math.min(minY, bottom);
      maxY = Math.max(maxY, top);
    };
    if (node instanceof AbstractMesh) {
      absorb(node, 0);
    }
    for (const mesh of node.getChildMeshes(true)) {
      absorb(mesh, mesh.position.y);
    }
    if (!Number.isFinite(minY) || minY > maxY) {
      return { minY: 0, height: 1 };
    }
    return { minY, height: maxY - minY };
  }

  private isCarriedBy(entity: AbstractEntity): boolean {
    let current = this.holder;
    while (current) {
      if (current === entity) {
        return true;
      }
      current = current.holder;
    }
    return false;
  }

  private captureWorldPose(): void {
    const node = this.node;
    if (!node) {
      return;
    }
    node.computeWorldMatrix(true);
    const absolute = node.getAbsolutePosition();
    this.position = { x: absolute.x, y: absolute.y, z: absolute.z };
    const euler = node.absoluteRotationQuaternion?.toEulerAngles();
    if (euler) {
      this.rotation = { x: euler.x, y: euler.y, z: euler.z };
    }
  }

  private syncCarriedPoses(): void {
    for (const entity of this.carried) {
      entity.captureWorldPose();
      entity.syncCarriedPoses();
    }
  }
}

export function isHeldNode(node: Node, ownerId: string): boolean {
  let current: Node | null = node;
  while (current) {
    const id = (current.metadata as { entityId?: unknown } | null)?.entityId;
    if (typeof id === 'string') {
      return id !== ownerId;
    }
    current = current.parent;
  }
  return false;
}

interface HandoffMotion {
  kind: 'grab' | 'pass';
  from: HandoffStyle;
  to: HandoffStyle;
  duration: number;
  elapsed: number;
  start: Vec3;
  end: Vec3;
  giver: AbstractEntity | null;
  receiver: AbstractEntity | null;
}

function approachOffset(style: HandoffStyle): Vec3 {
  switch (style) {
    case 'arms':
      return { x: -0.85, y: -0.5, z: 0 };
    case 'bed':
      return { x: 3.4, y: 0.35, z: 0 };
    case 'forks':
      return { x: -0.7, y: -0.75, z: 0 };
    case 'lift':
      return { x: -0.15, y: -1.15, z: 0 };
    case 'sling':
      return { x: 0, y: -5.5, z: 0 };
    case 'roof':
      return { x: 0.2, y: -1.15, z: 1.1 };
    case 'cabin':
      return { x: 0, y: 0.2, z: 1.3 };
    default:
      return { x: -0.65, y: -0.4, z: 0 };
  }
}

function motionDuration(style: HandoffStyle): number {
  switch (style) {
    case 'sling':
      return 1.5;
    case 'lift':
      return 1.15;
    case 'bed':
      return 1.2;
    case 'roof':
      return 0.95;
    case 'cabin':
      return 1;
    case 'arms':
      return 0.8;
    case 'forks':
      return 0.9;
    default:
      return 0.75;
  }
}

function sampleLocal(start: Vec3, end: Vec3, t: number, style: HandoffStyle): Vec3 {
  const ease = smooth(t);
  const hop = style === 'roof' || style === 'hop' ? 0.4 : style === 'cabin' ? 0.22 : style === 'arms' ? 0.22 : style === 'sling' ? 0.15 : 0.08;
  return {
    x: lerp(start.x, end.x, ease),
    y: lerp(start.y, end.y, ease) + Math.sin(Math.PI * t) * hop,
    z: lerp(start.z, end.z, ease),
  };
}

function samplePass(start: Vec3, end: Vec3, t: number, from: HandoffStyle, to: HandoffStyle): Vec3 {
  const style = dominant(from, to);
  if (style === 'sling') {
    const high = Math.max(start.y, end.y) + 5;
    if (t < 0.3) {
      const u = t / 0.3;
      return { x: start.x, y: lerp(start.y, high, u), z: start.z };
    }
    if (t < 0.7) {
      const u = (t - 0.3) / 0.4;
      return { x: lerp(start.x, end.x, u), y: high, z: lerp(start.z, end.z, u) };
    }
    const u = (t - 0.7) / 0.3;
    return { x: end.x, y: lerp(high, end.y, u), z: end.z };
  }
  if (style === 'lift') {
    const high = Math.max(start.y, end.y) + 1.8;
    if (t < 0.35) {
      const u = t / 0.35;
      return { x: start.x, y: lerp(start.y, high, smooth(u)), z: start.z };
    }
    if (t < 0.65) {
      const u = (t - 0.35) / 0.3;
      return { x: lerp(start.x, end.x, u), y: high, z: lerp(start.z, end.z, u) };
    }
    const u = (t - 0.65) / 0.35;
    return { x: end.x, y: lerp(high, end.y, smooth(u)), z: end.z };
  }
  const ease = smooth(t);
  const hop = style === 'bed' ? 0.3 : style === 'cabin' ? 0.35 : style === 'forks' ? 0.2 : style === 'arms' ? 0.6 : style === 'roof' ? 1.35 : 0.95;
  return {
    x: lerp(start.x, end.x, ease),
    y: lerp(start.y, end.y, ease) + Math.sin(Math.PI * t) * hop,
    z: lerp(start.z, end.z, ease),
  };
}

function dominant(from: HandoffStyle, to: HandoffStyle): HandoffStyle {
  const rank: HandoffStyle[] = ['sling', 'lift', 'arms', 'roof', 'cabin', 'bed', 'forks', 'hop'];
  return rank.indexOf(from) <= rank.indexOf(to) ? from : to;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}

function createEntityId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `entity-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function assertFinite(value: number, label: string): void {
  if (!Number.isFinite(value)) {
    throw new Error(`${label} must be a finite number`);
  }
}
