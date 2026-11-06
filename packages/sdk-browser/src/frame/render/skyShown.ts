import type { BlendGpuItem } from '../../blend/state.ts'
import { rowParked } from '../../placement/rows/rows.ts'
import type { Texture } from '../../../../sdk-core/src/texture/contract.ts'

/**
 * WHAT THE SKY MESHES' FACES SHOW, as numbers (`encodeSkyMeshes.ts`): how many sky surfaces the plan
 * holds, the place they are drawn from, and each surface's words. A face drawn again for anything else (a
 * page landed, a light, a node elsewhere, the plan's records written again) hands in the same sky, which
 * owes the sky light's capture nothing.
 */
export interface SkyShown {
  count: number
  placed: string
  words: Float64Array
}

/** What a sky surface is read by. */
type SkyItem = Pick<BlendGpuItem, 'matrix' | 'hidden' | 'placement' | 'surface'>

/** The words a sky surface is shown by: its pose (sixteen), whether it is drawn, its base colour and its
 *  glow (three each), and its picture and its glow's picture (three counters each). */
const SHOWN_WORDS = 31

/** Nothing read yet: the first read moves. */
export const createSkyShown = (): SkyShown => ({
  count: -1,
  placed: '',
  words: new Float64Array(0),
})

/** Writes `value` at `at` of `words`; whether it differed. */
const kept = (words: Float64Array, at: number, value: number) =>
  words[at] !== value && ((words[at] = value), true)

/** Writes the counters of `texture` (its picture, its sampling, its placement: -1 for none) from `at`;
 *  whether one differed. */
function keptPicture(words: Float64Array, at: number, texture: Texture | undefined) {
  const picture = kept(words, at, texture?.version ?? -1),
    sampling = kept(words, at + 1, texture?.sampling ?? -1)
  return kept(words, at + 2, texture?.placement ?? -1) || picture || sampling
}

/** Writes the words of `item` from `at`; whether one differed. Its pose is its row's where a row places
 *  it, read in place. */
function keptItem(
  words: Float64Array,
  at: number,
  { matrix, hidden, placement, surface }: SkyItem,
) {
  let moved = false,
    w = at
  const pose = placement ? placement.rows.matrices : matrix.elements,
    from = placement ? placement.index * 16 : 0
  for (let i = 0; i < 16; i++) moved = kept(words, w++, pose[from + i]!) || moved
  moved = kept(words, w++, hidden || rowParked(placement) ? 1 : 0) || moved
  for (let c = 0; c < 3; c++) moved = kept(words, w++, surface.baseColor[c]!) || moved
  for (let c = 0; c < 3; c++) moved = kept(words, w++, surface.emissive[c]!) || moved
  moved = keptPicture(words, w, surface.map) || moved
  return keptPicture(words, w + 3, surface.emissiveMap) || moved
}

/**
 * Whether what the faces show moved since `shown` was last read, read anew: how many sky surfaces
 * `items` there are, the place `placed` they are drawn from, and each one's words. Allocates only when
 * the surfaces outgrow the words.
 */
export function skyMoved(shown: SkyShown, items: readonly SkyItem[], placed: string) {
  let moved = shown.count !== items.length || shown.placed !== placed
  shown.count = items.length
  shown.placed = placed
  if (shown.words.length < items.length * SHOWN_WORDS)
    shown.words = new Float64Array(items.length * SHOWN_WORDS)
  for (let k = 0; k < items.length; k++)
    moved = keptItem(shown.words, k * SHOWN_WORDS, items[k]!) || moved
  return moved
}
