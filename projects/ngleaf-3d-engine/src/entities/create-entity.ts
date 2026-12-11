import { AbstractEntity } from './abstract-entity';
import { AgentEntity } from './agent-entity';
import { BirdEntity } from './bird-entity';
import { BuildingEntity } from './building-entity';
import { CargoEntity } from './cargo-entity';
import { CubeEntity } from './cube-entity';
import { EquipmentEntity } from './equipment-entity';
import { GroundEntity } from './ground-entity';
import { SceneryEntity } from './scenery-entity';
import { ScreenEntity } from './screen-entity';
import { VegetationEntity } from './vegetation-entity';
import { VehicleEntity } from './vehicle-entity';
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
    case 'equipment': {
      const equipment = new EquipmentEntity(definition);
      for (const behaviour of definition.behaviours ?? []) {
        equipment.adopt(behaviour);
      }
      return equipment;
    }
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
