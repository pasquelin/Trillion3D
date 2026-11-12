// What the visibility proofs compare of two worlds' targets (`ownDepthPage.ts`'s `heldTargets`): the triangles their identifiers
// name, under the renaming of rows the cull's atomic appends make, and the steps between their depth words.
import { VIS_TRIANGLE_BITS } from '../../../packages/sdk-browser/src/visibility/visWords.ts'

/** A world's targets as words, row-major at its render size: the hardware raster's identifiers, the scene's depth and the
 *  visibility (both rasters merged). */
export type TargetReading = {
  ids: Uint32Array
  depth: Uint32Array
  visibility: Uint32Array
  size: [number, number]
}

const TRIANGLE = (1 << VIS_TRIANGLE_BITS) - 1

/** The pixels where the identifiers `a` and `b` name other triangles, under the one-to-one renaming of their rows the pixels before
 *  them made (a row is the cluster's place in the list of visible clusters, which the cull's appends order), and the first of them. */
function renamed(a: Uint32Array, b: Uint32Array, width: number) {
  const there = new Map<number, number>(),
    back = new Map<number, number>()
  let count = 0,
    at = ''
  for (let i = 0; i < a.length; i++) {
    const [ra, rb] = [a[i] >>> VIS_TRIANGLE_BITS, b[i] >>> VIS_TRIANGLE_BITS]
    const same =
      (a[i] & TRIANGLE) === (b[i] & TRIANGLE) &&
      (a[i] === 0) === (b[i] === 0) &&
      (there.get(ra) ?? rb) === rb &&
      (back.get(rb) ?? ra) === ra
    if (same) {
      there.set(ra, rb)
      back.set(rb, ra)
    } else if (count++ === 0) at = `(${i % width},${Math.floor(i / width)}) ${a[i]} ≠ ${b[i]}`
  }
  return { count, at }
}

/** The depth words of `b` against `a`: the pixels one unit apart (`b` the farther, the nearer), and those further apart. */
function depthSteps(a: Uint32Array, b: Uint32Array) {
  const steps = { farther: 0, nearer: 0, more: 0, largest: 0 }
  for (let i = 0; i < a.length; i++) {
    const step = b[i] - a[i]
    if (step === -1) steps.farther++
    else if (step === 1) steps.nearer++
    else if (step !== 0) steps.more++
    steps.largest = Math.max(steps.largest, Math.abs(step))
  }
  return steps
}

/** The distinct non-zero words of `words`. */
export const distinct = (words: Uint32Array) => new Set(words.filter((w) => w !== 0)).size
/** The pixels the software raster won: drawn, and not the hardware raster's identifier. */
export const softwarePixels = ({ ids, visibility }: TargetReading) =>
  visibility.reduce((n, id, i) => n + (id !== 0 && id !== ids[i] ? 1 : 0), 0)
/** What `b` read against `a`: the pixels whose hardware identifiers, and whose visibility, name other triangles; the depth's steps. */
export const compareReadings = (a: TargetReading, b: TargetReading) => ({
  ids: renamed(a.ids, b.ids, a.size[0]),
  visibility: renamed(a.visibility, b.visibility, a.size[0]),
  depth: depthSteps(a.depth, b.depth),
})
