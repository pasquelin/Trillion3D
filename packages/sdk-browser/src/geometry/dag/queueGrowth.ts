import { validated } from '../../gpu/core/errorScope.ts'
import { behind } from '../../gpu/core/behind.ts'
import { pendingMade, type PendingGrowth } from '../../gpu/core/tableGrowth.ts'
import { dagFlagShape, sameFlagShape, type FlagShape } from './flagSections.ts'
import { rebindCut } from './recordsFollow.ts'
import { createFlagTable } from './cut/cutTables.ts'
import { admitBeside } from './cut/cutBuffers.ts'
import { listCapFor } from './lists/listCap.ts'
import { makeDagList } from './lists/listGrowth.ts'
import { limitedCaps, sameListCaps, type CutListCaps } from './lists/cutListCaps.ts'
import { growSlots } from './slotGrowth.ts'
import { askVisibleCap, makeVisible } from './visible/visibleGrowth.ts'
import { recutMain, recutView, type DagRuntimeState } from './runtime/runtimeState.ts'
import type { CutTablesAt } from './uniforms.ts'
import type { DagResources } from './resources.ts'
import { spliceAll } from '../../../../math/src/sequence/lists.ts'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'

/**
 * THE CUT'S TABLES MADE AGAIN BESIDE THE ONES IT CUTS ON, behind the readbacks in flight, and put
 * in place at a frame's entry (`commitGrownTables`): its flags laid out anew for the lists' caps the
 * session asks (`holdListCaps`), its readout for the ranks its lists hold as what each readback
 * asked of them moves them (`askListCap`), its list of visible clusters for the room each
 * readback's peak asks (`../visible/visibleGrowth.ts`), its slots as the cells loaded ask more
 * (`slotGrowth.ts`). No frame waits for them: every one cuts on the tables in place, and no GPU list grows on demand — a cut past a cap draws what fits
 * (`shader/listsWgsl.ts`).
 */

/** Where `resources`' tables lie for its kernels: its flags' shape, the room of its visible
 *  list. */
export const cutTablesAt = (resources: {
  flagShape: FlagShape
  workLayout: { filter: number }
  visibleCap: number
  asking?: CutTablesAt['asking']
}): CutTablesAt => ({
  shape: resources.flagShape,
  filter: resources.workLayout.filter,
  visibleCap: resources.visibleCap,
  asking: resources.asking,
})

/** The lists' caps the session asks of the cut from its next cut on (`GpuSelection.holdLists`):
 *  caps that lay the flags out as they are hold from now; others are laid out before the next cut
 *  (`queueDagGrowth`), unless the device refused them already. */
export function holdListCaps(resources: DagResources, state: DagRuntimeState, wanted: CutListCaps) {
  const caps = limitedCaps(wanted, resources.device.limits)
  // Caps asked, or being laid out beside the cut till its growth is in place or refused, are asked
  // no second time.
  const asked = state.reshape?.caps ?? state.reshaping?.caps ?? resources.listCaps
  if (sameListCaps(asked, caps) || (state.refusedCaps && sameListCaps(state.refusedCaps, caps)))
    return
  const shape = dagFlagShape(resources.packed, caps)
  state.reshape = sameFlagShape(shape, resources.flagShape) ? undefined : { caps, shape }
  if (!state.reshape) resources.listCaps = caps
}

/** The readout's ranks after a readback that asked `demand` of its lists (`requestSize.ts`): when
 *  their size moved, or the catalogue grew into it, the readout is made for it before the next
 *  cut, unless that is more than the device or the cut's share already refused. A request that
 *  cannot start yet, a copy being in flight, stands until it is made or the size comes back. */
export function askListCap(
  resources: DagResources,
  state: DagRuntimeState,
  demand: number,
  peaks?: { visible: number },
) {
  const { requestSize, packed, device, listCap } = resources
  const moved = requestSize.update(demand)
  const wanted = listCapFor(
    device.limits,
    packed.live?.pages ?? packed.pageCount,
    requestSize.ranks,
  )
  const refused = state.refusedList > 0 && wanted >= state.refusedList
  // A request that stands — a shrink asked while a copy was still in flight — is kept and re-aimed
  // by the next reading, and only cancelled when the readout already has the size wanted.
  const standing = state.growList > 0
  const asked = wanted > listCap || moved || standing
  state.growList = wanted === listCap || refused || !asked ? 0 : wanted
  // The visible list's room follows the most a pass asked of it.
  if (peaks) askVisibleCap(resources, state, peaks.visible)
}

