import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { reportUncaught } from '../../diagnostic/events/thrown.ts'
import { createRequestLoop } from './requestLoop.ts'
import { drawnFrom } from './drawnFrom.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { createWorldContents } from './contents.ts'
import type { AssemblyHooks } from './assemblies/assemblyState.ts'
import { createWorldLights } from './lights.ts'
import { createWorldVolumes } from './volumes.ts'
import { createWorldDecals } from './decals.ts'
import { createWorldLink } from './link.ts'
import { createWorldBackground } from './background.ts'
import { watchFirstFrame } from '../openWatch.ts'
import { worldReopens } from './reopen.ts'
import { followPageCamera } from './camera.ts'
import { namedMove } from './sceneMethods.ts'
import {
  drawableOf,
  firstOpening,
  handingOf,
  openedOf,
  settledOf,
  type ImageWait,
} from './readiness.ts'
import type { WorldRuntimeInputs } from './runtimeInputs.ts'
import { askedFrame } from './frames/askedFrame.ts'
import { NOT_DRAWN } from './frames/frames.ts'
import { noticeRefused } from '../../diagnostic/world/worldNotices.ts'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import { microtaskOnce } from '../../../../sdk-core/src/runtime/microtaskOnce.ts'
import {
  seatLanded,
  startingRuntimeState,
  worldApply,
  worldChain,
  worldOpening,
  type WorldReopens,
  type WorldRuntimeParts,
} from './runtimeParts.ts'
import { ABANDONED } from '../../../../sdk-core/src/runtime/abandoned.ts'

/** The session drawing a world, fed by a per-frame change list: what the scene asks is resolved
 *  off the frame (`contents.ts`), applied once before each frame — rows taken, parked or grown
 *  (`placement/growth/growth.ts`), models and their partitions joined (`models/modelJoin.ts`), poses,
 *  background —; and opened again for a lost device or an option alone (`reopen.ts`). */
export function createWorldRuntime(inputs: WorldRuntimeInputs) {
  const { canvas, scene, camera } = inputs
  const state = startingRuntimeState()
  const invalidate = () => state.explorer?.invalidate()
  // A cell quiet steps at the next frame; a merged one is seated by it.
  const wake = (seat: boolean) => {
    state.seatWanted ||= seat
    invalidate()
  }
  const { contents, lights, volumes, decals, background } = worldServices(inputs, {
    wake,
    named: inputs.named,
  })
  const placeCamera = followPageCamera(camera, canvas, inputs.viewport)
  const track = worldReopens(
    canvas,
    inputs.diagnostic.notices,
    () => reopens.request(),
    () => inputs.options().pageCache?.pageCount ?? 0,
  )
  // A move by name through the session (#972), and the one the world offers its page.
  const moveNamed = namedMove(scene, contents, invalidate)
  const relight = () => ((state.lightsChanged = true), invalidate())
  const repicture = () => ((state.picturesChanged = true), invalidate())
  // A world its page leads follows its canvas before each frame; a session's own loop, itself.
  const led = inputs.options().interactive === false
  const parts: WorldRuntimeParts = {
    ...{ inputs, state, contents, lights, volumes, decals, background, track, led, placeCamera },
    moveNamed,
    // The scene's resolutions: one pass at a time, a burst one pass (`worldResolution`).
    resolves: createRequestLoop(() => resolution()),
    invalidate,
  }
  const reopens = createRequestLoop(worldOpening(parts))
  const apply = worldApply(parts, reopens)
  const resolution = worldResolution(parts, reopens, apply)
  const schedule = () => parts.resolves.request()
  // A model destroyed is forgotten by the next reconcile, asked now.
  contents.watch.asked = schedule
  // A mesh whose resource was refined is read again, and seated on the refined pages.
  contents.cuts.reread = (mesh) => {
    contents.stale(mesh)
    schedule()
  }
  const frame = worldFrame(parts, apply)
  const unwatch = watchDrawn(inputs, state)
  scene._link = createWorldLink({
    ...{ contents, lights, invalidate, relight, repicture, schedule },
    sky: inputs.modules.scene,
    notices: inputs.diagnostic.notices,
  })
  // What the world draws now (`drawnOf`), beside what it reads of its runtime.
  const handle = runtimeHandle(parts, reopens, frame, { relight, unwatch })
  return Object.assign(handle, drawnOf(contents))
}

/** A scene holding something that has drawn nothing says why, once (`openWatch.ts`); a headless
 *  world, which draws nothing by its nature, says nothing, nor does one its page told not to draw
 *  (`world.drawing`) — behind a loading screen, by its page's word. Returns the watch's end, the
 *  world's disposal's: a disposed world is let go of at once, not once the watch's timer fired. */
