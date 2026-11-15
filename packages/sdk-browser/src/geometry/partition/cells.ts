/**
 * THE CELLS OF A PARTITIONED SCENE, STREAMED BY THEIR GRID'S LOADING RANGE (#404).
 *
 * Before each frame (`frame`), the view and the world's own sources (`io.partition`) are the
 * partition's streaming sources (`source.ts`, `sourceSet.ts`): the plan (`plan.ts`) reads the
 * grids' loading ranges around them — the pages of the cell index within them, the HLOD 0 cells
 * and the cells of no layer wished —, made again once a source moved or turned enough, the sources
 * changed, or while work is left (`streamingUpdate.ts`), the chain of HLOD cells its own
 * (`../hlod/hlodCells.ts`), and the cells wished and not loaded take their turn in one load order,
 * so many loading at once at most, none held back during the initial load (`LoadSlots`). The cell
 * files of each cell loading are asked of the session's page streamer by the priority of its turn,
 * the cell that started first first, as its HLOD cells' holds are; those it holds are decoded
 * off the main thread (`cellDecode.ts`, `decodes.ts`), and those decoded opened or placed within
 * the frame's one integration budget (`FrameBudget`): a page lists its pages or cells to the
 * streamer's catalogue, a cell puts each node on a row of its mesh at the world matrix the engine
 * composes for a child of its core parent, casting as its host mesh says (`placements.ts`,
 * `follow.ts`), each row knowing its HLOD 0 cell (`rowCells.ts`), the track of the scene's
 * animation banks it plays, and — drawn from a streamed core node's own mesh — that node's host
 * mesh as its animation source, shown while it is (`streamed`). Each HLOD cell holds its actor's
 * roots and rows while loaded, and the cut is told what each cell is (`../hlod/hlodCells.ts`). A
 * placed cell whose HLOD 0 cell is neither wished nor visible, or a cell of no layer wished no
 * more, parks its rows; a page past the walk with no cell placed is closed and its files leave the
 * catalogue; a moved parent, a host mesh's `castShadow` changed, or a source mesh shown or hidden,
 * rewrites its rows. A load blocking on slow streaming loads its files alone (`slowStreaming.ts`);
 * the HLOD actors off, no HLOD cell is held and every file streams on the main grid. `prime`,
 * before the first frame, sizes the rows for the placed cells' reach (`sizing.ts`; every node when
 * no owner can reopen the session), then runs the frame to completion (#575). A parent shrunk or
 * stretched unevenly, or the HLOD actors loaded finding a mesh short, grows them in place, else
 * tells the owner (`outgrown`) and the cells past the rows wait. While a listener hears, each
 * cell loaded, shown, hidden or let go is told it (`cellEvents.ts`); whether the last frame
 * streamed what the sources wish is answered on demand (`streamed`, `cellsStreamed.ts`).
 *
 * A model placed again in a world (`session/world/models/loadedModel.ts`, `placeModel`) places its cells
 * again through a placement of its partition (`placement`): the same tables, meshes and world
 * roots, its own frame, view, index walk and held cells. The placements share each mesh's rows —
 * sized for the sum of what each one's view asks —, the catalogue — a file leaves it once no
 * placement's index names it — and the world bundles, counted per cell by their holds. Each draws
 * its HLOD cells by its own instance of the world DAG (`pose`), at its own pose.
 */
