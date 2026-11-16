/**
 * WHAT THE WORLD'S CELL FILES HOLD (`worldFiles.ts`): per slot, its file, the HLOD 0 cell it lies
 * in, its placements and what they count, whether it is shown, and the slots each sync switches
 * again.
 */
import { createChangedRuns } from '../../residency/ranges.ts'
import { createMarkStack } from './worldMarks.ts'
import { createUnshown } from './worldUnshown.ts'
import { createCellFiles, createFileList } from './worldFileList.ts'

/** What a cell file, wished — shown, or loaded —, does at a sync (`worldFiles.ts`, `settle`):
 *  shows; shows, asked again at the next sync — its HLOD 0 cell waits for its swap, an actor may
 *  come over it —; or stays hidden, held back, asked again (`worldHeld.ts`). */
export const FILE_HOLD = { shows: 0, watched: 1, held: 2 } as const

/** What the files hold, per slot: its file's key (`key`), the HLOD 0 cell slot it lies in and the
 *  files of each cell (`cells`, `worldFileList.ts`), its placements — their count, and each
 *  (`list`) —, those whose main cell is wished, those not resident, and whether it is shown; those
 *  wished and not shown (`worldUnshown.ts`), and the slots waiting to be switched again
 *  (`worldMarks.ts`). Then the slot of each file, its rows waiting for a root, the slots given
 *  back, those asked again at the next sync (`watched`: held back, or shown in a cell that waits);
 *  the first slot never taken, and how many times a slot was taken or given back; what a slot
 *  wished does at a sync (`holding`, `FILE_HOLD`), and whether a word moved meanwhile (`changed`);
 *  `visit` switches a slot marked. */
export type Files = {
  words: Uint32Array
  instances: number
  drawn: () => boolean
  keyOf: Float64Array
  cells: ReturnType<typeof createCellFiles>
  list: ReturnType<typeof createFileList>
  members: Int32Array
  mains: Int32Array
  uncovered: Int32Array
  shown: Uint8Array
  unshown: ReturnType<typeof createUnshown>
  marks: ReturnType<typeof createMarkStack>
  moved: ReturnType<typeof createChangedRuns>
  slotOf: Map<number, number>
  waitingOf: Map<number, number>
  free: number[]
  watched: number[]
  next: number
  slotRevision: number
  readonly holding: (g: number, shown: boolean) => number
  changed: boolean
  visit: (g: number) => void
}

/** The files of `instances` instances, their words in `words`, one slot per placement slot, lying
 *  in `cellSlots` HLOD 0 cell slots, drawn while `drawn` says, each wished as `holding` says at a
 *  sync, a slot marked switched by `settleSlot`. */
export function createFiles(
  words: Uint32Array,
  instances: number,
  cellSlots: number,
  drawn: () => boolean,
  holding: Files['holding'],
  settleSlot: (f: Files, g: number) => void,
): Files {
  const slots = words.length
  const f: Files = {
    words,
    instances,
    drawn,
    keyOf: new Float64Array(slots),
    cells: createCellFiles(cellSlots, slots),
    list: createFileList(slots, slots),
    members: new Int32Array(slots),
    mains: new Int32Array(slots),
    uncovered: new Int32Array(slots),
    shown: new Uint8Array(slots),
    unshown: createUnshown(slots),
    marks: createMarkStack(slots),
    moved: createChangedRuns(),
    slotOf: new Map(),
    waitingOf: new Map(),
    free: [],
    watched: [],
    next: 0,
    slotRevision: 0,
    holding,
    changed: false,
    visit: (g) => settleSlot(f, g),
  }
  return f
}
