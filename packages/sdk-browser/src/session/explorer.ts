import { pagesOnTheirWay } from '../frame/schedule/onItsWay.ts'
import { signalWith } from '../../../sdk-core/src/runtime/followSignal.ts'
import { cpuNow, msSince } from '../diagnostic/time/stopwatch.ts'
import { explorerSwitch } from '../../../sdk-core/src/runtime/explorerSwitches.ts'
import { resolveExplorerTarget, type MeasuredWorldTarget } from './target.ts'
import { interactiveOptions } from './interactiveOptions.ts'
import { sizedCanvas } from './canvasSize.ts'
import { startInteractiveExplorer } from './interactive.ts'
import { canvasFollower } from './interactiveResize.ts'
import { releaseHeld } from './lifecycle.ts'
import { loadExplorerManifest } from './manifest.ts'
import type { MeasuredWorldOptions } from './options.ts'
import { createExplorerSession, type ExplorerSession } from './session.ts'
import {
  prepareExplorer,
  type ExplorerResources,
  type ExplorerSource,
  type PreparedExplorer,
} from './prepare.ts'
import { createSessionRuntime, type SessionRuntime } from '../frame/schedule/sessionRuntime.ts'
import { createExplorerApi } from '../api/api.ts'
import { referenceOptions } from '../frame/reference/referenceMode.ts'
import { referenceCapture, refusedWhileDrawing } from '../frame/reference/referenceCapture.ts'
import type { EngineProfiler } from '../diagnostic/time/telemetry.ts'
import { ABANDONED } from '../../../sdk-core/src/runtime/abandoned.ts'

/** What a world's scene draws, made as the session's code arrives (`world/contentsAhead.ts`). */
export { contentsOn } from './world/contents.ts'
/** A preparation's own world, opened as the session's code arrives (`world/prepareEngine.ts`). */
export { preparedOn } from './world/prepareEngineCode.ts'

type Opened = Awaited<ReturnType<typeof createExplorerSession>>
type Reference = ReturnType<typeof referenceOptions>['reference']

/** The session's one profiler on `window.__trillion3d`, a debug handle of the page's console:
 *  `__trillion3d.profiler.printReport()`, `.startAutoLog(2)`. */
function exposeProfiler(profiler: EngineProfiler) {
  if (typeof window === 'undefined') return
  Object.assign(window, { __trillion3d: { profiler } })
}

/** The capture of reference mode (`referenceCapture.ts`) over the session's runtime: its frames are
 *  the session's own, drawn without a step of the world, on the main view the engine stands for it. */
function sessionReference(runtime: SessionRuntime, reference: NonNullable<Reference>) {
  const { engine } = runtime
  return referenceCapture(reference, {
    render: () => runtime.render(),
    metrics: () => engine.metrics(),
    read: () => engine.capture(),
    settle: () => engine.flush({ image: false }),
    stand: () => engine.standReference(),
    now: cpuNow,
  })
}

/** In reference mode the capture is the reference image itself: whole frames of the view, each
 *  jittered by a sub-pixel offset, their light summed before the display (`referenceCapture.ts`); a capture
 *  drawn aside while it runs is refused by name, its frames being the reference's. */
function referenceExplorer(
  explorer: ReturnType<typeof createExplorerApi>,
  runtime: SessionRuntime,
  reference: NonNullable<Reference>,
) {
  const capture = sessionReference(runtime, reference)
  const { captureView, captureSurfaceView } = explorer
  explorer.capture = capture
  explorer.captureView = (width, height, view) =>
    refusedWhileDrawing(capture, () => captureView(width, height, view))
  explorer.captureSurfaceView = (pose, size) =>
    refusedWhileDrawing(capture, () => captureSurfaceView(pose, size))
}

/** The public session over its runtime: the API, its own loop when interactive, and the capture
 *  of reference mode with its mode, read only (`ExactMode`). */
