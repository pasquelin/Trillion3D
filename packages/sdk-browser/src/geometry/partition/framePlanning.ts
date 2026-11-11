/**
 * THE PLAN OF A PARTITION'S FRAME (`cells.ts`): what a frame does with the cells its sources wish
 * once the view stands where it stands.
 *
 * The wishes are planned again — the sources set to the view and where the page's stand, the plan
 * made (`plan.ts`) — only once the view or a page's source moved or turned enough, or what shapes
 * the wishes moved (`streamingUpdate.ts`, `sourceSet.ts`); a frame between goes on with the last
 * plan, from the eye it was made from (`stood`). Whether the sources stand where the last plan saw
 * them is asked of the same key (`stale`). The HLOD actors off, no HLOD cell is held nor told; no
 * source asking the cells activated, the cut is told none is (`WorldCells.activated`). The placed
 * cells leave when the plan says; one whose main grid cell a source asking it activated wishes
 * draws its source meshes, another its HLOD 0 actor (`proxy`) — the cut drawing that actor while
 * its HLOD 0 cell is shown and activated (`CELL_TOLD.dormant`). Without a world DAG, nothing but
 * the rows decides: those of a cell no source activates, nor its HLOD 0 actor, rest
 * (`PlacedMesh.resting`). The HLOD cells follow the plan's HLOD 0 cells.
 *
 * Cost: what the plan costs on a frame that plans, O(placed cells) on one that does not move the
 * view.
 */
