import { cpuNow, msSince } from '../../diagnostic/time/stopwatch.ts'
import { createGpuDagSelection } from '../../geometry/dag/selection/selection.ts'
import { packDagSelection } from '../../geometry/dag/pack/pack.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import { linkWorldCells } from './worldRoot.ts'
import { openCapacity, type DagCapacity } from '../../geometry/dag/pack/packCapacity.ts'
import { growing } from '../../placement/growth/growthOf.ts'
import { MATRIX_VALUES } from '../../../../math/src/batch/strides.ts'
import type { GpuSelection } from '../../gpu/core/selection.ts'
import type { Renumbering } from '../../placement/ranks/rankMap.ts'
import { rootsOnGpu } from '../../placement/roots/rootPasses.ts'
import { deriveEveryRoot } from '../../placement/roots/rootMoves.ts'
import { admitCutTables } from './targetFunding.ts'
import { log } from '../../diagnostic/events/log.ts'
import { cutListCaps } from '../../geometry/dag/lists/cutListCaps.ts'
import { requestBounds } from '../../geometry/dag/lists/requestSize.ts'
import { writeRootWords } from '../../placement/webgpuPlacements.ts'

/**
 * The GPU cut, the engine's one cut (#1483): one thread per cluster, each with its own error band.
 * The clusters it draws are a list it writes each frame, sized by what the view asks
 * (`../../geometry/dag/visible/visibleGrowth.ts`), so nothing grows with the placements (#1232). A
 * device that cannot hold it refuses the scene by name: nothing else would draw it. `step` is prepare's, which a close or a loss stops.
 *
 * It keeps room past the roots for what joins the session while it runs (`openCapacity`): those
 * roots join it in place, in the image that follows their join. The room is an advance, not a
 * need: a device that cannot hold the cut with it opens on the roots alone. A session opened on no
 * root draws no cut: the one made over none waits beside it (`GrowthInFlight.spare`), and the first
 * roots that join take its room (`../../placement/growth/grownCutStart.ts`); refused, the first
 * join makes one.
 */
export async function prepareGpuCut(
  rt: WebgpuPagesRuntime,
  gpuDevice: GPUDevice,
  step: <T>(name: string, work: () => Promise<T>) => Promise<T>,
) {
  const { selectionRoots } = rt.layout
  const open = (capacity?: DagCapacity) =>
    step('GPU cut', () => createSessionCut(rt, gpuDevice, selectionRoots, capacity, true))
  let made = await open(openCapacity(selectionRoots))
  if (!selectionRoots.length) return void (made.cut && (growing(rt).spare = made.cut))
  if (!made.cut) made = await open()
  if (!made.cut) throw new Error(`GPU_SELECTION_REFUSED: ${made.refused}`)
  layOutWorlds(rt.layout, Math.max(1, selectionRoots.length, made.cut.worldCapacity))
  adoptCut(rt, made.cut)
}

/** The worlds the host sends a cut laid out for `placements` placements, those held kept: a growth
 *  into its room keeps them, one past it lays them out once more. */
export function layOutWorlds(layout: WebgpuPagesRuntime['layout'], placements: number) {
  const slots = placements * MATRIX_VALUES
  if (layout.worldUpdates.length === slots) return
  const worlds = new Float32Array(slots)
  worlds.set(layout.worldUpdates.subarray(0, Math.min(slots, layout.worldUpdates.length)))
  layout.worldUpdates = worlds
}

/** The session's GPU cut over `roots` — at open (`opening`), or beside the running one for a
 *  growth in place (`../../placement/growth/webgpuGrowth.ts`) —, at the `capacity` later growths
 *  append into, or why the device refused it, said by name. Before each of its cuts the roots'
 *  worlds, boxes and stretches are written on the GPU, and its placement tree's leaves from them
 *  (`rootsOnGpu`). */
export async function createSessionCut(
  rt: WebgpuPagesRuntime,
  gpuDevice: GPUDevice,
  roots: readonly ClusterRoot<PageRec>[],
  capacity?: DagCapacity,
  opening = false,
) {
  let refused = 'camera cut creation failed'
  // At open, each sub-step is prepare's step too: an opening that waits names the one it waits
  // in. A growth beside a running cut prepares nothing.
  const progress = opening
    ? (note: string) => rt.context.preparationStep?.(`GPU cut: ${note}`)
    : undefined
  progress?.('pack, at 0.0 s')
  const packStart = cpuNow()
  const packed = packDagSelection(roots, capacity)
  const pack = { step: 'pack', ms: Math.round(msSince(packStart)) }
  const cut = await createGpuDagSelection(gpuDevice, packed, {
    diagnosticGpuVariant: rt.context.diagnosticGpuVariant,
    onRefused: (reason, details) => {
      refused = reason
      rt.diag.engineDiagnostic('gpu-selection-refused', 'The device cannot hold the GPU cut', {
        kind: 'error',
        reason,
        ...details,
      })
    },
    roots: rootsOnGpu(rt),
    admit: (bytes) => admitCutTables(rt, bytes),
    progress,
    timed: ({ took, ms }) => reportCutSteps(rt, { took: [pack, ...took], ms: pack.ms + ms }),
    // Its lists at the session's caps, their warnings said as the engine's (`cutMaxNodes`, …), its
    // readout within the session's bounds (`streamingMinRequests`, `streamingMaxRequests`).
    lists: cutListCaps(rt.context),
    requests: requestBounds(rt.context),
    clipPlane: !!rt.setup.clipping,
    onListNote: (message, details) =>
      rt.diag.engineDiagnostic('gpu-cut-lists', message, { kind: 'warning', ...details }),
  })
  return { cut, refused }
}

