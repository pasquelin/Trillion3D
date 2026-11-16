import { entriesIdentity } from './entriesIdentity.ts'
import { adoptEntries } from '../core/adoptEntries.ts'
import { sameValues } from '../../../../math/src/matrix/matrixElements.ts'

/** Resource snapshots for a family. Entry descriptors and snapshot arrays grow only at setup;
 *  stable images read the same descriptors without rebuilding entry arrays or bindings. */
export type WebgpuBindIdentity = {
  /** Where the family writes, every time it is read, what its groups currently name. */
  next: unknown[]
  /** Canonical live entry lists, shared with createBindGroup. */
  entries: GPUBindGroupEntry[][]
  /** True when `next` differs from every identity held; the identity then holds `next`, in place
   *  of the one named longest ago. One left unnamed for two rounds of turns is forgotten
   *  (`ROUNDS_HELD`). */
  moved(): boolean
  /** Writes the family's layout then every list of `entries` into `next`, and returns `moved()`. */
  entriesMoved(layout: unknown): boolean
  /** Where the identity `next` named at the last `moved()` is held, below `depth`: the family keeps
   *  the groups it made for it at that rank, and makes them again when `moved()` was true. A new
   *  identity takes the first slot holding none before it gives one up: the slots fill from 0,
   *  and what a family keeps by slot is a list without a hole. */
  readonly slot: number
  /** The identity held at `slot` is forgotten: the next `moved()` naming it is true again, and a
   *  new identity takes the slot before one still held. */
  forget(): void
  /** Every identity held is forgotten, and what the family named last let go (`next`, which it
   *  writes whole at each reading): the next ones fill the slots from 0 again. */
  clear(): void
}

/**
 * The identity of a family's groups: the resources they name. It holds the last `depth` it was
 * given, each at its `slot`. With a depth of two, a family whose resources take turns frame after
 * frame — a double-buffered set, its current frame's then the other's — finds each of them held
 * and keeps a group for each, where a single identity would move, and its groups be made again,
 * every frame.
 *
 * The engine's one bind-group cache, with one exception: a family whose resources are many at
 * once, each bound every frame — an image per view presented (`gpu/core/presentAt.ts`), a texture
 * per chain a batch reduces (`materials/texture/mipGroups.ts`), a depth per view the guides are
 * tested against (`modules/guides/guidePass.ts`) —, not a few taking turns, keeps each group
 * with the resource, in a map weakly keyed by it: no depth fits a count the page sets, one below it
 * would make every group again each frame, one above it would hold destroyed resources.
 */
/** How many rounds of a family's turns an identity is held unnamed: the turns come back within
 *  the family's depth of readings, so one not named for two rounds is none of them — a target
 *  replaced, a set of the size before a resize — and is forgotten, what it names let go, where held
 *  it kept them reached (destroyed, for a replaced target) until a new identity took its slot. */
const ROUNDS_HELD = 2

/** `forgotten` is told the slot of each identity forgotten — unnamed for `ROUNDS_HELD` rounds,
 *  `forget`, `clear` —: a family that keeps something by slot lets it go then, not when a new
 *  identity takes the slot. */
export function createWebgpuBindIdentity(
  depth = 1,
  forgotten?: (slot: number) => void,
): WebgpuBindIdentity {
  /** The identities held, by slot, and when each was last named. */
  const held: unknown[][] = [[]],
    named = [0],
    next: unknown[] = [],
    entries: GPUBindGroupEntry[][] = []
  let clock = 0
  /** Where a new identity is held: the first slot holding none — never filled, cleared or
   *  forgotten —, else the one named longest ago. */
  const freeSlot = () => {
    for (let at = 0; at < depth; at++) if (!held[at]?.length) return at
    let at = 0
    for (let k = 1; k < depth; k++) if (named[k] < named[at]) at = k
    return at
  }
  const identity = {
    next,
    entries,
    slot: 0,
    moved() {
      clock++
      let at = -1
      for (let k = 0; k < held.length; k++)
        if (at < 0 && sameValues(held[k], next)) at = k
        else if (held[k].length && clock - named[k] > ROUNDS_HELD * depth) {
          held[k].length = 0
          forgotten?.(k)
        }
      const moved = at < 0
      if (moved) adoptEntries((held[(at = freeSlot())] ??= []), next)
      identity.slot = at
      named[at] = clock
      return moved
    },
    forget() {
      held[identity.slot].length = 0
      forgotten?.(identity.slot)
    },
    clear() {
      for (let k = 0; k < held.length; k++) {
        held[k].length = 0
        forgotten?.(k)
      }
      next.length = 0
    },
    entriesMoved(layout: unknown) {
      next[0] = layout
      let at = 1
      for (let i = 0; i < entries.length; i++) at = entriesIdentity(entries[i], next, at)
      next.length = at
      return identity.moved()
    },
  }
  return identity
}

/** True when every resource an entry list names exists: the readiness of its group. */
export function entriesReady(entries: readonly GPUBindGroupEntry[]) {
  for (let i = 0; i < entries.length; i++) {
    const resource = entries[i].resource
    if (!resource || ('buffer' in resource && !resource.buffer)) return false
  }
  return true
}

/** A pass's bind group and what it names: made again only when one of them moves. The engine's
 *  one held group, a pass's every group (`composeGroup`). */
export const heldGroup = () => ({
  identity: createWebgpuBindIdentity(),
  group: undefined as GPUBindGroup | undefined,
})
export type HeldGroup = ReturnType<typeof heldGroup>

/** `held`'s group and what it names let go — a resource it names replaced while its pass does not
 *  run —, its entries kept: made again at its next use (`composeGroup`). */
export function forgetGroup(held: HeldGroup) {
  held.identity.clear()
  held.group = undefined
}

/** `held`'s group over its entries (`identity.entries[0]`, read live: `liveEntries.ts`) on
 *  `pipeline`'s group `index`, made again when the pipeline or a resource they name moved
 *  (`entriesMoved`); whether it was. */
export function composeGroup(
  device: GPUDevice,
  held: HeldGroup,
  pipeline: GPUComputePipeline | GPURenderPipeline,
  index = 0,
) {
  const moved = held.identity.entriesMoved(pipeline)
  if (moved)
    held.group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(index),
      entries: held.identity.entries[0],
    })
  return moved
}