import { entryOf } from '../../../../math/src/sequence/counts.ts'
import type { TablePartition } from '../../../../sdk-core/src/scene/core/tablePartition.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { createCellBoxes } from './boxes.ts'
import type { CellFrame } from './follow.ts'
import { createCellIndex, type IndexPage, type PageBody } from './cellIndex.ts'
import type { CellRows } from './cellDecode.ts'
import { primeFrames, type CellBudget, type CellFrameIo, type CellPrimeIo } from './cellsPrime.ts'
import { createDecodes, takeDecoded } from './decodes.ts'
import { createCellPlan } from './plan.ts'
import { createCellView } from './cellView.ts'
import { createCoarserPulls } from './coarser.ts'
import { createHlodPulls } from '../hlod/hlodPulls.ts'
import { createLoadSlots } from './loadSlots.ts'
import { createStreamingSource } from './source.ts'
import { createSourceSet } from './sourceSet.ts'
import { createCellEvents, type CellStates } from './cellEvents.ts'
import { cellsStreamed, fileShows } from './cellsStreamed.ts'
import type { CellTold, SourceRecord, SourceView } from './sourceFeed.ts'
import { createFramePlanning } from './framePlanning.ts'
import {
  resolveWorldStreaming,
  type WorldStreaming,
} from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import { capacityOf, type PlacedMesh, type StreamedMeshes } from './rows.ts'
import { createRowSizing } from './sizing.ts'
import { createCellPlacements } from './placements.ts'
import { createCellHolds } from './cellHolds.ts'
import { NO_SESSION } from './noSession.ts'
import { createHlodCells } from '../hlod/hlodCells.ts'
import { createActorRows } from '../hlod/hlodRows.ts'
import type { WorldRootsHold } from '../hlod/worldRoots.ts'
import type { WorldCells } from '../dag/worlds/worldCells.ts'
import { createSlowStreaming } from './slowStreaming.ts'
import { sharedCatalogue, type PartitionShare } from './cellShare.ts'
import { lendCopyParts } from './cellCopyKit.ts'

type Inputs = {
  partition: TablePartition
  /** The folder the tables were read from. */ base: string
  /** The prepared scene's root: where the tables hang a cell node. */ root: Object3D
  /** The host node of each core rank. */ parents: readonly Object3D[]
  /** The placed mesh of each mesh rank the cells place. */ meshes: ReadonlyMap<number, PlacedMesh>
  /** The host meshes each streamed core node draws, by primitive: what a row a cell draws from
   *  that node's own mesh reads (`CellNode.source`). */
  streamed?: StreamedMeshes
  /** The world bundles its HLOD cells' roots lie in. */
  world?: Pick<WorldRootsHold, 'hold' | 'release'> &
    Partial<Pick<WorldRootsHold, 'table' | 'bytesOf'>>
}

/** How the sources stream the cells and take their turns: the session's settings as they stand at
 *  the frame (`CellFrameIo.streaming`) — every default till one says otherwise —, and as a query
 *  reads them between frames (`queried`), the view and the page's own as the sources
 *  (`sourceSet.ts`), the load slots, and per grid the coarser cells its wished ones pull in, if it
 *  asks it; the chain's so pulled. */
function streamingParts(partition: TablePartition, world: Inputs['world']) {
  const streaming = resolveWorldStreaming(),
    queried = resolveWorldStreaming()
  const source = createSourceSet(createStreamingSource(streaming, partition), streaming, partition),
    slots = createLoadSlots(streaming, partition.scheme)
  const grids = partition.hlod.grids
  const pulls = createCoarserPulls(partition.hlod),
    pulled = createHlodPulls(world?.table?.chain, grids, pulls, source)
  return { streaming, queried, source, slots, grids, pulls, pulled }
}

/** The settings a frame streams by, into `into`: the session's `settings` as they stand — none,
 *  those `into` holds —, an HLOD level forced only where the cut `cut` draws this partition's
 *  stand-ins with the HLOD actors on: one whose chain no cut draws — another model's chain drawn,
 *  or none —, or whose HLOD actors are off, keeps its objects where they would stand. */
function frameSettings(
  into: WorldStreaming,
  settings: WorldStreaming | undefined,
  cut: WorldCells | undefined,
) {
  if (settings) Object.assign(into, settings)
  if (!cut || !into.hlod) into.forcedLevel = -1
  return into
}

/** What a partition's cells keep: the index, the plan, the rows, the HLOD cells and what the last
 *  frame left. */
