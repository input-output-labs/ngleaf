import { BuildingMaterialId } from './building-material';
import type { BuildingOpening, RoofKind } from './building-entity';
import { GroundMaterialId } from './ground-material';
import type { AgentCorpulence, AgentHair, AgentHairColor, AgentOutfit, AgentSkin } from './agent-entity';
import type { BirdKind } from './bird-entity';
import type { Behaviour } from './behaviour';
import type { CargoKind } from './cargo-entity';
import type { ChairLook, EquipmentKind } from './equipment-entity';
import type { SceneryProp } from './scenery-entity';
import type { ScreenKind } from './screen-entity';
import type { VegetationKind } from './vegetation-entity';
import type { VehicleKind, VehicleLook } from './vehicle-entity';
import type { EntityMetadataOptions } from './abstract-entity';
import { Vec3 } from './vec3';

export const BIOME_IDS = ['campagne', 'foret', 'desert', 'plage', 'ville'] as const;

export type BiomeId = (typeof BIOME_IDS)[number];

export interface SceneDecor {
  biome: BiomeId;
  seed?: number;
}

export interface SceneFile {
  decor?: SceneDecor;
  entities: EntityDefinition[];
}

export interface CubeEntityDefinition {
  type: 'cube';
  id?: string;
  size?: number;
  color?: string;
  position?: Vec3;
  rotation?: Vec3;
}

export interface BuildingEntityDefinition {
  type: 'building';
  id?: string;
  name?: string;
  width: number;
  height: number;
  depth: number;
  slopeWidth?: number;
  slopeHeight?: number;
  wallMaterial?: BuildingMaterialId;
  roofMaterial?: BuildingMaterialId;
  roof?: RoofKind;
  chimney?: boolean;
  openings?: BuildingOpening[];
  doors?: boolean;
  windows?: boolean;
  windowColor?: string;
  position?: Vec3;
  rotation?: Vec3;
}

export interface GroundEntityDefinition {
  type: 'ground';
  id?: string;
  name?: string;
  width?: number;
  depth?: number;
  material?: GroundMaterialId;
  zIndex?: number;
  position?: Vec3;
  rotation?: Vec3;
}

export interface VehicleEntityDefinition {
  type: 'vehicle';
  id?: string;
  name?: string;
  kind?: VehicleKind;
  look?: VehicleLook;
  position?: Vec3;
  rotation?: Vec3;
}

export interface AgentEntityDefinition {
  type: 'agent';
  id?: string;
  name?: string;
  skin?: AgentSkin;
  outfit?: AgentOutfit;
  hair?: AgentHair;
  hairColor?: AgentHairColor;
  corpulence?: AgentCorpulence;
  /** Véhicule sur lequel l'agent est assis au chargement. */
  aboard?: string;
  position?: Vec3;
  rotation?: Vec3;
  behaviours?: Behaviour[];
}

export interface BirdEntityDefinition {
  type: 'bird';
  id?: string;
  name?: string;
  kind?: BirdKind;
  position?: Vec3;
  rotation?: Vec3;
  behaviours?: Behaviour[];
}

export interface EquipmentEntityDefinition {
  type: 'equipment';
  id?: string;
  name?: string;
  kind?: EquipmentKind;
  chairLook?: ChairLook;
  width?: number;
  depth?: number;
  height?: number;
  /** Nombre d'étages, seulement pour un rack. */
  floors?: number;
  position?: Vec3;
  rotation?: Vec3;
  /** Points locaux du tapis, seulement pour un convoyeur. */
  path?: { x: number; y?: number; z: number }[];
  /** Identifiant de l'entité qui reçoit les objets en bout de tapis. */
  transferTo?: string;
}

export interface CargoEntityDefinition {
  type: 'cargo';
  id?: string;
  name?: string;
  kind?: CargoKind;
  /** Support sur lequel la cargaison est posée au chargement. */
  aboard?: string;
  position?: Vec3;
  rotation?: Vec3;
}

export interface VegetationEntityDefinition {
  type: 'vegetation';
  id?: string;
  name?: string;
  kind?: VegetationKind;
  position?: Vec3;
  rotation?: Vec3;
}

export interface ScreenEntityDefinition {
  type: 'screen';
  id?: string;
  name?: string;
  kind?: ScreenKind;
  text?: string;
  fontSize?: number;
  ink?: string;
  width?: number;
  height?: number;
  background?: string;
  position?: Vec3;
  rotation?: Vec3;
}

export interface SceneryEntityDefinition {
  type: 'scenery';
  id?: string;
  name?: string;
  props: SceneryProp[];
  position?: Vec3;
  rotation?: Vec3;
}

export interface EntityLabelOptions extends EntityMetadataOptions {
  label?: string;
  showLabel?: boolean;
}

export type EntityDefinition = (
  | CubeEntityDefinition
  | BuildingEntityDefinition
  | GroundEntityDefinition
  | VehicleEntityDefinition
  | AgentEntityDefinition
  | BirdEntityDefinition
  | EquipmentEntityDefinition
  | CargoEntityDefinition
  | VegetationEntityDefinition
  | SceneryEntityDefinition
  | ScreenEntityDefinition
) & EntityLabelOptions;
