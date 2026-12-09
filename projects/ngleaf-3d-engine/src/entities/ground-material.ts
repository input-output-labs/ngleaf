export const GROUND_MATERIALS = [
  { id: 'parking', label: 'Parking', color: '#3E4348', specular: 0.04, tileMeters: 10, pattern: 'parking' },
  { id: 'autoroute', label: 'Highway', color: '#3A3E43', specular: 0.05, tileMeters: 8, pattern: 'highway' },
  { id: 'heliport', label: 'Helipad', color: '#2C3136', specular: 0.06, tileMeters: 8, pattern: 'heliport' },
  { id: 'herbe', label: 'Grass', color: '#4E8734', specular: 0.02, tileMeters: 4, pattern: 'grass' },
  { id: 'carrelage', label: 'Tiles', color: '#E8D9C6', specular: 0.22, tileMeters: 2.4, pattern: 'tiles' },
  { id: 'parquet', label: 'Wood floor', color: '#C49962', specular: 0.1, tileMeters: 1.2, pattern: 'planks' },
  { id: 'goudron', label: 'Asphalt', color: '#4A4E53', specular: 0.04, tileMeters: 4, pattern: 'asphalt' },
  { id: 'beton', label: 'Concrete', color: '#C9C6BF', specular: 0.05, tileMeters: 4, pattern: 'concrete' },
  { id: 'gravier', label: 'Gravel', color: '#8F877C', specular: 0.02, tileMeters: 2, pattern: 'gravel' },
  { id: 'sable', label: 'Sand', color: '#E4C98A', specular: 0.04, tileMeters: 3, pattern: 'sand' },
  { id: 'eau', label: 'Water', color: '#3C8FBF', specular: 0.35, tileMeters: 6, pattern: 'water' },
] as const;

export type GroundMaterialId = (typeof GROUND_MATERIALS)[number]['id'];
export type GroundPattern = (typeof GROUND_MATERIALS)[number]['pattern'];

export interface GroundMaterial {
  id: GroundMaterialId;
  label: string;
  color: string;
  specular: number;
  tileMeters: number;
  pattern: GroundPattern;
}

export function isGroundMaterialId(value: string): value is GroundMaterialId {
  return GROUND_MATERIALS.some((material) => material.id === value);
}

export function groundMaterial(id: GroundMaterialId): GroundMaterial {
  const material = GROUND_MATERIALS.find((entry) => entry.id === id);
  if (!material) {
    throw new Error(`Unknown ground material "${id}".`);
  }
  return material;
}
