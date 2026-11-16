import { lowestBit } from '../../../../math/src/scalar/bits.ts'
import { MAX_UV_SETS } from '../../../../sdk-core/src/page/format.ts'
import { graphError } from '../../../../sdk-core/src/world/material/graph/valueType.ts'

/**
 * WHAT A COMPILED GRAPH READS FROM THE WORLD (`Uses`), and the texture sets a pass carries for it:
 * what the compiler (`state.ts`) records as it reaches the nodes, and what the passes that draw a
 * compiled graph read of it without importing the compiler.
 */

/** What the nodes reached read from the world: set while a graph is compiled. `sets` is the mask of
 *  the texture coordinate sets read, bit `i` the set `i`. */
export interface Uses {
  /** Whether the world's time is read (`GraphClocks.time`): a `time` node, a panner, a rotator. */
  time: boolean
  /** Whether the real time is read (`GraphClocks.realTime`): a `time` node with `ignorePause`. */
  realTime: boolean
  position: boolean
  normal: boolean
  colour: boolean
  noise: boolean
  /** Whether a vector noise is read (`VECTOR_NOISE_WGSL`). */
  vectorNoise: boolean
  textures: boolean
  /** Whether a sparse volume texture is read, which the host binds the volumes of. */
  sparseVolumes: boolean
  /** Whether what the placement gives a copy of a model's instances is read (`perInstanceRandom`,
   *  `perInstanceFadeAmount`): a pass that knows the drawn cluster's record has it. */
  instance: boolean
  sets: number
}

/** The lowest texture set past the first that `sets` (`Uses.sets`) names, none (0) where it names none:
 *  the one a pass that carries a single set past the first reads for all of them. */
export const altSetOf = (sets: number) => {
  const past = (sets >> 1) & ((1 << (MAX_UV_SETS - 1)) - 1)
  return past ? lowestBit(past) + 1 : 0
}

/** The lowest texture set `sets` (`Uses.sets`) names, the first (0) where it names none. */
const lowestSetOf = (sets: number) => (sets ? lowestBit(sets) : 0)

/** The one texture set a raster carries for `what` (`lowestSetOf`): refused, naming `what`, where
 *  `sets` names more than one. */
export function singleSetOf(sets: number, what: string) {
  if (sets & (sets - 1))
    throw graphError(`the ${what} names more than one texture set: a raster carries one`)
  return lowestSetOf(sets)
}

/** A `Uses` with nothing read. */
export const noUses = (): Uses => ({
  time: false,
  realTime: false,
  position: false,
  normal: false,
  colour: false,
  noise: false,
  vectorNoise: false,
  textures: false,
  sparseVolumes: false,
  instance: false,
  sets: 0,
})

/** `from`'s reads united into `into`: the booleans or-ed, the sets of coordinates united. */
export function mergeUses(into: Uses, from: Uses) {
  into.time ||= from.time
  into.realTime ||= from.realTime
  into.position ||= from.position
  into.normal ||= from.normal
  into.colour ||= from.colour
  into.noise ||= from.noise
  into.vectorNoise ||= from.vectorNoise
  into.textures ||= from.textures
  into.sparseVolumes ||= from.sparseVolumes
  into.instance ||= from.instance
  into.sets |= from.sets
}
