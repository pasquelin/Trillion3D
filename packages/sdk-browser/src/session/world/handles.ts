import {
  createWorldNotices,
  noticeGraph,
  type WorldNotices,
} from '../../diagnostic/world/worldNotices.ts'
import { hearGraphs } from '../../materials/graph/graphSaid.ts'
import type { DiagnosticMode } from '../../../../sdk-core/src/diagnostic/views.ts'
import { diagnosticRefusal } from '../../api/diagnosticApi.ts'
import { renamed } from '../../../../sdk-core/src/contracts/renamedNames.ts'
import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { MeasuredWorld } from '../explorer.ts'
import type { FrameInspection } from '../../diagnostic/inspection/types.ts'
import { engineErrorOf } from '../../../../sdk-core/src/contracts/errorCodes.ts'
import { families, familyNotices, familyRefusals } from '../host/families.ts'
import { debugMode, setDebugMode } from '../host/debugMode.ts'
import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { createWhyRecord, type WhyRecord } from '../../diagnostic/why/record.ts'
import type { WhyHandle } from '../../diagnostic/why/types.ts'
import { createTimeRecord, type TimeRecord } from '../../diagnostic/time/record.ts'
import type { TimeHandle, TimeOptions } from '../../../../sdk-core/src/diagnostic/frameTime.ts'
import { hlodCellView, type HlodCellView } from '../../geometry/hlod/hlodCellView.ts'
import type { HlodCellInfo } from '../../diagnostic/world/hlodCellInfo.ts'
import type { HlodHit } from '../../api/query/types.ts'
import type { LoadedModel } from './models/loadedModel.ts'
import type { WorldRootsHold } from '../../geometry/hlod/worldRoots.ts'
import type { MeshEdges, MeshEdgesOptions } from '../../../../sdk-core/src/diagnostic/meshEdges.ts'
import { resolveMeshEdges } from './meshEdgesOption.ts'
import type { ImageSequences } from '../../frame/render/imageSequences.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { AssemblyOf } from './assemblies/assemblyOf.ts'

/**
 * `world.diagnostic`: the view mode, applied to every session the world opens, and the world's
 * own channel, whose notices reach every page channel (`worldNotices.ts`). A mode the engine
 * does not know or does not offer here (`diagnosticRefusal`, the check the session's
 * `setDiagnostic` makes), or one the session in place refuses, is said once on the console and
 * ignored: the view keeps the mode it had, and a session opening later never inherits it.
 */
export function worldDiagnostic(
  explorer: () => MeasuredWorld | null,
  debug?: boolean,
  invalidate: () => void = () => {},
  /** What the world draws now: its loaded models, which an HLOD cell's objects are named under,
   *  and the chain of HLOD cells its session draws (`runtimeParts.ts`, `worldChain`). */
  world: () => DiagnosedWorld = () => NO_WORLD,
  /** Who hears a failed opening (`failed`): the world's loading (`loading/state.ts`). */
  failedTo: (error: EngineError) => void = () => {},
) {
  if (debug) setDebugMode(true) // `WorldOptions.debug`
  const state = newDiagnosticState(explorer, invalidate, world)
  const notices = createWorldNotices()
  const unhearFamilies = hearFamilies(state, notices)
  const unhearGraphs = sayGraphsOn(notices)
  return {
    /** What the page holds: the view mode and the HLOD cell shown, read and written; the sessions
     *  opened and why the last one failed, read only. */
    handle: joined(diagnosticHandle(state), hlodCellHandle(state), refusedHandle(notices)),
    notices,
    /** Why each image was drawn or held, the world's one record: every session the world opens
     *  and the world's own steps write it (`../../diagnostic/why/record.ts`). */
    why: state.why,
    /** The frame's time, the world's one record: every session the world opens files into it
     *  while a reader is open (`../../diagnostic/time/record.ts`). */
    time: state.time,
    /** The world stopped: its notices close, and it hears no family nor graph refusal more. */
    close() {
      unhearFamilies()
      unhearGraphs()
      notices.close()
      for (const answer of state.awaiting ?? []) answer(null)
      state.awaiting = null
      state.ending.abort()
    },
    /** Puts the world's view on a session just opened (`applyTo`). */
    apply: (opened: MeasuredWorld) => applyTo(state, opened),
    /** A session that could not open, or a scene that could not resolve: named on the handle and
     *  said on the console with the error thrown, stack included. An engine error is kept as it
     *  is, and a bare documented code — the `WEBGPU_LOST` of the engine — becomes that
     *  code; anything else is `SESSION_OPEN_FAILED`. */
    failed: failedOf(state, failedTo),
    report: reportOf(state),
    /** A session is about to open, or none is tried: a failure that may no longer hold is no
     *  longer shown. */
    opening() {
      state.error = null
    },
  }
}

