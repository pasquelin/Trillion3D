import { cpuNow, msSince } from '../../diagnostic/time/stopwatch.ts'
import type { CameraPose } from '../../../../sdk-core/src/contracts/base.ts'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import { emitExplorerFrameDiagnostic } from '../../diagnostic/world/frameDiagnostic.ts'
import { debugMode } from '../../session/host/debugMode.ts'
import type { Engine } from '../../session/engine/types.ts'
import type { SessionState } from './sessionState.ts'
import type { ExplorerSession } from '../../session/session.ts'
import type { createExplorerStreaming } from '../../scene/drive/streaming.ts'
import type { FrameClock } from '../../geometry/integration/frameBudget.ts'
import type { PageStreaming } from '../../geometry/streaming/pageStreamer.ts'
import type { EngineProfiler } from '../../diagnostic/time/telemetry.ts'

type Inputs = {
  check: () => void
  /** Places the cells of a partitioned scene the camera now needs, before the frame draws. */
  followCells: (() => void) | null
  /** The page's guides: those that follow a node are moved to it, before the frame draws. */
  guides?: { follow(): void }
  state: SessionState
  engine: Engine
  lookAtTarget: { x: number; y: number; z: number }
  setPose: (pose: CameraPose) => void
  streaming: ReturnType<typeof createExplorerStreaming>
  /** The frame's one integration budget, opened before the cells and the arrivals spend it. */
  frameBudget: FrameClock
  drawFrame: () => void
  /** The pages the engine still lacks asked, as a drawn frame asks them after its image
   *  (`./draw.ts`, `createPageAsks`). */
  askPages: () => void
  /** Fills the frame's metrics; returns the queue's numbers it read (`streamer.stats()`). */
  fillMetrics: () => ReturnType<PageStreaming['stats']>
  metricsScratch: FrameMetrics
  profiler: EngineProfiler
  pageIdByUrl: Map<string, number>
  streamer: PageStreaming
}

/** The `ExplorerSession` fields the frame render actually reads — narrower than the full
 *  session so a caller can supply a session slice instead of every field it never touches. */
type ExplorerRenderSession = Pick<ExplorerSession, 'scope' | 'diagnosticChannel' | 'diagnose'>

/**
 * The session's frame (`render`) and the frame it lives without its image (`live`). `render`: the
 * pose, the guides that follow a node, the frame's streaming, the engine's draw — main view and the
 * views beside it —, its metrics and its diagnostic. `live`, a frame of a session that does not draw
 * (`SessionState.drawing`): the frame's streaming as `render` runs it, the pages the engine still
 * lacks asked, the image still waiting for its slot put on the canvas and the programs its next
 * image binds asked (`Engine.foreseeImage`): no image drawn, no view — the pages that land are
 * installed, as ever —, no frame counted, no metrics; what the loop's frame is while its page covers
 * the canvas.
 */
export function createExplorerRender(session: ExplorerRenderSession, inputs: Inputs) {
  const { scope, diagnosticChannel, diagnose } = session
  const { check, followCells, guides, state, engine, lookAtTarget, setPose } = inputs
  const { streaming, frameBudget, drawFrame, fillMetrics, metricsScratch, profiler } = inputs
  // When the last frame's drain of the arrivals began, in its slot `[0]`: what `render` times it
  // from, written in place, never a number a call returns.
  const drained = new Float64Array(1)
  // One integration budget per frame: the cells placed, then the arrivals drained, both outside the
  // frame they would have lengthened; the engine's row records spend what is left.
  const streamFrame = () => {
    frameBudget.open()
    try {
      followCells?.()
      drained[0] = cpuNow()
      streaming.arrivals.drain()
    } finally {
      frameBudget.pause() // balanced on every path: the engine's own work spends none of it
    }
  }
  const render = (pose?: CameraPose): FrameMetrics => {
    check()
    const frameNumber = ++state.frame
    const start = cpuNow()
    // The world was stepped just before (`beforeFrame`): its image's delays are read from here.
    engine.frameStepped(start)
    if (pose) setPose(pose)
    guides?.follow() // no integration: it spends none of the budget
    streamFrame()
    engine.cpuStep('arrivalsMs', msSince(drained[0]))
    // The engine draws and presents its own surface; an error is the caller's, never hidden.
    drawFrame()
    const stream = fillMetrics()
    const frameEnd = cpuNow()
    metricsScratch.cpuFrameMs = frameEnd - start
    engine.frameCpuMs(metricsScratch.cpuFrameMs)
    if (debugMode()) profiler.record(metricsScratch) // the frame report is a debug tool
    const { pageIdByUrl, streamer } = inputs
    emitExplorerFrameDiagnostic({
      diagnosticChannel,
      engine,
      lookAtTarget,
      metricsScratch,
      pageIdByUrl,
      streamer,
      stream,
      scope,
      frameNumber,
      diagnose,
    })
    return metricsScratch
  }
  const live = () => {
    check()
    streamFrame()
    inputs.askPages()
    engine.foreseeImage()
  }
  return { render, live }
}
