import type { PageRec } from '../../selection/types.ts'
import type { HeldList } from './heldList.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'

/** The records of the ids that entered, in order, while a difference is merged. */
const enteredRecords: PageRec[] = frameRecord([])

/** Copies the first `count` ids into `published`, and says whether they never decrease. */
function publishSorted(published: Int32Array, ids: ArrayLike<number>, count: number) {
  let sorted = true,
    last = -Infinity
  for (let i = 0; i < count; i++) {
    const id = ids[i]
    published[i] = id
    if (id < last) sorted = false
    last = id
  }
  return sorted
}

/** Whether the first `count` ids of `ids` increase strictly: a list that a merge may be held against. */
export function isIncreasing(ids: Int32Array, count: number) {
  for (let i = 1; i < count; i++) if (ids[i] <= ids[i - 1]) return false
  return true
}

/**
 * The difference of a list named by its ids, taken from the held list by one merge of the two. The
 * held list is increasing (`isIncreasing`) and its records stand beside it, still valid (the
 * layout is the one they were read from): an id both lists name keeps its record and its mark,
 * and only an id that entered asks the catalogue for its record and takes a mark, only one that
 * left loses it. Repeats and ids without a record are skipped as `applyHashed` skips them, so the
 * two give the same entered, exited, ids and records, in the same order — the order of the list,
 * which is increasing.
 *
 * Returns the next list's length, or -1 when `ids` is not increasing as a whole: nothing but
 * `published` was written, and the caller takes `applyHashed`.
 */
export function applyMerged(held: HeldList, ids: ArrayLike<number>, count: number) {
  if (!publishSorted(held.published, ids, count)) return -1
  const { mark, recordOf, pages, ids: kept, count: keptCount, next, entered, exited, epoch } = held
  enteredRecords.length = 0
  let i = 0,
    j = 0,
    nextCount = 0,
    enteredCount = 0,
    exitedCount = 0,
    last = NaN
  while (i < count || j < keptCount) {
    const id = i < count ? ids[i] : Infinity,
      heldId = j < keptCount ? kept[j] : Infinity
    if (id === last) i++
    else if (id === heldId) {
      next[nextCount++] = last = id
      i++
      j++
    } else if (id < heldId) {
      i++
      const rec = recordOf?.(id)
      if (recordOf && !rec) continue
      mark.set(id, epoch)
      entered[enteredCount++] = next[nextCount++] = last = id
      if (pages) enteredRecords.push(rec!)
    } else {
      exited[exitedCount++] = heldId
      mark.set(heldId, 0)
      j++
    }
  }
  held.enteredCount = enteredCount
  held.exitedCount = exitedCount
  if (pages && (enteredCount || exitedCount)) rewritePages(held, pages, nextCount)
  return nextCount
}

/** The held records brought to the next list in place: the exited ones squeezed out front to back,
 *  then the entered ones (`enteredRecords`) slid in back to front, so no record is written before
 *  it is read and no scratch list is held. */
function rewritePages(held: HeldList, pages: PageRec[], nextCount: number) {
  const { ids: kept, count: keptCount, next, entered, exited, enteredCount, exitedCount } = held
  let squeezed = 0,
    gone = 0
  for (let j = 0; j < keptCount; j++) {
    if (gone < exitedCount && kept[j] === exited[gone]) gone++
    else pages[squeezed++] = pages[j]
  }
  pages.length = squeezed
  // Grown by push, never by length: a holed array stays holed for life.
  for (let k = 0; k < enteredCount; k++) pages.push(enteredRecords[k])
  let read = squeezed - 1,
    arrived = enteredCount - 1
  for (let n = nextCount - 1; n >= 0; n--)
    pages[n] =
      arrived >= 0 && next[n] === entered[arrived] ? enteredRecords[arrived--] : pages[read--]
}