/** The families that could not load, heard until the function it gives is called: one that
 *  failed (`FAMILY_LOAD_FAILED`, `../host/families.ts`) named on the world's handle and said on the
 *  console; one the image is right without (`aside`) a notice on `notices`, not an error. */
function hearFamilies(state: DiagnosticState, notices: WorldNotices) {
  const refused = (cause: EngineError) => {
    state.error = cause
    console.error('[trillion3d] An optional family did not load', cause)
  }
  const noticed = (cause: EngineError) =>
    notices.say('family-load-failed', cause.message, {
      kind: 'warning',
      code: cause.code,
      family: cause.details.family,
    })
  familyRefusals.subscribe(refused)
  familyNotices.subscribe(noticed)
  return () => {
    familyRefusals.unsubscribe(refused)
    familyNotices.unsubscribe(noticed)
  }
}

/** A session that could not open, or a scene that could not resolve (`worldDiagnostic`, `failed`):
 *  named on the handle, told to `failedTo`, and said on the console with the error thrown. */
const failedOf =
  (state: DiagnosticState, failedTo: (error: EngineError) => void) => (cause: unknown) => {
    state.error = engineErrorOf(cause, 'SESSION_OPEN_FAILED', "The world's session failed to open")
    failedTo(state.error)
    console.error('World session failed', cause)
  }

/** `world.diagnostic.refused`: what the world could not take — a mesh whose cut failed, a model, a
 *  picture —, each `what` and `reason` as its notice said it on `content-refused`, in order, read
 *  only: the census a page or a bench reads of what the world does not draw. */
const refusedHandle = (notices: WorldNotices) => ({
  /** What the world could not take — a mesh whose cut failed, a model, a picture —, each with its
   *  `what` and its `reason`, in the order the world said so; read only. */
  get refused(): readonly { what: string; reason: string }[] {
    return notices.refused.slice()
  },
})

/** Says on `notices` what the engine says of the graphs the world draws — a refusal, or that one
 *  compiles again (`../../materials/graph/graphSaid.ts`) —, the world keyed by its notices, which
 *  its contents' table claims its copies under (`contents.ts`), until the function it gives is
 *  called. */
const sayGraphsOn = (notices: WorldNotices) =>
  hearGraphs(notices, (said) => noticeGraph(notices, said))

/** What a page's callback threw that the world went on through — an avatar's `onPossessed` or
 *  `onUnpossessed`, `world.controls`' dispose included —: named on the handle, an engine error as it
 *  is (a refusal it met, `NO_VEHICLE`), anything else `INTERNAL`, and said on the console. */
const reportOf = (state: DiagnosticState) => (cause: unknown) => {
  state.error = engineErrorOf(cause, 'INTERNAL', "An avatar's callback threw")
  console.error("[trillion3d] An avatar's callback threw", cause)
}

/** Puts the mode, the freeze and the HLOD cell shown on a session just opened; the world's own,
 *  never the page's. A mode this session refuses falls back to `beauty`, so an opening never fails
 *  on it. The inspections asked before it opened are answered by it. */
function applyTo(state: DiagnosticState, opened: MeasuredWorld) {
  state.sessions++
  if (state.mode !== 'beauty' && !put(state, opened, state.mode)) state.mode = 'beauty'
  if (state.freeze) opened.freezeCut(true)
  if (state.meshEdges) opened.setMeshEdges(state.meshEdges)
  if (state.hlodCell) opened.showHlodCell(state.hlodCell)
  for (const answer of state.awaiting?.splice(0) ?? []) answer(opened.inspectFrame())
}

/** What a world draws, as its diagnostic reads it: its loaded models, and the chain of HLOD cells
 *  its session draws (`runtimeParts.ts`, `worldChain`). */
type DiagnosedWorld = {
  readonly models: Iterable<LoadedModel>
  chain(): WorldRootsHold | undefined
  /** The run-time assembly an object is placed in now (`assemblies/assemblyOf.ts`). */
  assemblyOf(object: Object3D): AssemblyOf | null
}
/** A world that draws nothing. */
const NO_WORLD: DiagnosedWorld = { models: [], chain: () => undefined, assemblyOf: () => null }

