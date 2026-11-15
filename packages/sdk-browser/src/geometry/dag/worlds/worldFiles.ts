/**
 * EACH CELL FILE OF THE WORLD SHOWN AS ITS MAIN CELL.
 *
 * A row a partition placed lies in a cell file (`RowCell.cell`, `../../partition/rowCells.ts`) of
 * its model's instance, and says whether that file's main grid cell is wished — within the main
 * grid's loading range: its rows then draw the source meshes (`RowCell.proxy` false). Per file and
 * instance, the cut counts its placements (`worldPlacements.ts`): how many there are, how many say
 * their main cell is wished, how many lack a resident root cover, and how many of its rows wait for
 * a root the cut does not hold yet.
 *
 * A file is visible as a streamed main cell is: shown once its main cell is wished — every
 * placement of it says so — and it is loaded — placed, the roots of each of its placements
 * resident and none of its rows waiting —; hidden once its main cell is wished no more. Neither
 * switch waits on a warm-up: the actor a main cell hides or shows is its HLOD 0 actor, the same
 * rows instanced, which asks none. Its word draws its placements while it is shown
 * (`CELL_DRAW.placements`), whatever their HLOD 0 cell draws: that cell's visibility — every file
 * of it loaded — gates the HLOD 0 actor (`worldFollow.ts`). A file is shown under no actor: the
 * actor drawn over its HLOD 0 cell while that cell waits to show — its own, or one above it —
 * stands for every file of the cell, loaded or not, so a file loaded under it stays hidden, held
 * back, and shows in the sync its cell turns visible — one image, its sources never drawn with that
 * actor, nor the rest of its cell left a hole. A file whose cell no actor stands over shows once
 * loaded: nothing stands there to swap with (`settle`, `worldFollow.ts`). A file lies in one HLOD 0
 * cell, the one each of its rows names (`join`), or in none, its objects in no HLOD layer.
 *
 * The cells may be loaded and not activated: every file stays placed and counted as before, its
 * word zero while the follower says nothing draws (`drawn`, `worldFollow.ts`) — so while one HLOD
 * cell is shown alone (`../../hlod/hlodSolo.ts`) —; the actors always loaded, which no cell holds,
 * stay drawn.
 *
 * While a load blocks on slow streaming, a file it does not block on stays hidden too, wished and
 * loaded; one it blocks on shows once loaded, but under an actor, held as ever — the load waits for
 * no such file (`worldHeld.ts`). A file held back is asked again at each sync, till what held it
 * ends (`settle`). The files wished and not shown are counted: none left, every main cell within
 * range is visible (`shown`).
 *
 * A file takes a word slot while a placement of the cut lies in it, given back with its last: the
 * placements' slots bound them (`PackedWorld.files`). Only the files something moved for are
 * switched again, at each sync, and the words that moved go up with the links.
 */
import { createChangedRuns } from '../../residency/ranges.ts'
import { byteLengths } from '../../../../../math/src/sequence/byteLengths.ts'
import { CELL_DRAW } from './worldLinks.ts'
import { createMarkStack } from './worldMarks.ts'
import { createUnshown } from './worldUnshown.ts'
import { createFileList } from './worldFileList.ts'

/** What the files hold, per slot: its file's key (`key`), the HLOD 0 cell slot it lies in (-1 for
 *  none), its placements — their count, and each (`list`, `worldFileList.ts`) —, those whose main
 *  cell is wished, those not resident, and whether it is shown; those wished and not shown
 *  (`worldUnshown.ts`), and the slots waiting to be switched again (`worldMarks.ts`). Then the slot
 *  of each file, its rows waiting for a root, the slots given back, those held back at the last
 *  sync; the first slot never taken, and how many times a slot was taken or given back; the slots
 *  `settle` keeps hidden this sync (`holding`), and whether a word moved meanwhile (`changed`);
 *  `visit` switches a slot marked. */
type Files = {
  words: Uint32Array
  instances: number
  drawn: () => boolean
  keyOf: Float64Array
  cellOf: Int32Array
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
  heldBack: number[]
  next: number
  slotRevision: number
  holding: ((g: number) => boolean) | undefined
  changed: boolean
  visit: (g: number) => void
}