function watchDrawn(inputs: WorldRuntimeInputs, state: WorldRuntimeParts['state']) {
  if (inputs.headless) return () => {}
  return watchFirstFrame(() => {
    if (inputs.drawn() || state.disposed || !inputs.scene.children.length) return null
    if (inputs.options().drawing === false) return null
    return state.explorer
      ? 'its session is open and draws nothing'
      : `no session has opened, ${state.closed}`
  })
}

/** What a world of `contents` draws now: the resource each mesh is drawn from (`drawnFrom.ts`),
 *  what it draws still though its scene lost it (`contents.ts`), and whether a loaded model joined
 *  the session and is shown (`ModelJoins.shown`). */
const drawnOf = (contents: WorldRuntimeParts['contents']) => ({
  drawnFrom: (mesh: Mesh) => drawnFrom(contents.seats, mesh),
  leftBehind: contents.leftBehind,
  modelDrawn: contents.modelDrawn,
})

/** The scene's contents, lights, volumes, decals and background, each fed by the one scene; its
 *  assemblies ask the runtime by `hooks`. */
function worldServices(inputs: WorldRuntimeInputs, hooks: AssemblyHooks) {
  const { scene } = inputs
  const contents = createWorldContents(scene, inputs.diagnostic.notices, inputs.clock, hooks),
    lights = createWorldLights(scene, () => inputs.modules.sky),
    volumes = createWorldVolumes(contents.volumes, (_mesh, error) =>
      noticeRefused(
        inputs.diagnostic.notices,
        'a volume material',
        error instanceof Error ? error.message : String(error),
      ),
    ),
    decals = createWorldDecals(contents.decals, (_mesh, error) =>
      noticeRefused(
        inputs.diagnostic.notices,
        'a decal material',
        error instanceof Error ? error.message : String(error),
      ),
    ),
    background = createWorldBackground(scene)
  return { contents, lights, volumes, decals, background }
}

/** A pass of the scene's resolution, once the device is granted: what changed is resolved, and
 *  again while some is stale; a change made meanwhile asks the next pass; a throw ends the pass. */
function worldResolution(parts: WorldRuntimeParts, reopens: WorldReopens, apply: () => void) {
  const { inputs, state, contents, invalidate } = parts
  // A mesh whose resource landed is seated at once where a session draws, the meshes of a burst
  // together (`seatLanded`): its batch joins it now, and the next frame draws it. Without one, it
  // opens the first session.
  const seat = microtaskOnce(() => seatLanded(parts, reopens))
  const landed = () => {
    state.seatWanted = true
    if (state.explorer && !reopens.running) seat.schedule()
    else if (!reopens.running) apply()
    invalidate()
  }
  return async () => {
    if (inputs.headless) return // no session to prepare the scene for
    await inputs.ready().catch(() => {})
    try {
      while (!state.disposed) {
        if (await contents.resolve(landed)) state.lightsChanged = true
        landed()
        if (!contents.staleCount) break
      }
    } catch (error) {
      state.closed = 'the scene could not be resolved'
      state.lightsChanged = true // a light taken with the burst that threw is written all the same
      if (!state.disposed)
        inputs.diagnostic.failed(new Error('World scene resolution failed', { cause: error }))
    }
  }
}

/** THE WORLD'S FRAME, whoever leads it: `beforeFrame` steps (`ahead`), applies every change since
 *  the last frame and follows the canvas and camera; `afterDraw` hands the metrics on — the
 *  dynamic uploads told, a reopen said, the world's hooks run. The session's own loop calls both
 *  around its draw; `draw`, the frame `render` asks, calls them around its own. A session that does
 *  not draw (`MeasuredWorldOptions.drawing`) lives the frame after `beforeFrame`
 *  (`MeasuredWorld.live`): no image, so no `afterDraw`, and the frame answers the metrics of none
 *  (`NOT_DRAWN`). */
function worldFrame(parts: WorldRuntimeParts, apply: () => void) {
  const { inputs, state, contents, track, led, placeCamera } = parts
  const beforeFrame = (ahead?: () => void) => {
    ahead?.()
    apply()
    if (!state.explorer) return
    if (led) state.explorer.followCanvas()
    inputs.placeMain?.()
    placeCamera(state.explorer.camera)
  }
  const afterDraw = (metrics: FrameMetrics) => {
    contents.cuts.dynamic.drew(metrics)
    track.drew()
    inputs.frame(metrics)
  }
  const draw = (ahead?: () => void) => {
    // A headless world's frame is lived by its parts: stepped, its hooks run, no image.
    if (!state.explorer) return inputs.headless?.lived(() => beforeFrame(ahead), afterDraw) ?? null
    beforeFrame(ahead) // what it applies may close the session: that frame has no image
    const session = state.explorer
    if (!session) return null
    if (!session.drawing) {
      session.live()
      return NOT_DRAWN
    }
    const metrics = session.render()
    afterDraw(metrics)
    return metrics
  }
  return { beforeFrame, afterDraw, draw }
}