/** What `world.diagnostic` holds: the session in place, the mode, the sessions opened, the last
 *  failure, and what was already said on the console. */
type DiagnosticState = {
  explorer: () => MeasuredWorld | null
  /** Asks the world for a frame. */
  invalidate: () => void
  /** What the world draws now (`DiagnosedWorld`). */
  world: () => DiagnosedWorld
  mode: string
  /** The edges laid over the view, none by default (`meshEdges`). */
  meshEdges: MeshEdges | null
  freeze: boolean
  /** The HLOD cell the view shows alone or over the rest, none by default. */
  hlodCell: HlodCellView | null
  /** The inspections asked before any session opened, answered by the first that opens; `null`
   *  once the world closed. */
  awaiting: ((inspection: Promise<FrameInspection | null> | null) => void)[] | null
  /** Aborted as the world closes: what waits for a session of it gives up. */
  ending: AbortController
  sessions: number
  error: EngineError | null
  said: Set<string>
  /** Why each image was drawn or held, the world's one record (`../../diagnostic/why/record.ts`). */
  why: WhyRecord
  /** The frame's time, the world's one record (`../../diagnostic/time/record.ts`). */
  time: TimeRecord
}

const newDiagnosticState = (
  explorer: () => MeasuredWorld | null,
  invalidate: () => void,
  world: () => DiagnosedWorld,
): DiagnosticState => ({
  explorer,
  invalidate,
  world,
  hlodCell: null,
  why: createWhyRecord(),
  time: createTimeRecord(),
  mode: 'beauty',
  meshEdges: null,
  freeze: false,
  awaiting: [],
  ending: new AbortController(),
  sessions: 0,
  error: null,
  said: new Set(),
})

function warn({ said }: DiagnosticState, text: string) {
  if (said.has(text)) return
  said.add(text)
  console.warn(`[trillion3d] world.diagnostic.mode: ${text}`)
}

/** Puts `name` on `session`; false, said on the console, when the session refuses it. */
function put(state: DiagnosticState, session: MeasuredWorld, name: string) {
  try {
    session.setDiagnostic(name as DiagnosticMode)
    return true
  } catch (error) {
    warn(state, `'${name}' refused by this session (${(error as Error).message})`)
    return false
  }
}

/** `world.diagnostic` as the page reads and writes it. */
function diagnosticHandle(state: DiagnosticState) {
  return joined(diagnosticViewHandle(state), diagnosticFrameHandle(state), diagnosticReads(state))
}

/** `world.diagnostic`'s members that choose what the image shows: its mode, its mesh edges, the debug mode. */
const diagnosticViewHandle = (state: DiagnosticState) => ({
  /** The view mode: `'beauty'` for the normal image, or a mode that shows how the engine works. */
  get mode() {
    return state.mode
  },
  set mode(given: string) {
    // A mode named as it was before it was renamed is shown, and read back, under its new name.
    const next = renamed('diagnosticMode', given)
    const refusal = diagnosticRefusal(next)
    if (refusal) {
      warn(state, refusal)
      return
    }
    const session = state.explorer()
    if (!session || put(state, session, next)) state.mode = next
  },
  /** The edges of every triangle the image shows, laid over whatever view the mode draws — the lit image with its wireframe —: `true` in each
   *  surface's colour, `{ color, opacity }`, or `false` / `null` for none (the default), from
   *  the next frame; read back as the engine draws them (`MeshEdges`). Kept for every session
   *  the world opens; an opacity out of 0 to 1 is refused with a `TypeError`, nothing changed.
   *  Off, no pass is made, compiled or encoded. */
  get meshEdges(): MeshEdges | null {
    return state.meshEdges
  },
  set meshEdges(edges: MeshEdgesOptions | boolean | null) {
    state.meshEdges = resolveMeshEdges(edges)
    state.explorer()?.setMeshEdges(state.meshEdges)
    state.invalidate()
  },
  /** The page's debug mode (`WorldOptions.debug`): the frames are filed into the CPU step
   *  profile and the frame report only in it, from the next frame. */
  get debug() {
    return debugMode()
  },
  set debug(on: boolean) {
    setDebugMode(on)
  },
})

