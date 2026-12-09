import type { AbstractEntity } from './abstract-entity';
import type { ExecutionAnimation } from './animation-command';
import type { CommandExecution } from './movement-command';

/**
 * Personnalité d'une entité. Ce n'est pas une orchestration :
 * personne ne la lance, elle revient toute seule, et elle s'efface dès qu'une tâche est demandée.
 */
export type Behaviour = Habits | Reaction;

/** De temps en temps, au hasard, un gesture parmi la liste. Uniquement when l'entité n'a pas de tâche. */
export interface Habits {
  type: 'habits';
  name: string;
  /** Secondes d'attente entre deux gestures. La valeur est tirée au hasard entre les deux bornes. */
  pause: [number, number];
  gestures: Gesture[];
}

export type Gesture =
  | { act: 'play'; animation: string; name?: string }
  | { act: 'go'; to: { x: number; z: number }; then?: { animation: string }; name?: string }
  | { act: 'tree'; name?: string }
  | { act: 'factory'; name?: string };

/**
 * Réaction à ce que l'entité voit. L'animation tient au plus 5 secondes,
 * then elle s'arrête pour laisser reprendre la tâche.
 * `flee` fait en plus s'éloigner de ce qui a été vu.
 */
export interface Reaction {
  type: 'reaction';
  name: string;
  sees: { who: 'agent'; distance?: number } | { who: 'vehicle'; kinds: string[]; distance?: number };
  animation: string;
  duration: number;
  /** S'éloigne de ce qui est vu pendant l'animation. */
  flee?: boolean;
  /** Secondes avant que la même réaction puisse revenir. */
  cooldown: number;
}

/** Une animation de behaviour s'arrête à ce délai, then l'entité reprend sa tâche. */
const RETOUR_TRAVAIL = 5;

export interface BehaviourSummary {
  name: string;
  type: 'habits' | 'reaction';
}

/** Ce qu'une entité laisse voir aux behaviours des autres. */
export interface Profile {
  agent: boolean;
  vehicle: string | null;
}

interface FicheHabitude {
  type: 'habits';
  model: Habits;
  phase: 'attente' | 'trajet' | 'gesture';
  reste: number;
  gesture: Gesture | null;
  dernier: number;
  commande: CommandExecution | null;
  animation: ExecutionAnimation | null;
}

interface FicheReaction {
  type: 'reaction';
  model: Reaction;
  cooldown: number;
  reste: number;
  animation: ExecutionAnimation | null;
  fuite: { x: number; z: number } | null;
  emprunte: boolean;
}

type Fiche = FicheHabitude | FicheReaction;

/** Mémoire des behaviours d'une entité. Les méthodes publiques sont sur l'entité. */
export class BehaviourEngine {
  private readonly fiches: Fiche[] = [];
  private activite: string | null = null;

  adopt(behaviour: Behaviour): boolean {
    if (!valide(behaviour)) {
      return false;
    }
    const name = behaviour.name.trim();
    this.fiches.splice(0, this.fiches.length, ...this.fiches.filter((fiche) => fiche.model.name !== name));
    this.fiches.push(ficheDe({ ...behaviour, name }));
    return true;
  }

  forget(name: string): void {
    const target = name.trim();
    for (let index = this.fiches.length - 1; index >= 0; index -= 1) {
      if (this.fiches[index].model.name === target) {
        this.fiches.splice(index, 1);
      }
    }
  }

  lister(): BehaviourSummary[] {
    return this.fiches.map((fiche) => ({ name: fiche.model.name, type: fiche.type }));
  }

  activiteCourante(): string | null {
    return this.activite;
  }

  /** Fait vivre les behaviours. Vrai when la phrase d'activité change. */
  poursuivre(entity: AbstractEntity, deltaSeconds: number, autres: readonly AbstractEntity[]): boolean {
    const dt = Math.max(0, deltaSeconds);
    if (this.fiches.length === 0) {
      return this.publier(null);
    }
    if (this.demandeHumaine(entity)) {
      this.laisserLaPlace(entity);
      for (const fiche of this.fiches) {
        if (fiche.type === 'reaction' && fiche.cooldown > 0) {
          fiche.cooldown = Math.max(0, fiche.cooldown - dt);
        }
      }
      return this.publier(null);
    }
    let reactionEnCours = false;
    for (const fiche of this.fiches) {
      if (fiche.type !== 'reaction') {
        continue;
      }
      if (this.tickReaction(entity, fiche, dt, autres, reactionEnCours)) {
        reactionEnCours = true;
      }
    }
    for (const fiche of this.fiches) {
      if (fiche.type === 'habits') {
        this.tickHabitude(entity, fiche, dt, reactionEnCours, autres);
      }
    }
    return this.publier(this.decrire());
  }

