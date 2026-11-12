/**
 * EACH CELL A PARTITION'S PLACEMENT LOADS, SHOWS, HIDES OR LETS GO, TOLD WHILE A PAGE LISTENS
 * (`world.partition()`, `onCell`): the reference's runtime cell states (`UWorldPartitionRuntimeCell`,
 * loaded and activated) and its level streaming's `OnLevelShown` and `OnLevelHidden`, which here
 * differ: a cell file is placed (`loaded`) before the cut shows it as its main cell (`shown`), and
 * a placed one hides while its HLOD 0 actor stands for it; an HLOD actor is held and read
 * (`loaded`) before it draws for the cell it stands for (`shown`), and hides while that cell shows.
 *
 * A frame that hears a listener (`frame`) compares what each placed file and each loaded actor is
 * with what was told of it, and tells the change: `loaded`, then `shown`; `hidden`, then `unloaded`.
 * A cell told is kept with what the event names (`StreamingCellEvent`), so its last word names it
 * once its record left the index. A listener added later hears every cell loaded and shown then;
 * with none, nothing is compared, kept nor made (`clear`). A placement closed tells each of its
 * cells hidden and unloaded (`close`).
 *
 * Cost: none while no listener hears; O(placed files + loaded actors) a frame otherwise.
 */
import type { TableCell } from '../../../../sdk-core/src/scene/core/tablePartition.ts'
import { BOX_VALUES } from '../../../../math/src/geometry/box.ts'

/** What a cell event says of a cell (`StreamingCellEvent.state`). */
export type StreamingCellState = 'loaded' | 'unloaded' | 'shown' | 'hidden'

/**
 * A cell of a partitioned model that loaded, showed, hid or was let go (`WorldPartition.onCell`).
 * A `cell` is a cell file of a main grid — its objects, placed on rows —; an `hlod` cell is the
 * HLOD actor standing for a cell of the chain, held while its parent cell loads.
 */
export type StreamingCellEvent<Model = object> = {
  /** The model whose cell it is: the one `scene.load` gave, or a placement of it. */
  readonly model: Model
  /** Whether the cell loaded, unloaded, showed or hid (`StreamingCellState`). */
  readonly state: StreamingCellState
  /** `'cell'` for a cell file of a main grid, `'hlod'` for the HLOD actor standing for a cell. */
  readonly kind: 'cell' | 'hlod'
  /** Its rank: a cell file's in the partition (`HlodCellInfo.objects`' cells), an HLOD cell's in
   *  the chain (`world.diagnostic.hlodCell`). */
  readonly cell: number
  /** The rank of its grid among the model's (`WorldPartition.grids`): a cell file's main grid, the
   *  grid of the cell an actor stands for. */
  readonly grid: number
  /** The level of its cell on its grid, 0 the finest. */
  readonly level: number
  /** Its cell's coordinates on its grid, `[level, x, z]` (`[level, x, y, z]` on a grid that does
   *  not lie flat, as the compile writes them); `null` for an HLOD cell, which the chain names by
   *  its rank alone. */
  readonly coordinates: readonly number[] | null
  /** The bounds its cell streams by, `[minX, minY, minZ, maxX, maxY, maxZ]` in metres of the
   *  model's frame, at the poses its file declares. */
  readonly bounds: readonly number[]
}

/** What an event names of a cell, kept from its first word. */
type Named = Omit<StreamingCellEvent, 'model' | 'state'>
/** A cell told: what it names, and whether it was told shown. */
type Told = { named: Named; shown: boolean }
/** Whoever hears a placement's events (`PartitionFeed.tell`). */
type Tell = (event: Omit<StreamingCellEvent, 'model'>, placement: object) => void

/** What a frame reads of a placement: its placed files, their records and whether the cut shows
 *  each; its loaded actors and whether each is read and drawn, the chain they stand in. */
export type CellStates = {
  held: ReadonlyMap<number, unknown>
  record(cell: number): TableCell
  shown(cell: number): boolean
  actors: ReadonlySet<number>
  landed(cell: number): boolean
  draws(cell: number): boolean
  chain?: { grid: ArrayLike<number>; rung: ArrayLike<number>; bounds: ArrayLike<number> }
}

