import type { AbstractEntity } from './abstract-entity';
import type { ExecutionAnimation } from './animation-command';
import type { EntityCommand, CommandExecution, CommandStatus } from './movement-command';

/**
 * Enchaînement d'actions pour une entité.
 * Une étape est soit une commande (`action`), soit une animation, une liste, une boucle, un tirage au hasard ou une condition.
 * `orchestrate` vérifie la forme, then lance une ExecutionOrchestration.
 * `onfinish` est appelé une times, when l'exécution est refusée, terminée ou échouée.
 */
export interface Orchestration {
  steps: OrchestrationStep[];
  onfinish?: (execution: ExecutionOrchestration) => void;
}

export type OrchestrationStep = EntityCommand | OrchestrationAnimation | OrchestrationList | OrchestrationLoop | OrchestrationIf | OrchestrationGroup | OrchestrationRandom;

/** Joue une seule des listes, choisie au hasard au moment où l'étape commence. */
export interface OrchestrationRandom {
  type: 'random';
  options: OrchestrationStep[][];
}

/** Fait jouer d'autres entités en même temps, et attend qu'elles aient toutes fini. */
export interface OrchestrationGroup {
  type: 'group';
  branches: { actor: AbstractEntity; steps: OrchestrationStep[] }[];
}

/** Joue une animation de l'entité, then passe à l'étape suivante when elle se termine. */
export interface OrchestrationAnimation {
  type: 'animation';
  animation: string;
}

export interface OrchestrationList {
  type: 'list';
  steps: OrchestrationStep[];
}

/** Répète ses étapes. `times` limite le nombre de tours. `asLongAs` est revu avant chaque tour. */
export interface OrchestrationLoop {
  type: 'loop';
  times?: number;
  asLongAs?: OrchestrationCondition;
  steps: OrchestrationStep[];
}

export interface OrchestrationIf {
  type: 'if';
  when: OrchestrationCondition;
  then: OrchestrationStep;
  otherwise?: OrchestrationStep;
}

export type OrchestrationCondition =
  | { test: 'carrying'; object?: AbstractEntity }
  | { test: 'near'; of: AbstractEntity | { x: number; z: number }; distance?: number }
  | { test: 'not'; condition: OrchestrationCondition }
  | { test: 'and'; conditions: OrchestrationCondition[] }
  | { test: 'or'; conditions: OrchestrationCondition[] };

const TOURS_MAX = 10_000;
const PAS_PAR_IMAGE = 8;
const DISTANCE_PRES = 1.5;

/** Exécution lancée après la vérification. Son status change pendant que la vue tourne. */
export class ExecutionOrchestration {
  readonly id: string;
  readonly model: Orchestration;
  status: CommandStatus;
  reason: string | null;

  private endAnnounced = false;
  private abandonnee = false;
  private dansLaBoucle = false;
  private suiteDifferee = false;
  private entity: AbstractEntity | null = null;
  private release: (() => void) | null = null;
  private commandeAttendue: ExecutionAttendue | null = null;
  private readonly attenteEnsemble: ExecutionAttendue = { status: 'running' } as ExecutionAttendue;
  private readonly enfants: ExecutionOrchestration[] = [];
  private readonly pile: Cadre[] = [];

  constructor(model: Orchestration, status: CommandStatus, reason: string | null = null) {
    this.id = `orchestration-${nextOrchestrationId()}`;
    this.model = model;
    this.status = status;
    this.reason = reason;
    if (status === 'running') {
      this.pile.push({ kind: 'list', steps: model.steps, index: 0 });
    }
  }

  lier(entity: AbstractEntity, release: () => void): void {
    this.entity = entity;
    this.release = release;
  }

  /** Vrai when l'image suivante doit reprendre, parce que le quota d'étapes est éthené. */
  doitReprendre(): boolean {
    return this.suiteDifferee && this.status === 'running' && !this.commandeAttendue;
  }

  continuer(): void {
    if (this.status !== 'running' || this.abandonnee || !this.entity) {
      return;
    }
    if (this.dansLaBoucle) {
      this.suiteDifferee = true;
      return;
    }
    this.dansLaBoucle = true;
    let pasRestants = PAS_PAR_IMAGE;
    try {
      while (this.status === 'running' && !this.commandeAttendue && pasRestants > 0) {
        pasRestants -= 1;
        this.pas();
      }
    } finally {
      this.dansLaBoucle = false;
    }
    if (this.status !== 'running') {
      this.cloturer();
      return;
    }
    this.suiteDifferee = !this.commandeAttendue && pasRestants === 0;
  }

