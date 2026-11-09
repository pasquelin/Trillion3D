import { Color } from '../../../../sdk-core/src/world/math/color.ts'
import type { MeshEdges, MeshEdgesOptions } from '../../../../sdk-core/src/diagnostic/meshEdges.ts'

/**
 * The edges `options` asks (`world.diagnostic.meshEdges`): `true` in each surface's colour, fully
 * opaque; `false`, `null` or `undefined` none; an object, its colour, linear, and its opacity.
 * @throws TypeError naming `opacity` where it is no number from 0 to 1.
 */
export function resolveMeshEdges(
  options: MeshEdgesOptions | boolean | null | undefined,
): MeshEdges | null {
  if (!options) return null
  if (options === true) return { color: null, opacity: 1 }
  const { color, opacity = 1 } = options
  if (typeof opacity !== 'number' || !(opacity >= 0 && opacity <= 1))
    throw new TypeError(`meshEdges.opacity must be a number from 0 to 1, got ${String(opacity)}`)
  if (color === undefined) return { color: null, opacity }
  const { r, g, b } = new Color(color)
  return { color: [r, g, b], opacity }
}
