import { createDagPipeline } from './pipeline.ts'
import type { DagResources } from './resources.ts'
import { rebindCut } from './recordsFollow.ts'
import { log } from '../../diagnostic/events/log.ts'

/** Each cut's variant for copies: whether it runs, and the records its group binds — the last named. */
const variants = new WeakMap<DagResources, { running: boolean; records: GPUBuffer }>()

/**
 * THE CUT OF A SESSION THAT DRAWS COPIES OF MODELS' INSTANCES (`WebgpuVisState.drawsCopies`): its
 * variant that culls a copy that fades at its whole copy's centre (`shader/copyCullWgsl.ts`), over
 * the placements' records in `records`. Made once a cut, at the first call — the text, its stages
 * and its group under one validation scope (`createDagPipeline`) —, it takes the cut's place once
 * made, its group made again then over what the cut binds by that time (a growth may have swapped a
 * table meanwhile): until then the cut runs as it was, a copy's meshes culled each at its own box,
 * never a frame held. Running, its group follows `records` when a growth remakes them, before any
 * dispatch reads the old ones. A device that refuses it keeps the cut as it was, and says why. A
 * session that draws no copy never calls it: its cut runs the text and the layout it ran before
 * copies.
 */
export function followCutCopies(resources: DagResources, records: GPUBuffer) {
  const variant = variants.get(resources)
  if (variant) {
    variant.records = records
    if (!variant.running || resources.group.copies === records) return
    resources.group.copies = records
    rebindCut(resources)
    return
  }
  const made = { running: false, records }
  variants.set(resources, made)
  const { device, frames, clipPlane } = resources
  const arm = { work: resources.work, args: resources.dispatchArgs, words: resources.workLayout }
  const group = { ...resources.group, copies: records }
  const layout = resources.occlusion.layout
  void createDagPipeline(device, group, frames, arm, layout, undefined, clipPlane, true).then(
    ({ value, refused }) => {
      if (!value) return void log.warn(`GPU cut: its variant for copies refused, ${refused}`)
      Object.assign(resources, value)
      resources.group.copies = made.records
      rebindCut(resources)
      made.running = true
    },
  )
}
