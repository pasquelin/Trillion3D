import { toHalf } from '../../../../../math/src/float/half.ts'
import { PLACEMENT_FADE_GROUPS } from '../../../geometry/dag/info/placementInfoLayout.ts'
import { log } from '../../../diagnostic/events/log.ts'
import type { ModelInstances } from './modelInstances.ts'

/**
 * THE FADE GROUPS OF THE COPIES OF MODELS' INSTANCES, the reference's `InstancingFadeOutParams` of a
 * primitive: each pair of distances a model's instances fade between — `instanceStartCullDistance`
 * to `maxDrawDistance` — is one group, shared by every object of that pair and counted; group 0 is
 * none — no end, no fade, as the reference's —, and so is every group past `PLACEMENT_FADE_GROUPS`.
 * A copy's row names its object's group (`PlacementRows.instanceData`), its placement's record
 * carries it (`PlacementInfo.markedDepth`), and the decode reads the group's word in the table the
 * session sends (`fadeTable`): the start and the scale of its fade, at the view's distance scale.
 * The groups are the engine's, every world's: the first pair past the last is told once on the
 * console by name (`FADE_GROUPS_FULL`), its copies drawn without a fade.
 */
type Group = {
  readonly index: number
  readonly key: string
  readonly start: number
  readonly end: number
  holders: number
}

const byKey = new Map<string, Group>(),
  groups: (Group | undefined)[] = [undefined],
  free: number[] = [],
  held = new WeakMap<ModelInstances, Group>()
/** Moves with each group made or let go: the table is written again then. */
let version = 0
/** Whether the groups ran out once: told then, never again. */
let full = false

/** The first pair past the groups told, once. */
function tellFull() {
  if (full) return
  full = true
  log.warn(
    `FADE_GROUPS_FULL: the ${PLACEMENT_FADE_GROUPS - 1} fade groups of models' instances are ` +
      `taken, one a pair of instanceStartCullDistance and maxDrawDistance: copies of a new pair ` +
      `are drawn without a fade — share fewer pairs`,
  )
}

/** One hold of `group` given back: its last holder frees its index. */
function letGo(group: Group) {
  if (--group.holders > 0) return
  byKey.delete(group.key)
  groups[group.index] = undefined
  free.push(group.index)
  version++
}

/** A model the page let go of, never destroyed — a closed world's —, gives its group back as it
 *  is collected: the groups are the engine's, and a page that opens world after world never runs
 *  out of them. */
const collected = new FinalizationRegistry<Group>(letGo)

/** `model`'s group let go: the last holder of a group frees its index. */
export function forgetFadeGroup(model: ModelInstances) {
  const group = held.get(model)
  if (!group) return
  held.delete(model)
  collected.unregister(model)
  letGo(group)
}

/** The fade group of `model`'s distances, taken (and the one it held before let go); 0 for none —
 *  no end, or past the groups (`tellFull`). Nothing is made while its pair holds. */
export function fadeGroupOf(model: ModelInstances) {
  const start = model.instanceStartCullDistance,
    end = model.maxDrawDistance
  const had = held.get(model)
  if (had && had.start === start && had.end === end) return had.index
  forgetFadeGroup(model)
  if (!(end > 0)) return 0
  const key = `${start}/${end}`
  let group = byKey.get(key)
  if (!group) {
    const index = free.pop() ?? groups.length
    if (index >= PLACEMENT_FADE_GROUPS) {
      tellFull()
      return 0
    }
    group = { index, key, start, end, holders: 0 }
    groups[index] = group
    byKey.set(key, group)
    version++
  }
  group.holders++
  held.set(model, group)
  collected.register(model, group, model)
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
  for (let index = 0; index < groups.length; index++) {
    const group = groups[index]
    if (!group) continue
    const start = group.start * scale,
      end = group.end * scale
    words[index] = (toHalf(start) | (toHalf(end > start ? 1 / (end - start) : 1) << 16)) >>> 0
  }
  made.set(session, { version, scale, words })
  return words
}
