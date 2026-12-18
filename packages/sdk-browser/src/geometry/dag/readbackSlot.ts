import { parseDagOutput, type DagOutputScratch } from './uniforms.ts'
import { listDemand } from './lists/listCap.ts'
import type { ListFeedback } from './lists/listFeedback.ts'
import type { CutListCaps } from './lists/cutListCaps.ts'
import type { SelectionResult } from '../../gpu/core/selection.ts'
import { frameRecord } from '../../frame/frameRecord.ts'

/** Where a readback's lists lie and what they are read into: the bytes copied, the drawn list's
 *  first word, the requests' priorities' first word, their page counts', and the read's arrays.
 *  Read within the call alone: a caller writes one record of its own at each landing
 *  (`slotRead`). */
export type SlotRead = {
  bytes: number
  drawnWordOffset: number
  priorityWordOffset: number
  countWordOffset: number
  scratch: DagOutputScratch
}

/** A record a caller writes at each landing (`SlotRead`), its read's arrays given at the first. */
export const slotRead = (): SlotRead => ({
  bytes: 0,
  drawnWordOffset: 0,
  priorityWordOffset: 0,
  countWordOffset: 0,
  scratch: undefined as unknown as DagOutputScratch,
})

/** The marks of a cut's lists and the caps they hold: the cut's resources (`../resources.ts`). */
type SlotLists = { listFeedback: ListFeedback; listCaps: CutListCaps }

/**
 * THE ONE READ OF A CUT'S READBACK, the main view's (`dispatch.ts`) and a view's drawn aside
 * (`aside.ts`), over the `range` its ring mapped (`../../gpu/core/readbackRing.ts`): its lists parsed
 * into the read's arrays, the ranks the cut asked of its readout (`listDemand`) — a cut past the
 * readout's list is read by its head (`../cut/adoption/adoption.ts`) —, what it asked of its lists
 * noted against the caps they held when it was copied (`caps`, the lists' own by default;
 * `lists/listFeedback.ts`), and given back. A cut past a list's
 * cap drew what fit: its readback is the image's, adopted as any.
 */
export function readDagSlot(
  range: ArrayBuffer,
  read: SlotRead,
  lists: SlotLists,
  caps = lists.listCaps,
) {
  // One view of the words copied, the drawn list's header among them, for the demand and the parse.
  const ints = new Uint32Array(range, 0, Math.floor(read.bytes / 4))
  const demand = listDemand(ints, read.drawnWordOffset)
  slotAt.drawn = read.drawnWordOffset
  slotAt.priorities = read.priorityWordOffset
  slotAt.counts = read.countWordOffset
  const parsed = parseDagOutput(range, 0, read.bytes, slotAt, read.scratch, ints)
  if (parsed.peaks) lists.listFeedback(parsed.peaks, caps)
  slotLanded.parsed = parsed
  slotLanded.demand = demand
  return slotLanded
}

/** Where a readback's lists lie, written at each read and read by the parse within it. */
const slotAt = { drawn: 0, priorities: 0, counts: 0 }
/** What a read hands back, written at each read: both callers take its fields at once
 *  (`dispatchRead.ts`, `asideSlots.ts`). */
const slotLanded = frameRecord({ parsed: undefined as unknown as SelectionResult, demand: 0 })
