import type { SelectionUniforms } from '../../gpu/core/selection.ts'
import { stampMatches } from './owner/cutOwner.ts'
import type { DagRuntimeState } from './runtime/runtimeState.ts'
import { readDagSlot, slotRead } from './readbackSlot.ts'
import { unlessRefused } from '../../gpu/core/readbackRing.ts'
import { behind } from '../../gpu/core/behind.ts'
import type { MainCut } from './dispatch.ts'
import { countWord, listWords, priorityWord } from './readoutWords.ts'
import { stagedOutputBytes } from './layout.ts'
import { askListCap } from './queueGrowth.ts'
import type { CutListCaps } from './lists/cutListCaps.ts'
import { stampAsked } from './asking.ts'
import { frameRecord } from '../../frame/frameRecord.ts'

// The readback side of the main view's dispatch (`dispatch.ts`): a buffer of its ring taken, the
// copy read behind the reads in flight, parsed and adopted when it may be.

/** True when the readback copied last is `next`'s, on the residency and the poses in place. */
export const readFor = (
  state: Pick<DagRuntimeState, 'readback' | 'residencyRevision' | 'worldRevision'>,
  next: SelectionUniforms,
) => stampMatches(state.readback, next, state)

/** What a main readback was copied from: the cut `serial` under `captured`, out of a readout of
 *  `listCap` ranks and lists of `listCaps` — the layout of its words, read at its landing whatever readout the tables hold
 *  by then (`../queueGrowth.ts`, `commitGrownTables`) —, and — stamped at its submit (`readMain`) —
 *  the poses and the withdrawals in place (`DagRuntimeState.withdrawnRevision`) and the list of
 *  rows the camera asks for (`asking.ts`): a row that enters it makes the next cut another, so a
 *  copy is never of a cut made before; `cut`, the main view's it lands in. */
export type MainCopy = {
  cut: MainCut
  captured: SelectionUniforms
  serial: number
  listCap: number
  /** The caps its lists held then: what its peaks are judged against (`readDagSlot`). */
  listCaps: CutListCaps
  world: number
  withdrawn: number
  asked: number
}

/** A copy taken: the ring's buffer (`resources.readbacks`) and what it is copied from. */
export type Copy = { buffer: GPUBuffer; tag: MainCopy }

/** A buffer of the ring for the main cut's lists, copied from the cut `serial` under `captured`;
 *  none when the ring has none. */
export function takeCopy(cut: MainCut, captured: SelectionUniforms, serial = -1): Copy | undefined {
  const { resources } = cut,
    { listCap, listCaps } = resources,
    tag: MainCopy = { cut, captured, serial, listCap, listCaps, world: 0, withdrawn: 0, asked: -1 }
  const buffer = resources.readbacks.take(tag, resources.readbackBytes)
  return buffer && { buffer, tag }
}

/** The copy into `buffer` under `tag`, its encoder submitted: stamped with the poses and the
 *  withdrawals in place, and mapped behind the reads in flight (`chainMain`). */
export function readMain(cut: MainCut, { buffer, tag }: Copy) {
  tag.world = cut.state.worldRevision
  tag.withdrawn = cut.state.withdrawnRevision
  tag.asked = cut.resources.asking.revision
  cut.resources.readbacks.submitted(buffer)
}

/** The main ring's chain (`createReadbackRing`): each read runs behind the reads and growths in
 *  flight (`state.pending`), in the order the copies were submitted. */
export function chainMain(read: () => Promise<void>, { cut: { state } }: MainCopy) {
  void behind(state, () =>
    read().catch((error: unknown) => {
      // A mapping refused — a device lost says so on its own (`device.lost`) — reads nothing:
      // the next dispatch copies the cut again. Any other error is the engine's: it surfaces.
      state.readback = undefined
      unlessRefused(error)
    }),
  )
}

/** Where a main readback's lists lie, written at each landing and read within it. */
const mainSlot = frameRecord(slotRead())

/** A main readback mapped (the ring's `read`): parsed into the arrays of its turn at the ranks it
 *  was copied at — never at a readout made since —, and adopted when it may be. */
export function landMain(range: ArrayBuffer, _staging: GPUBuffer, read: MainCopy) {
  const { cut, listCap } = read,
    { resources, state, scratch } = cut
  mainSlot.bytes = stagedOutputBytes(listCap)
  mainSlot.drawnWordOffset = listWords(listCap)
  mainSlot.priorityWordOffset = priorityWord(listCap)
  mainSlot.countWordOffset = countWord(listCap)
  mainSlot.scratch = scratch[cut.reads++ % scratch.length]
  const { parsed, demand } = readDagSlot(range, mainSlot, resources, read.listCaps)
  // What the cut asked of its lists moves the readout's ranks and the visible list's room, made
  // again before the next cut.
  if (!state.disposed) askListCap(resources, state, demand, parsed?.peaks)
  // A page withdrawn since makes the readback a lie; pages that arrived, or a pose that moved,
  // only make the cut a frame late, as a camera's.
  if (parsed && read.withdrawn === state.withdrawnRevision) {
    state.last = { uniforms: read.captured, result: parsed, worldRevision: read.world }
    stampAsked(state.last, read.asked)
  } else if (!parsed) state.readback = undefined
}