interface CellsState extends ReturnType<typeof streamingParts> {
  inputs: Inputs
  share: PartitionShare
  /** The placement of its model this one is (`pose`): its instance of the world DAG. */
  instance: number
  /** Whether that placement is shown (`show`): hidden, every row it places is parked. */
  shown: boolean
  index: ReturnType<typeof createCellIndex>
  decodes: ReturnType<typeof createDecodes<number, CellRows>>
  pageDecodes: ReturnType<typeof createDecodes<IndexPage, PageBody>>
  holds: ReturnType<typeof createCellHolds>
  frame: CellFrame
  rows: ReturnType<typeof createCellPlacements>
  actors: ReturnType<typeof createActorRows>
  hlod: ReturnType<typeof createHlodCells>
  plan: ReturnType<typeof createCellPlan>
  /** Whether a load blocks on slow streaming (`slowStreaming.ts`): a file shows as its main cell —
   *  placed, without a world DAG — or is refused for good. */
  slow: ReturnType<typeof createSlowStreaming>
  /** The cut's world cells the frame under way tells — none between frames. */
  cells: WorldCells | undefined
  /** Cells waiting for rows. */
  waiting: number
  /** Whether the camera was put elsewhere and the place it was put in has not yet started every
   *  cell it wishes (`admitCells`). */
  jumpLoad: boolean
  /** Where the camera stands in the cells' frame, and the rung its view asks. */
  view: ReturnType<typeof createCellView>
  /** The rows this placement asks of the meshes, its view's and its actors' (`sizing.ts`). */
  sizing: ReturnType<typeof createRowSizing>
  /** Each io's catalogue, held through `share`: made once per io (`catalogueOf`), and gone with
   *  it. */
  catalogues: WeakMap<object, ReturnType<typeof sharedCatalogue>>
  catalogueOf: (io: CellFrameIo) => ReturnType<typeof sharedCatalogue>
  /** The cut the last frame told whether this placement's load blocks, while its session lives. */
  blockedIn: WeakRef<WorldCells> | undefined
  /** Closed with pages opened: the files they name go back to the catalogue at the next frame. */
  relist: boolean
  /** Closed, and framed not since: a close again lets nothing go. */
  closed: boolean
  /** The io, catalogue and budget of the frame or close under way — a session's, lent for that
   *  call alone (`lent`) —; `UNLENT` between them. */
  at: { io: CellFrameIo; catalogue: ReturnType<typeof sharedCatalogue>; budget: CellBudget }
  /** What a frame does with the cells its view wishes (`framePlanning.ts`). */
  planning: ReturnType<typeof createFramePlanning>
  /** The identity this placement holds in what the placements share. */
  self: object
  /** What it told a listener of its cells (`cellEvents.ts`): made with the placement, and what
   *  they read of it, made once (`cellStatesOf`). */
  events: ReturnType<typeof createCellEvents>
  cellStates: CellStates
  /** What the frame asks of the pages and files it takes, made once. */
  takes: {
    pageUrl: (page: IndexPage) => string
    open: (page: IndexPage, body: PageBody) => boolean
    decodePage: (bytes: Uint8Array, url: string) => Promise<PageBody>
    url: (cell: number) => string
    decode: (bytes: Uint8Array, url: string) => Promise<CellRows>
    place: (cell: number, decoded: CellRows) => boolean
    readBy: (cell: number) => number
  }
  /** The cells the last plan wished and not loaded, and the files a blocking load waits for. */
  planned: ReturnType<ReturnType<typeof createFramePlanning>['run']>
  waits: ReadonlySet<number>
}

const cellUrl = (s: CellsState, cell: number) => s.index.cell(cell).url

/** What the frame asks of the pages and files it takes, made once. */
const takesOf = (s: CellsState): CellsState['takes'] => ({
  pageUrl: (page) => page.slot.url,
  open: (page, body) => {
    s.at.catalogue.admit(s.index.open(page, body))
    return true
  },
  decodePage: (bytes, url) => s.at.io.decodePage(bytes, url),
  url: (cell) => cellUrl(s, cell),
  decode: (bytes, url) => s.at.io.decode(bytes, url),
  place: (cell, decoded) => placeCell(s, cell, decoded),
  readBy: (cell) => s.plan.priority(cell) ?? s.slots.priorityOf(),
})