/** A cut's making slower than a second is a wait a page notices: the console names what each
 *  sub-step took, as the diagnostics do for every making (`gpu-cut-steps`). */
const SLOW_CUT_MS = 1000

/** What each sub-step of a cut's making took (`cutSteps.ts`): said, and printed when slow. */
function reportCutSteps(
  rt: WebgpuPagesRuntime,
  made: { took: { step: string; ms: number }[]; ms: number },
) {
  rt.diag.engineDiagnostic('gpu-cut-steps', 'The GPU cut was made', {
    kind: 'preparation',
    ...made,
  })
  if (made.ms < SLOW_CUT_MS) return
  const steps = made.took.map(({ step, ms }) => `${step} ${ms} ms`).join(', ')
  log.warn(`GPU cut made in ${made.ms} ms: ${steps}`)
}

/**
 * `cut` becomes the session's, at open, for a growth or for a compaction of the ranks (`ranks`, the
 * placements it was packed over at their new ranks): THE ONE PLACE A CUT'S STATE IS MADE, a pure
 * function of the rows (#1618). Its words, every rank's, as its rows say them now
 * (`writeRootWords`) — packed from the roots as they stood when it was asked, a row parked, marked,
 * given distances or a group above its root meanwhile reached the running cut alone —; its worlds:
 * those of the placements the running cut held copied from it on the GPU, run by run, at their new
 * ranks (`takeWorldsOf`) — what it was last sent, the poses named since going up with the frame's
 * send, after the frame keeps the poses the last drawn one drew —, every other written from its row
 * (`writeRankWorlds`), never one its packing wrote trusted; the poses the last drawn frame drew,
 * which the velocity and the occlusion measure from, of the placements the running cut held
 * (`keepPosesOf`); the pool's residency, the pages given up for good with it (`flaggedPages`). All
 * of it written before the frame encodes its first dispatch, which never reads a world of none.
 * Each placement lies in the HLOD 0 cell its row lies in now (`linkWorldCells`). The old cut is let
 * go, and the cut stamped at the rows' epoch (`stampEpoch`). Cost, at the adoption alone: O(ranks)
 * words compared, a GPU copy a run of ranks kept and one CPU copy of their last sent worlds, the
 * added placements' worlds sent; none in a frame.
 */
export function adoptCut(rt: WebgpuPagesRuntime, cut: GpuSelection, ranks?: Renumbering) {
  const { run, layout } = rt,
    old = run.gpuSelection,
    roots = layout.selectionRoots
  linkWorldCells(cut, roots)
  const kept = old ? cut.takeWorldsOf(old, layout.worldUpdates, ranks) : 0
  if (old) cut.keepPosesOf(old, ranks)
  old?.dispose()
  run.gpuSelection = cut
  roots.forEach((root, rank) => writeRootWords(rt, cut, rank, root))
  writeRankWorlds(rt, cut, roots, kept)
  cut.updateResidency(layout.clusters.residency, layout.clusters.flaggedPages())
  // Its frame words were packed from the CPU's stretches: the GPU's are written into them again.
  deriveEveryRoot(rt)
  stampEpoch(run, cut, old)
}

/** `roots` from rank `first` on, appended into the running cut's room (`appendRoots`), rebuilt from
 *  their rows as an adoption rebuilds every rank (`adoptCut`): their words and worlds, the worlds the
 *  host sends holding theirs — a send before their next pose compares them as the cut holds them,
 *  never as zeros —; the cut stamped at the rows' epoch. */
export function adoptAppended(
  rt: WebgpuPagesRuntime,
  cut: GpuSelection,
  roots: readonly ClusterRoot<PageRec>[],
  first: number,
) {
  roots.forEach((root, k) => writeRootWords(rt, cut, first + k, root))
  writeRankWorlds(rt, cut, roots, 0, first)
  stampEpoch(rt.run, cut, cut)
}

/** The worlds of `roots[k]` for each `k` from `from`, placement `at + k`, written from their rows
 *  into the worlds the host sends and sent to `cut`, which compares them with those it holds: O(roots). */
function writeRankWorlds(
  rt: Pick<WebgpuPagesRuntime, 'layout'>,
  cut: GpuSelection,
  roots: readonly ClusterRoot<PageRec>[],
  from: number,
  at = 0,
) {
  const count = roots.length - from
  if (count <= 0) return
  const { worldUpdates } = rt.layout,
    named = new Int32Array(count)
  for (let k = 0; k < count; k++) {
    named[k] = at + from + k
    worldUpdates.set(roots[from + k].world.elements, named[k] * MATRIX_VALUES)
  }
  cut.updateWorlds(worldUpdates, named)
}

/** `cut` stamped at the rows' epoch, its words and worlds theirs: unless poses were named since the
 *  last send — the frame's send takes them, after the frame keeps the poses the last drawn one drew
 *  —, which leaves it at the epoch of the cut it took its worlds from, `from`. */
function stampEpoch(run: WebgpuPagesRuntime['run'], cut: GpuSelection, from?: GpuSelection) {
  cut.epoch = run.movedWorlds.count ? (from?.epoch ?? 0) : run.rowsEpoch
}