  /** Une commande, une animation ou une orchestration demandée passe avant les behaviours. */
  private demandeHumaine(entity: AbstractEntity): boolean {
    const orchestration = entity.getOrchestration();
    if (orchestration?.status === 'running') {
      return true;
    }
    const commande = entity.getCommand();
    if (commande?.status === 'running' && !this.fiches.some((fiche) => fiche.type === 'habits' && fiche.commande === commande)) {
      return true;
    }
    const lecture = entity.getAnimation();
    return !!lecture && lecture.status === 'running' && !this.animationEstANous(lecture);
  }

  private laisserLaPlace(entity: AbstractEntity): void {
    for (const fiche of this.fiches) {
      if (fiche.type === 'reaction') {
        if (fiche.reste <= 0 && !fiche.emprunte) {
          continue;
        }
        const encore = fiche.animation === entity.getAnimation() && fiche.animation?.status === 'running';
        this.cloreReaction(entity, fiche, !!encore);
        continue;
      }
      this.ceder(entity, fiche);
    }
  }

  private tickReaction(
    entity: AbstractEntity,
    fiche: FicheReaction,
    dt: number,
    autres: readonly AbstractEntity[],
    dejaPris: boolean,
  ): boolean {
    if (fiche.cooldown > 0) {
      fiche.cooldown = Math.max(0, fiche.cooldown - dt);
    }
    if (fiche.reste > 0) {
      fiche.reste = Math.max(0, fiche.reste - dt);
      const encore = fiche.animation && entity.getAnimation() === fiche.animation && fiche.animation.status === 'running';
      if (fiche.reste <= 0 || !encore) {
        this.cloreReaction(entity, fiche, !!encore);
        return false;
      }
      this.poursuivreFuite(entity, fiche, autres);
      return true;
    }
    if (dejaPris || fiche.cooldown > 0 || !voit(entity, fiche.model, autres)) {
      return false;
    }
    const lecture = entity.getAnimation();
    if (lecture && lecture.status === 'running' && !this.animationEstANous(lecture)) {
      return false;
    }
    const execution = entity.animate({ animation: fiche.model.animation, repeat: true });
    if (execution.status !== 'running') {
      fiche.cooldown = fiche.model.cooldown;
      return false;
    }
    fiche.animation = execution;
    fiche.reste = Math.min(fiche.model.duration, RETOUR_TRAVAIL);
    fiche.cooldown = fiche.model.cooldown;
    this.poursuivreFuite(entity, fiche, autres);
    return true;
  }

  private poursuivreFuite(entity: AbstractEntity, fiche: FicheReaction, autres: readonly AbstractEntity[]): void {
    if (!fiche.model.flee || !entity.canMove()) {
      return;
    }
    const point = pointDeFuite(entity, fiche.model, autres) ?? fiche.fuite;
    if (!point) {
      return;
    }
    if (!fiche.emprunte) {
      entity.borrowMovement();
      fiche.emprunte = true;
    }
    if (fiche.fuite && Math.hypot(point.x - fiche.fuite.x, point.z - fiche.fuite.z) < 1.5) {
      return;
    }
    entity.moveToward(point.x, point.z);
    fiche.fuite = point;
  }

  private cloreReaction(entity: AbstractEntity, fiche: FicheReaction, couper: boolean): void {
    if (couper) {
      entity.stopAnimation();
    }
    if (fiche.emprunte) {
      entity.returnMovement();
      fiche.emprunte = false;
    }
    fiche.fuite = null;
    fiche.reste = 0;
    fiche.animation = null;
  }