/** The weighing of a load blocking on slow streaming over the cell files of `state()`
 *  (`slowStreaming.ts`), seen by the camera, under `streams`' settings and grids for a partition
 *  of `scheme`: a file refused for good, shown, or held back under the actor drawn over its HLOD 0
 *  cell — its area drawn, its cell no block lets turn visible (`WorldCells.fileHeld`) — blocks
 *  nothing. */
const slowOf = (
  { streaming, grids, source }: ReturnType<typeof streamingParts>,
  scheme: TablePartition['scheme'],
  state: () => CellsState,
) =>
  createSlowStreaming(streaming, scheme, grids, source.camera, {
    shown(cell) {
      const s = state(),
        { cells, instance } = s
      if (s.at.io.failed(cellUrl(s, cell))) return true
      return cells
        ? cells.fileShown(instance, cell) || cells.fileHeld(instance, cell)
        : s.rows.held.has(cell)
    },
    mainOf: (cell) => state().index.cell(cell).main,
  })

/** The state of a partition's cells: its index, its streaming, its rows and its HLOD cells. */
function createState(inputs: Inputs, share: PartitionShare, self: object): CellsState {
  const { partition, base, root, parents, meshes, streamed, world } = inputs
  const frame: CellFrame = {}
  const boxes = createCellBoxes(partition.parents, root, parents, (node) =>
    frame.parentWorld?.(node),
  )
  const index = createCellIndex(partition.pages, base, boxes)
  const streams = streamingParts(partition, world)
  const { streaming, source, slots, grids, pulls, pulled } = streams
  const holds = createCellHolds(world)
  const rows = createCellPlacements(root, parents, meshes, frame, () => s.instance, streamed)
  /** The rows each HLOD cell's instanced actor places while loaded (`../hlod/hlodRows.ts`). */
  const actors = createActorRows(world, rows)
  const hlod = createHlodCells(world, holds, grids, source, slots, pulled, actors)
  const plan = createCellPlan(index, source, pulls, pulled)
  const at = { ...UNLENT }
  const failed = (url: string) => at.io.failed(url)
  const s: CellsState = {
    ...streams,
    inputs,
    share,
    instance: 0,
    shown: true,
    index,
    decodes: createDecodes<number, CellRows>(),
    pageDecodes: createDecodes<IndexPage, PageBody>(),
    holds,
    frame,
    rows,
    actors,
    hlod,
    plan,
    slow: slowOf(streams, partition.scheme, () => s),
    cells: undefined,
    waiting: 0,
    jumpLoad: false,
    view: createCellView(root, frame, boxes, partition, source, pulls),
    sizing: createRowSizing(partition, meshes, [share, self], actors),
    catalogues: new WeakMap(),
    catalogueOf: (io) => sharedCatalogue(io, share, self),
    blockedIn: undefined,
    relist: false,
    closed: false,
    at,
    self,
    events: undefined as unknown as CellsState['events'],
    cellStates: undefined as unknown as CellStates,
    takes: undefined as unknown as CellsState['takes'],
    planned: undefined as unknown as CellsState['planned'],
    waits: new Set<number>(),
    planning: createFramePlanning({
      ...{ streaming, scheme: partition.scheme, source, index, plan, pulled, hlod, rows },
      ...{ held: rows.held, grids, failed },
    }),
  }
  s.takes = takesOf(s)
  s.cellStates = cellStatesOf(s)
  return s
}

/** Places `cell`, its rows knowing its HLOD 0 cell — -1 for objects in no layer —; a mesh short
 *  of rows keeps it waiting. */
const placeCell = (s: CellsState, cell: number, decoded: CellRows) =>
  s.rows.place(cell, decoded, cellUrl(s, cell), s.index.cell(cell).hlod?.[0] ?? -1) ||
  (s.waiting++, false)

/** The frame's io, settings and view taken, and the cells its view wishes planned and told to take
 *  their turn. */