/** What a world reads of its runtime. */
function runtimeHandle(
  parts: WorldRuntimeParts,
  reopens: WorldReopens,
  { beforeFrame, afterDraw, draw }: ReturnType<typeof worldFrame>,
  { relight, unwatch }: { relight: () => void; unwatch: () => void },
) {
  const { state, contents, track } = parts
  return joined({
    beforeFrame,
    afterDraw,
    invalidate: parts.invalidate,
    /** A frame the page asks (`world.invalidate`): the session's next; a world that holds none and
     *  was never asked one opens its first (`firstOpening`). */
    ask: () => (state.explorer ? state.explorer.invalidate() : void firstOpening(parts, reopens)),
    /** A move by name the world offers its page (`world.setTransform`, #972). */
    moveNamed: parts.moveNamed,
    /** A session option changed, or the device was lost (`at` the loss): the next opening takes
     *  it, and its notice measures from `at`. */
    renew: track.request,
    /** Whether a session is open or opening. */
    get holdsSession() {
      return state.explorer !== null || reopens.running !== null
    },
    /** Whether a session read the world's settings: the one open, or one opening past its read
     *  (`openSession`). A switch decided at the open is refused from then on (`ruledSwitches`). */
    get settingsRead() {
      return state.settingsRead
    },
    /** Settles once `waited` has or `session` closed: what waited on it carries on with the next
     *  one (`untilEnded`). */
    untilEnded: track.untilEnded,
    /** Exposure or curve changed: written with the lights before the next frame. */
    displayChanged: relight,
    get explorer() {
      return state.explorer
    },
    /** The chain its session draws, read from its models at each read (`worldChain`). */
    chain: worldChain(contents, () => state.explorer !== null),
    /** The loaded models the scene holds now (`world.raycast` names a placement's node by them). */
    models: contents.loaded,
    /** Settles once the session reflects every change made so far. */
    settled: () => settledOf(parts, reopens),
    /** Whether the world holds a live session once its opening is through (`openedOf`). */
    opened: () => openedOf(parts, reopens),
    /** The session once it reflects every change made so far, one opened if need be; null when
     *  none can open (`drawableOf`). What every wait for the world's image goes through. */
    drawable: (wait?: ImageWait) => drawableOf(parts, reopens, () => beforeFrame(), wait),
    /** Whether `wait`, its view's pages drawn, still waits on a mesh's hand-over (`handingOf`). */
    handing: (wait: ImageWait) => handingOf(parts, wait),
    /** A frame, `ahead` stepping first: drawn now, or once the world can (`frames/askedFrame.ts`). */
    render: askedRender(parts, reopens, draw),
    dispose: () => (unwatch(), disposeRuntime(parts)),
  })
}

/** The frame a page asks (`world.render`), drawn by `draw` once nothing it waits for is on its way:
 *  the session opening — the first one, asked by this frame if need be —, the families the frame
 *  draws with, or a wait for pages drawing its images (`familyUse.ts`); a headless world's frame
 *  waits for nothing, and is lived at once. */
function askedRender(
  parts: WorldRuntimeParts,
  reopens: WorldReopens,
  draw: ReturnType<typeof worldFrame>['draw'],
) {
  const { inputs, state } = parts
  return askedFrame({
    waits: () =>
      state.explorer
        ? state.explorer.frameWaits()
        : inputs.headless
          ? null
          : (parts.resolves.running ?? reopens.running ?? firstOpening(parts, reopens)),
    draw,
    closed: () => state.disposed,
    // Drawn past the page's call: said, and reported as an uncaught error is (`interactive.ts`).
    failed(error) {
      reportUncaught(
        'A frame asked by world.render() failed',
        error,
        inputs.canvas.ownerDocument?.defaultView,
      )
    },
  })
}

/** The world let go: its modules, its session and what tracks it, its contents, and its scene's links. */
function disposeRuntime({ inputs, state, contents, track }: WorldRuntimeParts) {
  state.ending.abort(ABANDONED)
  inputs.modules.dispose()
  state.explorer?.dispose()
  track.dispose(state.explorer)
  contents.assemblies.dispose()
  contents.cuts.dispose()
  contents.dispose()
  inputs.scene.traverse((node) => (node._link = null))
}
