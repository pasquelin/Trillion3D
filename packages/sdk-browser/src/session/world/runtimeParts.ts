import type { MeasuredWorld } from '../explorer.ts'
import { families } from '../host/families.ts'
import { requireSdkWasm } from '../../wasm/sdkWasm.ts'
import { warmPageWorkers } from '../../geometry/work/host.ts'
import { blueNoiseBytes } from '../../gpu/noise/blueNoiseSource.ts'
import { buildWorldSource } from './source.ts'
import type { createRequestLoop } from './requestLoop.ts'
import type { createWorldContents } from './contents.ts'
import type { createWorldLights } from './lights.ts'
import type { createWorldVolumes } from './volumes.ts'
import type { createWorldDecals } from './decals.ts'
import type { createWorldBackground } from './background.ts'
import type { worldReopens } from './reopen.ts'
import type { followPageCamera } from './camera.ts'
import type { namedMove } from './sceneMethods.ts'
import type { WorldRuntimeInputs } from './runtimeInputs.ts'
import type { MeasuredWorldOptions } from '../options.ts'
import { NO_STAND_IN, readingHolds, type BoxHolds, type MeshStandIn } from './readingHolds.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { DYNAMIC_UPLOAD_BUDGET_BYTES } from './dynamic/dynamic.ts'
import { vertexUploads } from './dynamic/dynamicRanges.ts'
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
}

/** What the steps of a world runtime share (`runtime.ts`). */
export type WorldRuntimeParts = {
  inputs: WorldRuntimeInputs
  state: WorldRuntimeState
  contents: ReturnType<typeof createWorldContents>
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
  const built = buildWorldSource(plan)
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
 * The page's lights, its environment and the lit view written into the store of a session about to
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
}

/** The rounds of a pass past the one under way at the first ask that may still hold the first
 *  image (`contentsArriving`): a pass that never runs dry of new meshes ahead holds it no longer. */
const LATER_ROUNDS_HELD = 3

/**
 * Whether the world's scene still has content on its way to its session, as it stood when the
 * session first asked (`EngineContext.arriving`, read once the rest of its view loaded): the round
 * of its resolution then under way — a mesh's cut —, then the seat of what that round and the
 * changes before it landed (`seatWanted`), then what that seat and those before it handed to the
 * session and is not taken or refused yet (`contents.joining`): a batch whose classes still
 * compile, a model, a variant. A terrain made while the session opened, whose material's program
 * compiles seconds, is in its first image, never the sky's ground where it will stand.
 * While a pass runs, the rounds up to `LATER_ROUNDS_HELD` past that one hold too, for the meshes
 * they read for the first time since the first ask and those asked for the next round never read
 * since (`contents.toRead`): a terrain whose components were asked as the first round ran
 * (a-meadow-in-the-wind, #1677: 9 meshes behind, then ~1800 with 604 in band 1). Such a mesh, once
 * landed, holds till the seat that takes it and the joins then in flight are through — where the
 * view's test keeps it: the meadow's meshes behind hold nothing. The marks of what each round
 * read are the same for every call, whatever its test, so that each call of a frame answers as one
 * would. What is asked past those rounds, or a mesh read again, is not waited for: a scene that
 * changes at every frame — a page writing a mesh's geometry each frame, a resolution that never
 * runs dry, joins that follow one another — holds the first image a bounded count of rounds, one
 * seat and the joins then in flight, never forever. Never a model still loading over the network:
 * the indicator says that one, and the image the scene holds is shown meanwhile. Given the view's
 * test `holds` (`BoxHolds`), a round waits only for the meshes it still reads in the view's band 1,
 * or whose box is not known: those beside, behind or out of the view land after the first image,
 * which never held them. `standIn` tells the error, in the mesh's units, of the coarse version a
 * mesh still cut is drawn by meanwhile, none by default (`NO_STAND_IN`): `readingHolds` weighs it.
 * One answer per session: each opening asks its own.
 *  @internal */