function planFrame(
  s: CellsState,
  eye: ArrayLike<number>,
  io: CellFrameIo,
  budget: CellBudget,
  axis?: ArrayLike<number>,
  up?: ArrayLike<number>,
) {
  const { at, frame, streaming, planning, slow, hlod, source } = s
  lend(s, io, budget)
  // Framed, it holds what it places again: a close lets that go.
  s.closed = false
  if (s.relist) at.catalogue.admit(s.index.listed())
  s.relist = false
  // Read once: the host resolves its settings at each read.
  frameSettings(streaming, io.streaming, s.cells)
  // The page's sources, made again once the world's moved; what they ask of the cells, activated
  // while one of them asks it.
  source.adopt(io.partition)
  const activating = source.weigh()
  // A scene with no world DAG parks its rows while no source activates; a world's words hide the
  // rest. A hidden placement parks them whatever the sources.
  frame.hidden = (!activating && !s.cells) || !s.shown
  s.rows.follow()
  const local = s.view(eye, axis, up, io.time)
  source.pose(local.world)
  s.sizing.frame(local.rung, io, source.views)
  // The cell the view shows alone or over the rest, told before the HLOD cells follow the frame.
  hlod.solo(io.hlodCell)
  // The ranges are read in the cells' frame, the world DAG's at this placement's pose.
  const planned = planning.run(local, eye, axis, s.cells, s.instance, !!io.initialLoad)
  const { hlodOn } = planning
  const waits = slow.weigh(planning.stood, planning.activated(planned.activated), !!io.initialLoad)
  tellBlocking(s, waits)
  if (hlodOn) hlod.waiting(planned.waiting, planned.ranker)
  admitCells(s, planned, local.jumped, !!io.initialLoad || waits.size > 0)
  if (hlodOn) hlod.start()
  s.planned = planned
  s.waits = waits
}

/**
 * The cells wished and not loaded take their turn (`LoadSlots.admit`): so many load at once at
 * most, none held back during the initial load or while a load blocks (`unbounded`), nor from the
 * frame the camera was put elsewhere (`jumped`) till the place it was put in has started every
 * cell it wishes — the index's pages within its reach read, which name those cells a frame or more
 * after the jump, and none left waiting for a slot —, as at an opening: four at a time left its far
 * cells out of its first images, a turn of loads at a time, their HLOD actors standing for them
 * meanwhile. No image is held for them.
 */
function admitCells(
  s: CellsState,
  planned: CellsState['planned'],
  jumped: boolean,
  unbounded: boolean,
) {
  if (jumped) s.jumpLoad = true
  s.slots.admit(planned.waiting, unbounded || s.jumpLoad)
  if (s.jumpLoad && !planned.pages.length && !s.slots.queued()) s.jumpLoad = false
}

/** Whether this placement's load blocks, told to the cut lent; one told before and lent no more
 *  hears it blocks no more. */
function tellBlocking(s: CellsState, waits: ReadonlySet<number>) {
  if (s.blockedIn?.deref() !== s.cells) {
    unblock(s)
    s.blockedIn = s.cells && new WeakRef(s.cells)
  }
  s.cells?.blockingLoad(s.instance, waits)
}

/** The cut told last whether this placement's load blocks, while its session lives, hears it
 *  blocks no more. */
function unblock(s: CellsState) {
  s.blockedIn?.deref()?.blockingLoad(s.instance, NO_WAITS)
  s.blockedIn = undefined
}
const NO_WAITS: ReadonlySet<number> = new Set()

/** The pages and files the plan lists, read and opened or placed within the frame's budget; true
 *  when a page or cell is left for a later frame. */