  fail(reason: string): void {
    if (this.status !== 'running') {
      return;
    }
    this.status = 'failed';
    this.reason = reason;
    this.commandeAttendue = null;
    this.suiteDifferee = false;
    this.couperEnfants(reason);
  }

  /** Coupe une orchestration remplacée, sans lancer la suite. */
  abandonner(): void {
    this.abandonnee = true;
    this.commandeAttendue = null;
    this.suiteDifferee = false;
    this.couperEnfants('Another orchestration took its place.');
  }

  announceEnd(): void {
    if (this.endAnnounced || this.status === 'running') {
      return;
    }
    this.endAnnounced = true;
    this.model.onfinish?.(this);
  }

  private pas(): void {
    const cadre = this.pile[this.pile.length - 1];
    if (!cadre) {
      this.finish();
      return;
    }
    if (cadre.index >= cadre.steps.length) {
      this.finDeCadre(cadre);
      return;
    }
    const etape = cadre.steps[cadre.index];
    cadre.index += 1;
    this.executerEtape(etape);
  }

  private finDeCadre(cadre: Cadre): void {
    if (cadre.kind === 'loop' && this.encore(cadre)) {
      cadre.index = 0;
      return;
    }
    this.pile.pop();
  }

  private encore(cadre: CadreBoucle): boolean {
    const prochain = cadre.tours + 1;
    if (cadre.times !== null && prochain >= cadre.times) {
      return false;
    }
    if (cadre.asLongAs && !evaluateCondition(this.entity!, cadre.asLongAs)) {
      return false;
    }
    cadre.tours = prochain;
    return true;
  }

  private executerEtape(etape: OrchestrationStep): void {
    const entity = this.entity;
    if (!entity?.isAttached) {
      this.fail("The entity is no longer in the scene.");
      return;
    }
    if (estCommande(etape)) {
      this.lancerCommande(entity, etape);
      return;
    }
    if (etape.type === 'animation') {
      this.lancerAnimation(entity, etape);
      return;
    }
    if (etape.type === 'group') {
      this.lancerEnsemble(etape);
      return;
    }
    if (etape.type === 'list') {
      this.pile.push({ kind: 'list', steps: etape.steps, index: 0 });
      return;
    }
    if (etape.type === 'random') {
      const choix = etape.options[Math.floor(Math.random() * etape.options.length)];
      this.pile.push({ kind: 'list', steps: choix, index: 0 });
      return;
    }
    if (etape.type === 'loop') {
      if (etape.times === 0) {
        return;
      }
      if (etape.asLongAs && !evaluateCondition(entity, etape.asLongAs)) {
        return;
      }
      this.pile.push({
        kind: 'loop',
        steps: etape.steps,
        index: 0,
        tours: 0,
        times: etape.times ?? null,
        asLongAs: etape.asLongAs ?? null,
      });
      return;
    }
    const branche = evaluateCondition(entity, etape.when) ? etape.then : etape.otherwise;
    if (branche) {
      this.executerEtape(branche);
    }
  }

  private lancerAnimation(entity: AbstractEntity, etape: OrchestrationAnimation): void {
    const attendue = entity.animate({
      animation: etape.animation,
      onfinish: (execution) => this.surCommande(execution),
    });
    this.retenir(attendue);
  }

  private lancerCommande(entity: AbstractEntity, etape: EntityCommand): void {
    const attendue = entity.execute({
      ...etape,
      onfinish: (commande) => {
        etape.onfinish?.(commande);
        this.surCommande(commande);
      },
    });
    this.retenir(attendue);
  }