export function contentsArriving(
  { state, resolves, contents }: WorldRuntimeParts,
  standIn: MeshStandIn = NO_STAND_IN,
) {
  const marks = new ArrivalMarks(state, contents)
  // The seat and joins the first image waits for, read at the first call past the reads.
  const first: Joins = { seat: -1, joined: undefined }
  /** Whether a later round of the pass reads, or asks for the next, a mesh new to it that holds. */
  const laterHolds = (holds?: BoxHolds) =>
    marks.inWindow() &&
    (readingHolds(contents.reading ?? EMPTY, holds, standIn, marks.fresh) ||
      readingHolds(contents.toRead ?? EMPTY, holds, standIn, marks.unread))
  /** Whether a mesh new to a later round, landed, that `holds` keeps waits for its seat or joins. */
  const landedHolds = (holds?: BoxHolds) =>
    marks.landed.some((group) => readingHolds(group.meshes, holds, standIn))
  return (holds?: BoxHolds) => {
    marks.take(Boolean(resolves.running))
    // The round under way ended, or its pass did, by a throw too; till then, only the meshes it
    // still reads that the view's band 1 holds, or whose box is not known (`readingHolds`).
    if (resolves.running) {
      if (state.rounds < marks.round && readingHolds(contents.reading, holds, standIn)) return true
      if (laterHolds(holds)) return true
    }
    if (landedHolds(holds)) return true
    if (first.seat < 0) first.seat = marks.nextSeat()
    return state.seats < first.seat || !marks.joinsThrough(first)
  }
}

/** What `contentsArriving` marks of a world's resolution, the same for every call whatever its view
 *  test: the round each mesh was first seen read in, the meshes new to a later round, and those
 *  landed, by the seat that takes them. */
class ArrivalMarks {
  /** The round under way at the first ask, or the next if a pass runs; -1 till then. */
  round = -1
  // The round each mesh was first seen read in since the first ask: one read again holds no more.
  readonly firstRead = new WeakMap<Mesh, number>()
  // The meshes new to a later round of the pass, still read or asked for the next round; and those
  // landed, by the seat that takes them and the joins then in flight (`Landed`), till both are
  // through.
  readonly readLater = new Set<Mesh>()
  readonly landed: Landed[] = []
  // The count of changes of the lists last marked (`contents.listed`), and the round: a call that
  // finds them unchanged marks nothing again. None counted (`undefined`), each call marks them.
  readonly last = { rounds: -1, listed: undefined as number | undefined }
  readonly state: WorldRuntimeParts['state']
  readonly contents: WorldRuntimeParts['contents']
  constructor(state: WorldRuntimeParts['state'], contents: WorldRuntimeParts['contents']) {
    this.state = state
    this.contents = contents
  }
  /** The marks taken for this call: the round fixed at the first ask, then marked and settled. */
  take(running: boolean) {
    if (this.round < 0) this.round = this.state.rounds + (running ? 1 : 0)
    this.mark()
    this.settle()
  }
  /** Whether the round under way is one of those held past the first ask's. */
  inWindow() {
    return this.state.rounds < this.round + LATER_ROUNDS_HELD
  }
  /** Whether `mesh` was first seen read in the round under way. */
  readonly fresh = (mesh: Mesh) => this.firstRead.get(mesh) === this.state.rounds
  /** Whether `mesh` was never seen read since the first ask. */
  readonly unread = (mesh: Mesh) => !this.firstRead.has(mesh)
  /** Every mesh the round reads marked with the round it was first seen read in; the meshes new to
   *  a later round, read or asked never read, kept — one asked may be read and land between two
   *  calls —; and those in neither list since, landed, filed by their seat. Whatever view test is
   *  asked after: every call reads the same marks. */
  mark() {
    const { state, contents, last, firstRead, readLater } = this
    const listed = contents.listed
    if (listed !== undefined && last.listed === listed && last.rounds === state.rounds) return
    Object.assign(last, { rounds: state.rounds, listed })
    const reading = contents.reading ?? EMPTY,
      toRead = contents.toRead ?? EMPTY
    const window = this.inWindow(),
      later = state.rounds >= this.round && window
    for (const mesh of reading)
      if (!firstRead.has(mesh)) {
        firstRead.set(mesh, state.rounds)
        if (later) readLater.add(mesh)
      }
    // What is asked is read by a later round.
    if (window) for (const mesh of toRead) if (this.unread(mesh)) readLater.add(mesh)
    let seated: Landed | undefined
    for (const mesh of readLater)
      if (!reading.has(mesh) && !toRead.has(mesh)) {
        readLater.delete(mesh)
        seated ??= this.landedBy(this.nextSeat())
        seated.meshes.add(mesh)
      }
  }
  /** The seat that takes what lands now: the one asked, or the next one. */
  nextSeat() {
    return this.state.seats + (this.state.seatWanted ? 1 : 0)
  }
  /** Whether the joins in flight once `group`'s seat was taken are through (`contents.joining`),
   *  read at the first call that asks. */
  joinsThrough(group: Joins) {
    if (group.joined === undefined) {
      const joining = this.contents.joining
      group.joined = !joining
      void joining?.then(() => (group.joined = true))
    }
    return group.joined
  }
  /** The meshes landed that the seat `at` takes, filed once (`landed`). */
  landedBy(at: number) {
    const found = this.landed.find((group) => group.seat === at)
    if (found) return found
    const group: Landed = { seat: at, joined: undefined, meshes: new Set() }
    this.landed.push(group)
    return group
  }
  /** The groups landed whose seat and joins are through let go; the joins of each seat taken
   *  read as it is (`contents.joining`). Whatever view test is asked. */
  settle() {
    const { landed } = this
    for (let at = landed.length - 1; at >= 0; at--) {
      const group = landed[at]
      if (this.state.seats >= group.seat && this.joinsThrough(group)) landed.splice(at, 1)
    }
  }
}