/** The slot of file `file` of instance `instance`, undefined while no placement lies in it. */
const slotAt = (f: Files, instance: number, file: number) =>
  instance < f.instances ? f.slotOf.get(file * f.instances + instance) : undefined

/** Whether slot `g`'s file is wished: every placement of it says its main cell is. */
const wishedIn = (f: Files, g: number) => f.members[g] > 0 && f.mains[g] === f.members[g]

/** Whether slot `g`'s file is loaded: the roots of each of its placements resident and none of its
 *  rows waiting for one. */
const loadedIn = (f: Files, g: number) => f.uncovered[g] === 0 && !f.waitingOf.get(f.keyOf[g])

/** Slot `g` switched as its counts stand, its word written — a file `holding` keeps hidden held
 *  back —; a word that moved is noted in `changed`. */
function settleSlot(f: Files, g: number) {
  const { shown, words } = f
  const wished = wishedIn(f, g)
  if (shown[g] && !wished) shown[g] = 0
  else if (!shown[g] && wished && loadedIn(f, g)) {
    if (f.holding?.(g)) f.heldBack.push(g)
    else shown[g] = 1
  }
  f.unshown.set(g, wished && !shown[g])
  const word = shown[g] && f.drawn() ? CELL_DRAW.placements : 0
  if (words[g] === word) return
  words[g] = word
  f.moved.mark(g)
  f.changed = true
}

/** The slot of the file `key` names, taken at its first placement. */
function openSlot(f: Files, key: number) {
  const known = f.slotOf.get(key)
  if (known !== undefined) return known
  const g = f.free.pop() ?? f.next++
  f.slotOf.set(key, g)
  f.keyOf[g] = key
  f.cellOf[g] = -1
  f.members[g] = f.mains[g] = f.uncovered[g] = f.shown[g] = 0
  f.slotRevision++
  f.marks.mark(g)
  return g
}

/** Slot `g`'s counts moved by `placements` placements, `wished` of them saying their main cell is
 *  wished, `missing` without their roots resident: it is switched again. */
function countSlot(f: Files, g: number, placements: number, wished: number, missing: number) {
  f.members[g] += placements
  f.mains[g] += wished
  f.uncovered[g] += missing
  f.marks.mark(g)
}

/** Slot `g` given back once no placement lies in its file. */
function closeSlot(f: Files, g: number) {
  if (f.members[g] > 0) return
  f.slotOf.delete(f.keyOf[g])
  f.shown[g] = 0
  f.unshown.set(g, false)
  f.slotRevision++
  f.free.push(g)
}

/** Every slot waiting switched — those held back asked again, a slot `holds` keeps hidden held
 *  back, every one when `all` —; whether a word moved. */
function settleFiles(f: Files, holds: (g: number) => boolean, all: boolean) {
  for (let g = f.heldBack.pop(); g !== undefined; g = f.heldBack.pop()) f.marks.mark(g)
  if (all) for (const g of f.slotOf.values()) f.marks.mark(g)
  f.holding = holds
  f.changed = false
  f.marks.drain(f.visit)
  f.holding = undefined
  return f.changed
}

function createFiles(words: Uint32Array, instances: number, drawn: () => boolean): Files {
  const slots = words.length
  const f: Files = {
    words,
    instances,
    drawn,
    keyOf: new Float64Array(slots),
    cellOf: new Int32Array(slots).fill(-1),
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
    heldBack: [],
    next: 0,
    slotRevision: 0,
    holding: undefined,
    changed: false,
    visit: (g) => settleSlot(f, g),
  }
  return f
}

/** Placement `w`, lying in HLOD 0 cell slot `at` (-1 for none), joins slot `g`'s file, saying its
 *  main cell is wished (`wished`, 1) or not, its roots not resident (`missing`, 1) or resident: the
 *  file lies in that cell, which every row of a cell file names, its one HLOD 0 cell
 *  (`../../partition/placements.ts`). */
function joinSlot(f: Files, g: number, w: number, at: number, wished: number, missing: number) {
  f.cellOf[g] = at
  f.list.add(g, w)
  countSlot(f, g, 1, wished, missing)
}

/** Placement `w` leaves slot `g`'s file, taking off what it counted there: `wished`, 1 where it
 *  said its main cell is, and `missing`, 1 where its roots were not resident. */
