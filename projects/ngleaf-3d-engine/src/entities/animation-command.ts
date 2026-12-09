import type { CommandStatus } from './movement-command';

/** Une animation nommée que l'entité sait jouer. */
export interface AvailableAnimation {
  id: string;
  name: string;
}

/**
 * Demande de lecture. `animate` vérifie que l'entité connaît l'animation, then crée une ExecutionAnimation.
 * `animationStart` part au début de la lecture, `animationStop` à l'arrêt, `onfinish` une times le status final connu.
 */
export type AnimationRequest = {
  animation: string;
  /** Rejoue la pose jusqu'à `stopAnimation`, au lieu de s'arrêter à la fin du gesture. */
  repeat?: boolean;
  animationStart?: (execution: ExecutionAnimation) => void;
  animationStop?: (execution: ExecutionAnimation) => void;
  onfinish?: (execution: ExecutionAnimation) => void;
};

/** Ce qu'une entité joue : une durée, la pose à l'instant donné, et le retour au repos. */
export interface AnimationClip {
  id: string;
  name: string;
  duration: number;
  apply(temps: number): void;
  release(): void;
}

/** Lecture lancée après la vérification. Son status change pendant que la vue tourne. */
export class ExecutionAnimation {
  readonly id: string;
  readonly model: AnimationRequest;
  status: CommandStatus;
  reason: string | null;
  private endAnnounced = false;
  private started = false;
  private stopped = false;

  constructor(model: AnimationRequest, status: CommandStatus, reason: string | null = null) {
    this.id = `animation-${nextAnimationId()}`;
    this.model = model;
    this.status = status;
    this.reason = reason;
  }

  start(): void {
    if (this.started || this.status !== 'running') {
      return;
    }
    this.started = true;
    this.model.animationStart?.(this);
  }

  stop(): void {
    if (this.stopped || !this.started) {
      return;
    }
    this.stopped = true;
    this.model.animationStop?.(this);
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

  announceEnd(): void {
    if (this.endAnnounced || this.status === 'running') {
      return;
    }
    this.endAnnounced = true;
    this.model.onfinish?.(this);
  }
}

let animationCounter = 0;

function nextAnimationId(): number {
  animationCounter += 1;
  return animationCounter;
}
