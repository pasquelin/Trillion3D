/**
 * WHETHER A PARTITION'S PLACEMENT STREAMED WHAT ITS SOURCES WISH, as its last frame left it
 * (`cells.ts`, `streamed`): the reference's `UWorldPartitionSubsystem::IsStreamingCompleted`, for
 * every source or for a page's own (`IWorldPartitionStreamingSourceProvider`). Its sources as the
 * world holds them now must be those the frame read (`revision`), and they, the settings and the
 * scene's root must stand where that frame saw them, as its update cuts a move
 * (`FramePlanning.stale`, the update's own key): a source added, moved off, moved or written, a
 * setting written or the model moved since waits for a frame. Then every cell the sources tested
 * meet is in the state they ask: a cell file whose main grid cell one of them that asks it
 * activated meets shown as its main cell (`fileShows`) — placed, where those that meet it ask only
 * to load —; a wished HLOD 0 cell one meets with its files placed now, or one lost; a wished file
 * of no layer one meets placed, or refused for good; a cell above HLOD 0 one meets with its
 * children's actors held and read; and no page of the index the walk reached waits to open within
 * its reach of one of their eyes. A cell some other source wishes is not waited for. As the
 * reference skips the HLOD cells while they are off, the actors off wait for no actor. Of what
 * the cells hang in, the root's world alone is read again (`stands`), not a core parent's frame —
 * the reference reads its last update's sources again and asks no move since at all, ours the
 * stricter. With no quantization (`worldStreamingLocationQuantization` 0), a camera moved at each
 * tick before the query stands past the frame's key each time: never complete until it stands.
 *
 * Cost: O(cells the last plan met) a query; nothing a frame.
 */
