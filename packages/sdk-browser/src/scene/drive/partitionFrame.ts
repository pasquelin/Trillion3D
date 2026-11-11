/**
 * The session's side of a partitioned scene (#404): the rows are sized for its camera's view and
 * the pages of the cell index on its way and the cells it reaches are read and placed before the
 * engines read the rows (`primePartitions`, #575), and before every frame the pages and the cells
 * follow the camera through the session's streamer, the page worker pool and the engine
 * (`createPartitionFrame`), by the grids' loading ranges around its eye (`../../geometry/partition/plan.ts`).
 */
import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { entryOf } from '../../../../math/src/sequence/counts.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { Engine } from '../../session/engine/types.ts'
import type { FrameBudget } from '../../geometry/integration/frameBudget.ts'
import { resolveCameraWorld, type ViewCamera } from '../../camera/world.ts'
import { writeNormalizedVector3 } from '../../../../math/src/vector/vector.ts'
import { sum } from '../../../../math/src/scalar/quantile.ts'
import type { PartitionCells } from '../../geometry/partition/cells.ts'
import type { PageStreaming } from '../../geometry/streaming/pageStreamer.ts'
import { patientTask } from '../../geometry/work/host.ts'
import { cellRows, type CellRows } from '../../geometry/partition/cellDecode.ts'
import { createViewAsks } from './viewAsks.ts'
import type { PageBody } from '../../geometry/partition/cellIndex.ts'
import type { WorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import type { HlodCellView } from '../../geometry/hlod/hlodCellView.ts'
import type { CellPrimeIo } from '../../geometry/partition/cellsPrime.ts'
import type { PartitionFeed, SourceRecord } from '../../geometry/partition/sourceFeed.ts'

/** The streaming source a camera is, written into `view`: where its eye stands in the world — the
 *  source's location the grids' ranges are read from — and where it looks, unit, its `-z`: the
 *  source's axis the cells are sorted by, weighed by their distance and their angle to it; and its
 *  up, unit, its `y`: where a view looking straight down heads. */
function viewOf(
  camera: ViewCamera,
  view = { eye: new Float64Array(3), axis: new Float64Array(3), up: new Float64Array(3) },
) {
  const elements = resolveCameraWorld(camera).matrixWorld.elements
  view.eye[0] = elements[12]
  view.eye[1] = elements[13]
  view.eye[2] = elements[14]
  writeNormalizedVector3(view.axis, 0, -elements[8], -elements[9], -elements[10])
  writeNormalizedVector3(view.up, 0, elements[4], elements[5], elements[6])
  return view
}

/** The file of the partition at `url` read by the page worker pool, off the main thread (#575): `cells`,
 *  a cell file into its rows; `cellPage`, a page of the cell index. A refusal keeps its code — a page
 *  of another version stays `UNSUPPORTED_SCENE_TABLES` — and names the file. */
function refused(answer: Awaited<ReturnType<typeof patientTask>>, url: string): never {
  const message = answer.ok ? 'PAGE_TASK_FAILED' : answer.message
  const code = (!answer.ok && answer.refusal) || 'INVALID_SCENE_TABLES'
  throw new EngineError(code, message, { url })
}
async function decodeCell(bytes: Uint8Array, url: string): Promise<CellRows> {
  const answer = await patientTask('cells', bytes, url)
  return answer.ok && answer.cells ? cellRows(answer.cells) : refused(answer, url)
}
async function decodePage(bytes: Uint8Array, url: string): Promise<PageBody> {
  const answer = await patientTask('cellPage', bytes, url)
  return answer.ok && answer.cellPage ? answer.cellPage : refused(answer, url)
}

/**
 * Sizes the rows for `camera`'s view — for every node when no owner can open the session again
 * (`owned` false) —, then runs each partition's frame to completion (`PartitionCells.prime`) under
 * the session's `streaming` settings — every default when absent —, its reads through the streamer
 * at the head of its queue, its decodes on the page worker pool; the bytes read. The cells of a
 * model placed again in a running session prime under its growth and update (`running`): the rows
 * they share with its other placements grow in place, never behind its engines.
 */
export async function primePartitions(
  partitions: readonly PartitionCells[],
  camera: ViewCamera,
  streamer: PageStreaming,
  owned: boolean,
  signal?: AbortSignal,
  { streaming, running, partition }: Pick<CellPrimeIo, 'streaming' | 'running' | 'partition'> = {},
) {
  const { eye } = viewOf(camera)
  const io = {
    read: (url: string, priority?: number) =>
      streamer.readBytes(url, signal ?? streamer.signal, priority),
    decode: decodeCell,
    decodePage,
    admit: streamer.admit,
    forget: streamer.forget,
    streaming,
    running,
    partition,
  }
  const bytes = await Promise.all(partitions.map((cells) => cells.prime(eye, io, owned)))
  return sum(bytes)
}

type Inputs = {
  streamer: PageStreaming
  camera: ViewCamera
  engine: Engine
  /** The session's one integration budget per frame (`EngineContext.frameBudget`): cells spend
   *  from it before the arrival drain and the engine's row records spend the rest. */
  budget: FrameBudget
  /** Asked once the camera's view, or a parent's stretch, outgrew the rows sized at open on an
   *  engine that grows no buffer in place: the owner opens the session again. Absent, a cell
   *  past those rows waits. */
  renew?: () => void
  /** How the view streams the cells, the session's settings as they stand at each frame; absent,
   *  every setting's default. */
  streaming?: () => WorldStreaming
  /** The HLOD cell the view shows alone or over the rest as it stands at each frame
   *  (`world.diagnostic.hlodCell`); absent, none. */
  hlodCell?: () => HlodCellView | null
  /** The world's streaming sources and what hears its cells, read at each frame; the word on the
   *  streaming's completion is given back to it (`PartitionFeed.complete`). Absent, the camera
   *  streams alone. */
  partition?: PartitionFeed
}

type CellIo = Parameters<PartitionCells['frame']>[1]

/** The io of `cells`: what its frames read the streamer and the engine by. */
function cellIo(
  cells: PartitionCells,
  deps: {
    inputs: Inputs
    request: (urls: readonly string[], priority?: number) => void
    update: (...range: Parameters<Engine['updatePlacements']>) => void
  },
): CellIo {
  const { inputs, request, update } = deps
  const { streamer, engine: backend, renew } = inputs
  return {
    bytes: (url: string) => streamer.getBytes(url),
    decode: decodeCell,
    decodePage,
    failed: (url: string) => streamer.failed(url),
    request,
    admit: streamer.admit,
    forget: streamer.forget,
    update,
    grow: backend,
    compose: (parent, world, links, whole) =>
      backend.composePlacements(parent, world, links, whole),
    // Told once the frame is over: the owner's reopen runs no world code inside a partition's frame.
    outgrown: renew && (() => queueMicrotask(renew)),
    // While the cut packs this partition's world DAG, it draws each HLOD cell as the cells
    // tell it.
    get world() {
      return backend.worldCells(cells.world)
    },
    get streaming() {
      return inputs.streaming?.()
    },
    get hlodCell() {
      return inputs.hlodCell?.()
    },
    partition: inputs.partition,
    get initialLoad() {
      return backend.initialLoad()
    },
    // What the view's velocity is measured by, seconds.
    get time() {
      return performance.now() / 1000
    },
  }
}

/** Each partition's io (`cellIo`), made once: its world cells read anew each frame, a cut made
 *  again lending its own. */
function cellIos(deps: Parameters<typeof cellIo>[1]) {
  const ios = new WeakMap<PartitionCells, CellIo>()
  const make = (cells: PartitionCells) => cellIo(cells, deps)
  return (cells: PartitionCells) => entryOf(ios, cells, make)
}

/** What the frame's steps leave for its `pending`: the reads the last asked, and the partitions
 *  still followed that left a page or cell for a later frame; and whether a partition's load
 *  blocked on slow streaming at the last step, and as the engine was told
 *  (`Engine.streamingBlocks`). */
type FrameRun = {
  reads: Promise<void>[]
  later: Set<PartitionCells>
  blocks: boolean
  told: boolean
}

/** The reads the last step asked and each followed cell's own reads and decodes, settled: true
 *  while one of them, or a cell waiting for a frame, may place a cell. */
async function pendingOf(followed: ReturnType<typeof createFollowed>, run: FrameRun) {
  const waits: Promise<unknown>[] = [...run.reads],
    asked = waits.length
  run.reads.length = 0
  for (const cells of followed.cells) {
    for (const read of cells.reads()) waits.push(read)
    for (const decode of cells.decodes()) waits.push(decode)
  }
  // A cell's own read or decode landing may place it; the reads the step asked are waited on.
  const turned = waits.length > asked
  await Promise.all(waits)
  return run.later.size > 0 || turned || followed.unsettled
}

/** Whether a partition followed blocks on slow streaming. */
function blocking(followed: ReadonlySet<PartitionCells>) {
  for (const cells of followed) if (cells.blocking) return true
  return false
}

/** The partitions a frame follows, in the order they joined — the earlier spend the frame's budget
 *  first; one left then followed again joins last. One followed while a step walks them joins once
 *  the walk is over, one left then is reached no more and closed once it is over (`settle`): no
 *  partition is closed inside a frame of its own. The walk says whether one was left. */
function createFollowed() {
  const cells = new Set<PartitionCells>(),
    joining = new Set<PartitionCells>(),
    leaving = new Set<PartitionCells>()
  const state = { walking: false, left: false }
  return joined({
    cells: cells as ReadonlySet<PartitionCells>,
    /** Whether `one` is followed from now on — not followed already —: during a walk, once it
     *  joins. */
    add(one: PartitionCells) {
      if (cells.has(one) || joining.has(one)) return false
      ;(state.walking ? joining : cells).add(one)
      return true
    },
    /** `one` followed no more, closed by `close` — during a walk, once it is over; one whose close
     *  throws stays followed. */
    leave(one: PartitionCells, close: (one: PartitionCells) => void) {
      if (state.walking) {
        state.left ||= cells.has(one)
        leaving.add(one)
      } else close(one)
      cells.delete(one)
      joining.delete(one)
    },
    /** Visits each partition followed; whether one was left meanwhile. */
    walk(visit: (one: PartitionCells) => void) {
      state.walking = true
      state.left = false
      try {
        for (const one of cells) visit(one)
      } finally {
        state.walking = false
      }
      return state.left
    },
    /** The walk is over: those left during it are closed by `close` — one whose close throws, and
     *  those after it, closed at the next step's, followed no more —, then those followed during it
     *  join. */
    settle(close: (one: PartitionCells) => void) {
      const left = leaving.size ? [...leaving] : NONE
      leaving.clear()
      try {
        for (let at = 0; at < left.length; at++)
          try {
            close(left[at])
          } catch (error) {
            for (const one of left.slice(at)) leaving.add(one)
            throw error
          }
      } finally {
        for (const one of joining) cells.add(one)
        joining.clear()
      }
    },
    /** Whether a partition left waits for its close (`settle`): a step is drawn for it. */
    get unsettled() {
      return leaving.size > 0
    },
  })
}
const NONE: readonly PartitionCells[] = []

/** What a step's end reads: the asker, the engine told whether a load blocks, a partition's close. */
type StepEnd = {
  asks: ReturnType<typeof createViewAsks>
  backend: Engine
  close: (one: PartitionCells) => void
}

/** The step is over, whatever it threw: the partitions left in it closed and those followed in it
 *  joined (`createFollowed`, `settle`). A walk that went through (`walked`) lets go what no cell
 *  followed asked — every read of a cell that left, the last one's included —, never during the
 *  step, which a cell leaving inside it would cut short, and tells the engine whether a load
 *  blocks as it moves; one cut short by a throw leaves both as they stood. */
function endStep(
  followed: ReturnType<typeof createFollowed>,
  run: FrameRun,
  { asks, backend, close }: StepEnd,
  walked: boolean,
) {
  try {
    followed.settle(close)
  } finally {
    if (walked) {
      asks.end()
      if (run.blocks !== run.told) backend.streamingBlocks((run.told = run.blocks))
    }
  }
}

/** `cells` followed no more (`createFollowed`, `leave`), each whatever another's close throws: the
 *  first throw is said once all were. */
function leaveAll(
  followed: ReturnType<typeof createFollowed>,
  run: FrameRun,
  close: (one: PartitionCells) => void,
  cells: readonly PartitionCells[],
) {
  let failed = false,
    failure: unknown
  for (const one of cells)
    try {
      followed.leave(one, close)
      run.later.delete(one)
    } catch (error) {
      if (failed) continue
      failed = true
      failure = error
    }
  if (failed) throw failure
}

/** A step's visit of a partition followed: its frame run by `frame`, what it leaves for a later
 *  frame and whether its load blocks kept in `run` — but by one its own frame left. */
const visiting =
  (
    followed: ReadonlySet<PartitionCells>,
    run: FrameRun,
    frame: (cells: PartitionCells) => boolean,
  ) =>
  (cells: PartitionCells) => {
    if (frame(cells) && followed.has(cells)) run.later.add(cells)
    if (cells.blocking) run.blocks = true
  }

/** Whether every partition `cells` follows streamed what the world's sources `records` wish —
 *  every source, the camera's among them, when none are given (`PartitionCells.streamed`) —, under
 *  the session's settings as they stand, a file whose read the streamer refused for good waiting
 *  for nothing. */
function streamedAll(
  cells: ReadonlySet<PartitionCells>,
  inputs: Pick<Inputs, 'streamer' | 'partition' | 'camera' | 'streaming'>,
  records?: readonly SourceRecord[],
) {
  const { streamer, partition, camera } = inputs
  const failed = (url: string) => streamer.failed(url)
  // The camera where it stands now, and the settings as they stand: one moved or written since the
  // frame waits for one.
  const view = records ? undefined : viewOf(camera)
  const settings = inputs.streaming?.()
  for (const one of cells)
    if (!one.streamed(partition!.revision, records, failed, view, settings)) return false
  return true
}

/** The world's feed told how this session answers its queries — whether its cells streamed, what
 *  they told —, through `live`, which the session's step holds: once the session is gone, the feed
 *  holds none of it, its answers none (`PartitionFeed.complete`, `replay`). */
function answerQueries(live: { cells: ReadonlySet<PartitionCells>; inputs: Inputs }) {
  const feed = live.inputs.partition
  if (!feed) return
  const held = new WeakRef(live)
  feed.complete = (records) => {
    const now = held.deref()
    return now && streamedAll(now.cells, now.inputs, records)
  }
  feed.replay = (tell) => {
    for (const one of held.deref()?.cells ?? []) one.replay(tell)
  }
}

/**
 * The step a frame runs before it draws, over the partitions the session follows: those it was
 * opened with and those that join it while it runs (`follow`), until they leave (`leave`). The
 * frame alone holds them, and lends each its io for the length of a call (`PartitionCells.frame`,
 * `close`): one left — its placement destroyed — is kept by none of its lists, and a partition
 * keeps nothing of a frame gone (#1286). Its `pending` settles once the pages and cells the last frame asked for
 * within reach are read, those it handed to the page worker pool decoded, and the next of the
 * cells' holds on its way landed, true while one of them waits for a frame to place it, or a
 * decode or a hold landed: a still camera is drawn again until they all are. A read that failed
 * and is asked again stays on its way till it lands (`../../geometry/streaming/failures.ts`):
 * nothing else wakes the loop for it. Whether a partition's load blocks on slow streaming is told
 * to the engine as it moves (`Engine.streamingBlocks`).
 */
export function createPartitionFrame(inputs: Inputs) {
  const { streamer, camera, engine: backend, budget } = inputs
  const followed = createFollowed()
  const asks = createViewAsks(streamer)
  const run: FrameRun = { reads: [], later: new Set(), blocks: false, told: false }
  const request = (urls: readonly string[], priority?: number) => {
    // A read that fails is said by the streamer's own diagnostics; the frames ask it while they
    // need it (`viewAsks.ts`), and wait on it.
    for (const read of asks.ask(urls, undefined, priority)) run.reads.push(read)
  }
  const update = (...range: Parameters<Engine['updatePlacements']>) =>
    backend.updatePlacements(...range)
  const io = cellIos({ inputs, request, update })
  // The view is written in place each step: the cells read it as it stands.
  const seen = viewOf(camera)
  const visit = visiting(followed.cells, run, (cells) =>
    cells.frame(seen.eye, io(cells), budget, seen.axis, seen.up),
  )
  const ending: StepEnd = { asks, backend, close: (one) => one.close(io(one)) }
  // The world asks this session, the one that draws now, whether the sources' cells streamed.
  const live = { cells: followed.cells, inputs }
  answerQueries(live)
  const step = () => {
    run.reads.length = 0
    run.later.clear()
    run.blocks = false
    if (live.cells.size) viewOf(camera, seen)
    let walked = false
    try {
      // One stepped then left within the step blocks no more; none joining was weighed.
      if (followed.walk(visit)) run.blocks = blocking(followed.cells)
      walked = true
    } finally {
      endStep(followed, run, ending, walked)
    }
  }
  return Object.assign(step, {
    pending: () => pendingOf(followed, run),
    /** What the cells of a model placed again prime under: the frames' growth and update. */
    running: { grow: backend, update } satisfies CellPrimeIo['running'],
    /** `cells` are followed from the next frame, placed for the view by `primePartitions` first. */
    follow(cells: readonly PartitionCells[]) {
      // A frame is drawn for it, the camera still or not: its pages and cells are asked at a step.
      for (const one of cells) if (followed.add(one)) run.later.add(one)
    },
    /** `cells` are followed no more, and each gives its rows and its holds back, by its io — one a
     *  join primed and no frame followed too —; their reads are let go at the next step's end — a
     *  `pending` before it settles them still —, no frame drawn for them. */
    leave: (cells: readonly PartitionCells[]) => leaveAll(followed, run, ending.close, cells),
  })
}
