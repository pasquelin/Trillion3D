import { toHalf } from '../../../../../math/src/float/half.ts'
import { PLACEMENT_FADE_GROUPS } from '../../../geometry/dag/info/placementInfoLayout.ts'
import type { ModelInstances } from './modelInstances.ts'

/**
 * THE FADE GROUPS OF THE COPIES OF MODELS' INSTANCES, the reference's `InstancingFadeOutParams` of a
 * primitive: each pair of distances a model's instances fade between — `instanceStartCullDistance`
 * to `maxDrawDistance` — is one group, shared by every object of that pair and counted; group 0 is
 * none — no end, no fade, as the reference's —, and so is every group past `PLACEMENT_FADE_GROUPS`.
 * A copy's row names its object's group (`PlacementRows.instanceData`), its placement's record
 * carries it (`PlacementInfo.customDepth`), and the decode reads the group's word in the table the
 * session sends (`fadeTable`): the start and the scale of its fade, at the view's distance scale.
 */
type Group = { readonly index: number; readonly key: string; holders: number }

const byKey = new Map<string, Group>(),
  groups: (readonly [number, number] | undefined)[] = [undefined],
  free: number[] = [],
  held = new WeakMap<ModelInstances, Group>()
/** Moves with each group made or let go: the table is written again then. */
let version = 0

/** `model`'s group let go: the last holder of a group frees its index. */
export function forgetFadeGroup(model: ModelInstances) {
  const group = held.get(model)
  if (!group) return
  held.delete(model)
  if (--group.holders > 0) return
  byKey.delete(group.key)
  groups[group.index] = undefined
  free.push(group.index)
  version++
}

/** The fade group of `model`'s distances, taken (and the one it held before let go); 0 for none. */
export function fadeGroupOf(model: ModelInstances) {
  const start = model.instanceStartCullDistance,
    end = model.maxDrawDistance,
    key = `${start}/${end}`
  const had = held.get(model)
  if (had?.key === key) return had.index
  forgetFadeGroup(model)
  if (!(end > 0)) return 0
  let group = byKey.get(key)
  if (!group) {
    const index = free.pop() ?? groups.length
    if (index >= PLACEMENT_FADE_GROUPS) return 0
    groups[index] = [start, end]
    byKey.set(key, (group = { index, key, holders: 0 }))
    version++
  }
  group.holders++
  held.set(model, group)
  return group.index
}

/** The table each session last made, by its runtime: two sessions at two scales each keep theirs. */
const made = new WeakMap<
  object,
  { readonly version: number; readonly scale: number; readonly words: Uint32Array<ArrayBuffer> }
>()

/**
 * The table of the groups the decode reads, one word a group (its index): the start of its fade and
 * one over the distance it runs, both at the view's distance `scale`, as two half floats — 1 for an
 * end at or before its start (`CalcInstancingFadeOutParams`) —; group 0 none. The same table for
 * `session` while no group moved and its scale holds: it sends it again only when it is another.
 */
export function fadeTable(scale: number, session: object) {
  const held = made.get(session)
  if (held?.version === version && held.scale === scale) return held.words
  const words = new Uint32Array(Math.max(groups.length, 1))
  groups.forEach((group, index) => {
    if (!group) return
    const start = group[0] * scale,
      end = group[1] * scale
    words[index] = (toHalf(start) | (toHalf(end > start ? 1 / (end - start) : 1) << 16)) >>> 0
  })
  made.set(session, { version, scale, words })
  return words
}
