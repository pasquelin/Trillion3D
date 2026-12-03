// What the visibility proofs compare of two worlds' targets (`ownDepthPage.ts`'s `heldTargets`): the triangles their identifiers
// name, under the renaming of rows the cull's atomic appends make, and the steps between their depth words; the pixels that part,
// by the rasters that drew them in each world.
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
 *  them made (a row is the cluster's place in the list of visible clusters, which the cull's appends order), and the first of them;
 *  each flagged in `parts` where it is given. */
function renamed(a: Uint32Array, b: Uint32Array, width: number, parts?: Uint8Array) {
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
      continue
    }
    if (parts) parts[i] = 1
    if (count++ === 0) at = `(${i % width},${Math.floor(i / width)}) ${a[i]} ≠ ${b[i]}`
  }
  return { count, at }
}

/** The depth words of `b` against `a`: the pixels one unit apart (`b` the farther, the nearer), and those further apart; each
 *  pixel whose word moved flagged in `moved`. */
function depthSteps(a: Uint32Array, b: Uint32Array, moved: Uint8Array) {
  const steps = { farther: 0, nearer: 0, more: 0, largest: 0 }
  for (let i = 0; i < a.length; i++) {
    const step = b[i] - a[i]
    if (step === -1) steps.farther++
    else if (step === 1) steps.nearer++
    else if (step !== 0) steps.more++
    if (step !== 0) moved[i] = 1
    steps.largest = Math.max(steps.largest, Math.abs(step))
  }
  return steps
}

/** Whether the software raster won pixel `i` of `reading`: drawn, and not the hardware raster's identifier. */
const softwareAt = ({ ids, visibility }: TargetReading, i: number) =>
  visibility[i] !== 0 && visibility[i] !== ids[i]

/** The pixels `flagged` holds, by the raster that won them in `a` and in `b`: the software raster in both (`software`), in one
 *  of the two alone (`switched`: in the other, the hardware raster won it or nothing was drawn), in neither (`hardware`). */
function byRaster(a: TargetReading, b: TargetReading, flagged: Uint8Array) {
  const rasters = { software: 0, switched: 0, hardware: 0 }
  for (let i = 0; i < flagged.length; i++) {
    if (!flagged[i]) continue
    const won = Number(softwareAt(a, i)) + Number(softwareAt(b, i))
    if (won === 2) rasters.software++
    else if (won === 1) rasters.switched++
    else rasters.hardware++
  }
  return rasters
}

/** The distinct non-zero words of `words`. */
export const distinct = (words: Uint32Array) => new Set(words.filter((w) => w !== 0)).size
/** The pixels the software raster won (`softwareAt`). */
export const softwarePixels = (reading: TargetReading) =>
  reading.visibility.reduce((n, _, i) => n + (softwareAt(reading, i) ? 1 : 0), 0)

/** What `b` read against `a`: the pixels whose hardware identifiers, and whose visibility, name other triangles; the depth's
 *  steps; the visibility's parts and the depth's moves each by the rasters that won them (`byRaster`). */
export function compareReadings(a: TargetReading, b: TargetReading) {
  const parted = new Uint8Array(a.visibility.length),
    moved = new Uint8Array(a.depth.length)
  const visibility = renamed(a.visibility, b.visibility, a.size[0], parted)
  const depth = depthSteps(a.depth, b.depth, moved)
  return {
    ids: renamed(a.ids, b.ids, a.size[0]),
    visibility: { ...visibility, rasters: byRaster(a, b, parted) },
    depth: { ...depth, rasters: byRaster(a, b, moved) },
  }
}