  private tickHabitude(
    entity: AbstractEntity,
    fiche: FicheHabitude,
    dt: number,
    reactionEnCours: boolean,
    autres: readonly AbstractEntity[],
  ): void {
    if (this.tacheEtrangere(entity, fiche)) {
      this.ceder(entity, fiche);
      return;
    }
    if (fiche.phase === 'trajet') {
      const commande = fiche.commande;
      if (!commande || commande.status === 'refused' || commande.status === 'failed') {
        this.repos(fiche);
        return;
      }
      if (commande.status === 'running') {
        return;
      }
      fiche.commande = null;
      this.lancerAnimation(entity, fiche, fiche.gesture && 'then' in fiche.gesture ? fiche.gesture.then?.animation : undefined);
      return;
    }
    if (fiche.phase === 'gesture') {
      fiche.reste -= dt;
      const lecture = entity.getAnimation();
      const encore = !!fiche.animation && lecture === fiche.animation && fiche.animation.status === 'running';
      if (fiche.reste <= 0 || !encore) {
        if (encore) {
          entity.stopAnimation();
        }
        fiche.animation = null;
        this.repos(fiche);
      }
      return;
    }
    if (reactionEnCours || this.autreHabitudeActive(fiche)) {
      return;
    }
    fiche.reste -= dt;
    if (fiche.reste > 0) {
      return;
    }
    const gestures = fiche.model.gestures;
    if (gestures.length === 0) {
      this.repos(fiche);
      return;
    }
    const index = choisir(gestures.length, fiche.dernier);
    fiche.dernier = index;
    const gesture = gestures[index];
    fiche.gesture = gesture;
    if (gesture.act === 'play') {
      this.lancerAnimation(entity, fiche, gesture.animation);
      return;
    }
    if (!entity.canMove()) {
      this.lancerAnimation(entity, fiche, gesture.act === 'go' ? gesture.then?.animation : undefined);
      return;
    }
    const to = gesture.act === 'go' ? gesture.to : entity.gesturePlace(gesture.act, autres);
    if (!to) {
      this.repos(fiche);
      return;
    }
    const commande = entity.execute({
      action: 'go',
      to,
      land: gesture.act === 'go',
    });
    fiche.commande = commande;
    if (commande.status === 'running') {
      fiche.phase = 'trajet';
      return;
    }
    fiche.commande = null;
    if (commande.status === 'finished') {
      this.lancerAnimation(entity, fiche, gesture.act === 'go' ? gesture.then?.animation : undefined);
      return;
    }
    this.repos(fiche);
  }

  private lancerAnimation(entity: AbstractEntity, fiche: FicheHabitude, animation: string | undefined): void {
    if (!animation) {
      this.repos(fiche);
      return;
    }
    const lecture = entity.getAnimation();
    if (lecture && lecture.status === 'running' && lecture !== fiche.animation) {
      fiche.phase = 'attente';
      fiche.reste = 0.5;
      return;
    }
    const execution = entity.animate({ animation, repeat: true });
    if (execution.status !== 'running') {
      this.repos(fiche);
      return;
    }
    fiche.animation = execution;
    fiche.phase = 'gesture';
    fiche.reste = RETOUR_TRAVAIL;
  }

  private autreHabitudeActive(fiche: FicheHabitude): boolean {
    return this.fiches.some((autre) => autre.type === 'habits' && autre !== fiche && autre.phase !== 'attente');
  }

  private tacheEtrangere(entity: AbstractEntity, fiche: FicheHabitude): boolean {
    const orchestration = entity.getOrchestration();
    if (orchestration?.status === 'running') {
      return true;
    }
    const commande = entity.getCommand();
    return !!commande && commande.status === 'running' && commande !== fiche.commande;
  }

  private ceder(entity: AbstractEntity, fiche: FicheHabitude): void {
    this.lacherAnimation(entity, fiche);
    fiche.commande = null;
    fiche.gesture = null;
    fiche.phase = 'attente';
    if (fiche.reste <= 0) {
      fiche.reste = fiche.model.pause[0];
    }
  }

  private lacherAnimation(entity: AbstractEntity, fiche: FicheHabitude): void {
    if (fiche.animation && entity.getAnimation() === fiche.animation && fiche.animation.status === 'running') {
      entity.stopAnimation();
    }
    fiche.animation = null;
  }

  private repos(fiche: FicheHabitude): void {
    fiche.phase = 'attente';
    fiche.gesture = null;
    fiche.commande = null;
    fiche.animation = null;
    fiche.reste = hasard(fiche.model.pause[0], fiche.model.pause[1]);
  }

  private animationEstANous(lecture: ExecutionAnimation): boolean {
    return this.fiches.some((fiche) => fiche.animation === lecture);
  }

  private decrire(): string | null {
    for (const fiche of this.fiches) {
      if (fiche.type === 'reaction' && fiche.reste > 0) {
        return fiche.model.name;
      }
    }
    for (const fiche of this.fiches) {
      if (fiche.type === 'habits' && fiche.phase !== 'attente' && fiche.gesture) {
        return fiche.gesture.name ?? fiche.model.name;
      }
    }
    return null;
  }

  private publier(activite: string | null): boolean {
    if (activite === this.activite) {
      return false;
    }
    this.activite = activite;
    return true;
  }
}

