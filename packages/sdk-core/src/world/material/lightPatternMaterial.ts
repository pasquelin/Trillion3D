import type { Material } from './material.ts'
import { weakValues } from '../../runtime/weakValues.ts'

/** The kind name of a material of the light pattern domain (`material.lightPattern`). */
export const LIGHT_PATTERN_MATERIAL_KIND = 'lightPattern'

/**
 * THE LIGHT PATTERN DOMAIN is a domain of the engine's one material system (`material.ts`): a
 * material made as `material.lightPattern` gives the colour a light gives at a point, which is its
 * emission — `emissive` times `emissiveIntensity`, times `emissiveMap` read at the light's
 * projection coordinate, as a surface's emission is read. Its other fields are not read. It is
 * drawn once into a slot of the light pattern atlas, however many lights wear it. No input holds a
 * world position or a depth, which is what makes it drawable once a material and not once a point.
 *
 * A light's record names its material by an id; the materials alive are kept here, by id, each held
 * weakly: a light that wears one holds it (`lightPatternSettings.ts`), and one nothing holds — a
 * closed world's, never disposed — is let go, its id with it.
 */
const ALIVE = weakValues<string, Material>()
const IDS = new WeakMap<Material, string>()
let made = 0
/** How many materials were forgotten (`forgetLightPatternMaterial`). */
let forgotten = 0

/** Whether `material` is of the light pattern domain. */
const isLightPatternMaterial = (material: Material) =>
  material.kind === LIGHT_PATTERN_MATERIAL_KIND

/** The id a light's record names `material` by, given on first use; a material of another domain is
 *  refused (`TypeError`). */
export function lightPatternIdOf(material: Material): string {
  if (!isLightPatternMaterial(material))
    throw new TypeError('a light pattern is a material made by material.lightPattern')
  let id = IDS.get(material)
  if (id === undefined) {
    IDS.set(material, (id = `lightPattern${++made}`))
    ALIVE.set(id, material)
  }
  return id
}

/** Forgets the id of a disposed material: a light that names it has no light pattern. The version of the materials moves
 *  (`lightPatternMaterialsVersion`). */
export function forgetLightPatternMaterial(material: Material) {
  const id = IDS.get(material)
  if (id === undefined) return
  ALIVE.delete(id)
  IDS.delete(material)
  forgotten++
}

/** Moves each time a material is forgotten: what found the lights' materials before it moved (the light patterns' plan, the lamps
 *  evaluated apart from it) may hold a disposed one, and finds them again — a light's own change moves its store's epoch, a
 *  material's dispose does not. */
export const lightPatternMaterialsVersion = () => forgotten

/** The live light pattern material of `id`, if any. */
export const lightPatternMaterialOf = (id: string) => ALIVE.get(id)
