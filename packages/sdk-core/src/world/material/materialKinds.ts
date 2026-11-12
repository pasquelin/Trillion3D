import type { MaterialParameters } from './materialParameters.ts'
import { DEFAULT_IOR, DEFAULT_SHININESS } from './defaults.ts'
import { POST_PROCESS_DEFAULTS, POST_PROCESS_MATERIAL_KIND } from './postProcessMaterial.ts'
import { DECAL_MATERIAL_KIND } from './decalMaterial.ts'

/** The values each kind starts from, by its name: what every material of that kind is made with
 *  where its parameters name none of them — by its member (`material.meshPhysical()`), by
 *  `new Material(kind)` (`object.points(geometry)`'s), read back from a save —, as Unreal's class
 *  default object holds them (`Fields.defaultOf`); a kind it names none of — a standard's, a
 *  shader's — starts from none of its own. */
const STARTS: Readonly<Record<string, Partial<MaterialParameters>>> = {
  meshPhysical: { ior: DEFAULT_IOR, thickness: 0, transmission: 0 },
  meshPhong: { shininess: DEFAULT_SHININESS },
  meshToon: { shadingModel: 'toon' },
  points: { size: 1, sizeAttenuation: true },
  line: { linewidth: 1 },
  lineDashed: { linewidth: 1, dashSize: 3, gapSize: 1, scale: 1 },
  sprite: { rotation: 0, sizeAttenuation: true, transparent: true },
  volume: { albedo: 0xffffff, extinction: 0, emissiveOnly: false },
  lightFunction: { emissive: 0xffffff },
  [POST_PROCESS_MATERIAL_KIND]: { ...POST_PROCESS_DEFAULTS },
  [DECAL_MATERIAL_KIND]: { transparent: true },
  shadow: { color: 0x000000, transparent: true, opacity: 0.5 },
}

/** The values a material of `kind` starts from (`STARTS`), none for a kind the table names none
 *  of. */
export const startsOf = (kind: string): Readonly<Record<string, unknown>> | undefined =>
  Object.hasOwn(STARTS, kind) ? STARTS[kind] : undefined