/** `world.diagnostic`'s members that hold or read the frame: the frozen cut, the inspection, the readers of why and time. */
const diagnosticFrameHandle = (state: DiagnosticState) => ({
  /** Whether the main view's cut is held at the camera it had when frozen: the image follows
   *  the camera, the cut — its levels, its HLOD, its
   *  frustum, its occlusion, its requests — does not (`../../frame/render/cutFreeze.ts`);
   *  the `xray` view then shows from aside what it submitted. Kept for every session the world
   *  opens. */
  get freeze() {
    return state.freeze
  },
  set freeze(frozen: boolean) {
    state.freeze = frozen
    state.explorer()?.freezeCut(frozen)
    state.invalidate()
  },
  /** The indices the main view's next image draws from, read between two frames: what has
   *  arrived, the clocks, the noise's and the jitter's ranks (`ImageSequences`); `null` before the
   *  world's session opened. Two runs of one sequence of frames on a fixed time step draw one
   *  image only where they agree. */
  sequences(): ImageSequences | null {
    return state.explorer()?.imageSequences() ?? null
  },
  /** Restarts the main view's image sequences as its first image finds them — the view cut, its
   *  histories dropped, the noise counted from its next image (`restartImageSequences`) —, so
   *  runs that reached one view by loadings of other lengths draw on one phase from there. A
   *  world on a fixed time step alone (`WorldOptions.fixedTimeStep`): refused by name on the wall
   *  clock (`SEQUENCES_NOT_FIXED`) and before its session opened (`SEQUENCES_NO_SESSION`). */
  restartSequences() {
    const session = state.explorer()
    if (!session) throw new Error('SEQUENCES_NO_SESSION: the world has no session open')
    session.restartSequences()
  },
  /** What the main view's next image computes, and where, in world metres: its cut's clusters
   *  by level and state, the shadow pages each light maps, the reflections' rays, the lights
   *  and both frustums (`FrameInspection`). Read once, after the next image, which it asks
   *  for — asked before the world's session opened, the first image it draws; `null` once the
   *  session closed or the world was disposed before. Nothing is kept or copied by any frame
   *  until asked. */
  inspect(): Promise<FrameInspection | null> {
    const session = state.explorer()
    const { awaiting } = state
    const read = session
      ? session.inspectFrame()
      : awaiting
        ? new Promise<FrameInspection | null>((answer) => awaiting.push(answer))
        : Promise.resolve(null)
    state.invalidate()
    return read
  },
  /** The reader of why each image was drawn or held: `world.diagnostic.why.open()`. */
  why: whyHandle(state.why),
  /** The reader of what each frame cost and why its interval is what it is:
   *  `world.diagnostic.time.open()`. */
  time: timeHandle(state.time),
})

/** `world.diagnostic`'s view of one HLOD cell (`../../geometry/hlod/hlodSolo.ts`). */
const hlodCellHandle = (state: DiagnosticState) => ({
  /** The HLOD cell whose stand-in the view shows whatever its distance — `cell` its rank in the
   *  chain, a hit's `hlod` as it is (`Intersection.hlod`) —: alone, every other cell drawing
   *  nothing, or over what the distance rule draws (`over`); at `level` 0 an HLOD 0 cell whose
   *  actor is of a level above shows its own rows, any other its actor, held while it is shown.
   *  `null`, the default: the distance rule alone. Kept for every session the world opens; a value
   *  not of that shape is refused with a `TypeError` naming its field, the view keeping its own. */
  get hlodCell(): HlodCellView | null {
    return state.hlodCell
  },
  set hlodCell(view: HlodCellView | null) {
    state.hlodCell = hlodCellView(view)
    state.explorer()?.showHlodCell(state.hlodCell)
    state.invalidate()
  },
  /** HLOD cell `cell` of the chain the world draws, and what its stand-in replaces now
   *  (`HlodCellInfo`): its levels, its parent, children and HLOD 0 cells, and the objects of those
   *  the partitions place now — not those of a cell file past its range —; `null` for a cell the
   *  chain lacks, or a world drawing none. Read once its code arrives, with the diagnostics
   *  family. */
  async hlodCellInfo(cell: number): Promise<HlodCellInfo | null> {
    const { models, chain } = state.world(),
      hold = chain()
    if (!hold?.table) return null
    return (await families.diagnostics.load()).hlodCellInfo(hold, models, cell)
  },
  /** The HLOD cells that stand for world actor `actor` (a `.t3dworld` actor's id), each as
   *  `hlodCell` shows it; only those of `level` when given (`hlodCellInfo.ts`).
   *  Read once its code arrives, with the diagnostics family. */
  async hlodCellsOf(actor: string, level?: number): Promise<HlodHit[]> {
    const hold = state.world().chain()
    if (!hold?.table) return []
    return (await families.diagnostics.load()).hlodCellsOf(hold, state.ending.signal, actor, level)
  },
  /** The run-time assembly `object` is placed in now (`AssemblyOf`): its cell, the placements the
   *  cell holds, whether it is merged, whether its merged mesh is live and whether `object` gives
   *  way to it; `null` for an object no assembly holds — not a mesh, one that joins no group, one
   *  still waiting to be placed, or any before the assemblies' code arrived. Read in O(1) from the
   *  assemblies' own state, nothing kept, no frame paying for it: what a law or a bench reads of
   *  the objects it judges. */
  assemblyOf(object: Object3D): AssemblyOf | null {
    return state.world().assemblyOf(object)
  },
  /** Whether the world's session draws an HLOD chain, read from its models
   *  (`runtimeParts.ts`, `worldChain`): O(1) while nothing enters or leaves the scene, cheap
   *  enough for every frame. */
  get hlodChain(): boolean {
    return !!state.world().chain()?.table
  },
})