function takeFrame(s: CellsState) {
  const { at, planning, slots, planned, waits, takes } = s
  const held = s.rows.held
  at.catalogue.forget(s.index.forgotten())
  s.waiting = 0
  let later = takeDecoded(
    planned.pages,
    at,
    s.pageDecodes,
    takes.pageUrl,
    takes.decodePage,
    takes.open,
  )
  // A page opened now brings its cells to the next frame's plan.
  later ||= planned.pages.some((page) => page.body)
  // The files a blocking load waits for load at once, with those of each unit loading.
  const files = s.plan.files(slots, held)
  for (const cell of waits) if (!held.has(cell) && !files.includes(cell)) files.push(cell)
  later =
    takeDecoded(files, at, s.decodes, takes.url, takes.decode, takes.place, takes.readBy) || later
  // A cell wished and left without a slot loads at a later frame, a still view's too.
  later ||= slots.queued()
  // A placed file kept by its HLOD 0 cell's visibility alone is work once that cell is hidden.
  const released = planned.holds.some((leaf) => !s.hlod.visible(leaf))
  planning.end(later || planned.waiting.length > 0 || released || waits.size > 0)
  // What the plan no longer lists is dropped; its reads were let go by the one asker.
  s.pageDecodes.end()
  s.decodes.end()
  s.rows.touched.flush(at.io.update)
  return later
}

/** Each cell's change since the last frame told to the world's listener, while one hears
 *  (`cellEvents.ts`); what was told forgotten once none does. */
function tellCells(s: CellsState, io: CellFrameIo) {
  const tell = io.partition?.tell
  if (tell) s.events.frame(tell, s.cellStates)
  else if (s.events.told) s.events.clear()
}

/** What the cell events read of `s` (`CellStates`), made once: its placed files, their records and
 *  whether each shows (`fileShows`) as the cut the frame lends draws it, its HLOD actors loaded,
 *  read and drawn. */
const cellStatesOf = (s: CellsState): CellStates => ({
  held: s.rows.held,
  record: (cell) => s.index.cell(cell),
  shown: (cell) => fileShows(s, s.cells, cell),
  actors: s.hlod.actors,
  landed: s.hlod.landed,
  draws: s.hlod.draws,
  chain: s.hlod.chain,
})

/** The partition is let go: see `PartitionCells.close`. Never inside a frame of its own: a frame
 *  that lets it go closes it once its walk is over (`partitionFrame.ts`). */
function closeCells(s: CellsState, io: CellFrameIo) {
  // Closed already: nothing is held, nothing told — its files are no more its to forget.
  if (s.closed) return
  try {
    // What the close tells: the session's catalogue, and the composition its slots are freed in
    // — none made for a partition it never composed.
    s.at.catalogue = entryOf(s.catalogues, io, s.catalogueOf)
    s.frame.compose = io.compose
    s.frame.composed = io.compose && s.rows.composed(io.compose, false)
    const { slow, slots, rows } = s
    const tell = io.partition?.tell
    if (tell) s.events.close(tell)
    else s.events.clear()
    s.hlod.close()
    s.planning.reset()
    slow.clear()
    unblock(s)
    slots.clear()
    for (const cell of rows.held.keys()) rows.leave(cell)
    rows.close()
    s.sizing.clear()
    s.pageDecodes.clear()
    s.decodes.clear()
    rows.touched.flush(io.update)
    // The files its opened pages name are let go of the session's catalogue, a placement gone
    // holding none; followed anew, it takes them again (`planFrame`).
    const listed = s.index.listed()
    s.at.catalogue.forget([...s.index.forgotten(), ...listed.map((file) => file.url)])
    s.relist = listed.length > 0
    s.closed = true
  } finally {
    unlend(s)
  }
}

/** What a partition holds between the calls a session lends to: `NO_SESSION`, a catalogue of
 *  nothing, a budget that admits nothing. */
const UNLENT: CellsState['at'] = {
  io: NO_SESSION,
  catalogue: { admit() {}, forget() {} },
  budget: { admits: () => false, spend() {} },
}

/** `io` and `budget` lent for the call under way: its catalogue — made once per io —, its
 *  composition and what that holds of the rows, the cut's world cells. */
function lend(s: CellsState, io: CellFrameIo, budget: CellBudget) {
  const { at, frame } = s
  at.io = io
  at.catalogue = entryOf(s.catalogues, io, s.catalogueOf)
  at.budget = budget
  frame.compose = io.compose
  frame.composed = io.compose && s.rows.composed(io.compose)
  s.cells = io.world
  s.hlod.lend(s.cells)
}

