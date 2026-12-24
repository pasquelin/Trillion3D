import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { createRequestLoop } from './requestLoop.ts'
import { drawnFrom } from './drawnFrom.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { worldContents } from './contentsAhead.ts'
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
  worldOnItsWay,
  type ImageWait,
} from './readiness.ts'
import type { WorldRuntimeInputs } from './runtimeInputs.ts'
import { pageFrames } from './frames/pageFrames.ts'
import { askedRender, worldFrame } from './frames/worldFrame.ts'
import { noticeRefused } from '../../diagnostic/world/worldNotices.ts'
import { microtaskOnce } from '../../../../sdk-core/src/runtime/microtaskOnce.ts'
import {
  askContents,
  contentsArrived,
  cutsAhead,
  offered,
  seatLanded,
  startingRuntimeState,
  worldApply,
  worldChain,
  worldOpening,
  type WorldReopens,
  type WorldRuntimeParts,
} from './runtimeParts.ts'
import { ABANDONED } from '../../../../sdk-core/src/runtime/abandoned.ts'
import { forgetScene } from './session.ts'
import { pageHidden } from './pageLeave.ts'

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
  // The world's cells merge ahead of the camera it draws from (`assemblies/ahead.ts`).
  const { contents, code, lights, volumes, decals, background } = worldServices(inputs, {
    wake,
    named: inputs.named,
    camera,
  })
  const placeCamera = followPageCamera(camera, canvas, inputs.viewport)
  const track = worldReopens(
    canvas,
    inputs.diagnostic.notices,
    () => reopens.request(),
    () => inputs.cachedPages?.() ?? 0,
  )
  // A move by name through the session (#972), and the one the world offers its page.
  const moveNamed = namedMove(scene, contents, invalidate)
  const relight = () => ((state.lightsChanged = true), invalidate())
  const repicture = () => ((state.picturesChanged = true), invalidate())
  // A world its page leads follows its canvas before each frame; a session's own loop, itself.
  const led = inputs.options().interactive === false
  const parts: WorldRuntimeParts = {
    ...{ inputs, state, contents, lights, volumes, decals, background, track, led, placeCamera },
    ...{ moveNamed, code },
    // The scene's resolutions: one pass at a time, a burst one pass (`worldResolution`).
    resolves: createRequestLoop(() => resolution()),
    invalidate,
  }
  const reopens = createRequestLoop(worldOpening(parts))
  const cutBurst = cutsAhead(parts)
  const apply = worldApply(parts, reopens)
  const resolution = worldResolution(parts, reopens, apply)
  const schedule = () => (cutBurst.schedule(), parts.resolves.request())
  // A model destroyed is forgotten by the next reconcile, asked now.
  contents.watch.asked = schedule
  const frame = worldFrame(parts, apply)
  const unwatch = watchDrawn(parts, reopens)
  scene._link = createWorldLink({
    ...{ contents, lights, invalidate, relight, repicture, schedule },
    sky: inputs.modules.scene,
    notices: inputs.diagnostic.notices,
  })
  // What the world draws now (`drawnOf`), beside what it reads of its runtime.
  const handle = runtimeHandle(parts, reopens, frame, { relight, unwatch })
  return Object.assign(handle, drawnOf(contents), { lightsAhead: lights.ahead })
}

/** A scene holding something that has drawn nothing says what it waits for, or that nothing is on
 *  its way (`openWatch.ts`), till its first frame. None is awaited of an empty scene, of a world its
 *  page told not to draw (`world.drawing`) — behind a loading screen, by its page's word — or of a
 *  hidden page, which draws none: looked at again. Nor is one while its session opens, which has its
 *  own watch (`watchOpening`): one failure is said once. A headless world draws nothing by its
 *  nature. Returns the watch's end, the world's disposal's: a disposed world is let go of at once. */
function watchDrawn(parts: WorldRuntimeParts, reopens: WorldReopens) {
  const { inputs, state } = parts
  if (inputs.headless) return () => {}
  return watchFirstFrame(() => {
    if (inputs.drawn() || state.disposed) return 'over'
    if (!inputs.scene.children.length || !inputs.drawing() || pageHidden()) return null
    if (state.openingWatched) return null
    const at = state.explorer
      ? 'its session is open and draws nothing'
      : `no session has opened, ${state.closed}`
    return { at, waits: worldOnItsWay(parts, reopens) }
  })
}

/** What a world of `contents` draws now: the resource each mesh is drawn from (`drawnFrom.ts`),
 *  what it draws still though its scene lost it (`contents.ts`), and whether a loaded model joined
 *  the session and is shown (`ModelJoins.shown`). */
const drawnOf = (contents: WorldRuntimeParts['contents']) => ({
  drawnFrom: (mesh: Mesh) => drawnFrom(contents.seats, mesh),
  leftBehind: () => contents.leftBehind(),
  modelDrawn: (model: object) => contents.modelDrawn(model),
})

/** The scene's contents, lights, volumes, decals and background, each fed by the one scene; its
 *  assemblies ask the runtime by `hooks`. */