/** The code the diagnostics family loads (`../host/families.ts`). */
type DiagnosticCode = Awaited<ReturnType<typeof families.diagnostics.load>>

/** A world's reader of one instrument: `open` loads the diagnostics family, then opens the reader
 *  over the world's record (`open` of the family's code), so the reading code reaches no page
 *  that never reads. */
const familyReader =
  <Options, Handle>(open: (code: DiagnosticCode, options?: Options) => Handle) =>
  async (options?: Options): Promise<Handle> =>
    open(await families.diagnostics.load(), options)

/** `world.diagnostic.why`: why each image was drawn or held. */
const whyHandle = (why: WhyRecord) => ({
  /** Opens a reader of why each image of every view was drawn or held, across the sessions the
   *  world opens: its verdict, the reason it was drawn by, the work unsettled, the term that drew a
   *  quiet view and the causes since its view's kept image (`WhyWindow`). The images are recorded
   *  from the moment it resolves — its reading code arrives first, with the diagnostics family —
   *  until it closes (`close()`); with no reader open, the frames record nothing. */
  open: familyReader<void, WhyHandle>((code) => code.openWhy(why)),
})

/** `world.diagnostic.time`: what each frame cost, and why its interval is what it is. */
const timeHandle = (time: TimeRecord) => ({
  /** Opens a reader of the frame's time across the sessions the world opens (`TimeWindow`): each
   *  frame's interval explained on the display's refreshes, the CPU's stages, the GPU's image,
   *  stages and passes, the work submitted outside the images and the device's idle, each number
   *  with its count and its error bound. The GPU timer samples one image in `every` (1 by default)
   *  while it is open, the work outside the images is timed, and the frames record from the moment
   *  it resolves — its reading code arrives first, with the diagnostics family — until it closes
   *  (`close()`). With no reader open, nothing is recorded, and the timer samples only what the
   *  engine itself reads (an automatic render scale). One that asks `drawStill` draws every still
   *  image again while open (`TimeOptions.drawStill`). */
  open: familyReader<TimeOptions, TimeHandle>((code, options) => code.openTime(time, options)),
})

/** What `world.diagnostic` shows of the sessions, read only. */
const diagnosticReads = (state: DiagnosticState) => ({
  /** Sessions the world has opened so far: a change that reopens one shows here. */
  get sessions() {
    return state.sessions
  },
  /** Why the last session could not open, as a named engine error: its `code` is one of those
   *  documented on `EngineError` (`WEBGPU_LOST` when WebGPU lost its device, `FAMILY_LOAD_FAILED`
   *  when an optional family did not load, then too), or `SESSION_OPEN_FAILED` for a reason
   *  without one. An `EngineError` of a documented code is
   *  the one thrown; any other error is converted, and the error thrown is then in
   *  `details.cause`. `null` from the start of each opening, and when nothing is tried. */
  get error() {
    return state.error
  },
  /** Every view mode the engine offers. */
  get modes() {
    const current = state.explorer()
    return current ? Object.keys(current.diagnostics) : ['beauty']
  },
})