function partSlot(f: Files, g: number, w: number, wished: number, missing: number) {
  f.list.remove(g, w)
  countSlot(f, g, -1, -wished, -missing)
}

/** `by` rows of the file `key` names wait for their root, or no more. */
function waitIn(f: Files, key: number, by: number) {
  const count = (f.waitingOf.get(key) ?? 0) + by
  if (count) f.waitingOf.set(key, count)
  else f.waitingOf.delete(key)
  const g = f.slotOf.get(key)
  if (g !== undefined) f.marks.mark(g)
}

/** The files' keys and slots: what names a file, the slot it takes and gives back, and whether it
 *  is shown. */
const fileSlots = (f: Files) => ({
  /** The key of file `file` of instance `instance`. */
  key: (file: number, instance: number) => file * f.instances + instance,
  /** The key of the file whose slot is `g`. */
  keyOf: (g: number) => f.keyOf[g],
  /** The HLOD 0 cell slot the file whose slot is `g` lies in, -1 for none. */
  cellOf: (g: number) => f.cellOf[g],
  /** The slot of file `file` of instance `instance`, -1 while no placement lies in it. */
  slotIn: (instance: number, file: number) => slotAt(f, instance, file) ?? -1,
  /** Whether file `file` of instance `instance` is shown as its main cell. */
  shownIn(instance: number, file: number) {
    const g = slotAt(f, instance, file)
    return g !== undefined && f.shown[g] === 1
  },
  /** Whether the file whose slot is `g` is wished and loaded, and not shown: held back. */
  pending: (g: number) => f.shown[g] === 0 && wishedIn(f, g) && loadedIn(f, g),
  /** Each slot held back at the last sync, told to `visit`. */
  heldSlots(visit: (g: number) => void) {
    for (const g of f.heldBack) visit(g)
  },
  /** Each placement of the file whose slot is `g`, told to `visit`. */
  placementsIn: (g: number, visit: (w: number) => void) => f.list.each(g, visit),
  open: (key: number) => openSlot(f, key),
  close: (g: number) => closeSlot(f, g),
})

/** What moves a file's counts: its placements (`count`, `join`, `part`) and its rows waiting for a
 *  root (`wait`). */
const fileCounts = (f: Files) => ({
  /** Slot `g`'s counts moved by `placements` placements, `wished` of them saying their main cell
   *  is wished, `missing` without their roots resident. */
  count: (g: number, placements: number, wished: number, missing: number) =>
    countSlot(f, g, placements, wished, missing),
  /** Placement `w`, lying in HLOD 0 cell slot `at`, joins slot `g`'s file (`joinSlot`). */
  join: (g: number, w: number, at: number, wished: number, missing: number) =>
    joinSlot(f, g, w, at, wished, missing),
  /** Placement `w` leaves slot `g`'s file (`partSlot`). */
  part: (g: number, w: number, wished: number, missing: number) =>
    partSlot(f, g, w, wished, missing),
  /** `by` rows of the file `key` names wait for their root, or no more. */
  wait: (key: number, by: number) => waitIn(f, key, by),
})

/** The files of `instances` instances of the world DAG, their words in `words`, one slot per
 *  placement slot. */
export function createWorldFiles(words: Uint32Array, instances: number, drawn: () => boolean) {
  const f = createFiles(words, instances, drawn)
  return {
    ...fileSlots(f),
    ...fileCounts(f),
    /** How many times a slot was taken or given back: what names one is stale once it moves. */
    get slotRevision() {
      return f.slotRevision
    },
    /** Every slot waiting switched, a slot `holds` names held back this sync — asked again at the
     *  next —, every slot when `all`; whether a word moved. */
    settle: (holds: (g: number) => boolean, all = false) => settleFiles(f, holds, all),
    /** Whether every file wished is shown as its main cell. */
    get shown() {
      return f.unshown.none
    },
    /** The words that moved, taken. */
    moved: f.moved,
    /** Bytes of its host tables. */
    get hostBytes() {
      return byteLengths(
        f.keyOf,
        f.cellOf,
        f.list,
        f.members,
        f.mains,
        f.uncovered,
        f.shown,
        f.unshown,
        f.marks,
        f.moved,
      )
    },
  }
}

export type WorldFiles = ReturnType<typeof createWorldFiles>
