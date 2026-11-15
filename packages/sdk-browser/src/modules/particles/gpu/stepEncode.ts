// The image's steps encoded in one compute pass (`webgpuParticles.ts`), as their words were laid
// (`roundLayout.ts`): each arena's rounds in turn, each round its sets' plan, then each set's
// windows in one dispatch, then each set's births in one, then every pool's bound in one — as many
// dispatches as an arena's sets of modules, whatever its pools —, a pipeline set again only where it
// changes.
import { dispatchRows } from '../../../gpu/dispatch/grid.ts'
import type { CommonPipelines } from './particleStep.ts'
import { DEPTH_GROUP } from './collisionWgsl.ts'
import { setArgsAt } from './arena.ts'
import type { RoundRun, SetRun } from './roundLayout.ts'
import type { StepSlots } from './stepSlots.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'

/** The pass being encoded and the pipeline it last set, kept: an image allocates nothing. */
const encoding = frameRecord({
  computing: undefined as unknown as GPUComputePassEncoder,
  set: undefined as GPUComputePipeline | undefined,
})
/** A plan's two dynamic offsets: its round's sets' heads, then its entries — written for each
 *  round by `encodeSteps`, read by the pass's `setBindGroup` at its call. */
const planOffsets = [0, 0]

/** Sets `pipeline` on the pass where it is not the one set. */
function use(pipeline: GPUComputePipeline) {
  if (pipeline !== encoding.set) encoding.computing.setPipeline((encoding.set = pipeline))
}

/** Binds a set's entries from their first, and a colliding set's sights beside the scene's depth
 *  `depth`. */
function bindSet(
  slots: StepSlots,
  depth: GPUBindGroup | undefined,
  step: GPUBindGroup,
  at: SetRun,
) {
  const { computing } = encoding
  computing.setBindGroup(0, step, slots.offset(at.entries))
  if (at.set.collides) computing.setBindGroup(DEPTH_GROUP, depth!, slots.offset(at.sights))
}

/** Encodes `runs`' first `count` rounds in `computing` under `common`'s plan and bound and each
 *  set's `main` and `emit`, the image's words `slots` bound at each one's offsets, a colliding set's
 *  scene `depth` beside. Returns the dispatches encoded. */
export function encodeSteps(
  computing: GPUComputePassEncoder,
  common: CommonPipelines,
  slots: StepSlots,
  depth: GPUBindGroup | undefined,
  runs: readonly RoundRun[],
  count: number,
) {
  let dispatches = 0
  encoding.computing = computing
  encoding.set = undefined
  for (let r = 0; r < count; r++) {
    const run = runs[r],
      groups = run.arena.groups!
    use(common.plan)
    planOffsets[0] = slots.offset(run.heads)[0]
    planOffsets[1] = slots.offset(run.entries)[0]
    computing.setBindGroup(0, groups.plan, planOffsets)
    computing.dispatchWorkgroups(run.sets)
    for (let s = 0; s < run.sets; s++) {
      const at = run.runs[s]
      use(at.set.main)
      bindSet(slots, depth, groups.step, at)
      computing.dispatchWorkgroupsIndirect(run.arena.args, setArgsAt(s))
    }
    for (let s = 0; s < run.sets; s++) {
      const at = run.runs[s]
      if (!at.births) continue
      use(at.set.emit)
      bindSet(slots, depth, groups.step, at)
      dispatchRows(computing, at.births)
      dispatches++
    }
    use(common.bound)
    computing.setBindGroup(0, groups.bound, slots.offset(run.entries))
    computing.dispatchWorkgroups(run.count)
    dispatches += 2 + run.sets
  }
  return dispatches
}
