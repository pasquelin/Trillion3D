import type { MeshImprints } from '../../../../sdk-core/src/lighting/meshImprintsFile.ts'
import { meshImprintsFromBounds } from '../../../../sdk-core/src/lighting/surfaceAtlas/boundsImprints.ts'

/** What the imprints of a run-time primitive read of its root: its box at rest, and how far its deformation moves a vertex this frame. */
export interface GrownRoot {
  readonly localBox?: Float64Array
  readonly deformReach?: number
}

/** The steps a box grows by, to a doubling of the reach: a reach that swells little by little makes few imprints. */
const STEPS = 4
/** The most a box grows by, in its longest sides: past it the imprints would hold little but air, and stay those of the box at rest. */
const MOST_SIDES = 2

/** How far `root`'s box is to grow for the reach it has: the step at or above it, none where it draws at rest. */
function stepOf({ localBox: box, deformReach: reach = 0 }: GrownRoot) {
  if (!(reach > 0) || !box) return 0
  const longest = Math.max(box[3] - box[0], box[4] - box[1], box[5] - box[2])
  return reach > MOST_SIDES * longest ? 0 : 2 ** (Math.ceil(STEPS * Math.log2(reach)) / STEPS)
}

/**
 * THE IMPRINTS OF THE RUN-TIME PRIMITIVES, MADE FROM THEIR BOXES (#1867): of the box at rest, grown by how far the root's deformation moves a
 * vertex. A capture draws the pose, clipped to its imprint's box, and a hit reads an imprint within its box alone: of the box at rest, a
 * vertex carried out of it was neither captured nor lit. A root keeps the most it grew by, so that a reach that comes and goes captures
 * nothing again; the roots of one box and one step share their imprints. Each has a number of its own, below zero
 * where no compiled mesh's is.
 */
export function createGrownImprints() {
  let count = 0
  const made = new WeakMap<Float64Array, Map<number, MeshImprints>>()
  const steps = new WeakMap<GrownRoot, number>()
  return (root: GrownRoot) => {
    const box = root.localBox
    if (!box) return undefined
    const held = steps.get(root) ?? 0,
      step = Math.max(held, stepOf(root))
    if (step > held) steps.set(root, step)
    let bySteps = made.get(box)
    if (!bySteps) made.set(box, (bySteps = new Map()))
    let imprints = bySteps.get(step)
    if (!imprints) {
      const grown = box.map((bound, k) => bound + (k < 3 ? -step : step))
      bySteps.set(step, (imprints = meshImprintsFromBounds(-1 - count++, grown)))
    }
    return imprints
  }
}