  private lancerEnsemble(etape: OrchestrationGroup): void {
    if (!this.entity || etape.branches.length === 0) {
      this.fail('A group is empty.');
      return;
    }
    const total = etape.branches.length;
    let fini = 0;
    let echec: string | null = null;
    this.commandeAttendue = this.attenteEnsemble;
    const noter = (execution: ExecutionOrchestration) => {
      if (this.abandonnee || this.status !== 'running' || this.commandeAttendue !== this.attenteEnsemble) {
        return;
      }
      if (execution.status !== 'finished') {
        echec = echec ?? execution.reason ?? "The action failed.";
      }
      fini += 1;
      if (fini < total) {
        return;
      }
      this.commandeAttendue = null;
      if (echec) {
        this.fail(echec);
        if (!this.dansLaBoucle) {
          this.cloturer();
        }
        return;
      }
      this.continuer();
    };
    for (const branche of etape.branches) {
      if (branche.actor === this.entity) {
        echec = 'A group cannot command the entity that plays it.';
        fini += 1;
        continue;
      }
      const execution = branche.actor.orchestrate({ steps: branche.steps, onfinish: noter });
      this.enfants.push(execution);
    }
    if (fini < total || this.status !== 'running' || this.commandeAttendue !== this.attenteEnsemble) {
      return;
    }
    this.commandeAttendue = null;
    if (echec) {
      this.fail(echec);
      if (!this.dansLaBoucle) {
        this.cloturer();
      }
      return;
    }
    this.continuer();
  }

  private couperEnfants(reason: string): void {
    const enfants = this.enfants.splice(0);
    for (const enfant of enfants) {
      if (enfant.status !== 'running') {
        continue;
      }
      enfant.fail(reason);
      enfant.abandonner();
      enfant.cloturer();
    }
  }

  private retenir(attendue: ExecutionAttendue): void {
    if (this.status !== 'running') {
      return;
    }
    if (attendue.status === 'running') {
      this.commandeAttendue = attendue;
      return;
    }
    if (attendue.status !== 'finished') {
      this.fail(attendue.reason ?? "The action was refused.");
    }
  }

  private surCommande(commande: ExecutionAttendue): void {
    if (this.abandonnee || commande !== this.commandeAttendue) {
      return;
    }
    this.commandeAttendue = null;
    if (commande.status !== 'finished') {
      this.fail(commande.reason ?? "The action failed.");
      if (!this.dansLaBoucle) {
        this.cloturer();
      }
      return;
    }
    this.continuer();
  }

  private finish(): void {
    if (this.status === 'running') {
      this.status = 'finished';
    }
  }

  private cloturer(): void {
    this.suiteDifferee = false;
    this.release?.();
    this.release = null;
    this.announceEnd();
  }
}

/** Raison du refus, ou null si la forme de l'orchestration est valable. */
export function checkOrchestration(model: Orchestration): string | null {
  if (!model || !Array.isArray(model.steps)) {
    return "The orchestration has no step list.";
  }
  if (model.steps.length === 0) {
    return "The orchestration is empty.";
  }
  return verifierEtapes(model.steps);
}

interface CadreBoucle {
  kind: 'loop';
  steps: OrchestrationStep[];
  index: number;
  tours: number;
  times: number | null;
  asLongAs: OrchestrationCondition | null;
}

interface CadreListe {
  kind: 'list';
  steps: OrchestrationStep[];
  index: number;
}

type Cadre = CadreListe | CadreBoucle;

type ExecutionAttendue = CommandExecution | ExecutionAnimation;

let orchestrationCounter = 0;

function nextOrchestrationId(): number {
  orchestrationCounter += 1;
  return orchestrationCounter;
}

function estCommande(etape: OrchestrationStep): etape is EntityCommand {
  return (etape as EntityCommand).action !== undefined && !('type' in etape);
}

function verifierEtapes(steps: OrchestrationStep[]): string | null {
  for (const etape of steps) {
    const reason = verifierEtape(etape);
    if (reason) {
      return reason;
    }
  }
  return null;
}