const fileNamed = (cell: number, record: TableCell): Named => ({
  kind: 'cell',
  cell,
  grid: record.main,
  level: record.grid[0],
  coordinates: record.grid,
  bounds: record.bounds,
})

const actorNamed = (cell: number, chain: NonNullable<CellStates['chain']>): Named => ({
  kind: 'hlod',
  cell,
  grid: chain.grid[cell],
  level: chain.rung[cell],
  coordinates: null,
  bounds: Array.from({ length: BOX_VALUES }, (_, k) => chain.bounds[BOX_VALUES * cell + k]),
})

/** What a placement told of its cells — its files and its actors, by cell —, the states its last
 *  frame read, and what each kind of cell stays told by, made once: a frame that hears a listener
 *  makes no function a cell. */
type Events = {
  placement: object
  files: Map<number, Told>
  actors: Map<number, Told>
  now: CellStates | undefined
  fileStays: (cell: number) => boolean
  actorStays: (cell: number) => boolean
}

/** What no cell stays told by: a close. */
const gone = () => false

const say = (e: Events, tell: Tell, told: Told, state: StreamingCellState) =>
  tell({ ...told.named, state }, e.placement)

/** The cells of `told` that `still` keeps no more, told hidden if they were shown, and let go. */
function leave(e: Events, tell: Tell, told: Map<number, Told>, still: (cell: number) => boolean) {
  for (const [cell, one] of told) {
    if (still(cell)) continue
    if (one.shown) say(e, tell, one, 'hidden')
    say(e, tell, one, 'unloaded')
    told.delete(cell)
  }
}

/** `cell` told loaded, what `named` names of it kept: its first word. */
function enter(e: Events, tell: Tell, told: Map<number, Told>, cell: number, named: Named) {
  const one = { named, shown: false }
  told.set(cell, one)
  say(e, tell, one, 'loaded')
  return one
}

/** `one` told shown or hidden, as it moved. */
function turn(e: Events, tell: Tell, one: Told, shown: boolean) {
  if (one.shown === shown) return
  one.shown = shown
  say(e, tell, one, shown ? 'shown' : 'hidden')
}

/** The frame's word on each cell to `tell`, its states read from `states`: told loaded the first
 *  time, then shown or hidden as it moved; let go once it is no more. */
function frameEvents(e: Events, tell: Tell, states: CellStates) {
  const { files, actors } = e,
    { held, chain } = states
  e.now = states
  leave(e, tell, files, e.fileStays)
  for (const cell of held.keys()) {
    const one = files.get(cell) ?? enter(e, tell, files, cell, fileNamed(cell, states.record(cell)))
    turn(e, tell, one, states.shown(cell))
  }
  leave(e, tell, actors, e.actorStays)
  if (!chain) return
  for (const cell of states.actors) {
    if (!states.landed(cell)) continue
    const one = actors.get(cell) ?? enter(e, tell, actors, cell, actorNamed(cell, chain))
    turn(e, tell, one, states.draws(cell))
  }
}

/** What a placement told of its cells, and its telling. */
export function createCellEvents(placement: object) {
  const e: Events = {
    placement,
    files: new Map(),
    actors: new Map(),
    now: undefined,
    fileStays: (cell) => e.now!.held.has(cell),
    actorStays: (cell) => e.now!.actors.has(cell) && e.now!.landed(cell),
  }
  const { files, actors } = e
  return {
    /** The frame's word on each cell to `tell`, its states read from `states` (`frameEvents`). */
    frame: (tell: Tell, states: CellStates) => frameEvents(e, tell, states),
    /** Every cell told let go: hidden if it was shown, then unloaded. */
    close(tell: Tell) {
      leave(e, tell, files, gone)
      leave(e, tell, actors, gone)
    },
    /** What was told said again to `tell` alone, as it stands: each cell loaded, then shown if it
     *  is — a listener added after the cells hears them as a listener there from the start did. */
    replay(tell: Tell) {
      for (const told of [files, actors])
        for (const one of told.values()) {
          say(e, tell, one, 'loaded')
          if (one.shown) say(e, tell, one, 'shown')
        }
    },
    /** No listener hears: what was told is forgotten. */
    clear() {
      files.clear()
      actors.clear()
    },
    /** Whether a cell was told and not let go. */
    get told() {
      return files.size + actors.size > 0
    },
  }
}
