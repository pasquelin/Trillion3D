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

/** What a placement told of its cells, and its telling. */
export function createCellEvents(placement: object) {
  const files = new Map<number, Told>(),
    actors = new Map<number, Told>()
  const say = (tell: Tell, told: Told, state: StreamingCellState) =>
    tell({ ...told.named, state }, placement)
  /** The cells of `told` that `still` keeps no more, told hidden if they were shown, and let go. */
  const leave = (tell: Tell, told: Map<number, Told>, still: (cell: number) => boolean) => {
    for (const [cell, one] of told) {
      if (still(cell)) continue
      if (one.shown) say(tell, one, 'hidden')
      say(tell, one, 'unloaded')
      told.delete(cell)
    }
  }
  /** `cell` as it is now: told loaded the first time, then shown or hidden as it moved. */
  const follow = (
    tell: Tell,
    told: Map<number, Told>,
    cell: number,
    named: () => Named,
    shown: boolean,
  ) => {
    let one = told.get(cell)
    if (!one) {
      told.set(cell, (one = { named: named(), shown: false }))
      say(tell, one, 'loaded')
    }
    if (one.shown === shown) return
    one.shown = shown
    say(tell, one, shown ? 'shown' : 'hidden')
  }
  return {
    /** The frame's word on each cell to `tell`, its states read from `states`. */
    frame(tell: Tell, states: CellStates) {
      const { held, chain } = states
      leave(tell, files, (cell) => held.has(cell))
      for (const cell of held.keys())
        follow(tell, files, cell, () => fileNamed(cell, states.record(cell)), states.shown(cell))
      leave(tell, actors, (cell) => states.actors.has(cell) && states.landed(cell))
      if (!chain) return
      for (const cell of states.actors)
        if (states.landed(cell))
          follow(tell, actors, cell, () => actorNamed(cell, chain), states.draws(cell))
    },
    /** Every cell told let go: hidden if it was shown, then unloaded. */
    close(tell: Tell) {
      leave(tell, files, () => false)
      leave(tell, actors, () => false)
    },
    /** What was told said again to `tell` alone, as it stands: each cell loaded, then shown if it
     *  is — a listener added after the cells hears them as a listener there from the start did. */
    replay(tell: Tell) {
      for (const told of [files, actors])
        for (const one of told.values()) {
          say(tell, one, 'loaded')
          if (one.shown) say(tell, one, 'shown')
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
