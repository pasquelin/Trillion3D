import { linearToSrgb } from '../../../math/src/color/color.ts'
import { Color, type ColorInput } from '../world/math/color.ts'

/**
 * The edges of every triangle the image shows, laid over whatever view is drawn
 * (`world.diagnostic.meshEdges`), as the reference lays its `MeshEdges` over its lit view: the
 * lit image with its wireframe, an editor's « both ».
 */
export interface MeshEdgesOptions {
  /** Their colour; each surface's own base colour where left out. @defaultValue the surface's */
  color?: ColorInput
  /** How opaque they are, from 0 to 1. @defaultValue 1 */
  opacity?: number
}

/** The edges as the engine draws them: their colour as the display shows it (sRGB, three numbers
 *  from 0 to 1), `null` for each surface's own, and their opacity. */
export interface MeshEdges {
  readonly color: readonly [number, number, number] | null
  readonly opacity: number
}

/**
 * The edges `options` asks: `true` in each surface's colour, fully opaque; `false`, `null` or
 * `undefined` none; an object, its colour and opacity.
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
  const linear = new Color(color)
  return {
    color: [linearToSrgb(linear.r), linearToSrgb(linear.g), linearToSrgb(linear.b)],
    opacity,
  }
}
