import type { Engine } from '../../session/engine/types.ts'
import { createSessionState, type SessionState } from './sessionState.ts'
import { createSessionFrame } from './sessionFrame.ts'
import { engineReads } from './sessionReads.ts'
import { createExplorerLifecycle } from '../../session/lifecycle.ts'
import { PAGES_LOADING } from '../loop/deviceAnswer.ts'
import { frameWaits } from '../../session/familyUse.ts'
import type { MeasuredWorldOptions } from '../../session/options.ts'
import type { ExplorerResources, PreparedExplorer } from '../../session/prepare.ts'
import type { ExplorerSession } from '../../session/session.ts'
import type { PartitionCells } from '../../geometry/partition/cells.ts'
import { createPageBarrier } from '../../session/pageBarrier.ts'

type Inputs = {
  prepared: PreparedExplorer
  /** The partitions the session opened with: its frame follows them (`createSessionFrame`). */
  partitions: readonly PartitionCells[]
  resources: ExplorerResources
  engine: Engine
}
type Frame = ReturnType<typeof createSessionFrame>

/** Whether another frame is wanted: a family or a read on its way, arrivals queued, the engine's
 *  own work, or cells placed by the frames after their read, camera still or not. */
function pendingFrameOf(
  options: MeasuredWorldOptions,
  state: SessionState,
  engine: Engine,
  { streaming, followCells }: Pick<Frame, 'streaming' | 'followCells'>,
) {
  return async () => {
    // A frame that waited for a family on its way is drawn once it has arrived.
    const families = frameWaits(options)
    const loading = streaming.pending()
    // The engine's feedback asked at the frame's submit, beside the arrivals: it answers for this
    // frame's GPU work, never for a frame drawn while they load (`FRAMES_IN_FLIGHT`).
    const asked = engine.pendingFrame()
    const pending =
      families || loading ? (await Promise.all([families, loading, asked]))[2] : await asked
    if (state.disposed) return false
    const cells = await followCells?.pending()
    const arriving = !!families || !!loading
    return arriving || streaming.arrivals.pending > 0 || !!pending || !!cells
  }
}

export function createSessionRuntime(session: ExplorerSession, inputs: Inputs) {
  const { canvas, options, metadata, scope, signal } = session
  const { prepared, resources, engine } = inputs
  const { source, pageSources, viewport, context, camera, center, bounds, radius } = prepared
  const { gpuDevice } = resources
  const host = createSessionState(prepared, options.drawing !== false, signal)
  const { state, ownedControls, lookAtTarget, check, setPose } = host
  const frame = createSessionFrame(session, {
    ...{ prepared, host, engine },
    partitions: inputs.partitions,
  })
  const { render, live, profiler, streaming, partitionsJoin } = frame
  const barrier = createPageBarrier()
  const { dispose, flush, awaitPages } = createExplorerLifecycle(session, {
    ...{ check, state, gpuDevice, profiler, ownedControls, streaming, engine, source, camera },
    ...{ streamer: pageSources.streamer, barrier },
  })
  return {
    ...{ options, camera, center, bounds, metadata, canvas, render, live, gpuDevice, dispose },
    setPose,
    ...{ awaitPages, flush, check, scope, viewport, context, lookAtTarget, radius, ownedControls },
    ...{ profiler, state, partitionsJoin },
    /** The session's one engine, the WebGPU page raster. */
    engine,
    /** What the next frame waits for — the families it draws with on their way, a wait for pages
     *  drawing its images, a capture drawing aside (`Engine.captureDrawing`) —, `undefined` once
     *  nothing is: a frame that waits is neither drawn nor stepped (`familyUse.ts`), a page's
     *  `render()` meanwhile drawn once it can, never refused. */
    frameWaits: () => frameWaits(options, barrier) ?? engine.captureDrawing(),
    /** What is on its way to its images, in words, empty with nothing: its engine's
     *  (`Engine.onItsWay`), the pages a wait for them reads, then the images a wait for pages draws behind the barrier, which are no
     *  frame of the world's. A pure read: it starts no family, as `frameWaits` does. */
    onItsWay: () => {
      const words = engine.onItsWay()
      if (pageSources.streamer.stats().loading && !words.includes(PAGES_LOADING))
        words.push(PAGES_LOADING)
      if (barrier.running) words.push('the images of a wait for its pages')
      return words
    },
    pendingFrame: pendingFrameOf(options, state, engine, frame),
    ...engineReads(engine, check, camera),
    setDiagnostic: (mode: SessionState['diagnostic']) => {
      state.diagnostic = mode
    },
    setHlodCell: (view: SessionState['hlodCell']) => {
      state.hlodCell = view
    },
    /** Its frames draw their image from the next, or are lived without one
     *  (`SessionState.drawing`). */
    setDrawing: (on: boolean) => {
      state.drawing = on
    },
  }
}

/** What the session runtime hands the public API: one alias types both ends. */
export type SessionRuntime = ReturnType<typeof createSessionRuntime>
