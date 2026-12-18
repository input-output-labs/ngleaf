import { AbstractEntity } from './abstract-entity';
import { AgentEntity } from './agent-entity';
import { BirdEntity } from './bird-entity';
import { BuildingEntity } from './building-entity';
import { CabinetEntity, CABINET_KINDS, CabinetKind } from './cabinet-entity';
import { CargoEntity } from './cargo-entity';
import { ConveyorEntity } from './conveyor-entity';
import { CubeEntity } from './cube-entity';
import { EquipmentEntity, EquipmentKind } from './equipment-entity';
import { GroundEntity } from './ground-entity';
import { LightEntity, LIGHT_KINDS, LightKind } from './light-entity';
import { MachineEntity, MACHINE_KINDS, MachineKind } from './machine-entity';
import { RackEntity } from './rack-entity';
import { RobotEntity } from './robot-entity';
import { SceneryEntity } from './scenery-entity';
import { ScreenEntity } from './screen-entity';
import { VegetationEntity } from './vegetation-entity';
import { VehicleEntity } from './vehicle-entity';
import { Behaviour } from './behaviour';
import { EntityDefinition } from './scene-file';

export function createEntity(definition: EntityDefinition): AbstractEntity {
  const entity = instantiate(definition);
  if (definition.label !== undefined) {
    entity.setHoverLabel(definition.label);
  }
  if (definition.showLabel !== undefined) {
    entity.setHoverLabelEnabled(definition.showLabel);
  }
  if (definition.id?.startsWith('decor-')) {
    entity.setSelectable(false);
  }
  return entity;
}

function instantiate(definition: EntityDefinition): AbstractEntity {
  switch (definition.type) {
    case 'cube':
      return new CubeEntity(definition);
    case 'building':
      return new BuildingEntity(definition);
    case 'ground':
      return new GroundEntity(definition);
    case 'vehicle': {
      const vehicle = new VehicleEntity(definition);
      for (const behaviour of definition.behaviours ?? []) {
        vehicle.adopt(behaviour);
      }
      return vehicle;
    }
    case 'agent': {
      const agent = new AgentEntity(definition);
      for (const behaviour of definition.behaviours ?? []) {
        agent.adopt(behaviour);
      }
      return agent;
    }
    case 'bird': {
      const bird = new BirdEntity(definition);
      for (const behaviour of definition.behaviours ?? []) {
        bird.adopt(behaviour);
      }
      return bird;
    }
    case 'equipment':
      return openEquipment(definition);
    case 'machine':
      return behave(new MachineEntity(definition), definition.behaviours);
    case 'conveyor':
      return behave(new ConveyorEntity(definition), definition.behaviours);
    case 'robot':
      return behave(new RobotEntity(definition), definition.behaviours);
    case 'rack':
      return behave(new RackEntity(definition), definition.behaviours);
    case 'cabinet':
      return behave(new CabinetEntity(definition), definition.behaviours);
    case 'light':
      return behave(new LightEntity(definition), definition.behaviours);
    case 'cargo':
      return new CargoEntity(definition);
    case 'vegetation':
      return new VegetationEntity(definition);
    case 'scenery':
      return new SceneryEntity(definition);
    case 'screen':
      return new ScreenEntity(definition);
    default:
      throw new Error(`Unknown entity type "${(definition as { type?: string }).type ?? ''}".`);
  }
}

function behave(entity: AbstractEntity, behaviours: Behaviour[] | undefined): AbstractEntity {
  for (const behaviour of behaviours ?? []) {
    entity.adopt(behaviour);
  }
  return entity;
}

function listed(kinds: readonly { id: string }[], kind: string | undefined): boolean {
  return !!kind && kinds.some((entry) => entry.id === kind);
}

/** An old scene still stores a moved kind as `type: equipment`. */
function openEquipment(definition: EntityDefinition & { type: 'equipment' }): AbstractEntity {
  const legacy = definition as EntityDefinition & {
    type: 'equipment';
    kind?: string;
    path?: { x: number; y?: number; z: number }[];
    floors?: number;
  };
  const kind = (definition.kind ?? undefined) as string | undefined;
  const pose = {
    id: definition.id,
    name: definition.name,
    position: definition.position,
    rotation: definition.rotation,
    metadata: definition.metadata,
    selectable: definition.selectable,
  };
  if (kind === 'convoyeur') {
    return behave(new ConveyorEntity({ ...pose, path: legacy.path }), definition.behaviours);
  }
  if (kind === 'robot') {
    return behave(new RobotEntity(pose), definition.behaviours);
  }
  if (kind === 'rack') {
    return behave(new RackEntity({ ...pose, width: definition.width, floors: legacy.floors }), definition.behaviours);
  }
  if (listed(MACHINE_KINDS, kind)) {
    return behave(new MachineEntity({ ...pose, kind: kind as MachineKind }), definition.behaviours);
  }
  if (listed(CABINET_KINDS, kind)) {
    return behave(new CabinetEntity({ ...pose, kind: kind as CabinetKind }), definition.behaviours);
  }
  if (listed(LIGHT_KINDS, kind)) {
    return behave(new LightEntity({ ...pose, kind: kind as LightKind }), definition.behaviours);
  }
  return behave(new EquipmentEntity({ ...definition, kind: kind as EquipmentKind | undefined }), definition.behaviours);
}