/**
 * Makes the cut a `flags` of `shape` beside the one it cuts on, within the cut's share beside the
 * `aside` bytes the growth made so far (`admitBeside`) and under an out-of-memory scope
 * (`createFlagTable`): its commit puts it in place, makes the bind groups again and retires the old
 * table. A device that refuses keeps the old `flags` whole and gives none: the lists keep the caps
 * they hold. One layout and one text whatever the shape: nothing compiles again.
 */
async function makeDagFlags(resources: DagResources, shape: FlagShape, aside: number) {
  const { device, cutTables } = resources,
    old = cutTables.flags
  // What the flags replace leaves the share: the new table is made within what remains, beside
  // what it made so far (`admitBeside`).
  const admission = admitBeside<GPUTexture>(resources, old.bytes, aside)
  const make = (descriptor: GPUTextureDescriptor, bytes: number) =>
    admission.admit({ label: descriptor.label, bytes }, () => device.createTexture(descriptor))
  // A creation the device throws on is a refusal too.
  const flags = await validated(
    device,
    () => createFlagTable(device, shape, make),
    'out-of-memory',
  ).catch(() => undefined)
  const { made } = admission
  const growth = pendingMade(
    device,
    made.map(({ resource }) => resource),
    flags?.bytes ?? 0,
    () => {
      const grown = flags!
      const at = resources.textures.findIndex(({ texture }) => texture === old.texture)
      spliceAll(
        resources.textures,
        at,
        1,
        made.map(({ resource, bytes }) => ({ texture: resource, bytes })),
      )
      cutTables.flags = grown
      resources.flagShape = shape
      resources.group.flags = grown.view
      rebindCut(resources)
      return [old.texture]
    },
  )
  // Refused: nothing made outlives this call, nor counts beside the cut's tables.
  if (flags) return growth
  growth.destroy()
  admission.release()
  return undefined
}

/**
 * Makes `flags` again for the caps `state.reshape` asks, the visible list for the room its peak
 * asks (`state.growVisible`) and `out` for the ranks its lists hold (`state.growList`), behind the
 * readbacks in `state.pending`, each beside the tables the cut runs on: every frame meanwhile cuts
 * on those, a cut past a cap drawing what fits. Made, they wait for the next frame's entry
 * (`commitGrownTables`), which puts them in place before anything is encoded against them; refused,
 * the cut keeps the tables it holds — the lists at the caps they hold (said once a caps asked,
 * `listNote`), the room they have, the ranks they have — and its next cut reads again.
 */
function queueDagGrowth(resources: DagResources, state: DagRuntimeState) {
  const reshape = state.reshape,
    visible = state.growVisible || resources.visibleCap
  const ranks = state.growList || resources.listCap,
    slots = state.slots?.owed ?? 0
  state.reshape = undefined
  state.reshaping = reshape
  state.growList = 0
  state.growVisible = 0
  // Held as the cut's growth till its tables are in place or refused: no root is appended meanwhile
  // (`appendRoots`, `startGrownCut`). Settled once they are made or refused, never at a frame: a
  // join that lands waits for it (`cutAhead`), the entry that puts them in place taking its roots,
  // and never takes its failure, which stays the owner's work (`behind`, `state.pending`) that a
  // drain and a landing await, as before. The work handed back is taken here too, its failure left
  // in `state.pending`: no drain asked, it would be a rejection no one handles, which ends the
  // process under the platform's default.
  const ended = createDeferred<void>()
  state.growing = ended.promise
  const settle = () => {
    state.growing = undefined
    state.reshaping = undefined
    // What it made is the cut's own now, or freed; every view's cut stood on the old tables.
    resources.beside.bytes = 0
    recutMain(resources.owner, state)
    if (reshape || visible > resources.visibleCap || slots)
      resources.owner.cuts.forEach((_, v) => recutView(resources.owner, v + 1))
  }
  const made: PendingGrowth[] = []
  void behind(state, async () => {
    let handed = false
    try {
      const flagsMade = await makeGrownTables(
        resources,
        state,
        { reshape, visible, ranks, slots },
        made,
      )
      // `dispose` came meanwhile: nothing made outlives the growth.
      if (!made.length || state.disposed) return
      state.grown = {
        commit() {
          for (const growth of made) growth.commit()
          if (reshape && flagsMade) reshapeLists(resources, state, reshape, true)
          settle()
        },
        destroy() {
          for (const growth of made) growth.destroy()
          settle()
        },
      }
      handed = true
    } finally {
      ended.resolve()
      if (!handed) {
        for (const growth of made) growth.destroy()
        settle()
      }
    }
  }).catch(() => {})
}