function verifierEtape(etape: OrchestrationStep): string | null {
  if (!etape || typeof etape !== 'object') {
    return 'A step is invalid.';
  }
  if (estCommande(etape)) {
    if (!['go', 'pickUp', 'drop', 'transfer', 'board', 'alight', 'stop'].includes(etape.action)) {
      return 'Unknown action.';
    }
    return null;
  }
  if ('action' in etape && 'type' in etape) {
    return 'A step cannot be both an action and a control.';
  }
  if (etape.type === 'animation') {
    if (typeof etape.animation !== 'string' || etape.animation.trim().length === 0) {
      return 'An animation must have a name.';
    }
    return null;
  }
  if (etape.type === 'group') {
    if (!Array.isArray(etape.branches) || etape.branches.length === 0) {
      return 'A group must contain branches.';
    }
    for (const branche of etape.branches) {
      if (!branche?.actor || !Array.isArray(branche.steps) || branche.steps.length === 0) {
        return "Each branch of a group needs an actor and steps.";
      }
      const reason = verifierEtapes(branche.steps);
      if (reason) {
        return reason;
      }
    }
    return null;
  }
  if (etape.type === 'list') {
    return Array.isArray(etape.steps) ? verifierEtapes(etape.steps) : 'Une liste doit contenir des étapes.';
  }
  if (etape.type === 'random') {
    if (!Array.isArray(etape.options) || etape.options.length < 2) {
      return 'A random draw must offer at least two options.';
    }
    for (const option of etape.options) {
      if (!Array.isArray(option) || option.length === 0) {
        return 'Each option of the draw must contain steps.';
      }
      const reason = verifierEtapes(option);
      if (reason) {
        return reason;
      }
    }
    return null;
  }
  if (etape.type === 'loop') {
    if (!Array.isArray(etape.steps) || etape.steps.length === 0) {
      return 'A loop must contain steps.';
    }
    if (etape.times === undefined && !etape.asLongAs) {
      return 'A loop needs a repeat count or a condition.';
    }
    if (etape.times !== undefined && (!Number.isInteger(etape.times) || etape.times < 0 || etape.times > TOURS_MAX)) {
      return `Une boucle répète entre 0 et ${TOURS_MAX} times.`;
    }
    if (etape.asLongAs) {
      const reason = verifierCondition(etape.asLongAs);
      if (reason) {
        return reason;
      }
    }
    return verifierEtapes(etape.steps);
  }
  if (etape.type === 'if') {
    if (!etape.when || !etape.then) {
      return 'A condition needs a test and a then step.';
    }
    const reason = verifierCondition(etape.when);
    if (reason) {
      return reason;
    }
    return verifierEtape(etape.then) ?? (etape.otherwise ? verifierEtape(etape.otherwise) : null);
  }
  return 'Unknown step.';
}

function verifierCondition(condition: OrchestrationCondition): string | null {
  if (!condition || typeof condition !== 'object' || !('test' in condition)) {
    return 'A condition is invalid.';
  }
  switch (condition.test) {
    case 'carrying':
      return null;
    case 'near':
      if (!ciblePresValide(condition.of)) {
        return 'The near condition must target a point or an entity.';
      }
      if (condition.distance !== undefined && (!Number.isFinite(condition.distance) || condition.distance < 0)) {
        return 'The distance of the near condition is not valid.';
      }
      return null;
    case 'not':
      return verifierCondition(condition.condition);
    case 'and':
    case 'or':
      if (!Array.isArray(condition.conditions) || condition.conditions.length === 0) {
        return 'An and or or condition must contain conditions.';
      }
      for (const enfant of condition.conditions) {
        const reason = verifierCondition(enfant);
        if (reason) {
          return reason;
        }
      }
      return null;
    default:
      return 'Unknown condition.';
  }
}

function ciblePresValide(of: AbstractEntity | { x: number; z: number }): boolean {
  if (!of || typeof of !== 'object') {
    return false;
  }
  if (typeof (of as AbstractEntity).getPosition === 'function') {
    return true;
  }
  const point = of as { x: number; z: number };
  return Number.isFinite(point.x) && Number.isFinite(point.z);
}

export function evaluateCondition(entity: AbstractEntity, condition: OrchestrationCondition): boolean {
  switch (condition.test) {
    case 'carrying':
      return condition.object ? entity.getCarried().includes(condition.object) : entity.getCarried().length > 0;
    case 'near': {
      const la = positionDe(condition.of);
      if (!la) {
        return false;
      }
      const ici = entity.getPosition();
      const distance = condition.distance ?? DISTANCE_PRES;
      return Math.hypot(la.x - ici.x, la.z - ici.z) <= distance;
    }
    case 'not':
      return !evaluateCondition(entity, condition.condition);
    case 'and':
      return condition.conditions.every((enfant) => evaluateCondition(entity, enfant));
    case 'or':
      return condition.conditions.some((enfant) => evaluateCondition(entity, enfant));
    default:
      return false;
  }
}

function positionDe(of: AbstractEntity | { x: number; z: number }): { x: number; z: number } | null {
  if (typeof (of as AbstractEntity).getPosition === 'function') {
    const entity = of as AbstractEntity;
    return entity.isAttached ? entity.getPosition() : null;
  }
  return of as { x: number; z: number };
}
