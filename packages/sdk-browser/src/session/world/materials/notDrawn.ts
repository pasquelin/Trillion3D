/**
 * WHAT A WORLD MATERIAL HOLDS THAT NO SURFACE DRAWS, named: parameters the page API takes — a glTF
 * export writes each of them (`../../saved/gltf/materialExtensions.ts`) — that no pass of the
 * engine reads, each with what the engine lacks to draw it. A surface holding one is drawn without
 * it, never refused, and the world says so by name (`createWorldMaterials`), never silently.
 */
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'

const THIN_FILM = 'the engine has no thin-film lobe'
const SPECULAR_COLOUR = "a dielectric's reflectance takes no colour"
const FACTOR_ONLY = 'it is read as a factor, with no map'

/** @internal Each parameter no surface draws, and why. Read by notDrawn.test.ts. */
export const NOT_DRAWN: Readonly<Record<string, string>> = {
  iridescence: THIN_FILM,
  iridescenceMap: THIN_FILM,
  iridescenceThicknessMap: THIN_FILM,
  specularColor: SPECULAR_COLOUR,
  specularColorMap: SPECULAR_COLOUR,
  dispersion: 'the refraction bends every colour alike',
  bumpMap: 'a surface is bent by its normal map, never by a height',
  transmissionMap: `the transmission: ${FACTOR_ONLY}`,
  thicknessMap: `the thickness: ${FACTOR_ONLY}`,
  alphaMap: "the opacity is the base colour map's alpha",
}

/** Whether `value` asks for something to be drawn: a texture, a number above zero, or a colour
 *  other than white — what a silent factor of its extension is. */
function asks(value: unknown) {
  if (typeof value === 'number') return value > 0
  const held = value as { isTexture?: boolean; isColor?: boolean; r: number; g: number; b: number }
  if (held?.isTexture === true) return true
  return held?.isColor === true && (held.r !== 1 || held.g !== 1 || held.b !== 1)
}

/** The parameters `material` holds that no surface draws, each with why. */
export const notDrawnOf = (material: Material) =>
  Object.entries(NOT_DRAWN).filter(([name]) => asks(material[name]))
