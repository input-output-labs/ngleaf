import type { AbstractEntity } from './abstract-entity';
import type { ExecutionAnimation } from './animation-command';
import type { CommandExecution } from './movement-command';

/**
 * Personnalité d'une entité. Ce n'est pas une orchestration :
 * personne ne la lance, elle revient toute seule, et elle s'efface dès qu'une tâche est demandée.
 */
export type Behaviour = Habits | Reaction | DoorPassage | Waiting | Shuttle;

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

/**
 * Personne qui fait la queue. Entre deux pauses, elle se gratte, s'assoit un moment,
 * ou s'éloigne un peu puis revient à sa place. Une tâche demandée l'interrompt.
 */
export interface Waiting {
  type: 'attente';
  name: string;
  /** Pose calme entre deux gestes. Sinon `attente`. */
  animation?: string;
}

/**
 * Véhicule qui fait l'aller-retour entre sa place et un point, en portant les colis nommés.
 * Sans colis, il reste à sa place. Une tâche demandée l'interrompt, puis il reprend la navette.
 */
export interface Shuttle {
  type: 'navette';
  name: string;
  /** Parking, ou l'autre bout du trajet. */
  to: { x: number; z: number };
  /** Place de départ. Sinon l'endroit où le véhicule se trouve la première fois. */
  from?: { x: number; z: number };
  /** Cap rétabli en revenant à `from`. Sinon le cap du premier passage. */
  yaw?: number;
  /** Identifiants des colis à porter pendant toute la navette. */
  cargo: string[];
}

/**
 * Porte qui s'ouvre quand quelqu'un entre dans sa zone, puis se referme.
 * Les animations sont `ouverture` et `fermeture`.
 */
export interface DoorPassage {
  type: 'porte';
  name: string;
  /** Distance en mètres. Sinon la zone suit la largeur de la porte. */
  distance?: number;
  /** Secondes pour s'ouvrir ou se fermer. Sinon 0,8. */
  duration?: number;
}

/** Une animation de behaviour s'arrête à ce délai, then l'entité reprend sa tâche. */
const RETOUR_TRAVAIL = 5;

export interface BehaviourSummary {
  name: string;
  type: 'habits' | 'reaction' | 'porte' | 'attente' | 'navette';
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

interface FichePorte {
  type: 'porte';
  model: DoorPassage;
  sens: 'ouverture' | 'fermeture';
  animation: ExecutionAnimation | null;
}

type GesteAttente = 'tete' | 'mollet' | 'assis' | 'marche';

interface PlaceAttente {
  x: number;
  z: number;
  rx: number;
  yaw: number;
  rz: number;
}

interface FicheAttente {
  type: 'attente';
  model: Waiting;
  animation: ExecutionAnimation | null;
  commande: CommandExecution | null;
  phase: 'pause' | 'geste' | 'aller' | 'retour';
  reste: number;
  geste: GesteAttente | null;
  dernier: number;
  etiquette: string | null;
  place: PlaceAttente | null;
}

interface QuaiNavette {
  x: number;
  z: number;
  yaw: number;
}

interface FicheNavette {
  type: 'navette';
  model: Shuttle;
  commande: CommandExecution | null;
  phase: 'repos' | 'route' | 'pause';
  sens: 'aller' | 'retour';
  reste: number;
  etiquette: string | null;
  quai: QuaiNavette | null;
}

type Fiche = FicheHabitude | FicheReaction | FichePorte | FicheAttente | FicheNavette;

/** Ce qu'une porte sait faire pour son behaviour, sans dépendre de la classe équipement. */
interface PorteAnimable {
  portePrete(): boolean;
  zonePorte(): number;
  anglePorte(): number;
  angleOuvert(): number;
  preparerPorte(duree: number): void;
  retenirPorte(): void;
}

/** Mémoire des behaviours d'une entité. Les méthodes publiques sont sur l'entité. */
export class BehaviourEngine {
  private readonly fiches: Fiche[] = [];
  private activite: string | null = null;

