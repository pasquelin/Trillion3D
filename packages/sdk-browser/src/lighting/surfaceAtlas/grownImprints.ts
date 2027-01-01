import type { MeshImprints } from '../../../../sdk-core/src/lighting/meshImprintsFile.ts'
import type { RayTracingTree } from '../../../../sdk-core/src/lighting/rayTracingTree.ts'
import { meshImprintsFromBounds } from '../../../../sdk-core/src/lighting/surfaceAtlas/boundsImprints.ts'

/** What the imprints of a run-time primitive read of its root: its box at rest, how far its deformation moves a vertex this frame, and
 *  whether a skeleton or a morph target may (`RayTracingTree.deformation`). */
export interface GrownRoot {
  readonly localBox?: Float64Array
  readonly deformReach?: number
  readonly rayTracing?: Pick<RayTracingTree, 'deformation'>
}

/** The least a box grows by, in its longest sides, and each step twice the one before: imprints made anew are dark until captured and lit, so
 *  a reach that swells little by little makes at most three others, and none under the first step. */
const LEAST_SIDES = 1 / 4
/** The most a box grows by, in its longest sides: past it the imprints would hold little but air, and stay those of the box at rest. */
const MOST_SIDES = 2

/** How far `root`'s box is to grow for the reach it has: the step at or above it — the first one before it moves, where it may —, none
 *  where nothing deforms it. */
function stepOf({ localBox: box, deformReach: reach = 0, rayTracing: tree }: GrownRoot) {
  if (!box || !(reach > 0 || tree?.deformation)) return 0
  const longest = Math.max(box[3] - box[0], box[4] - box[1], box[5] - box[2])
  if (reach > MOST_SIDES * longest) return 0
  let step = LEAST_SIDES * longest
  while (step < reach) step *= 2
  return step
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
      imprints = { ...meshImprintsFromBounds(-1 - count++, grown), deforms: step > 0 }
      bySteps.set(step, imprints)
    }
    return imprints
  }
}