import { boxGroundDistance } from '../../../../math/src/geometry/boxDistance.ts'
import type {
  PartitionGrid,
  TableCell,
} from '../../../../sdk-core/src/scene/core/tablePartition.ts'
import type { WorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import type { WorldCells } from '../dag/worlds/worldCells.ts'
import type { IndexPage } from './cellIndex.ts'
import type { CoarserPull } from './coarser.ts'
import type { LeafWish } from './plan.ts'
import { placedReach } from './reach.ts'
import type { SourceRecord, SourceView } from './sourceFeed.ts'
import type { SourceSet } from './sourceSet.ts'

/** A test of the bounds `bounds` at `at` of a grid: whether the sources asked meet them — a main
 *  grid's cell no HLOD 0 cell `covered` by its own range whatever level is forced
 *  (`StreamingSource.meets`). */
type Meets = (
  bounds: ArrayLike<number>,
  at: number,
  grid: PartitionGrid,
  covered?: boolean,
) => boolean
/** The test no bounds pass: no source asks the cells activated. */
const never: Meets = () => false

/** What the query reads of a placement as its last frame left it. */
export type StreamedState = {
  planned:
    | {
        main: ReadonlyMap<number, ArrayLike<number>>
        alone: ReadonlyMap<number, ArrayLike<number>>
        leaves: ReadonlyMap<
          number,
          LeafWish & { bounds: ArrayLike<number>; grid: number; cells: readonly number[] }
        >
        pages: readonly IndexPage[]
      }
    | undefined
  grids: readonly PartitionGrid[]
  pulls: readonly (CoarserPull | null)[]
  streaming: WorldStreaming
  source: SourceSet
  index: { cell(cell: number): TableCell }
  rows: { held: ReadonlyMap<number, unknown>; resting: ReadonlySet<number> }
  hlod: { streamed(meets: Meets): boolean }
  frame: { hidden?: boolean }
  /** The cut the last frame told, while its session lives. */
  blockedIn: WeakRef<WorldCells> | undefined
  instance: number
  planning: {
    stale(settings: WorldStreaming, records?: readonly SourceRecord[], view?: SourceView): boolean
  }
  /** Whether the scene's root stands where the last frame read it (`cellView.ts`). */
  view: { stands(): boolean }
}

/** Whether placed cell file `cell` of `z` shows, as the cut `cut` draws it — none without a world
 *  DAG —: shown as its main cell where the cut draws the world, else while its rows draw — the
 *  placement shown, the cell not resting (`PlacedMesh.resting`). What the cell events and the
 *  queries read. */
export const fileShows = (
  z: Pick<StreamedState, 'rows' | 'frame' | 'instance'>,
  cut: WorldCells | undefined,
  cell: number,
) =>
  cut
    ? cut.fileShown(z.instance, cell)
    : z.rows.held.has(cell) && !z.frame.hidden && !z.rows.resting.has(cell)

/** The sources a query tests: whether they meet the bounds of a grid's cell, whether one that asks
 *  the cells activated does, and — a page's own — their eyes and how far they reach on a grid;
 *  none, every page the walk reached waits for them. */
type Asked = {
  meets: Meets
  activates: Meets
  eyes?: readonly Float64Array[]
  farthest?: (grid: Pick<PartitionGrid, 'range' | 'level' | 'main'>) => number
}

/** Whether a page of the index the walk reached waits unopened within reach of the eyes `asked`
 *  names — any page when it names none —: a cell of it may lie within the farthest a placed cell
 *  lies from them (`placedReach`). */
function pageWaits(z: StreamedState, asked: Asked) {
  const { planned, grids, pulls } = z
  const waiting = planned!.pages.filter((page) => !page.body)
  if (!waiting.length || !asked.eyes) return waiting.length > 0
  const reach = placedReach(grids, { farthest: asked.farthest! }, pulls)
  for (const page of waiting)
    for (const eye of asked.eyes)
      if (boxGroundDistance(page.box, 0, eye[0], eye[2]) <= reach) return true
  return false
}

/** Whether each cell the sources `asked` meet is in the state they ask, and no page waits for
 *  them, a file whose read is refused for good (`failed`) waiting for nothing. */
function everyCell(z: StreamedState, asked: Asked, failed: (url: string) => boolean) {
  const { planned, grids, index, rows } = z
  if (!planned) return false
  const { meets, activates } = asked
  const cut = z.blockedIn?.deref()
  // A cell one of them activates shown; one they only load placed (`GetStreamingCells`). A file no
  // HLOD 0 cell covers is met as the plan met it: by its main grid's own range (`plan.ts`, `visit`).
  for (const [cell, square] of planned.main) {
    const record = index.cell(cell),
      grid = grids[record.main],
      covered = !!record.hlod
    if (!meets(square, 0, grid, covered)) continue
    const lit = activates(square, 0, grid, covered)
    if (!(lit ? fileShows(z, cut, cell) : rows.held.has(cell))) return false
  }
  // A wished HLOD 0 cell's files placed now, those the last plan met — a frame may place them after
  // its plan.
  for (const leaf of planned.leaves.values())
    if (leaf.wished && !leaf.lost && leaf.cells.some((cell) => !rows.held.has(cell)))
      if (meets(leaf.bounds, 0, grids[leaf.grid])) return false
  for (const [cell, square] of planned.alone) {
    const record = index.cell(cell)
    if (!rows.held.has(cell) && !failed(record.url))
      if (meets(square, 0, grids[record.main], !!record.hlod)) return false
  }
  if (z.streaming.hlod && !z.hlod.streamed(meets)) return false
  return !pageWaits(z, asked)
}

/**
 * Whether the placement `z` streamed what the world's sources `records` wish — every source its
 * last frame read, the camera's among them standing at `view` in the world, when none are given —,
 * the world's sources standing at `revision` and the settings at `settings`, a file whose read is
 * refused for good (`failed`) waiting for nothing. Sources, settings or a root that moved enough
 * since the frame — as its update cuts a move — are not what the frame streamed for: they wait for
 * one (`FramePlanning.stale`).
 */
export function cellsStreamed(
  z: StreamedState,
  revision: number,
  records: readonly SourceRecord[] | undefined,
  failed: (url: string) => boolean,
  view: SourceView | undefined,
  settings: WorldStreaming,
) {
  const { source } = z
  if (!Object.is(source.seen, revision)) return false
  if (z.planning.stale(settings, records, view) || !z.view.stands()) return false
  if (!records) {
    const activates = source.splits ? source.activates : source.activating ? source.meets : never
    return everyCell(z, { meets: source.meets, activates }, failed)
  }
  const asked = source.only(records)
  return !asked.eyes.length || everyCell(z, asked, failed)
}
