import type { MeasuredWorld } from '../explorer.ts'
import { families } from '../host/families.ts'
import { requireSdkWasm } from '../../wasm/sdkWasm.ts'
import { warmPageWorkers } from '../../geometry/work/host.ts'
import { blueNoiseBytes } from '../../gpu/noise/blueNoiseSource.ts'
import { microtaskOnce } from '../../../../sdk-core/src/runtime/microtaskOnce.ts'
import type { createRequestLoop } from './requestLoop.ts'
import type { WorldContents, worldContents } from './contentsAhead.ts'
import type { createWorldLights } from './lights.ts'
import type { createWorldVolumes } from './volumes.ts'
import type { createWorldDecals } from './decals.ts'
import type { createWorldBackground } from './background.ts'
import type { worldReopens } from './reopen.ts'
import type { followPageCamera } from './camera.ts'
import type { namedMove } from './sceneMethods.ts'
import type { WorldRuntimeInputs } from './runtimeInputs.ts'
import type { MeasuredWorldOptions } from '../options.ts'
import { noticeRefused } from '../../diagnostic/world/worldNotices.ts'
import { pageHidden, pageShown } from './pageLeave.ts'
import type { WorldRootsHold } from '../../geometry/hlod/worldRoots.ts'
import { drawnWorldRoots } from '../../geometry/hlod/drawnChain.ts'
import { modelWorldRoots, type LoadedModel } from './models/loadedModel.ts'
import type { SceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'

/** The state a world runtime starts in: no session, its scene not read yet, its lights owed. */
export const startingRuntimeState = (): WorldRuntimeState => ({
  explorer: null,
  seatWanted: false,
  rounds: 0,
  seats: 0,
  prepared: 0,
  lightsChanged: true,
  picturesChanged: false,
  ending: new AbortController(),
  get disposed() {
    return this.ending.signal.aborted
  },
  closed: 'the scene has not been read yet',
  asked: false,
  settingsRead: false,
  openingWatched: false,
  arriving: undefined,
})

/** What a world runtime holds between frames: its session, the mirror it was opened on, and what
 *  the next frame or opening owes the scene. */
export type WorldRuntimeState = {
  explorer: MeasuredWorld | null
  seatWanted: boolean
  /** The rounds of the scene's resolution ended (`runtime.ts`, `worldResolution`), and the seats
   *  made (`seatContents`): what a session's first image counts its waits by (`contentsArriving`). */
  rounds: number
  seats: number
  /** The meshes whose resource landed, over the world's life (`contents.resolve`, `counted`). */
  prepared: number
  lightsChanged: boolean
  /** Only a picture the lights hold was written: handed again alone, the lights as they were. */
  picturesChanged: boolean
  /** Aborted as the world is disposed: what waits for it gives up then (`pageShown`). */
  ending: AbortController
  /** The world was disposed (`ending`). */
  readonly disposed: boolean
  /** Why no session is open: the first-frame watch says it on the console. */
  closed: string
  /** An opening was asked once: a frame the page asks opens the first alone (`runtime.ts`). */
  asked: boolean
  /** A session read the world's settings: the one open, or one opening past its read
   *  (`openSession`); none once it closes or fails. What it read once is decided from then. */
  settingsRead: boolean
  /** A session opens under its own watch (`../openWatch.ts`, `watchOpening`): from the first step
   *  it notes till it opened or failed, the first-frame watch says nothing. */
  openingWatched: boolean
  /** The wait for the code of its contents under way (`contentsArrived`). */
  arriving: Promise<boolean> | undefined
}

/** What the steps of a world runtime share (`runtime.ts`). */
export type WorldRuntimeParts = {
  inputs: WorldRuntimeInputs
  state: WorldRuntimeState
  contents: WorldContents
  /** The code of its contents (`contentsAhead.ts`): there from the start where none is named. */
  code?: ReturnType<typeof worldContents>['code']
  lights: ReturnType<typeof createWorldLights>
  volumes: ReturnType<typeof createWorldVolumes>
  decals: ReturnType<typeof createWorldDecals>
  background: ReturnType<typeof createWorldBackground>
  track: ReturnType<typeof worldReopens>
  /** The page leads the frames: the world follows the canvas's size before each. */
  led: boolean
  placeCamera: ReturnType<typeof followPageCamera>
  moveNamed: ReturnType<typeof namedMove>
  /** The scene's resolutions, one pass at a time (`runtime.ts`). */
  resolves: ReturnType<typeof createRequestLoop>
  invalidate: () => void
}

/** The loop of openings a world runs (`requestLoop.ts`). */
export type WorldReopens = ReturnType<typeof createRequestLoop>

/** The device asked before the plan is taken; a refused grant is said below. The scene's
 *  resolution is not waited for (#1677): the session opens on what landed, its preparation
 *  choosing its programs by the meshes still on their way too (`contents.declared`), and each
 *  joins it as its cut lands — the first image waiting for those its view's band 1 holds
 *  (`contentsArriving`). */
async function awaitDevice({ inputs }: WorldRuntimeParts) {
  await inputs.ready().catch(() => {})
}

/** The session in place closed, and the plan the next one opens on taken from what the scene holds. */
function closeForPlan(parts: WorldRuntimeParts) {
  const { inputs, state, contents, lights, volumes, decals, track } = parts
  state.closed = 'its session is opening'
  // What was resolved since the last frame opens with this session, not with the next one.
  if (state.seatWanted) contents.seat()
  state.seatWanted = false
  const plan = contents.plan()
  const built = contents.opened.source(plan)
  track.closing(state.explorer)
  state.explorer?.dispose()
  state.explorer = null
  state.settingsRead = false // the next session reads them as it opens
  plan.release()
  lights.reset()
  volumes.reset()
  decals.reset()
  state.lightsChanged = true
  inputs.diagnostic.opening()
  // What it waits for from now on is its session's code, then what the session notes.
  inputs.noted?.('opening', 'Opening the view')
  return built
}

/**
 * The page's lights, its simple lights, its environment and the lit view written into the store of a session about to
 * prepare (`ExplorerSource.lights`), as the frame's apply writes them through the session: its
 * preparation compiles the programs the lit first image binds beside the others, never at the first
 * frames. The sync keeps what it stored, so the first frame's finds nothing to write again; the
 * rectangles' pictures and the sky module's parts, the engine's, are handed at that frame.
 */
function declareLights({ inputs, lights }: WorldRuntimeParts, store: SceneLightStore) {
  store.setView('lit')
  const { add, set, replace, remove } = store
  const api = { addLight: add, setLight: set, replaceLight: replace, removeLight: remove }
  store.setEnvironment({ ...inputs.display(), irradiance: lights.sync(api) })
  store.setSimpleLights(inputs.simpleLights())
}

/** An opening, or what it needs first, failed: said, unless disposal cut it short. */
function openingFailed({ inputs, state }: WorldRuntimeParts, error: unknown) {
  state.closed = 'its session failed to open'
  if (!state.disposed) inputs.diagnostic.failed(error)
}

/** The meshes a burst of changes brings cut at its end, the contents' code there or not
 *  (`contentsHeld.ts`, `cutAhead`); none where no session can open. */
export const cutsAhead = ({ inputs, state, code }: WorldRuntimeParts) =>
  microtaskOnce(() => {
    if (!state.disposed && !inputs.headless && offered(inputs)) code?.cut()
  })

/** The code of the world's contents on its way: what every opening loads is asked beside it, the
 *  session's, never after, and the meshes are cut meanwhile, `counted` told of each. */
export function askContents(
  { inputs, state, code }: WorldRuntimeParts,
  counted: (completed: number, total: number) => void,
) {
  if (state.disposed || !code || code.arrived) return
  warmOpening(inputs.ownEngine)
  code.cut(counted)
}

/** Whether the code of the world's contents is there (`WorldRuntimeParts.code`), asked and
 *  waited for by one wait, whoever asks; false, said once as an opening's failure, when it cannot
 *  be, or when the browser offers no device: it fetches none. */
export function contentsArrived(parts: WorldRuntimeParts): boolean | Promise<boolean> {
  const { inputs, state, code, track } = parts
  if (!code || code.arrived) return true
  const wait = async () => {
    try {
      if (!offered(inputs)) await inputs.ready()
      await code.load()
      return true
    } catch (error) {
      code.refused() // the fault stands: no count is said over it
      openingFailed(parts, error)
      track.none()
      return false
    } finally {
      state.arriving = undefined
    }
  }
  return (state.arriving ??= wait())
}

/** The session opened on `built`, with the options it opens under; none, said, when it fails. */
async function openSession(parts: WorldRuntimeParts, built: ReturnType<typeof closeForPlan>) {
  const { inputs, state, placeCamera, moveNamed } = parts
  const { canvas } = inputs
  try {
    const scope = built.source.metadata.scope // its first model's scope, or the default
    // A hidden page opens no session (its scene still resolves): a tab opened in the background, or
    // hidden a while (`pageLeave.ts`), holds no GPU memory until it is shown; the reopen is measured
    // from then. The device is read after, so one lost meanwhile is waited for.
    if (pageHidden()) {
      await pageShown(state.ending.signal)
      parts.track.shown()
    }
    // A browser that offers no WebGPU is refused here, before the session's code is fetched for it.
    if (!offered(inputs)) await inputs.ready()
    // The session's code is the `session` family, fetched here, at the open the world already awaits.
    const open = inputs.open ?? (await families.session.load()).openMeasuredWorld
    // The device last, the options read right after it: one lost while the code came is asked
    // again, and the session opens on what is granted, or fails — never with none, which would
    // have it ask a device of its own.
    await inputs.ready()
    // Read here, once: a switch decided at the open is taken until this line, refused after.
    state.settingsRead = true
    const asked = inputs.options()
    const options: MeasuredWorldOptions = {
      ...asked,
      scope,
      onContentRefused: (what, reason) => noticeRefused(inputs.diagnostic.notices, what, reason),
      placedTargets: parts.contents.placed,
      arriving: parts.contents.opened.arriving(parts),
      declared: parts.contents.declared,
      onOpeningStep: (...step) => {
        state.openingWatched = true
        asked.onOpeningStep?.(...step)
      },
      onPartitionOutgrown: () =>
        noticeRefused(
          inputs.diagnostic.notices,
          'partition rows',
          'the view outgrew the rows and the engine cannot grow them in place: the cells past them wait',
        ),
    }
    // The first frame is read for the page's camera, not a framing one (`prepare.ts`).
    const explorer = (state.explorer = await open(canvas, options, {
      ...built.source,
      placeCamera,
      moveNamed,
      lights: (store) => declareLights(parts, store),
    }))
    return { explorer, options }
  } catch (error) {
    state.settingsRead = false // what it read opened nothing: the next opening reads it again
    openingFailed(parts, error)
    return undefined
  } finally {
    state.openingWatched = false
  }
}

/**
 * The chain of HLOD cells a world's session draws, read where it is asked
 * (`world.diagnostic.hlodChain`, `hlodCellInfo`, `hlodCellsOf`): the first world DAG among the
 * loaded models its scene holds now (`drawnWorldRoots`) — the one its session opened on, or the one
 * a model joining it in place brought (`models/modelJoin.ts`) —; none without a session, nor once
 * the model that holds it left. Read again only once the scene's shape moved (`members.ts`,
 * `shape`): O(1) while nothing enters or leaves. `rootsOf` reads a model's world roots.
 */
export function worldChain(
  scene: { readonly loaded: Iterable<LoadedModel>; readonly shape: number },
  open: () => boolean,
  rootsOf: (model: LoadedModel) => readonly WorldRootsHold[] = modelWorldRoots,
) {
  let shape = NaN,
    chain: WorldRootsHold | undefined
  return () => {
    if (!open()) return undefined
    if (scene.shape !== shape) {
      shape = scene.shape
      chain = undefined
      for (const model of scene.loaded) if ((chain = drawnWorldRoots(rootsOf(model)))) break
    }
    return chain
  }
}

/** Whether a device may be granted to the world (`WorldRuntimeInputs.offered`): none, nothing is
 *  fetched nor cut for a session — a browser refused downloads none of it (`../prepare.ts`). */
export const offered = (inputs: WorldRuntimeParts['inputs']) => inputs.offered?.() ?? true

/** What every opening loads whatever the scene — the session's code, the renderer's and its page
 *  install passes unless its sessions are handed their engine (`ownEngine`), the SDK module and the
 *  page workers that cut its meshes (`warmPageWorkers`) —, asked as the world asks to open: read
 *  and parsed beside its scene's resolve, where a clockwork's began only once its gears were cut,
 *  its first image 0.7 s later. The install passes' code every renderer's page cache awaits before
 *  its first step (`grantWebgpuPagesCache`) was asked only there, a round trip after the renderer's
 *  (#1677). A failure is the opening's to say: each is asked again there. Only where a device may
 *  be granted (`offered`): none of it serves a browser refused. */
export function warmOpening(ownEngine: boolean | undefined) {
  families.session.get()
  if (!ownEngine) {
    families.webgpu.get()
    families.pageInstall.get()
  }
  void requireSdkWasm().catch(() => {})
  warmPageWorkers()
  warmBlueNoise()
}

/**
 * The engine's blue noise file (`blueNoiseBytes`, 3 MB) fetched as the world asks to open: the lit
 * first image waits for it (`lightInputsReady`), and a world's view is lit. Its read began at the
 * session's first frame entry, after the session's code, its preparation and its compiles were
 * asked: it now runs beside the scene's cuts, at its low priority, and the frame entry finds it read
 * (#1677). Only where the page fetches it itself: a host that cannot — Node, which supplies the bytes
 * (`ByteSource`) — is left to hand them at that entry.
 * @internal Read by warmBlueNoise.test.ts.
 */
export function warmBlueNoise() {
  if (typeof document !== 'undefined') void blueNoiseBytes().catch(() => {})
}

/** One opening: the session in place closed, the next one opened on what the scene holds — a
 *  scene of nothing too, whose session draws the background and the sky. */
export function worldOpening(parts: WorldRuntimeParts) {
  const { inputs, state, track } = parts
  return async () => {
    if (state.disposed) return
    state.asked = true
    if (inputs.headless) return // asked, and none opens: a frame asks no other (`firstOpening`)
    // Awaited only without a session: one in place closes in this very call, before any frame.
    if (!state.explorer) {
      if (offered(inputs)) warmOpening(inputs.ownEngine)
      await awaitDevice(parts)
      if (state.disposed) return
      if (!(await contentsArrived(parts)) || state.disposed) return
      // The pass that asked the code ended with its refusal: what it was to read is read now.
      if (parts.code?.owes && !parts.resolves.running) parts.resolves.request()
    }
    const opened = await openSession(parts, closeForPlan(parts))
    if (!opened) return track.none()
    const { explorer, options } = opened
    if (state.disposed) return explorer.dispose()
    // Lit before the page's own settings: the first image had no lights. A session's own loop is
    // asked a frame; a world its page leads draws the frame it asks (`frames/askedFrame.ts`).
    explorer.setLightingView('lit')
    // What the scene gained while it opened — a mesh, a model — joins at the next frame.
    state.seatWanted = true
    parts.invalidate()
    inputs.opened(explorer, options)
  }
}

/** The contents seated once the scene changed: rows, a first opening asked, pictures repainted. */
function seatContents(
  parts: WorldRuntimeParts,
  reopens: WorldReopens,
  session: WorldRuntimeParts['state']['explorer'],
) {
  const { state, contents } = parts
  state.seatWanted = false
  state.seats++
  contents.seat(session ?? undefined)
  // No session: this opens the first (or the one a failed opening left), never reopens one.
  if (!session && !reopens.running) reopens.request()
  repaintContents(parts, session)
}

/**
 * What landed since the last seat, seated where a session draws and none opens (`landed`,
 * `runtime.ts`): a mesh whose resource was cut is placed between two frames, as a primitive the
 * scene adds is in the GPU scene by the frame that follows — its batch handed to the session now,
 * the work of its join done before that frame, which draws it.
 */
export function seatLanded(parts: WorldRuntimeParts, reopens: WorldReopens) {
  const { state } = parts,
    session = state.explorer
  if (session && state.seatWanted && !reopens.running) seatContents(parts, reopens, session)
}

/** Values or pictures alone repaint the built surface (#335, #362, #572) — a graph's values written
 *  in place too, with no seat (`contents.writeValues`); a session opened meanwhile is new. */
function repaintContents(
  { state, contents }: WorldRuntimeParts,
  session: WorldRuntimeParts['state']['explorer'],
) {
  const painted = contents.repainted(),
    open = state.explorer === session ? session : null
  if (painted.length) contents.repaint(painted, open?.refreshMaterials.bind(open))
}

/** The change list, applied once before a frame: rows seated, poses written, lights stored. */
export function worldApply(parts: WorldRuntimeParts, reopens: WorldReopens) {
  const { state, contents, invalidate } = parts
  // The session's own writes, its code's (`sessionWrites.ts`), there once one opened.
  let write: ReturnType<typeof contents.opened.writes> | undefined
  return () => {
    const session = state.explorer
    if (state.seatWanted) seatContents(parts, reopens, session)
    else if (contents.repaintPending) repaintContents(parts, session)
    // A mesh given another batch draws from the row it holds until its new one draws — from the
    // image that follows its join (`contents.ts`, `handOver`) —: one waiting on its pages asks the
    // next frame.
    if (contents.handOver(session ?? undefined)) invalidate()
    // The merged cells step: one waiting on its pages to draw asks the next frame.
    if (contents.assemblies.step(session ?? undefined)) invalidate()
    if (!session || state.explorer !== session) return
    write ??= contents.opened.writes(parts)
    write(session)
  }
}
