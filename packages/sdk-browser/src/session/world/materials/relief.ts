/**
 * THE RELIEF OF A WORLD MATERIAL, in the engine's words
 * (`../../../geometry/pages/surfaceDeclaration.ts`): how strongly its normal map bends its surface,
 * how strongly its occlusion map darkens it, and the height its tessellation moves it by — read on
 * a page's material as on a table's.
 */
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import type { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import type { SurfaceDisplacement } from '../../../visibility/materialType.ts'

/** Two numbers, or nothing where they are not both numbers. */
const pairOf = (x: unknown, y: unknown) =>
  typeof x === 'number' && typeof y === 'number' ? { x, y } : undefined

/** The two strengths of a normal map, a material's `normalScale`: one number for both axes, a
 *  vector's `x` and `y` (a `Vector2`), or a pair; nothing for anything else. */
function normalScaleOf(value: unknown): { x: number; y: number } | undefined {
  if (typeof value === 'number') return { x: value, y: value }
  if (Array.isArray(value)) return pairOf(value[0], value[1])
  const vector = value as { x?: unknown; y?: unknown } | null | undefined
  return pairOf(vector?.x, vector?.y)
}

/** The height a material displaces its surface by: its graph's `displacement` output where it
 *  wires one, else its `displacementMap`, each with the material's magnitude, centre and the
 *  on-screen size range it fades out over; none without either. */
function displacementOf(material: Material) {
  const graph = material.domain === 'surface' && !!material.graph?.outputs.displacement
  const map = material.displacementMap as Texture | null | undefined
  if (!graph && map?.isTexture !== true) return {}
  const { displacementFadeStart: start, displacementFadeEnd: end } = material
  const displacement: SurfaceDisplacement = {
    magnitude: material.displacementMagnitude,
    center: material.displacementCenter,
    fade: start !== undefined && end !== undefined ? { start, end } : null,
  }
  return graph ? { displacement } : { displacement, displacementMap: map! }
}

/** What a world material declares of its relief: its normal map's strengths (`normalScale`), its
 *  occlusion map's (`aoMapIntensity`) and its displacement. */
export const reliefOf = (material: Material) => ({
  normalScale: normalScaleOf(material.normalScale),
  aoMapIntensity: typeof material.aoMapIntensity === 'number' ? material.aoMapIntensity : undefined,
  ...displacementOf(material),
})