/** A seat waited for (`contentsArriving`), and whether the joins in flight once it was taken are
 *  through; undefined till a call asks. */
type Joins = { seat: number; joined: boolean | undefined }

/** Meshes new to a later round of a pass that landed (`contentsArriving`), by the seat that takes
 *  them and its joins. */
type Landed = Joins & { readonly seat: number; meshes: Set<Mesh> }

/** No mesh: what a list absent reads as past the first round (`contentsArriving`). */
const EMPTY: ReadonlySet<Mesh> = new Set()

/** What a world tells the session it opens is still on its way (`contentsArriving`), weighing the
 *  stand-in each mesh still cut shows meanwhile (`cuts.standIn`, the coarse version of a large
 *  static surface): a mesh ahead past where its stand-in strays by a pixel holds no first image.
 *  @internal */
export const worldArriving = (parts: WorldRuntimeParts) =>
  contentsArriving(parts, parts.contents.cuts.standIn)

/** The session opened on `built`, with the options it opens under; none, said, when it fails. */
async function openSession(parts: WorldRuntimeParts, built: ReturnType<typeof buildWorldSource>) {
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
      arriving: worldArriving(parts),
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
    state.closed = 'its session failed to open'
    if (!state.disposed) inputs.diagnostic.failed(error) // cut short by disposal, it failed nothing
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
function warmOpening(ownEngine: boolean | undefined) {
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
  const { inputs, state, contents, lights, volumes, decals, background, invalidate } = parts
  const { poses, cuts } = contents
  const uploads = vertexUploads(
    () => state.explorer,
    () =>
      noticeRefused(
        inputs.diagnostic.notices,
        'rewritten vertices',
        'the engine cannot write them in place: they are not drawn',
      ),
  )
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
    cuts.dynamic.upload(DYNAMIC_UPLOAD_BUDGET_BYTES, uploads)
    if (poses.pending)
      poses.apply(
        inputs.scene,
        contents.seats,
        contents.models,
        (rows, pairs, runs) => session.updatePlacementRuns(rows, pairs, runs),
        {
          key: session,
          epoch: contents.seatEpoch,
          link: (parent, world, links, whole) =>
            session.composePlacements(parent, world, links, whole),
        },
        (rows, moves, count, from) => session.followPlacements(rows, moves, count, from),
      )
    if (state.lightsChanged) {
      session.setEnvironment({
        ...inputs.display(),
        irradiance: lights.sync(session),
      })
      // The rectangles' pictures their lights hold, handed to the session's atlas once each, again where written.
      session.syncRectLightPictures(lights.pictures)
      // The sky module's parts, after the lights its sun is: the engine takes a word it holds as
      // none (`applySkyToRuntime`), the clouds, their shadow maps and the sky light's capture
      // reading the lights themselves.
      session.applySky(inputs.modules.sky.resolved)
    } else if (state.picturesChanged) session.syncRectLightPictures(lights.pictures)
    state.lightsChanged = state.picturesChanged = false
    volumes.sync(session)
    decals.sync(session)
    // A mirror that changed may show water the frame's step did not see move: the next one reads it.
    if (session.syncPlacedObjects(contents.placedObjects, inputs.diagnostic.notices))
      session.invalidate()
    background.write(session)
  }
}