function ficheDe(behaviour: Behaviour): Fiche {
  if (behaviour.type === 'habits') {
    return {
      type: 'habits',
      model: {
        ...behaviour,
        pause: [behaviour.pause[0], behaviour.pause[1]],
        gestures: behaviour.gestures.map((gesture) => ({ ...gesture })),
      },
      phase: 'attente',
      reste: hasard(Math.min(2, behaviour.pause[0]), Math.min(5, behaviour.pause[1])),
      gesture: null,
      dernier: -1,
      commande: null,
      animation: null,
    };
  }
  return {
    type: 'reaction',
    model: { ...behaviour, sees: { ...behaviour.sees } },
    cooldown: 0,
    reste: 0,
    animation: null,
    fuite: null,
    emprunte: false,
  };
}

function voit(entity: AbstractEntity, reaction: Reaction, autres: readonly AbstractEntity[]): boolean {
  return plusProche(entity, reaction, autres) !== null;
}

function plusProche(entity: AbstractEntity, reaction: Reaction, autres: readonly AbstractEntity[]): AbstractEntity | null {
  const distance = reaction.sees.distance ?? (reaction.sees.who === 'agent' ? 6 : 8);
  const ici = entity.getPosition();
  let choisi: AbstractEntity | null = null;
  let meilleur = distance;
  for (const autre of autres) {
    if (autre === entity || !autre.isAttached || autre.getHolder()) {
      continue;
    }
    const profile = autre.profile();
    const correspond = reaction.sees.who === 'agent'
      ? profile.agent
      : !!profile.vehicle && reaction.sees.kinds.includes(profile.vehicle);
    if (!correspond) {
      continue;
    }
    const la = autre.getPosition();
    const ecart = Math.hypot(la.x - ici.x, la.z - ici.z);
    if (ecart <= meilleur) {
      meilleur = ecart;
      choisi = autre;
    }
  }
  return choisi;
}

function pointDeFuite(
  entity: AbstractEntity,
  reaction: Reaction,
  autres: readonly AbstractEntity[],
): { x: number; z: number } | null {
  const target = plusProche(entity, reaction, autres);
  if (!target) {
    return null;
  }
  const ici = entity.getPosition();
  const la = target.getPosition();
  let dx = ici.x - la.x;
  let dz = ici.z - la.z;
  const ecart = Math.hypot(dx, dz);
  if (ecart < 0.2) {
    dx = -1;
    dz = 0;
  } else {
    dx /= ecart;
    dz /= ecart;
  }
  return { x: ici.x + dx * 8, z: ici.z + dz * 8 };
}

function choisir(total: number, dernier: number): number {
  if (total <= 1) {
    return 0;
  }
  let index = Math.floor(Math.random() * (total - 1));
  if (index >= dernier && dernier >= 0) {
    index += 1;
  }
  return index;
}

function hasard(min: number, max: number): number {
  return min + Math.random() * Math.max(0, max - min);
}

function valide(behaviour: Behaviour): boolean {
  if (!behaviour || typeof behaviour !== 'object' || typeof behaviour.name !== 'string' || !behaviour.name.trim()) {
    return false;
  }
  if (behaviour.type === 'habits') {
    const [min, max] = behaviour.pause ?? [];
    if (!Number.isFinite(min) || !Number.isFinite(max) || min < 0 || max < min) {
      return false;
    }
    return Array.isArray(behaviour.gestures) && behaviour.gestures.length > 0 && behaviour.gestures.every(gesteValide);
  }
  if (behaviour.type === 'reaction') {
    if (typeof behaviour.animation !== 'string' || !behaviour.animation.trim()) {
      return false;
    }
    if (!Number.isFinite(behaviour.duration) || behaviour.duration <= 0) {
      return false;
    }
    if (!Number.isFinite(behaviour.cooldown) || behaviour.cooldown < 0) {
      return false;
    }
    const voitQuelquun = behaviour.sees;
    if (!voitQuelquun || (voitQuelquun.who !== 'agent' && voitQuelquun.who !== 'vehicle')) {
      return false;
    }
    if (voitQuelquun.who === 'vehicle' && (!Array.isArray(voitQuelquun.kinds) || voitQuelquun.kinds.length === 0)) {
      return false;
    }
    if (behaviour.flee !== undefined && typeof behaviour.flee !== 'boolean') {
      return false;
    }
    return voitQuelquun.distance === undefined || (Number.isFinite(voitQuelquun.distance) && voitQuelquun.distance >= 0);
  }
  return false;
}

function gesteValide(gesture: Gesture): boolean {
  if (!gesture || typeof gesture !== 'object') {
    return false;
  }
  if (gesture.act === 'play') {
    return typeof gesture.animation === 'string' && gesture.animation.trim().length > 0;
  }
  if (gesture.act === 'go') {
    return !!gesture.to && Number.isFinite(gesture.to.x) && Number.isFinite(gesture.to.z);
  }
  return gesture.act === 'tree' || gesture.act === 'factory';
}
