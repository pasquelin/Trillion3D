import { createDagPipeline } from './pipeline.ts'
import type { DagResources } from './resources.ts'
import { rebindCut } from './recordsFollow.ts'
import { log } from '../../diagnostic/events/log.ts'

type Made = NonNullable<Awaited<ReturnType<typeof createDagPipeline>>['value']>

/** Each cut's variant for copies: the records its group binds — the last named —, the variant once
 *  made, and whether it runs. */
type Variant = { records: GPUBuffer; made?: Made; running: boolean }

const variants = new WeakMap<DagResources, Variant>()

/** `variant` takes the cut's place: its stages, its layout and its group, made again over what the
 *  cut binds now (a growth may have swapped a table since it was made) and the records last named. */
function swapIn(resources: DagResources, variant: Variant) {
  Object.assign(resources, variant.made)
  resources.group.copies = variant.records
  rebindCut(resources)
  variant.made = undefined
  variant.running = true
}

/**
 * THE CUT OF A SESSION THAT DRAWS COPIES OF MODELS' INSTANCES THAT FADE
 * (`WebgpuVisState.fadesCopies`): its variant that culls such a copy at its whole copy's centre
 * (`shader/copyCullWgsl.ts`), over the placements' records in `records`. Made once a cut, at the first
 * call — the text, its stages and its group under one validation scope (`createDagPipeline`) —, it
 * takes the cut's place once made and once `ready` says the placement tree's groups hold every
 * point their copies are culled at (`TreeFollower.holdsCopyPoints`): its test of a group by its
 * farthest distance is sound only then. Until then the plain cut runs, a copy's meshes culled each
 * at its own box, never a frame held; the swap happens between two images, at the making or at the
 * first call after. Running, its group follows `records` when a growth remakes them, before any
 * dispatch reads the old ones. A device that refuses it, or a text that does not compile, keeps the
 * plain cut, and says why. A session that draws no copy that fades never calls it: its cut runs the
 * plain text and layout, which bind no record.
 */
export function followCutCopies(resources: DagResources, records: GPUBuffer, ready: () => boolean) {
  const variant = variants.get(resources)
  if (!variant) return makeVariant(resources, records, ready)
  variant.records = records
  if (!variant.running) {
    if (variant.made && ready()) swapIn(resources, variant)
    return
  }
  if (resources.group.copies === records) return
  resources.group.copies = records
  rebindCut(resources)
}

/** The cut's variant for copies made over `records`, once a cut (`followCutCopies`), and swapped in
 *  once made where `ready`. A function of its own: the closures it hands capture its arguments,
 *  whose context a function makes at each call — `followCutCopies` would make one an image. */
function makeVariant(resources: DagResources, records: GPUBuffer, ready: () => boolean) {
  const made: Variant = { running: false, records }
  variants.set(resources, made)
  const { device, frames, clipPlane } = resources
  const arm = {
    work: resources.work,
    args: resources.dispatchArgs,
    base: resources.workLayout.base,
  }
  const group = { ...resources.group, copies: records }
  const layout = resources.occlusion.layout
  const refuse = (why: string | undefined) =>
    log.warn(`GPU cut: its variant for copies refused, ${why}`)
  createDagPipeline(device, group, frames, arm, layout, undefined, clipPlane, true).then(
    ({ value, refused }) => {
      if (!value) return refuse(refused)
      made.made = value
      if (ready()) swapIn(resources, made)
    },
    (error: unknown) => refuse(error instanceof Error ? error.message : String(error)),
  )
}