function worldServices(inputs: WorldRuntimeInputs, hooks: AssemblyHooks) {
  const { scene } = inputs
  const { contents, code } = worldContents(scene, inputs.diagnostic.notices, inputs.clock, hooks),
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
  return { contents, code, lights, volumes, decals, background }
}

/** A pass of the scene's resolution, at once (#1677): no cut reads the device, nor waits for the
 *  models the first opening waits for (`worldReady`), so the meshes the page made are cut while the
 *  device is granted and the models load — where one may be (`offered`): a browser that offers
 *  no WebGPU waits for its refusal, and cuts nothing once refused. What changed is resolved, and
 *  again while some is stale; a change made meanwhile asks the next pass; a throw ends the pass.
 *  Until a session opens, the meshes read and landed are noted (`noted`): what the first opening
 *  waits for, said with its count (`world.loading`). Once one opens — at the first mesh landed, the
 *  others joining as they land (#1677) — the session's own steps are said, never a count after them. */
function worldResolution(parts: WorldRuntimeParts, reopens: WorldReopens, apply: () => void) {
  const { inputs, state, contents, invalidate } = parts
  const counted = (completed: number, total: number) => {
    // Forward only: the first resolve counts again those cut before its code arrived.
    const landed = Math.min(completed, total)
    if (landed > state.prepared) state.prepared = landed
    const said = { completed: Math.min(state.prepared, total), total }
    if (!state.explorer && !state.settingsRead && !reopens.running)
      inputs.noted?.('contents', 'Preparing the meshes', said)
  }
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
    // A browser that offers no WebGPU cuts nothing: the cuts serve a session alone, and none opens.
    if (!offered(inputs) && (await refused(inputs))) return
    // One turn first: the meshes a page adds in one run of its code are read by one pass.
    await null
    askContents(parts, counted)
    if (state.disposed || !(await contentsArrived(parts))) return
    try {
      while (!state.disposed) {
        if (await contents.resolve(landed, counted)) state.lightsChanged = true
        landed()
        state.rounds++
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

/** Whether the world's device is refused: once its grant settles (`ready`). */
const refused = (inputs: WorldRuntimeParts['inputs']) =>
  inputs.ready().then(
    () => false,
    () => true,
  )

/** What a world reads of the scene its runtime draws. */
const sceneReads = ({ contents, state, led }: WorldRuntimeParts) => ({
  /** The chain its session draws, read from its models at each read (`worldChain`). */
  chain: worldChain(contents, () => state.explorer !== null),
  /** Whether the page leads the world's frames (`interactive: false`). */
  led,
  /** The loaded models the scene holds now (`world.raycast` names a placement's node by them). */
  models: contents.loaded,
  /** The meshes the scene draws now (the grass's undersides read them, `worldParts.ts`). */
  meshes: contents.meshes,
  /** The run-time assembly `object` is placed in now (`assemblies/assemblyOf.ts`), or `null`. */
  assemblyOf: (object: Object3D) => contents.assemblies.of(object),
})

/** What a world reads of its runtime. */
function runtimeHandle(
  parts: WorldRuntimeParts,
  reopens: WorldReopens,
  { beforeFrame, afterDraw, draw }: ReturnType<typeof worldFrame>,
  { relight, unwatch }: { relight: () => void; unwatch: () => void },
) {
  const { state, track } = parts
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
    /** Why a session closed (`ReopenCause`), none while it is open. */
    closedBy: track.closedBy,
    /** Exposure or curve changed: written with the lights before the next frame. */
    displayChanged: relight,
    get explorer() {
      return state.explorer
    },
    ...sceneReads(parts),
    /** Settles once the session reflects every change made so far. */
    settled: () => settledOf(parts, reopens),
    /** Whether the world holds a live session once its opening is through (`openedOf`). */
    opened: () => openedOf(parts, reopens),
    /** The session once it reflects every change made so far, one opened if need be; null when
     *  none can open (`drawableOf`). What every wait for the world's image goes through. */
    drawable: () => drawableOf(parts, reopens, () => beforeFrame()),
    /** Whether `wait`, its view's pages drawn, still waits on a mesh's hand-over (`handingOf`). */
    handing: (wait: ImageWait) => handingOf(parts, wait),
    /** A frame, `ahead` stepping first: drawn now, or once the world can (`frames/askedFrame.ts`). */
    ...pageFrames(askedRender(parts, reopens, draw)),
    dispose: () => (unwatch(), disposeRuntime(parts)),
  })
}

/** The world let go: its scene's hold on it, its modules, its session and what tracks it, its
 *  contents, and its scene's links. */
function disposeRuntime({ inputs, state, contents, track }: WorldRuntimeParts) {
  state.ending.abort(ABANDONED)
  forgetScene(inputs.scene)
  inputs.modules.dispose()
  state.explorer?.dispose()
  track.dispose(state.explorer)
  contents.assemblies.dispose()
  contents.cuts.dispose()
  contents.dispose()
  inputs.scene.traverse((node) => (node._link = null))
}
