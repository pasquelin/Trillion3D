import { cpuNow, msSince } from '../../diagnostic/time/stopwatch.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { PAGE_REQUEST_BATCH } from '../../session/engine/common.ts'
import type { Engine } from '../../session/engine/types.ts'
import type { ViewCamera } from '../../camera/world.ts'
import type { PageStreaming } from '../../geometry/streaming/pageStreamer.ts'
import type { createExplorerStreaming } from '../../scene/drive/streaming.ts'

/** What the pages asked read (`createPageAsks`). */
type PageAsks = {
  streamer: PageStreaming
  streaming: ReturnType<typeof createExplorerStreaming>
  engine: Engine
}

type Inputs = Omit<PageAsks, 'streaming'> & {
  camera: ViewCamera
  /** The pages the frame still lacks asked after its image (`createPageAsks`). */
  askPages: () => void
  /** The CPU bytes the engine's host tables and the world roots hold now. */
  hostBytes: () => number
  /** The views beside the main one, drawn after its image (`world.addView`). */
  drawViews?: (refreshMs: number | null) => void
}

/**
 * The pages the engine still lacks, asked: those its root cover waits for, then those its last cut
 * lacks (`Engine.pendingUrls`). Per-frame budget on requests: on a cold cache the missing list
 * counts the pages of the whole city. The list is ordered by priority — the most costly miss first —
 * so the head is enough; the rest leaves on the next frame, shorter by what just arrived. A page held
 * or failed for good does not consume the batch and therefore never blocks those that follow. One
 * asker holds the reads (`streaming.ask`): a page still lacked keeps its read, never re-asked. What
 * a drawn frame asks after its image, and a frame lived without one (`./render.ts`, `live`).
 */
export function createPageAsks({ streamer, streaming, engine }: PageAsks) {
  return () => {
    const missing = engine.pendingUrls()
    streaming.queueCached(missing)
    // A list only where a page is asked: a frame that lacks none, or none not yet read, makes none.
    let head: string[] | undefined
    for (let i = 0; i < missing.length && (head?.length ?? 0) < PAGE_REQUEST_BATCH; i++)
      if (!streamer.has(missing[i]) && !streamer.failed(missing[i])) (head ??= []).push(missing[i])
    streaming.ask(head ?? NO_PAGES)
  }
}

/** The head a frame that asks no page hands the asker, held once. */
const NO_PAGES: readonly string[] = []

/**
 * One frame of the engine: it draws and presents its own surface, then the pages it still lacks
 * are asked for (`createPageAsks`), the ones it reads are retained, and the host tables its view
 * sized are reserved off the page cache. The engine times its own passes; a frame whose visible
 * pages exceed the resident budget is refused by name (`PAGE_BUDGET`).
 */
export function createDrawFrame(inputs: Inputs) {
  const { camera, streamer, engine, askPages, hostBytes, drawViews } = inputs
  return () => {
    engine.render(camera)
    // Their cuts join the residency's union before the pages the frame lacks are asked. A frame
    // asked while a capture draws aside draws nothing, its views kept with its main image and owed
    // with it (`captureDrawing`), never drawn into the capture's view nor refused.
    if (!engine.captureDrawing()) drawViews?.(engine.refreshMs())
    const renderEnd = cpuNow()
    askPages()
    const pendingEnd = cpuNow()
    // The pages the view reads pinned through its request-rank difference.
    streamer.retainRanks(engine.retainedRanks())
    streamer.reserve(hostBytes())
    engine.cpuStep('pendingMs', pendingEnd - renderEnd)
    engine.cpuStep('retainMs', msSince(pendingEnd))
    // The engine draws into the page canvas: the frame closes here, where the bounds the host
    // just sampled still belong to it.
    engine.cpuFrameEnd()
    if (engine.overBudget)
      throw new EngineError('PAGE_BUDGET', 'Visible pages exceed the resident budget')
  }
}