  adopt(behaviour: Behaviour): boolean {
    if (!valide(behaviour)) {
      return false;
    }
    const name = behaviour.name.trim();
    const deja = this.fiches.find((fiche) => fiche.model.name === name);
    if (deja?.type === 'navette' && behaviour.type === 'navette') {
      deja.model = {
        ...behaviour,
        name,
        to: { x: behaviour.to.x, z: behaviour.to.z },
        from: behaviour.from ? { x: behaviour.from.x, z: behaviour.from.z } : deja.model.from,
        cargo: [...behaviour.cargo],
      };
      return true;
    }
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
    for (const fiche of this.fiches) {
      if (fiche.type === 'attente') {
        this.tickAttente(entity, fiche, dt, reactionEnCours);
      }
    }
    for (const fiche of this.fiches) {
      if (fiche.type === 'navette') {
        this.tickNavette(entity, fiche, dt, autres);
      }
    }
    for (const fiche of this.fiches) {
      if (fiche.type === 'porte') {
        this.tickPorte(entity, fiche, autres);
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
    if (commande?.status === 'running' && !this.commandeEstANous(commande)) {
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
      if (fiche.type === 'habits') {
        this.ceder(entity, fiche);
      }
      if (fiche.type === 'attente') {
        this.couperAttente(entity, fiche);
      }
      if (fiche.type === 'navette') {
        this.couperNavette(entity, fiche);
      }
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

  private tickAttente(entity: AbstractEntity, fiche: FicheAttente, dt: number, reactionEnCours: boolean): void {
    if (reactionEnCours || this.habitudeOccupe()) {
      this.couperAttente(entity, fiche);
      return;
    }
    this.ancrerAttente(entity, fiche);
    if (fiche.phase === 'aller' || fiche.phase === 'retour') {
      this.suivreMarche(entity, fiche);
      return;
    }
    if (fiche.phase === 'geste') {
      fiche.reste -= dt;
      const lecture = entity.getAnimation();
      const encore = !!fiche.animation && lecture === fiche.animation && fiche.animation.status === 'running';
      if (fiche.reste > 0 && encore) {
        return;
      }
      if (encore) {
        entity.stopAnimation();
      }
      fiche.animation = null;
      this.pauseAttente(entity, fiche);
      return;
    }
    const place = fiche.place;
    if (place && Math.hypot(entity.getPosition().x - place.x, entity.getPosition().z - place.z) > 0.45) {
      this.lancerRetour(entity, fiche);
      return;
    }
    fiche.reste -= dt;
    if (fiche.reste > 0) {
      this.poserCalme(entity, fiche);
      return;
    }
    this.choisirGeste(entity, fiche);
  }

  private ancrerAttente(entity: AbstractEntity, fiche: FicheAttente): void {
    if (fiche.place) {
      return;
    }
    const position = entity.getPosition();
    const rotation = entity.getRotation();
    fiche.place = { x: position.x, z: position.z, rx: rotation.x, yaw: rotation.y, rz: rotation.z };
  }

  private choisirGeste(entity: AbstractEntity, fiche: FicheAttente): void {
    const gestes: GesteAttente[] = entity.canMove()
      ? ['tete', 'mollet', 'assis', 'marche']
      : ['tete', 'mollet', 'assis'];
    let index = choisir(gestes.length, fiche.dernier);
    fiche.dernier = index;
    const geste = gestes[index];
    fiche.geste = geste;
    fiche.etiquette = PHRASE_ATTENTE[geste];
    if (geste === 'marche') {
      this.arreterClip(entity, fiche);
      const place = fiche.place;
      if (!place) {
        this.pauseAttente(entity, fiche);
        return;
      }
      this.lancerMarche(entity, fiche, pointDeBalade(place), 'aller');
      return;
    }
    const execution = entity.animate({ animation: CLIP_ATTENTE[geste], repeat: true });
    if (execution.status !== 'running') {
      this.pauseAttente(entity, fiche);
      return;
    }
    fiche.animation = execution;
    fiche.phase = 'geste';
    fiche.reste = DUREE_ATTENTE[geste];
  }

  private lancerMarche(
    entity: AbstractEntity,
    fiche: FicheAttente,
    to: { x: number; z: number },
    phase: 'aller' | 'retour',
  ): void {
    const commande = entity.execute({ action: 'go', to, land: true });
    fiche.commande = commande;
    if (commande.status === 'running') {
      fiche.phase = phase;
      fiche.etiquette = 'Déambule';
      return;
    }
    fiche.commande = null;
    if (phase === 'aller') {
      this.pauseAttente(entity, fiche);
      return;
    }
    this.retrouverPlace(entity, fiche);
    this.pauseAttente(entity, fiche);
  }

  private suivreMarche(entity: AbstractEntity, fiche: FicheAttente): void {
    const commande = fiche.commande;
    if (!commande || commande.status === 'refused' || commande.status === 'failed') {
      fiche.commande = null;
      if (fiche.phase === 'aller') {
        this.lancerRetour(entity, fiche);
        return;
      }
      this.retrouverPlace(entity, fiche);
      this.pauseAttente(entity, fiche);
      return;
    }
    if (commande.status === 'running') {
      return;
    }
    fiche.commande = null;
    if (fiche.phase === 'aller') {
      this.lancerRetour(entity, fiche);
      return;
    }
    this.retrouverPlace(entity, fiche);
    this.pauseAttente(entity, fiche);
  }

  private lancerRetour(entity: AbstractEntity, fiche: FicheAttente): void {
    const place = fiche.place;
    if (!place || !entity.canMove()) {
      this.retrouverPlace(entity, fiche);
      this.pauseAttente(entity, fiche);
      return;
    }
    this.lancerMarche(entity, fiche, { x: place.x, z: place.z }, 'retour');
  }

  private retrouverPlace(entity: AbstractEntity, fiche: FicheAttente): void {
    const place = fiche.place;
    if (!place) {
      return;
    }
    const ici = entity.getPosition();
    if (Math.hypot(ici.x - place.x, ici.z - place.z) > 0.2) {
      entity.setPosition(place.x, ici.y, place.z);
    }
    entity.setRotation(place.rx, place.yaw, place.rz);
  }

  private pauseAttente(entity: AbstractEntity, fiche: FicheAttente): void {
    fiche.phase = 'pause';
    fiche.geste = null;
    fiche.commande = null;
    fiche.etiquette = null;
    fiche.reste = hasard(8, 14);
    this.poserCalme(entity, fiche);
  }

  private poserCalme(entity: AbstractEntity, fiche: FicheAttente): void {
    const lecture = entity.getAnimation();
    if (fiche.animation && lecture === fiche.animation && fiche.animation.status === 'running') {
      return;
    }
    const execution = entity.animate({
      animation: fiche.model.animation?.trim() || 'attente',
      repeat: true,
    });
    fiche.animation = execution.status === 'running' ? execution : null;
  }

  private arreterClip(entity: AbstractEntity, fiche: FicheAttente): void {
    if (fiche.animation && entity.getAnimation() === fiche.animation && fiche.animation.status === 'running') {
      entity.stopAnimation();
    }
    fiche.animation = null;
  }

  private couperAttente(entity: AbstractEntity, fiche: FicheAttente): void {
    this.arreterClip(entity, fiche);
    if (fiche.commande?.status === 'running') {
      fiche.commande.fail('The behaviour stepped aside.');
      entity.stopMoving();
    }
    fiche.commande = null;
    fiche.geste = null;
    fiche.etiquette = null;
    fiche.phase = 'pause';
    fiche.reste = 0.8;
  }

  private tickNavette(
    entity: AbstractEntity,
    fiche: FicheNavette,
    dt: number,
    autres: readonly AbstractEntity[],
  ): void {
    if (!entity.canMove()) {
      return;
    }
    this.ancrerNavette(entity, fiche);
    const quai = fiche.quai;
    if (!quai) {
      return;
    }
    const voulus = colisDeNavette(fiche, autres);
    const enTrop = entity.getCarried().filter((item) => !voulus.includes(item));
    if (enTrop.length > 0) {
      entity.dropCarried(enTrop);
    }
    for (const colis of voulus) {
      if (!entity.getCarried().includes(colis)) {
        entity.carry(colis, true);
      }
    }
    if (voulus.length === 0) {
      this.navetteSansColis(entity, fiche, quai);
      return;
    }
    const commande = fiche.commande;
    if (commande?.status === 'running') {
      return;
    }
    if (commande) {
      fiche.commande = null;
      if (fiche.sens === 'aller') {
        fiche.sens = 'retour';
        fiche.etiquette = 'Au parking';
      } else {
        this.poserQuai(entity, fiche, quai);
        fiche.sens = 'aller';
        fiche.etiquette = 'Au quai';
      }
      fiche.phase = 'pause';
      fiche.reste = 2.2;
      return;
    }
    if (fiche.phase === 'repos') {
      fiche.sens = 'aller';
      fiche.phase = 'pause';
      fiche.reste = 1.2;
      fiche.etiquette = 'Au quai';
      return;
    }
    if (fiche.phase === 'pause') {
      fiche.reste -= dt;
      if (fiche.reste > 0) {
        return;
      }
    }
    const versParking = fiche.sens === 'aller';
    this.lancerNavette(entity, fiche, versParking ? fiche.model.to : quai, versParking ? 'Vers le parking' : 'Retour au quai');
  }

  private navetteSansColis(entity: AbstractEntity, fiche: FicheNavette, quai: QuaiNavette): void {
    const commande = fiche.commande;
    if (commande?.status === 'running' && fiche.sens === 'aller') {
      commande.fail('The behaviour stepped aside.');
      entity.stopMoving();
      fiche.commande = null;
    } else if (commande?.status === 'running') {
      return;
    } else {
      fiche.commande = null;
    }
    if (!presDe(entity, quai)) {
      this.lancerNavette(entity, fiche, quai, 'Retour au quai');
      fiche.sens = 'retour';
      return;
    }
    this.poserQuai(entity, fiche, quai);
    fiche.phase = 'repos';
    fiche.sens = 'aller';
    fiche.etiquette = null;
  }

  private lancerNavette(
    entity: AbstractEntity,
    fiche: FicheNavette,
    to: { x: number; z: number },
    etiquette: string,
  ): void {
    const commande = entity.execute({ action: 'go', to, land: true });
    if (commande.status === 'refused') {
      fiche.commande = null;
      fiche.phase = 'pause';
      fiche.reste = 1.5;
      return;
    }
    fiche.commande = commande;
    fiche.phase = 'route';
    fiche.etiquette = etiquette;
  }

  private ancrerNavette(entity: AbstractEntity, fiche: FicheNavette): void {
    if (fiche.quai) {
      return;
    }
    const pose = entity.getPosition();
    const cap = entity.getRotation();
    const from = fiche.model.from;
    fiche.quai = {
      x: from?.x ?? pose.x,
      z: from?.z ?? pose.z,
      yaw: fiche.model.yaw ?? cap.y,
    };
  }

  private poserQuai(entity: AbstractEntity, fiche: FicheNavette, quai: QuaiNavette): void {
    if (!presDe(entity, quai)) {
      return;
    }
    const cap = entity.getRotation();
    if (Math.abs(cap.y - quai.yaw) > 0.05) {
      entity.setRotation(cap.x, quai.yaw, cap.z);
    }
    fiche.quai = quai;
  }

  private couperNavette(entity: AbstractEntity, fiche: FicheNavette): void {
    if (fiche.commande?.status === 'running') {
      fiche.commande.fail('The behaviour stepped aside.');
      entity.stopMoving();
    }
    fiche.commande = null;
    fiche.phase = 'pause';
    fiche.reste = 0.8;
  }

  private commandeEstANous(commande: CommandExecution): boolean {
    return this.fiches.some((fiche) => (
      (fiche.type === 'habits' && fiche.commande === commande)
      || (fiche.type === 'attente' && fiche.commande === commande)
      || (fiche.type === 'navette' && fiche.commande === commande)
    ));
  }

  private habitudeOccupe(): boolean {
    return this.fiches.some((fiche) => fiche.type === 'habits' && fiche.phase !== 'attente');
  }

  private tickPorte(entity: AbstractEntity, fiche: FichePorte, autres: readonly AbstractEntity[]): void {
    const porte = commePorte(entity);
    if (!porte || !porte.portePrete()) {
      return;
    }
    const duree = fiche.model.duration;
    const distance = fiche.model.distance;
    const portee = Number.isFinite(distance) && (distance ?? 0) >= 0 ? distance! : porte.zonePorte();
    const proche = quelquunPres(entity, autres, portee);
    const voulu: 'ouverture' | 'fermeture' = proche ? 'ouverture' : 'fermeture';
    const lecture = entity.getAnimation();
    const notre = !!lecture && lecture.status === 'running' && fiche.animation === lecture;
    if (notre && fiche.sens === voulu) {
      return;
    }
    const ouvert = Math.abs(porte.anglePorte() - porte.angleOuvert()) < 0.05;
    const ferme = Math.abs(porte.anglePorte()) < 0.05;
    if (proche && ouvert) {
      fiche.sens = 'ouverture';
      return;
    }
    if (!proche && ferme) {
      fiche.sens = 'fermeture';
      return;
    }
    porte.preparerPorte(Number.isFinite(duree) && (duree ?? 0) > 0 ? duree! : 0.8);
    porte.retenirPorte();
    const execution = entity.animate({ animation: voulu });
    if (execution.status !== 'running') {
      return;
    }
    fiche.animation = execution;
    fiche.sens = voulu;
  }

  private animationEstANous(lecture: ExecutionAnimation): boolean {
    return this.fiches.some((fiche) => (
      fiche.type !== 'navette' && fiche.animation === lecture
    ));
  }

  private decrire(): string | null {
    for (const fiche of this.fiches) {
      if (fiche.type === 'porte' && fiche.animation?.status === 'running') {
        return fiche.sens === 'ouverture' ? 'Ouverture' : 'Fermeture';
      }
    }
    for (const fiche of this.fiches) {
      if (fiche.type === 'reaction' && fiche.reste > 0) {
        return fiche.model.name;
      }
    }
    for (const fiche of this.fiches) {
      if (fiche.type !== 'attente' || fiche.phase === 'pause') {
        continue;
      }
      return fiche.etiquette ?? fiche.model.name;
    }
    for (const fiche of this.fiches) {
      if (fiche.type === 'navette' && fiche.phase !== 'repos' && fiche.etiquette) {
        return fiche.etiquette;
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
  if (behaviour.type === 'porte') {
    return {
      type: 'porte',
      model: { ...behaviour },
      sens: 'fermeture',
      animation: null,
    };
  }
  if (behaviour.type === 'attente') {
    return {
      type: 'attente',
      model: { ...behaviour },
      animation: null,
      commande: null,
      phase: 'pause',
      reste: hasard(4, 10),
      geste: null,
      dernier: -1,
      etiquette: null,
      place: null,
    };
  }
  if (behaviour.type === 'navette') {
    return {
      type: 'navette',
      model: {
        ...behaviour,
        to: { x: behaviour.to.x, z: behaviour.to.z },
        from: behaviour.from ? { x: behaviour.from.x, z: behaviour.from.z } : undefined,
        cargo: [...behaviour.cargo],
      },
      commande: null,
      phase: 'repos',
      sens: 'aller',
      reste: 0,
      etiquette: null,
      quai: null,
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

function commePorte(entity: AbstractEntity): PorteAnimable | null {
  const porte = entity as AbstractEntity & Partial<PorteAnimable> & { getKind?: () => string };
  if (porte.getKind?.() !== 'porte' || !porte.portePrete || !porte.zonePorte || !porte.anglePorte || !porte.angleOuvert || !porte.preparerPorte || !porte.retenirPorte) {
    return null;
  }
  return porte as PorteAnimable;
}

function quelquunPres(entity: AbstractEntity, autres: readonly AbstractEntity[], distance: number): boolean {
  const ici = entity.getPosition();
  for (const autre of autres) {
    if (autre === entity || !autre.isAttached || autre.getHolder()) {
      continue;
    }
    const profile = autre.profile();
    if (!profile.agent && !profile.vehicle) {
      continue;
    }
    const la = autre.getPosition();
    if (Math.hypot(la.x - ici.x, la.z - ici.z) <= distance) {
      return true;
    }
  }
  return false;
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

const PHRASE_ATTENTE: Record<GesteAttente, string> = {
  tete: 'Se gratte la tête',
  mollet: 'Se gratte le mollet',
  assis: "S'assoit",
  marche: 'Déambule',
};

const CLIP_ATTENTE: Record<Exclude<GesteAttente, 'marche'>, string> = {
  tete: 'gratte-tete',
  mollet: 'gratte-mollet',
  assis: 'assis',
};

const DUREE_ATTENTE: Record<Exclude<GesteAttente, 'marche'>, number> = {
  tete: 2.8,
  mollet: 2.6,
  assis: 4.2,
};

function pointDeBalade(place: PlaceAttente): { x: number; z: number } {
  const faceX = -Math.cos(place.yaw);
  const faceZ = Math.sin(place.yaw);
  const sideX = Math.sin(place.yaw);
  const sideZ = Math.cos(place.yaw);
  const side = Math.random() < 0.5 ? -1 : 1;
  const along = 0.45 + Math.random() * 0.85;
  const across = (0.7 + Math.random() * 0.9) * side;
  return {
    x: place.x + faceX * along + sideX * across,
    z: place.z + faceZ * along + sideZ * across,
  };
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
  if (behaviour.type === 'attente') {
    return behaviour.animation === undefined || (typeof behaviour.animation === 'string' && behaviour.animation.trim().length > 0);
  }
  if (behaviour.type === 'navette') {
    if (!pointValide(behaviour.to) || (behaviour.from !== undefined && !pointValide(behaviour.from))) {
      return false;
    }
    if (behaviour.yaw !== undefined && !Number.isFinite(behaviour.yaw)) {
      return false;
    }
    return Array.isArray(behaviour.cargo) && behaviour.cargo.every((id) => typeof id === 'string' && id.trim().length > 0);
  }
  if (behaviour.type === 'porte') {
    if (behaviour.distance !== undefined && (!Number.isFinite(behaviour.distance) || behaviour.distance < 0)) {
      return false;
    }
    if (behaviour.duration !== undefined && (!Number.isFinite(behaviour.duration) || behaviour.duration <= 0)) {
      return false;
    }
    return true;
  }
  return false;
}

function colisDeNavette(fiche: FicheNavette, autres: readonly AbstractEntity[]): AbstractEntity[] {
  const ids = new Set(fiche.model.cargo);
  if (ids.size === 0) {
    return [];
  }
  return autres.filter((autre) => ids.has(autre.id) && autre.isAttached && autre.isPortable());
}

function presDe(entity: AbstractEntity, point: { x: number; z: number }): boolean {
  const pose = entity.getPosition();
  return Math.hypot(pose.x - point.x, pose.z - point.z) <= 3.5;
}

function pointValide(point: { x: number; z: number } | undefined): boolean {
  return !!point && Number.isFinite(point.x) && Number.isFinite(point.z);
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
