import type { AbstractEntity } from './abstract-entity';

/**
 * Ordre standard. On décrit l'action, pas la façon de l'animate.
 * `execute` sur l'entité vérifie qu'elle sait le faire, then crée une CommandExecution.
 * `onfinish` est appelé une times, when l'exécution est refusée, terminée ou échouée.
 */
export type EntityCommand = (
  | { action: 'go'; to: { x: number; z: number }; land?: boolean }
  | { action: 'pickUp'; target: AbstractEntity }
  | { action: 'drop'; objects?: readonly AbstractEntity[] }
  | { action: 'transfer'; to: AbstractEntity; objects?: readonly AbstractEntity[] }
  | { action: 'board'; onto: AbstractEntity }
  | { action: 'alight' }
  | { action: 'stop' }
) & {
  onfinish?: (commande: CommandExecution) => void;
};

export type CommandStatus = 'refused' | 'running' | 'finished' | 'failed';

/** Exécution lancée après la vérification. Son status change pendant que la vue tourne. */
export class CommandExecution {
  readonly id: string;
  readonly model: EntityCommand;
  status: CommandStatus;
  reason: string | null;
  private endAnnounced = false;

  constructor(model: EntityCommand, status: CommandStatus, reason: string | null = null) {
    this.id = `commande-${nextCommandId()}`;
    this.model = model;
    this.status = status;
    this.reason = reason;
  }

  finish(): void {
    if (this.status === 'running') {
      this.status = 'finished';
    }
  }

  fail(reason: string): void {
    if (this.status === 'running') {
      this.status = 'failed';
      this.reason = reason;
    }
  }

  /** Appelle `onfinish` une seule times, une times le status final connu. */
  announceEnd(): void {
    if (this.endAnnounced || this.status === 'running') {
      return;
    }
    this.endAnnounced = true;
    this.model.onfinish?.(this);
  }
}

let commandCounter = 0;

function nextCommandId(): number {
  commandCounter += 1;
  return commandCounter;
}

const REACH = 1.3;

/** Raison du refus, ou null si l'entité peut lancer l'ordre. */
export function checkMovement(entity: AbstractEntity, model: EntityCommand): string | null {
  if (!entity.isAttached) {
    return "The entity is not in the scene.";
  }
  switch (model.action) {
    case 'go':
      if (!entity.canMove()) {
        return 'This entity cannot move.';
      }
      if (!Number.isFinite(model.to.x) || !Number.isFinite(model.to.z)) {
        return "The destination point is not valid.";
      }
      return null;
    case 'pickUp':
      return refusSaisie(entity, model.target);
    case 'drop':
      return refusDepot(entity, model.objects);
    case 'transfer':
      return refusTransfert(entity, model.to, model.objects);
    case 'board':
      if (!model.onto.isAttached) {
        return "The vehicle is not in the scene.";
      }
      if (!entity.profile().agent) {
        return 'Only an agent can board a vehicle.';
      }
      if (!model.onto.profile().vehicle) {
        return 'Boarding is only possible onto a vehicle.';
      }
      return null;
    case 'alight':
      return null;
    case 'stop':
      if (!entity.canMove() && !entity.isMoving()) {
        return 'This entity cannot move.';
      }
      return null;
    default:
      return 'Unknown action.';
  }
}

export function startMovement(entity: AbstractEntity, commande: CommandExecution): void {
  const model = commande.model;
  switch (model.action) {
    case 'go': {
      const parti = entity.moveToward(model.to.x, model.to.z, model.land !== false);
      if (!parti) {
        commande.finish();
      }
      return;
    }
    case 'pickUp': {
      const etape = entity.beginPickup(model.target);
      if (etape === 'impossible') {
        commande.fail("The pickup could not start.");
      } else if (etape === 'taken' && !model.target.isHandingOff()) {
        commande.finish();
      }
      return;
    }
    case 'drop':
      entity.dropCarried(model.objects);
      commande.finish();
      return;
    case 'transfer':
      if (!entity.passCarriedTo(model.to, model.objects)) {
        commande.fail("The transfer could not start.");
      }
      return;
    case 'board':
      if (entity.getHolder() === model.onto || model.onto.board(entity)) {
        commande.finish();
        return;
      }
      commande.fail("The agent could not board.");
      return;
    case 'alight': {
      const support = entity.getHolder();
      if (support) {
        support.dropCarried([entity]);
      }
      commande.finish();
      return;
    }
    case 'stop':
      entity.stopMoving();
      commande.finish();
      return;
    default:
      commande.fail('Unknown action.');
  }
}

/** Fait avancer une commande déjà lancée. Appelé à chaque image. */
export function advanceMovement(entity: AbstractEntity, commande: CommandExecution): void {
  if (commande.status !== 'running') {
    return;
  }
  const model = commande.model;
  if (model.action === 'go') {
    if (!entity.isMoving()) {
      commande.finish();
    }
    return;
  }
  if (model.action === 'pickUp') {
    if (entity.isMoving()) {
      return;
    }
    if (!entity.getCarried().includes(model.target) && !entity.carry(model.target)) {
      commande.fail("The object could not be picked up.");
      return;
    }
    if (!model.target.isHandingOff()) {
      commande.finish();
    }
    return;
  }
  if (model.action === 'transfer') {
    const objects = model.objects ?? entity.getCarried();
    const encore = objects.some((object) => entity.getCarried().includes(object) || object.isHandingOff());
    if (!entity.isPassing() && !encore) {
      commande.finish();
    }
  }
}

function refusSaisie(entity: AbstractEntity, target: AbstractEntity): string | null {
  if (!target.isPortable() || target === entity || portePar(target, entity) || portePar(entity, target)) {
    return 'This entity cannot pick up this object.';
  }
  if (entity.getCarried().includes(target)) {
    return 'This object is already carried.';
  }
  if (!target.isAttached) {
    return "The object is not in the scene.";
  }
  if (!entity.canMove() && distanceAuSol(entity, target) > REACH) {
    return 'This entity cannot move and the object is too far.';
  }
  return null;
}

function refusDepot(entity: AbstractEntity, objects: readonly AbstractEntity[] | undefined): string | null {
  const portes = objects ? objects.filter((object) => entity.getCarried().includes(object)) : entity.getCarried();
  if (portes.length === 0) {
    return 'Nothing to drop.';
  }
  return null;
}

function refusTransfert(
  entity: AbstractEntity,
  to: AbstractEntity,
  objects: readonly AbstractEntity[] | undefined,
): string | null {
  if (to === entity || !to.isAttached || entity.getCarried().includes(to) || portePar(entity, to)) {
    return 'This entity cannot give to that one.';
  }
  const portes = objects ? objects.filter((object) => entity.getCarried().includes(object)) : entity.getCarried();
  if (portes.length === 0) {
    return 'Nothing to transfer.';
  }
  return null;
}

function portePar(entity: AbstractEntity, ancetre: AbstractEntity): boolean {
  let courant = entity.getHolder();
  while (courant) {
    if (courant === ancetre) {
      return true;
    }
    courant = courant.getHolder();
  }
  return false;
}

function distanceAuSol(a: AbstractEntity, b: AbstractEntity): number {
  const ici = a.getPosition();
  const la = b.getPosition();
  return Math.hypot(la.x - ici.x, la.z - ici.z);
}