/** The call is over: the partition holds nothing a session lent it (#1286), whatever outlives the
 *  call held weakly — the cut its HLOD cells told, the slots of a composition, a refused growth. */
function unlend(s: CellsState) {
  Object.assign(s.at, UNLENT)
  s.frame.compose = undefined
  s.frame.composed = undefined
  s.cells = undefined
  s.hlod.lend(undefined)
}

/** The frame, the prime and the close of a partition's cells. */
function cellsFlow(s: CellsState) {
  const frame = (
    eye: ArrayLike<number>,
    io: CellFrameIo,
    budget: CellBudget,
    axis?: ArrayLike<number>,
    up?: ArrayLike<number>,
  ) => {
    try {
      planFrame(s, eye, io, budget, axis, up)
      const later = takeFrame(s)
      tellCells(s, io)
      return later
    } finally {
      unlend(s)
    }
  }
  return {
    /** Before a frame from `eye` looking along the unit `axis`, `up` above it: the plan's cells
     *  leave and far pages close, rows past those sized grow, the cells wished and not loaded take
     *  their turn, the pages and the files of the cells loading are asked, those read handed to the
     *  page worker pool, those decoded opened or placed while the frame's `budget` admits them, and
     *  the HLOD cells hold their roots and tell the cut what they are. True when a page or cell it
     *  wants is left for a later frame. */
    frame,
    /** Before the engines read the rows — or, joining a running session (`io.running`), under
     *  its growth: sizes them for the placed cells' reach around `eye` or the widest a frame asked
     *  (every node unless `owned`), then runs `frame` to completion (`primeFrames`), each frame
     *  telling the running session the rows it wrote; the bytes read. */
    async prime(eye: ArrayLike<number>, io: CellPrimeIo, owned: boolean) {
      s.source.adopt(io.partition)
      s.sizing.prime(s.view(eye).rung, owned, io.running?.grow, s.source.views)
      const bytes: number = await primeFrames(eye, io, frame, () => decodesAsked(s))
      s.rows.touched.clear()
      return bytes
    },
    /** The partition is let go — the world left the scene it hung from —: every cell placed gives
     *  its rows back, parked, every HLOD cell its roots and what it was told, its decodes are
     *  dropped (its reads, no longer asked, are let go by the asker), its composition's slots
     *  freed; `update` is told the rows written, `forget` the files no placement holds any more.
     *  The cells place again at the next `frame`, were it followed anew. */
    close: (io: CellFrameIo) => closeCells(s, io),
  }
}

/** The decodes asked since the last call: a still camera is drawn again once one lands. */
const decodesAsked = (s: CellsState) => [...s.pageDecodes.asked(), ...s.decodes.asked()]

/** The cells' `pose`: the scene hangs in the world `world()` gives, its model's, the placement
 *  `placed` of it (`placementIndex`): the rows are that world times their own, the camera is read
 *  in the scene's frame through it, and the rows draw the objects of that instance of the world
 *  DAG. `parent` gives a core parent's world in the scene's frame where that placement poses it
 *  (`CellFrame.parentWorld`), `objects` its own objects of the streamed meshes its rows are drawn
 *  from (`CellFrame.objects`). */
const poser =
  (s: CellsState) =>
  (
    world: () => Float64Array,
    placed = 0,
    parent?: CellFrame['parentWorld'],
    objects?: CellFrame['objects'],
  ) => {
    s.frame.world = world
    s.frame.parentWorld = parent
    s.frame.objects = objects
    s.instance = placed
  }

/** What the cells of `s` answer of what they hold and stream: the node a row hangs under, the
 *  source nodes drawn, their counts, what a frame waits on, whether the last frame streamed what
 *  the sources wish, and what they told, said again. */
