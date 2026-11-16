import type { Material } from './material.ts'
import { weakValues } from '../../runtime/weakValues.ts'

/** The kind name of a material of the light function domain (`material.lightFunction`). */
export const LIGHT_FUNCTION_MATERIAL_KIND = 'lightFunction'

/**
 * THE LIGHT FUNCTION DOMAIN is a domain of the engine's one material system (`material.ts`): a
 * material made as `material.lightFunction` gives the colour a light gives at a point, which is its
 * emission — `emissive` times `emissiveIntensity`, times `emissiveMap` read at the light's
 * projection coordinate, as a surface's emission is read. Its other fields are not read. It is
 * drawn once into a slot of the light function atlas, however many lights wear it. No input holds a
 * world position or a depth, which is what makes it drawable once a material and not once a point.
 *
 * A light's record names its material by an id; the materials alive are kept here, by id, each held
 * weakly: a light that wears one holds it (`lightFunctionSettings.ts`), and one nothing holds — a
 * closed world's, never disposed — is let go, its id with it.
 */
const ALIVE = weakValues<string, Material>()
const IDS = new WeakMap<Material, string>()
let made = 0
/** How many materials were forgotten (`forgetLightFunctionMaterial`). */
let forgotten = 0

/** Whether `material` is of the light function domain. */
const isLightFunctionMaterial = (material: Material) =>
  material.kind === LIGHT_FUNCTION_MATERIAL_KIND

/** The id a light's record names `material` by, given on first use; a material of another domain is
 *  refused (`TypeError`). */
export function lightFunctionIdOf(material: Material): string {
  if (!isLightFunctionMaterial(material))
    throw new TypeError('a light function is a material made by material.lightFunction')
  let id = IDS.get(material)
  if (id === undefined) {
    IDS.set(material, (id = `lightFunction${++made}`))
    ALIVE.set(id, material)
  }
  return id
}

/** Forgets the id of a disposed material: a light that names it has no light function. The version of the materials moves
 *  (`lightFunctionMaterialsVersion`). */
export function forgetLightFunctionMaterial(material: Material) {
  const id = IDS.get(material)
  if (id === undefined) return
  ALIVE.delete(id)
  IDS.delete(material)
  forgotten++
}

/** Moves each time a material is forgotten: what found the lights' materials before it moved (the light functions' plan, the lamps
 *  evaluated apart from it) may hold a disposed one, and finds them again — a light's own change moves its store's epoch, a
 *  material's dispose does not. */
export const lightFunctionMaterialsVersion = () => forgotten

/** The live light function material of `id`, if any. */
export const lightFunctionMaterialOf = (id: string) => ALIVE.get(id)
