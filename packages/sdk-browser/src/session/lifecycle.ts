import { awaitEnginePages } from './engine/awaitEnginePages.ts'
import { releasePageWorkers } from '../geometry/work/host.ts'
import { releasePageIntegration } from '../geometry/integration/host.ts'
import { disposeSource } from './disposeSource.ts'
import type { EngineContext, Engine } from './engine/types.ts'
import type { ViewCamera } from '../camera/world.ts'
import type { SessionState } from '../frame/schedule/sessionState.ts'
import type { ExplorerSession } from './session.ts'
import type { createExplorerStreaming } from '../scene/drive/streaming.ts'
import type { PageStreaming } from '../geometry/streaming/pageStreamer.ts'
import { retainHeldUrls } from '../geometry/streaming/hostRanks.ts'
import type { EngineProfiler } from '../diagnostic/time/telemetry.ts'
import type { JobProgress } from '../../../sdk-core/src/runtime/jobs/jobs.ts'
import type { PageBarrier } from './pageBarrier.ts'

/** How `awaitPages` waits: with or without a picture, and who hears the pages land. */
type PageWait = { image?: boolean; onProgress?: (event: JobProgress) => void }

type Inputs = {
  check: () => void
  state: SessionState
  gpuDevice?: GPUDevice
  profiler: EngineProfiler
  ownedControls: { dispose(): void }[]
  streamer: PageStreaming
  streaming: ReturnType<typeof createExplorerStreaming>
  engine: Engine
  source: EngineContext['source']
  camera: ViewCamera
  /** What the world's frames wait out while a wait draws its images (`pageBarrier.ts`). */
  barrier: PageBarrier
}

/** Frees what a session owns: the scene source unless the caller holds it, the device unless
 *  the caller handed it in. */
export function releaseOwned(
  session: ExplorerSession,
  owned: { source?: EngineContext['source']; gpuDevice?: GPUDevice },
) {
  if (owned.source && !session.callerOwned) disposeSource(owned.source)
  try {
    // A device the caller handed in is the caller's to destroy.
    if (owned.gpuDevice !== session.options.gpuDevice) owned.gpuDevice?.destroy()
  } catch {
    /* Device may already be lost. */
  }
}

/** Counts as landed, once, the pages the engine's view reads that the streamer holds, `missing`
 *  aside: resident already, through the watch's `hold`. A page read again later — the WebGPU
 *  residency uploading it — is not counted twice. */
function holdPages(
  engine: Engine,
  streamer: PageStreaming,
  missing: readonly string[],
  hold: (url: string) => void,
) {
  const lacking = new Set(missing)
  retainHeldUrls(streamer, engine.retainedRanks(), (url) => {
    if (!lacking.has(url) && streamer.has(url)) hold(url)
  })
}

/** The session's teardown: once, its owned controls, reads, workers, engine and resources. It
 *  returns the engine's release (`Engine.dispose`), which resolves once the engine gave back all it
 *  held — its session's handle swept included —, every later call the same one. */
function sessionDisposal(session: ExplorerSession, inputs: Inputs) {
  const { scope, diagnosticChannel, diagnose } = session
  const { state, profiler, ownedControls, streaming } = inputs
  let released: Promise<void> | void
  return () => {
    if (state.disposed) return released
    diagnose('dispose-start', 'MeasuredWorld disposal started', { kind: 'lifecycle', scope })
    diagnosticChannel.flushSync()
    state.disposed = true
    profiler.dispose()
    ownedControls.splice(0).forEach((control) => {
      try {
        control.dispose()
      } catch {
        /* Owned controls cannot block explorer teardown. */
      }
    })
    // A read cut short says why (#837), never "aborted without reason".
    streaming.stop()
    released = releaseHeld(session, inputs, () =>
      diagnose('dispose-complete', 'MeasuredWorld disposal completed', {
        kind: 'lifecycle',
        scope,
      }),
    )
    return released
  }
}

/**
 * THE ONE RELEASE OF WHAT A SESSION HOLDS — by its disposal, or by an opening that failed with what
 * it had made: its reads, the page workers and integration lane the opening configured, its
 * engine, what it owns, then its channel. `done` is said and the channel closes once the engine's
 * release settled, so what the engine's close says — what its teardown forgot
 * (`../frame/io/sessionSweep.ts`) — reaches the listener before `done`, the last word it hears.
 * It returns the engine's release.
 */
export function releaseHeld(
  session: ExplorerSession,
  held: {
    streamer?: { dispose(): void }
    engine?: { dispose(): Promise<void> | void }
    source?: EngineContext['source']
    gpuDevice?: GPUDevice
  },
  done?: () => void,
) {
  held.streamer?.dispose()
  releasePageWorkers()
  releasePageIntegration()
  const released = held.engine?.dispose()
  releaseOwned(session, held)
  const close = () => {
    done?.()
    session.diagnosticChannel.flushSync()
    session.diagnosticChannel.close()
  }
  if (released instanceof Promise) return released.finally(close)
  close()
  return released
}

/** The pages the view reads, made resident; `image: false` takes no picture of them. Each image
 *  it draws, and its flush, is drawn behind the barrier (`pageBarrier.ts`): the world's frames
 *  neither step nor draw meanwhile, and its reads hold none of them. `onProgress` hears `pages`:
 *  `total` the pages the view reads — those the streamer held already
 *  and every page it reads for the view while the wait runs, a prefetch aside, whoever asks it
 *  (`readWatch.ts`): the host for the cut, or the engine itself, as the WebGPU residency does
 *  inside its flush —, `completed` those resident, rising as each lands; the last event says
 *  `completed === total`. */
function pageAwaiter(inputs: Inputs) {
  const { check, state, streamer, streaming, engine, camera, barrier } = inputs
  // The engine as the wait draws it: each flush behind the barrier, the render before it at once.
  const drawn = {
    render: (view: ViewCamera) => engine.render(view),
    pendingUrls: () => engine.pendingUrls(),
    flush: (wait?: { image?: boolean }) => barrier.hold(() => engine.flush(wait)),
  }
  return async (options: PageWait = {}) => {
    const { onProgress, ...wait } = options
    let said = { completed: -1, total: -1 }
    const report = (last = false) => {
      const { landed: completed, asked } = read.reads()
      const total = last ? completed : asked
      if (completed === said.completed && total === said.total) return
      said = { completed, total }
      onProgress?.({
        phase: 'pages',
        completed,
        total,
        message: `${completed} of ${total} pages the view reads`,
      })
    }
    const read = streamer.watch(() => report())
    try {
      check()
      await streaming.pending()
      const load = async (missing: string[]) => {
        holdPages(engine, streamer, missing, read.hold)
        // `load` hears the cut even when it lacks nothing; an empty batch is not asked.
        if (missing.length) await streamer.request(missing, { signal: streamer.signal })
        for (const url of missing) {
          const array = streamer.get(url)
          if (array) engine.acceptPage(url, array)
        }
      }
      await awaitEnginePages(drawn, camera, load, wait)
      streamer.retainRanks(engine.retainedRanks())
      report(true)
    } finally {
      read.stop()
    }
    const { loaded, bytesRead } = streamer.stats()
    state.loaded = loaded
    state.pageBytesRead = bytesRead
  }
}

export function createExplorerLifecycle(session: ExplorerSession, inputs: Inputs) {
  const { check, streaming, engine } = inputs
  const flush = async () => {
    check()
    await streaming.pending()
    await engine.flush()
    await session.diagnosticChannel.flush()
  }
  return { dispose: sessionDisposal(session, inputs), flush, awaitPages: pageAwaiter(inputs) }
}
