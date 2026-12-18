import { AbstractEntity, OrchestrationCondition, OrchestrationStep } from '@input-output-labs/ngleaf-3d-engine';

/** Une orchestration écrite avec les identifiants de la scène, pas les objects eux-mêmes. */
export interface OrchestrationDocument {
  id: string;
  name: string;
  description: string;
  actor: string;
  framing?: { x: number; y: number; z: number; radius: number; alpha?: number };
  steps: OrchestrationStepJson[];
}

export interface OrchestrationFile {
  orchestrations: OrchestrationDocument[];
}

export type OrchestrationStepJson =
  | { action: 'go'; to: { x: number; z: number }; land?: boolean }
  | { action: 'pickUp'; target: string }
  | { action: 'drop'; objects?: string[] }
  | { action: 'transfer'; to: string; objects?: string[] }
  | { action: 'board'; onto: string }
  | { action: 'alight' }
  | { action: 'stop' }
  | { type: 'animation'; animation: string }
  | { type: 'group'; branches: { actor: string; steps: OrchestrationStepJson[] }[] }
  | { type: 'list'; steps: OrchestrationStepJson[] }
  | { type: 'loop'; times?: number; asLongAs?: OrchestrationConditionJson; steps: OrchestrationStepJson[] }
  | { type: 'if'; when: OrchestrationConditionJson; then: OrchestrationStepJson; otherwise?: OrchestrationStepJson }
  | { type: 'random'; options: OrchestrationStepJson[][] };

export type OrchestrationConditionJson =
  | { test: 'carrying'; object?: string }
  | { test: 'near'; of: string | { x: number; z: number }; distance?: number }
  | { test: 'not'; condition: OrchestrationConditionJson }
  | { test: 'and'; conditions: OrchestrationConditionJson[] }
  | { test: 'or'; conditions: OrchestrationConditionJson[] };

export function resoudreOrchestration(
  document: OrchestrationDocument,
  trouver: (id: string) => AbstractEntity | null,
): { steps: OrchestrationStep[] } | { error: string } {
  const steps: OrchestrationStep[] = [];
  for (const etape of document.steps ?? []) {
    const resolu = resoudreEtape(etape, trouver);
    if (typeof resolu === 'string') {
      return { error: resolu };
    }
    steps.push(resolu);
  }
  if (steps.length === 0) {
    return { error: 'The orchestration is empty.' };
  }
  return { steps };
}