import type { WorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import type {
  PartitionGrid,
  TablePartition,
} from '../../../../sdk-core/src/scene/core/tablePartition.ts'
import type { WorldCells } from '../dag/worlds/worldCells.ts'
import type { createHlodCells } from '../hlod/hlodCells.ts'
import type { HlodPulls } from '../hlod/hlodPulls.ts'
import type { createCellPlacements } from './placements.ts'
import type { createCellPlan } from './plan.ts'
import type { createCellView } from './cellView.ts'
import type { CellIndex } from './cellIndex.ts'
import type { SourceRecord, SourceView } from './sourceFeed.ts'
import type { SourceSet } from './sourceSet.ts'
import { aimOf } from './sourceShape.ts'
import { createStreamingUpdate } from './streamingUpdate.ts'

/** The cells of the main grid sources that only load activate: none. */
const NOT_ACTIVATED: ReadonlyMap<number, ArrayLike<number>> = new Map()

/** What a frame's plan works on. */
type Parts = {
  streaming: WorldStreaming
  scheme: TablePartition['scheme']
  source: SourceSet
  index: Pick<CellIndex, 'cell'>
  plan: ReturnType<typeof createCellPlan>
  pulled: Pick<HlodPulls, 'update'>
  hlod: Pick<ReturnType<typeof createHlodCells>, 'close' | 'follow' | 'visible'>
  rows: Pick<ReturnType<typeof createCellPlacements>, 'leave' | 'proxy' | 'resting' | 'activate'>
  held: ReadonlyMap<number, unknown>
  grids: readonly PartitionGrid[]
  failed: (url: string) => boolean
}

/** The plan of the frames of a partition made of `parts`. */
export function createFramePlanning(parts: Parts) {
  const { streaming, source, index, plan, pulled, hlod, rows, held, grids, failed } = parts
  /** The cells of the main grid the sources activate, of `activated` those the plan wished: none
   *  while none asks it, so none holds the images back. */
  const activatedOf = (activated: ReadonlyMap<number, ArrayLike<number>>) =>
    source.activating ? activated : NOT_ACTIVATED
  /** Whether the HLOD 0 cell of cell `cell` is wished by a source that asks it activated: its
   *  HLOD 0 actor — the same rows — stands for it. */
  const standsIn = (planned: ReturnType<typeof plan.plan>, cell: number) => {
    const leaf = index.cell(cell).hlod
    return !!leaf && !!planned.leaves.get(leaf[0])?.activated
  }
  /** Whether cell `cell` of the plan `planned` — of a wished main cell, or placed for an HLOD 0
   *  cell met — rests: no source activates it, nor does its HLOD 0 actor stand for it. */
  const rests = (planned: ReturnType<typeof plan.plan>, cell: number) =>
    !planned.activated.has(cell) && !standsIn(planned, cell)
  /** Without a world DAG (`cut`), a cell the plan may place that no source activates — its main
   *  cell activated by none, as the reference's cells to load (`GetStreamingCells`), nor its HLOD 0
   *  actor standing for it — rests: placed, its place kept, drawing nothing, drawn again once one
   *  does; one placed later in the frame rests from its placing on. With one, the cut draws each as
   *  its words say (`proxy`, `CELL_TOLD.dormant`): none rests. Nothing is read while the sources do
   *  not split and none rests. */
  const rest = (planned: ReturnType<typeof plan.plan>, cut: boolean) => {
    const { resting } = rows
    const { main, activated, leaves } = planned
    const split = activated !== main
    if ((cut || !split) && !resting.size) return
    resting.clear()
    if (!cut && split) {
      for (const cell of main.keys()) if (rests(planned, cell)) resting.add(cell)
      for (const leaf of leaves.values())
        for (const cell of leaf.cells) if (rests(planned, cell)) resting.add(cell)
    }
    for (const cell of held.keys()) rows.activate(cell, !resting.has(cell))
  }
  const update = createStreamingUpdate(streaming, parts.scheme)
  /** Whether the HLOD actors were on, the eye the last plan was made from, and whether a world DAG
   *  drew the cells at the last frame (`rest`). */
  let hlodOn = true,
    stood: ArrayLike<number> = [0, 0, 0],
    drawnByCut = false
  const aiming = [0, 0, 0]
  return {
    /** The plan of the frame of the view `local` (`createCellView`) at `eye` looking along `axis` in
     *  the world, the cut's world cells `cells` — none without a world DAG — drawing instance
     *  `instance`, `initial` while the initial load runs: the plan, the placed cells that leave
     *  given back to their rows. */
    run(
      local: ReturnType<ReturnType<typeof createCellView>>,
      eye: ArrayLike<number>,
      axis: ArrayLike<number> | undefined,
      cells: WorldCells | undefined,
      instance: number,
      initial: boolean,
    ) {
      // A page's source that moved enough, or the sources changed, stale the plan as a moved
      // frame does (`SourceSet.moves`).
      const again = update.due(eye, axis, local.aim, local.moves + source.moves, initial)
      if (again) source.set((stood = local.eye), local.axis, local.heading, local.velocity)
      pulled.update()
      // The HLOD actors off, no HLOD cell is held nor told, every file streams on the main grid.
      if (hlodOn && !streaming.hlod) hlod.close()
      hlodOn = streaming.hlod
      cells?.hlodEnabled(hlodOn)
      cells?.activated(source.activating)
      const leaves = hlodOn && cells ? hlod : undefined
      const planned = again ? plan.plan(stood, grids, held, failed, leaves, hlodOn) : plan.replay()
      for (const cell of planned.leave) rows.leave(cell)
      if (again) {
        // A placed cell whose main grid cell a source asking it activated wishes draws its source
        // meshes, another its HLOD 0 actor: the same rows, told apart in the HLOD view (`proxy`).
        const lit = activatedOf(planned.activated)
        for (const cell of held.keys()) rows.proxy(cell, !lit.has(cell))
      }
      // Which rows rest, once the plan moved or a world DAG came to draw the cells or left them.
      if (again || drawnByCut !== !!cells) rest(planned, (drawnByCut = !!cells))
      if (hlodOn) hlod.follow(planned.leaves, stood, instance)
      return planned
    },
    /** Whether the HLOD actors were on at the last frame. */
    get hlodOn() {
      return hlodOn
    },
    /** The eye the last plan was made from. */
    get stood() {
      return stood
    },
    /** The cells of the main grid the sources activate, `activated` of those the plan wished:
     *  none while none asks it, so none holds the images back. */
    activated: activatedOf,
    /** Whether what the last frame planned for is not what the sources wish now, under the settings
     *  `settings` as a frame would stream by them: the page's sources `records` — every one, and
     *  the camera, while it is a source, standing at `view` in the world, when none are given —
     *  cut as the update cuts a frame (`StreamingUpdate.stale`, `SourceSet.stale`). */
    stale(
      settings: WorldStreaming,
      records: readonly SourceRecord[] | undefined,
      view: SourceView | undefined,
    ) {
      const camera = !records && source.cameraOn ? view : undefined
      const aim = camera && aimOf(camera.axis, camera.up, aiming)
      return (
        update.stale(settings, camera?.eye, camera?.axis, aim) || source.stale(records, settings)
      )
    },
    /** The frame ends, leaving work (`busy`) or none (`StreamingUpdate.end`). */
    end: update.end,
    /** The next frame's update runs, the view's wishes lost (`StreamingUpdate.reset`). */
    reset: update.reset,
  }
}
