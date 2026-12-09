export const BUILDING_MATERIALS = [
  { id: 'brique', label: 'Brick', color: '#A45C49', specular: 0.04 },
  { id: 'fer', label: 'Steel', color: '#B0B6BC', specular: 0.4 },
  { id: 'beton', label: 'Concrete', color: '#C5C1B6', specular: 0.05 },
  { id: 'bois', label: 'Wood', color: '#8D6A43', specular: 0.08 },
] as const;

export type BuildingMaterialId = (typeof BUILDING_MATERIALS)[number]['id'];

export interface BuildingMaterial {
  id: BuildingMaterialId;
  label: string;
  color: string;
  specular: number;
}

export function isBuildingMaterialId(value: string): value is BuildingMaterialId {
  return BUILDING_MATERIALS.some((material) => material.id === value);
}

export function buildingMaterial(id: BuildingMaterialId): BuildingMaterial {
  const material = BUILDING_MATERIALS.find((entry) => entry.id === id);
  if (!material) {
    throw new Error(`Unknown building material "${id}".`);
  }
  return material;
}
