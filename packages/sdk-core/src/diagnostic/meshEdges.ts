import type { ColorInput } from '../world/math/color.ts'

export interface MeshEdgesOptions {
  /** Their colour; each surface's own base colour where left out or `null`. @defaultValue null */
  color?: ColorInput | null
  /** How opaque they are, from 0 to 1. @defaultValue 1 */
  opacity?: number
}

/** The edges as the engine holds them: their colour, three linear numbers (a colour's array
 *  form), `null` for each surface's own, and their opacity. */
export interface MeshEdges {
  /** The colour of the edges as three linear numbers, or `null` for each surface's own. */
  readonly color: readonly [number, number, number] | null
  /** How opaque the edges are, from 0 to 1. */
  readonly opacity: number
}