/** The tables a growth asks — the flags for `reshape`, the visible list of `visible` records, `out`
 *  of `ranks`, the slots the `slots` asked owe — each made beside the cut's into `made`, within its
 *  share beside what was made before it; each refused said at once (`refusedCaps`, `refusedVisible`, `refusedList`). Whether
 *  the flags were made. */
async function makeGrownTables(
  resources: DagResources,
  state: DagRuntimeState,
  { reshape, visible, ranks, slots }: GrowthAsked,
  made: PendingGrowth[],
) {
  // What the growth made so far, less what it replaces: the share each next table is made in.
  let aside = 0,
    flagsMade = false
  const kept = (growth: PendingGrowth | undefined, replaced: number) => {
    if (!growth) return false
    made.push(growth)
    aside += growth.bytes - replaced
    return true
  }
  if (reshape) {
    const flags = await makeDagFlags(resources, reshape.shape, aside)
    flagsMade = kept(flags, resources.cutTables.flags.bytes)
    if (!flagsMade) reshapeLists(resources, state, reshape, false)
  }
  if (
    visible > resources.visibleCap &&
    !kept(await makeVisible(resources, visible, aside), resources.visible.size)
  )
    state.refusedVisible = visible
  if (
    ranks !== resources.listCap &&
    !kept(await makeDagList(resources, ranks, aside), resources.output.size) &&
    ranks > resources.listCap
  )
    state.refusedList = ranks
  if (slots) {
    const growth = await growSlots(resources, state, slots, aside)
    if (growth) made.push(growth)
  }
  return flagsMade
}

/** What a growth asks of the cut's tables: its flags laid out anew for the caps `reshape` holds,
 *  its visible list of `visible` records, its readout of `ranks`, its slots. */
type GrowthAsked = {
  reshape: DagRuntimeState['reshape']
  visible: number
  ranks: number
  /** The slots the loaded cells' actors ask, where more are owed; 0: none is. */
  slots: number
}

/** The lists laid out for `asked` (`made`), its caps the cut's from now; or refused, their caps
 *  kept, and said once: the session asking them again is not tried again (`holdListCaps`). */
function reshapeLists(
  resources: DagResources,
  state: DagRuntimeState,
  asked: { caps: CutListCaps; shape: FlagShape },
  made: boolean,
) {
  if (made) {
    resources.listCaps = asked.caps
    state.refusedCaps = undefined
    return
  }
  state.refusedCaps = asked.caps
  resources.listNote?.(
    'The device or the cut’s share holds no lists at the caps asked: they keep the caps they hold',
    { asked: asked.caps, held: resources.listCaps },
  )
}

/** True when the flags must be laid out again, or the visible list must hold the room its peak
 *  asked, or its tables the slots the loaded cells' actors ask, or `out` the ranks the cut's demand
 *  moved to — not the ones it holds. */
const growthAsked = (resources: DagResources, state: DagRuntimeState) =>
  !!state.reshape ||
  !!state.slots?.owed ||
  state.growVisible > resources.visibleCap ||
  (state.growList > 0 && state.growList !== resources.listCap)

/** True when no cut may run on the tables now: disposed, or lost. Tables to make again are made
 *  beside them (`queueDagGrowth`), asked here once none is in the making: every frame meanwhile
 *  cuts on the ones in place. The main view's dispatch (`dispatch.ts`) and a view's aside
 *  (`aside.ts`) alike. */
export function tablesHeld(resources: DagResources, state: DagRuntimeState) {
  if (state.disposed || state.dead) return true
  if (!state.growing && growthAsked(resources, state)) queueDagGrowth(resources, state)
  return false
}

/** At a frame's entry, before anything is encoded against them — or as a drain ends
 *  (`flushRuntime`) —: the tables the growth made beside the cut's put in place, the ones they
 *  replace retired after the frame's submit (`../../gpu/core/tableGrowth.ts`), the cut's views cut
 *  again on them. A readback copied from the old ones is read at its own ranks
 *  (`dispatchRead.ts`, `MainCopy.listCap`). Whether any was put in place. */
export function commitGrownTables(state: DagRuntimeState) {
  const grown = state.grown
  if (!grown) return false
  state.grown = undefined
  grown.commit()
  return true
}

/** The tables made beside the cut and not in place yet freed, its growth settled: the cut is
 *  released. */
export function dropGrownTables(state: DagRuntimeState) {
  const grown = state.grown
  state.grown = undefined
  grown?.destroy()
}