function sessionApi(
  runtime: SessionRuntime,
  inputs: {
    opened: Opened
    original: MeasuredWorldOptions
    reference: Reference
    prepared: PreparedExplorer
    preparationStart: number
    source?: ExplorerSource
  },
) {
  const { opened, original, reference, prepared, source } = inputs
  const explorer = createExplorerApi({
    ...runtime,
    capabilities: prepared.capabilities,
    preparationMs: msSince(inputs.preparationStart),
    moveNamed: source?.moveNamed,
  })
  if (reference) referenceExplorer(explorer, runtime, reference)
  // The canvas's size, followed by the session's own loop from its listeners, or before each
  // frame by a page that leads (`canvasFollower`). A change asks the session's own loop for a
  // frame; without one, the page draws (`render`) and a change asks nothing.
  const followCanvas = canvasFollower(runtime, explorer, original)
  const invalidate = explorerSwitch(runtime.options, 'interactive')
    ? startInteractiveExplorer(explorer, runtime, original, opened, followCanvas)
    : () => {}
  return Object.assign(explorer, { invalidate, followCanvas, reference: reference?.mode ?? null })
}

/** The manifest the session opens on: the one handed in, or the one `manifestUrl` points at. */
function readManifest(opened: Opened, manifestUrl: string, source?: ExplorerSource) {
  if (source) return { ...source, loadedBase: source.base }
  const { scope, signal, diagnose, diagnosticChannel } = opened
  return loadExplorerManifest(manifestUrl, scope, signal, diagnose, diagnosticChannel).catch(
    (error: unknown) => {
      opened.opening.done()
      throw error
    },
  )
}

/** What an opening that failed releases: the runtime's disposal everything; before it exists,
 *  what the opening holds (`releaseHeld`). */
function failedOpening(
  session: ExplorerSession,
  resources: ExplorerResources,
  runtime: SessionRuntime | undefined,
) {
  if (runtime) return runtime.dispose()
  resources.opening?.abort(ABANDONED)
  releaseHeld(session, resources)
}

/** Opens a session on `target`. `source` hands in a scene the caller already holds — manifest and
 *  graph — in place of the one `manifestUrl` names: what a world built in code is drawn from. */
export async function openMeasuredWorld(
  target: MeasuredWorldTarget,
  original: MeasuredWorldOptions,
  source?: ExplorerSource,
) {
  const canvas = resolveExplorerTarget(target)
  // A canvas without a size yet opens once it has one (`sizedCanvas`).
  original.signal?.throwIfAborted()
  await sizedCanvas(canvas, original)
  const { options, reference } = referenceOptions(interactiveOptions(canvas, original))
  options.signal?.throwIfAborted()
  const lifetime = explorerSwitch(options, 'interactive') ? new AbortController() : undefined
  if (lifetime) options.signal = signalWith(lifetime.signal, options.signal)
  const manifestUrl = source?.manifestUrl ?? options.manifestUrl
  const opened = createExplorerSession(options, manifestUrl)
  const { diagnosticChannel, diagnose, preparationStart, signal, scope, progress } = opened
  progress('manifest', 0, 1, 'Reading the cache')
  const {
    metadata,
    metadataUrl,
    loadedBase: base,
  } = await readManifest(opened, manifestUrl, source)
  const resources: ExplorerResources = {}
  opened.opening.awaits(() => pagesOnTheirWay(resources.streamer))
  const session: ExplorerSession = {
    ...{ canvas, options, metadata, scope, signal, diagnosticChannel },
    ...{ emit: opened.emit, diagnose },
    // A scene handed in is the caller's, and so is the canvas context it is drawn on.
    callerOwned: source !== undefined,
  }
  let runtime: SessionRuntime | undefined
  try {
    const { prepared, partitions } = await prepareExplorer(session, {
      ...{ manifestUrl, metadataUrl, base, resources, progress },
      moved: opened.opening.moved,
      scene: source?.scene,
      placeCamera: source?.placeCamera,
      lights: source?.lights,
    })
    runtime = createSessionRuntime(session, {
      ...{ prepared, partitions, resources },
      engine: prepared.engine,
    })
    if (lifetime) runtime.ownedControls.push({ dispose: () => lifetime.abort(ABANDONED) })
    progress('ready', 1, 1, 'MeasuredWorld ready')
    exposeProfiler(runtime.profiler)
    return sessionApi(runtime, { opened, original, reference, prepared, preparationStart, source })
  } catch (error) {
    diagnose('error', 'MeasuredWorld preparation failed', {
      kind: 'error',
      error: String(error),
      scope,
      manifestUrl,
    })
    failedOpening(session, resources, runtime)
    throw error
  } finally {
    opened.opening.done()
  }
}
export type MeasuredWorld = Awaited<ReturnType<typeof openMeasuredWorld>>