const cellsReads = (s: CellsState) => ({
  /** The node a row of its cells hangs under (`parentOf`): what a node of its scene places. */
  parentOf: s.rows.parentOf,
  /** The source nodes the cells placed now draw as themselves: what the physics makes a body or a
   *  collider with and lets go of with (`cellDraws.ts`). */
  draws: s.rows.draws,
  /** The pages of the index opened and the cells they list, the cells placed now, those a mesh
   *  short of rows keeps waiting, and the rows sized. */
  stats: () => ({
    ...s.index.stats(),
    held: s.rows.held.size,
    waiting: s.waiting,
    rows: [...s.inputs.meshes.values()].reduce((sum, mesh) => sum + capacityOf(mesh), 0),
  }),
  /** What a frame waits on: the next HLOD hold to land or fail, while one reads. */
  reads: s.holds.reads,
  /** The decodes asked since the last call: a still camera is drawn again once one lands. */
  decodes: () => decodesAsked(s),
  /** Whether its last frame streamed what the page's sources `records` wish — every source the
   *  frame read, the camera's among them standing at `view`, when none are given —, the world's
   *  sources standing at `revision` and the session's settings at `settings` — none, as the
   *  last frame read them — then, a file whose read is refused for good (`failed`) waiting for
   *  nothing (`cellsStreamed.ts`). */
  streamed: (
    revision: number,
    records: readonly SourceRecord[] | undefined,
    failed: (url: string) => boolean,
    view?: SourceView,
    settings?: WorldStreaming,
  ) => {
    const now = frameSettings(Object.assign(s.queried, s.streaming), settings, s.blockedIn?.deref())
    return cellsStreamed(s, revision, records, failed, view, now)
  },
  /** What it told of its cells, said again to `tell` alone: each cell loaded, and shown if it is
   *  — a listener added hears the cells as they stand (`cellEvents.ts`, `replay`). */
  replay: (tell: CellTold) => s.events.replay(tell),
})

export function createPartitionCells(
  inputs: Inputs,
  share: PartitionShare = { needs: new Map(), copies: new Map(), admitted: new Map() },
) {
  const { world } = inputs
  const s = createState(inputs, share, {})
  const { frame, index } = s
  const partitionCells = {
    ...cellsReads(s),
    pose: poser(s),
    /** The placement is shown or hidden — its model and every node above it visible or not, as
     *  its world writes the model's own rows (`session/world/models/models.ts`): hidden, every
     *  row it places is parked from the next frame on, its cells kept; shown, drawn again. `hides`,
     *  when given, are the nodes of its scene it hides (`CellFrame.hides`): the rows hung under
     *  one of them are parked from the next frame on, the others drawn. */
    show(shown: boolean, hides?: ReadonlySet<Object3D>) {
      s.shown = shown
      if (hides) frame.hides = hides
    },
    /** The world roots its HLOD cells are drawn from: the cut's world cells serve those of the
     *  world DAG it packs, whose instance at this placement's pose draws them. */
    world: world as object | undefined,
    /** Another placement of the same partition, for a model placed again (`placeModel`): its own
     *  frame and instance (`pose`), view, index and cells, sharing this one's meshes, catalogue
     *  and world roots. */
    placement() {
      return createPartitionCells(inputs, share)
    },
    /** Its grids, the main ones first (`TablePartition.hlod.grids`): each one's loading range is
     *  read at each frame, written at run time by the world's partition (`world.partition()`). */
    grids: inputs.partition.hlod.grids,
    /** The files the streamer's catalogue holds at a session's open: every one the index names now
     *  (`cellIndex.ts`, `named`). */
    get pages() {
      return index.named()
    },
    /** Whether its load blocks on slow streaming, as the last frame weighed it: the images are
     *  withheld meanwhile (`Engine.streamingBlocks`). */
    get blocking() {
      return s.slow.waits.size > 0
    },
  }
  s.events = createCellEvents(partitionCells)
  // The copies of its one cell, if a model's instances make any, place it on the same meshes and
  // share (`cellCopyKit.ts`).
  lendCopyParts(partitionCells, { inputs, share })
  return Object.assign(partitionCells, cellsFlow(s))
}

export type PartitionCells = ReturnType<typeof createPartitionCells>