function resoudreEtape(etape: OrchestrationStepJson, trouver: (id: string) => AbstractEntity | null): OrchestrationStep | string {
  if (!etape || typeof etape !== 'object') {
    return 'A step is invalid.';
  }
  if ('action' in etape) {
    if (etape.action === 'go') {
      return { action: 'go', to: { x: etape.to.x, z: etape.to.z }, land: etape.land };
    }
    if (etape.action === 'pickUp') {
      const target = trouver(etape.target);
      return target ? { action: 'pickUp', target } : introuvable(etape.target);
    }
    if (etape.action === 'drop') {
      const objects = resoudreListe(etape.objects, trouver);
      return typeof objects === 'string' ? objects : { action: 'drop', objects };
    }
    if (etape.action === 'transfer') {
      const to = trouver(etape.to);
      if (!to) {
        return introuvable(etape.to);
      }
      const objects = resoudreListe(etape.objects, trouver);
      return typeof objects === 'string' ? objects : { action: 'transfer', to, objects };
    }
    if (etape.action === 'board') {
      const sur = trouver(etape.onto);
      return sur ? { action: 'board', onto: sur } : introuvable(etape.onto);
    }
    if (etape.action === 'alight') {
      return { action: 'alight' };
    }
    if (etape.action === 'stop') {
      return { action: 'stop' };
    }
    return 'Unknown action.';
  }
  if (etape.type === 'group') {
    const branches: { actor: AbstractEntity; steps: OrchestrationStep[] }[] = [];
    for (const branche of etape.branches ?? []) {
      const actor = trouver(branche?.actor);
      if (!actor) {
        return introuvable(branche?.actor ?? '');
      }
      const steps: OrchestrationStep[] = [];
      for (const enfant of branche.steps ?? []) {
        const resolu = resoudreEtape(enfant, trouver);
        if (typeof resolu === 'string') {
          return resolu;
        }
        steps.push(resolu);
      }
      if (steps.length === 0) {
        return 'A group branch is empty.';
      }
      branches.push({ actor, steps });
    }
    if (branches.length === 0) {
      return 'A group must contain branches.';
    }
    return { type: 'group', branches };
  }
  if (etape.type === 'animation') {
    if (typeof etape.animation !== 'string' || etape.animation.trim().length === 0) {
      return 'An animation must have a name.';
    }
    return { type: 'animation', animation: etape.animation.trim() };
  }
  if (etape.type === 'list' || etape.type === 'loop') {
    const steps: OrchestrationStep[] = [];
    for (const enfant of etape.steps ?? []) {
      const resolu = resoudreEtape(enfant, trouver);
      if (typeof resolu === 'string') {
        return resolu;
      }
      steps.push(resolu);
    }
    if (etape.type === 'list') {
      return { type: 'list', steps };
    }
    const asLongAs = etape.asLongAs ? resoudreCondition(etape.asLongAs, trouver) : undefined;
    if (typeof asLongAs === 'string') {
      return asLongAs;
    }
    return { type: 'loop', times: etape.times, asLongAs, steps };
  }
  if (etape.type === 'random') {
    const options: OrchestrationStep[][] = [];
    for (const option of etape.options ?? []) {
      const steps: OrchestrationStep[] = [];
      for (const enfant of option ?? []) {
        const resolu = resoudreEtape(enfant, trouver);
        if (typeof resolu === 'string') {
          return resolu;
        }
        steps.push(resolu);
      }
      if (steps.length === 0) {
        return 'Each option of the draw must contain steps.';
      }
      options.push(steps);
    }
    if (options.length < 2) {
      return 'A random draw must offer at least two options.';
    }
    return { type: 'random', options };
  }
  if (etape.type === 'if') {
    const when = resoudreCondition(etape.when, trouver);
    if (typeof when === 'string') {
      return when;
    }
    const then = resoudreEtape(etape.then, trouver);
    if (typeof then === 'string') {
      return then;
    }
    if (!etape.otherwise) {
      return { type: 'if', when, then };
    }
    const otherwise = resoudreEtape(etape.otherwise, trouver);
    return typeof otherwise === 'string' ? otherwise : { type: 'if', when, then, otherwise };
  }
  return 'Unknown step.';
}

function resoudreCondition(
  condition: OrchestrationConditionJson,
  trouver: (id: string) => AbstractEntity | null,
): OrchestrationCondition | string {
  if (!condition || typeof condition !== 'object') {
    return 'A condition is invalid.';
  }
  if (condition.test === 'carrying') {
    if (!condition.object) {
      return { test: 'carrying' };
    }
    const object = trouver(condition.object);
    return object ? { test: 'carrying', object } : introuvable(condition.object);
  }
  if (condition.test === 'near') {
    if (typeof condition.of === 'string') {
      const de = trouver(condition.of);
      return de ? { test: 'near', of: de, distance: condition.distance } : introuvable(condition.of);
    }
    return { test: 'near', of: condition.of, distance: condition.distance };
  }
  if (condition.test === 'not') {
    const enfant = resoudreCondition(condition.condition, trouver);
    return typeof enfant === 'string' ? enfant : { test: 'not', condition: enfant };
  }
  if (condition.test === 'and' || condition.test === 'or') {
    const conditions: OrchestrationCondition[] = [];
    for (const enfant of condition.conditions ?? []) {
      const resolu = resoudreCondition(enfant, trouver);
      if (typeof resolu === 'string') {
        return resolu;
      }
      conditions.push(resolu);
    }
    return { test: condition.test, conditions };
  }
  return 'Unknown condition.';
}

function resoudreListe(
  ids: string[] | undefined,
  trouver: (id: string) => AbstractEntity | null,
): AbstractEntity[] | undefined | string {
  if (!ids) {
    return undefined;
  }
  const objects: AbstractEntity[] = [];
  for (const id of ids) {
    const object = trouver(id);
    if (!object) {
      return introuvable(id);
    }
    objects.push(object);
  }
  return objects;
}

function introuvable(id: string): string {
  return `Entity "${id}" was not found.`;
}
