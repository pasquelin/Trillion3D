/**
 * The contract every GPU selection kernel honours, and the camera state it reads.
 *
 * The kernel is `gpuDagSelection`: a cluster DAG where each cluster carries its own screen-error
 * band. This module holds what is common to a kernel and its callers — the uniform block and the
 * readback shape — so neither side owns the other; the block's projection is written by
 * `selectionProjection.ts`, the world's cells the cut follows are `worldCells.ts`'s.
 */
import { FRUSTUM_PLANE_VALUES } from '../../../../math/src/geometry/frustum/frustum.ts'
import { pixelScale } from '../../../../math/src/projection/camera.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { writeSelectionPlanes, writeSelectionProjection } from './selectionProjection.ts'
import type { AsideCut } from './aside.ts'
import type { RecordTexture } from './recordTexture.ts'
import type { Kept } from '../../geometry/dag/previousPoses.ts'
import type { CutPyramid } from '../../geometry/dag/occlusion.ts'
import type { DagRoot } from '../../geometry/dag/types.ts'
import type { FinerPages } from '../../geometry/dag/finerPages.ts'
import type { DrawDistance, RootParent } from '../../geometry/selection/types.ts'
import type { CellLink, WorldCells } from '../../geometry/dag/worlds/worldCells.ts'
import type { PlacementBoxes } from '../../geometry/dag/placement/placementBoxes.ts'
import type { CutTables } from '../../geometry/dag/cut/cutReaders.ts'
import type { CutSeats } from '../../geometry/dag/runtime/runtimeSeats.ts'
import type { CutListCaps } from '../../geometry/dag/lists/cutListCaps.ts'
import type { SelectionUniforms } from './selectionUniforms.ts'
import type { JoinedObject } from '../../../../sdk-core/src/runtime/joined.ts'
import type { Renumbering } from '../../placement/ranks/rankMap.ts'

export type { SelectionUniforms }

/** Each packed page's residency flag as the host's cluster residency sets it, what the cut reads: at
 *  the pages a change names — once for the placements of a primitive (`placed`) —, every page at a rebuild (`../../geometry/cluster/pageState.ts`); and,
 *  beside it, whether the page was given up for good (`refused`): its bytes never come, so a root
 *  among them holds its sibling roots back no longer (`../../geometry/cut/readiness.ts`). */
export type PageResidency = {
  readonly length: number
  flag(page: number): number
  refused?(page: number): number
  /** Hands `visit` the page in each placement of its primitive, which one flag serves; none, a page
   *  is its own. */
  placed?(page: number, visit: (page: number) => void): void
}
/** The cut's requests, `count` of them, one per leaf it keeps and sees, in the order its threads
 *  asked them: the leaf's first packed page, how many pages it names from there — one group's,
 *  which may lie in more than one streaming page —, and its priority, the larger the more urgent
 *  (`../../geometry/dag/request/request.ts`). A leaf several placements share is asked once by
 *  each. The lists are read by the count: a reader's live from one of its readbacks to the next,
 *  never cut nor grown again, and past `count` hold an earlier one's ranks. */
export type CutRequests = {
  pages: ArrayLike<number>
  counts: ArrayLike<number>
  priorities: ArrayLike<number>
  count: number
}
export type SelectionResult = {
  requests: CutRequests
  /** The packed pages the requests name, in increasing order, `pageCount` of them, read as the
   *  requests are: what the host's lists follow. */
  pageIds: ArrayLike<number>
  pageCount: number
  frustumRejected: number
  lodLevel: number
  drawablePageIds?: number[]
  /** The items — placement tree cells, nodes, clusters — the previous image's pyramid hid, held for
   *  the post pass, and those the post pass's pyramid hid for good
   *  (`../../geometry/dag/shader/occlusionWgsl.ts`). */
  occluded: number
  postHidden: number
  /** Triangle totals HELD BY THE GPU, where the verdict is given: what the cut draws — past its
   *  frustum, its levels and both passes of its occlusion — and its blend share. The CPU sums
   *  none. */
  selectedTriangles: number
  transparentTriangles: number
  /** True when the cut exceeded the sample cap the device can hold: each list is its head, the
   *  frame's mask is whole, and nothing exits on it (`../../geometry/cut/adoption/adoption.ts`). */
  truncated?: boolean
  /** What the cut asked of its lists, the most one pass asked of each: past a cap, it drew what
   *  fit (`../../geometry/dag/lists/listFeedback.ts`). With the drawn list alone. */
  peaks?: CutListCaps
}
/** The totals a cut's readback gives the image's metrics: counted by the GPU where the verdict is given. */
export type CutTotals = Pick<
  SelectionResult,
  | 'selectedTriangles'
  | 'transparentTriangles'
  | 'frustumRejected'
  | 'lodLevel'
  | 'occluded'
  | 'postHidden'
>

/** A readback and its uniforms (`../../geometry/cut/adoption/adoption.ts`). */
export type GpuCut = {
  uniforms: SelectionUniforms
  result: SelectionResult
  /** Pose revision it was cut under: behind the selection's, it streams, counts, holds no image. */
  worldRevision: number
}
/** Pages whose residency flag just changed, in increasing order: a reader handed none visits
 *  every page. */
export type ResidencyChanges = { pages: Int32Array; count: number }
/** Told `true` when the shared command buffer reached the queue, `false` when the image dropped it. */
export type SelectionSubmission = (submitted: boolean) => void
export type GpuSelection = JoinedObject & {
  /** The cut's `work`, which holds the masks of the BLENDED clusters it draws, a bit a packed page
   *  (`../../geometry/dag/shader/blendMaskWgsl.ts`): the blended pass reads them where
   *  they lie. The clusters the visibility rasters draw are `visible`. */
  readonly maskBuffer: GPUBuffer
  /** The u32 word of `maskBuffer` the FRAME mask starts at: bit `p & 31` of word `p >> 5` is packed
   *  page `p`, a blended cluster both passes of the cut draw. */
  readonly maskOffset: number
  /** The u32 word of `maskBuffer` the POST mask starts at, laid out as the frame mask: the blended
   *  clusters the post pass alone draws, in the image whose `encodePost` said there was one. */
  readonly postMaskOffset: number
  /** The list of visible clusters the cut writes (`../../geometry/dag/visible/layout.ts`), the one
   *  buffer the decode, the bins and the rasters read of it: its counts in its header, its records
   *  behind. */
  readonly visible: GPUBuffer
  /** The records `visible` holds room for, followed as the cut's demand moves it
   *  (`../../geometry/dag/visible/visibleGrowth.ts`). */
  readonly visibleCap: number
  /** Whether no readback of a cut over the roots in place was adopted yet: nothing says what they
   *  ask of `visible`. */
  readonly unread: boolean
  /** The records `visible` is asked for or being made for beside the cut
   *  (`../../geometry/dag/queueGrowth.ts`), 0 for none: past `visibleCap`, the cuts meanwhile draw
   *  what fits. */
  readonly visibleAsked: number
  /** The cluster records the cut reads (`../../geometry/dag/info/clusterInfoLayout.ts`), one for each
   *  page of each distinct page array its packing holds, and the longest edge of each cluster, one
   *  float a record, zero until measured (`../../geometry/dag/info/measureWgsl.ts`): the host writes
   *  the first as pages land (`../../geometry/cluster/clusterResidency.ts`), the GPU the second. */
  readonly info: GPUBuffer
  readonly edges: GPUBuffer
  /** Told the cluster records the host wrote, `count` from `first` on: those the cut makes wider
   *  meanwhile take them too (`../../geometry/dag/slotGrowth.ts`). */
  infoWritten?(first: number, count: number): void
  /** What a packed page's index adds to reach its cluster record, by placement (`PackedDag.infoShift`). */
  readonly infoShift: Uint32Array
  /** The world's HLOD actors in the slots its packing keeps for them, which the loaded cells' take
   *  (`../../geometry/dag/runtime/runtimeSeats.ts`); none where it holds every actor, or no world. */
  readonly seats?: CutSeats
  /** The pages its roots hold, the ones appended included (`appendRoots`). */
  readonly pageCount: number
  /** The placements its tables are laid out for: `updateWorlds` takes sixteen floats each. */
  readonly worldCapacity: number
  /** The world's chain of HLOD cells, when it follows one (`../../geometry/dag/worlds/worldFollow.ts`): which
   *  the partition shows, and what draws each now. */
  readonly world?: WorldCells
  /** Where the cut's cold words (`view`) hold the world's HLOD cell states (`CELL_DRAW`), `cells`
   *  per instance from word `base`, and its file words from word `files`
   *  (`../../geometry/dag/worlds/worldLinks.ts`): what a pass beside the descent binds to gate an
   *  item by its file and cell as the descent does (`../../blend/verdict/verdictWgsl.ts`), or every
   *  page by the descent's own gate from the word its placements' links start at, `links`
   *  (`../../geometry/dag/shader/worldGateWgsl.ts`: the shadow casters). `instances` is how many
   *  instances of the chain the cut follows: a row of an instance past them has no state word. */
  readonly cellStates?: Readonly<{
    view: GPUTextureView
    base: number
    cells: number
    instances: number
    files: number
    links: number
  }>
  /** Bytes of its host tables, sized by the resident pages: the CPU budget holds them. */
  readonly hostBytes: number
  /** Bytes of its GPU tables, within the cut's share (`../../session/memory/cutTableBytes.ts`). */
  readonly gpuBytes?: number
  readonly worldRevision: number
  /** The cut's frame words, one record table (`../../geometry/dag/frameTable.ts`): what the root boxes pass
   *  writes the stretch into and the tree's leaves read (`../../placement/roots/rootBoxes.ts`). */
  readonly frames: GPUTextureView
  /** The cut's records, one table (`../../geometry/dag/worlds/worldTable.ts`): what the
   *  composition writes and the ray query reads (`../../lighting/rays/rayQueryWgsl.ts`). A new view
   *  once the proxy's copies grow it: read at each use. */
  readonly worlds: GPUTextureView
  /** The poses the previous image drew (`../../geometry/dag/previousPoses.ts`, the worlds' layout): what
   *  the shadow raster's first occlusion cull tests a caster at. A new view once the table grows: read at
   *  each use. */
  readonly previous: GPUTextureView
  /** The poses the host holds: every placement's, as a walk wrote them — any may have moved —,
   *  or, `named` given, those it lists, increasing, the placements a call moved: those alone are
   *  compared and sent. The placements whose pose moved — the words a cut reads, or the exact
   *  translation —, increasing, a view the next call overwrites: what the placement tree follows
   *  (`../../geometry/dag/tree/treeFollow.ts`). Advances `worldRevision` when one moved. */
  updateWorlds(worlds: Float32Array, named?: Int32Array): Int32Array
  /** The poses the last drawn frame drew kept for its views' next main passes and velocities, before
   *  the frame that calls it sends one (`../../geometry/dag/previousPoses.ts`). */
  keepPoses(): void
  /** A view of this frame is being drawn at the poses the worlds hold: its newcomers take theirs as
   *  its cut syncs its tables; the kept poses are left as they are till one is submitted. */
  posesDrawing(): void
  /** A view of this frame was drawn — submitted — at the poses the worlds hold: the next frame keeps
   *  them. A frame asked and not drawn calls none, and keeps the poses the last drawn one drew. */
  posesDrawn(): void
  /** Placements `pairs[2i]` hold, since the last send, the instance placement `pairs[2i + 1]`
   *  held — -1, one new to its slot —, `count` pairs: each takes as its previous pose the one the
   *  other held at the last drawn frame, a newcomer its own
   *  (`../../geometry/dag/previousPoses.ts`, `follow`); `weak`, each only where nothing was named
   *  of it since that frame (`../../geometry/dag/poseFollows.ts`). */
  followPoses(pairs: Int32Array, count: number, weak?: boolean): void
  /** Whether a pose moved since the kept poses were copied. */
  readonly posesMoving: boolean
  /** The kept poses' table, the placements it holds, and what it copies from and into, which the
   *  cut that replaces this one takes (`../../geometry/dag/previousPoses.ts`, `adopt`). */
  readonly poses: { readonly table: RecordTexture; readonly count: number; readonly kept: Kept }
  /** The poses `older`, the cut this one replaces, kept of the placements both hold, taken as this
   *  cut's — each at its new rank where `ranks` compacted them —: the velocity measures from the
   *  poses the last drawn frame drew across the swap; and the placements it unlinked and did not
   *  write yet (`unlinked`), written by this one at their ranks. */
  keepPosesOf(older: GpuSelection, ranks?: Renumbering): void
  /** The worlds `older`, the cut this one replaces, holds of the placements both hold — those it
   *  holds, never the room its tables keep —, copied on the GPU run by run, each at its new rank
   *  where `ranks` compacted them: the poses a parent composed on the GPU among them included. How
   *  many of its first placements took theirs. What it last received stays what its packing wrote:
   *  its adoption sends every world, those that differ from it going up and told moved
   *  (`../../frame/prepare/cut.ts`, `adoptCut`). */
  takeWorldsOf(older: GpuSelection, ranks?: Renumbering): number
  /** The rows' epoch its words and worlds are the rows' at (`RunState.rowsEpoch`): stamped by its
   *  adoption and by each upload of the worlds; none for a cut made beside the running one, not
   *  adopted yet, which no row write reaches. */
  epoch?: number
  /** Placement `world` is posed on the GPU by its parent from now on, or no longer
   *  (`../../placement/compose/gpuCompose.ts`): its tree group opens while it is; unlinked, the pose the
   *  host holds is written again over the one its parent composed, as the next cut syncs its tables
   *  — after the frame's kept poses read the composed one (`runtime/runtimeWorlds.ts`). */
  composedPlacement(world: number, composed: boolean): void
  /** The placements unlinked since its last cut, their host poses not written yet: the cut that
   *  replaces it takes them (`keepPosesOf`). */
  readonly unlinked: { take(): Int32Array }
  /** Whether its cut follows a placement tree (`../../geometry/dag/tree/treeFollow.ts`), or one
   *  asleep in its room that it follows once woken: what the kernel writing the tree's leaves is
   *  compiled for, no frame waiting for them (`../../placement/roots/rootPasses.ts`). */
  readonly treeFollowed: boolean
  /** Whether the leaves of that tree hold the balls of the groups above instances' roots, its
   *  packing naming some when it was seated — or now, while it sleeps: which kernel of the leaves
   *  is asked for. */
  readonly treeParented: boolean
  /** The member group of placement `world` in the placement tree, -1 outside it: what a
   *  composition names the groups of the roots a parent moves by. */
  groupOf(world: number): number
  /** Moves whenever a placement may stand in another group than `groupOf` named before: the tree's
   *  seats traded (`../../geometry/dag/tree/treeSeats.ts`), or a tree woke; -1 while no tree is
   *  followed. */
  readonly treeSeating: number
  /** The placements the tree's seats traded to another group since last taken, each once, handed
   *  to `visit`: what a reader keeping the groups of placements moves (`../../placement/compose/gpuComposeSlot.ts`). */
  takeTraded(visit: (world: number) => void): void
  /** The groups `groups` name are fitted again before the next cut: the roots a parent
   *  composes moved with it (`../../geometry/dag/tree/treeFollow.ts`). */
  groupsMoved(groups: ArrayLike<number>): void
  /** The cut's worlds were rewritten on the GPU (`../../placement/compose/gpuCompose.ts`), where no
   *  `updateWorlds` compares them: advances `worldRevision`, and the next dispatch cuts again under
   *  them — the levels, the frustum and the raster split follow the composed poses. `rows` are the
   *  placements whose worlds it wrote: the proxy makes their boxes again and no other. */
  worldsMovedOnGpu(rows: Iterable<number>): void
  /** Its lists or regions made again beside the ones it cuts on (`../../geometry/dag/queueGrowth.ts`),
   *  settled once they are made or refused, never rejected — a failure is its own work's, which
   *  `flush` awaits —; none once a frame's entry put them in place (`commitGrownTables`) or they
   *  were refused: every frame meanwhile cuts on the tables in place, and no root is appended — the
   *  appending caller asks again at its next frame, and a join waits for it
   *  (`../../placement/growth/grownCutStart.ts`, `cutAhead`). */
  readonly growing: Promise<void> | undefined
  /** At a frame's entry, before anything is encoded against them: the tables its growth made beside
   *  the ones it cuts on put in place, `growing` then settled. Whether any was. */
  commitGrownTables(): boolean
  /** True while no cut may run on its tables (`../../geometry/dag/queueGrowth.ts`, `tablesHeld`):
   *  released, or lost. */
  readonly cutHeld: boolean
  /** The caps its lists are held to from the next cut on, the session's settings' at each image
   *  (`../../geometry/dag/lists/cutListCaps.ts`): changed, its lists are made again before it cuts. */
  holdLists(caps: CutListCaps): void
  /** `roots` — later placements of primitives it holds — appended behind its own, in the room
   *  its tables kept (`../../geometry/dag/pack/pack.ts`, `appendDagRoots`), cut from the next dispatch on. False
   *  when they do not fit, or while it is `growing`: the caller makes a cut over every root, at a
   *  grown capacity, unless it waits for the growth to end. */
  appendRoots(roots: readonly DagRoot[]): boolean
  /** Whether `roots` fit the room its tables kept, as `appendRoots` reads it: nothing appended. */
  fitsRoots(roots: readonly DagRoot[]): boolean
  /** Its tables as a pass beside the cut reads them (`../../geometry/dag/cut/cutReaders.ts`), read again at each
   *  call: a growth lays them out anew. None once released. */
  cutTables(): CutTables | undefined
  /** Bytes the CPU keeps for the placements' boxes (`placementBoxes`): the streamer's reservation counts them. */
  readonly placementBoxesBytes: number
  /** The world boxes of the placements and the runs of those new or moved since the last call
   *  (`../../geometry/dag/placement/placementBoxes.ts`, followed by
   *  `../../modules/bounce/probes/probeSync.ts`). */
  placementBoxes(): PlacementBoxes
  /** The extent of those boxes as the last `placementBoxes` left them (`createPlacementBoxes`): a
   *  row marked since is not in it, so a reader asks the boxes first. */
  placementExtent(): readonly number[]
  /** Parks placement `world` — its root enters no descent queue — or takes it back. */
  parkWorld(world: number, parked: boolean): void
  /** Placement `world`, parked while it waits on its hand-over, `held` of its pages resident, walked
   *  by the camera's cut for the pages its view reads and never drawn, or let go when `asking` is
   *  false (`../../geometry/dag/asking.ts`): the revision of the list it entered at — or was asked
   *  again at, holding more pages resident than as it was last asked for —, none while the list is
   *  full, for a placement drawn, or let go. */
  askWorld(world: number, asking: boolean, held?: number): number | undefined
  /** Writes placement `world`'s root mark word (`ClusterRoot.mark`, its reach above, `rootMark`). */
  markWorld(world: number, mark: number): void
  /** Placement `world` is drawn at `distance` from now on, at every distance when none
   *  (`ClusterRoot.drawDistance`). */
  drawDistanceWorld(world: number, distance: DrawDistance | undefined): void
  /** Placement `world` is an instance of an assembly whose root's group is `parent` from now on,
   *  none when it is no instance (`rootParentOf`), and `standIn` the stand-in it gives way to
   *  (`STAND_IN_WORD`), free when absent. False when the cut cannot take the
   *  group — the leaves of its placement tree hold no ball, its packing having named none
   *  (`geometry/dag/pack/packParents.ts`, `takesParents`), or the group is new and its node table
   *  has no room for the node that holds it: the placement opens whatever the group says until a
   *  cut that can is made (`placement/growth/grownCutStart.ts`). */
  rootParentWorld(world: number, parent: RootParent | undefined, standIn?: number): boolean
  /** Whether a placement the cut holds names a draw distance: the casters and the rays take the
   *  draw distances only then. */
  readonly drawDistances: boolean
  /** The session draws copies of models' instances that fade, their placements' records in
   *  `records`: the cut culls such a copy at its whole copy's centre from the image its variant is
   *  made on and the placement tree's leaves hold those centres (`../../geometry/dag/cutCopies.ts`),
   *  its group following `records` when they are remade. */
  drawCopies(records: GPUBuffer): void
  /** Placement `w`'s record moved the point it is culled at by its draw distance (a copy that fades
   *  took or left its fade group, or its copy's centre moved): its leaf of the placement tree is
   *  written again before the next cut (`../../placement/tree/treeLeavesWgsl.ts`). */
  cullPointMoved(w: number): void
  /** The bits of a view's filter (`SelectionUniforms.filter`) held in the cut's `work`, where its
   *  kernels and the sun's casters read them: the buffer and the word they start at, or none for
   *  a view that filters none (`../../geometry/dag/viewFilterRegion.ts`). */
  holdFilter(bits: Uint32Array | undefined): { buffer: GPUBuffer; base: number } | undefined
  /** Placement `world` lies where `link` says now (`CellLink`): it draws while its file shows as
   *  its main cell or its cell draws its placements — a row of a cell's actor, while its cell draws
   *  that actor (`../../geometry/dag/worlds/worldFollow.ts`) —; nothing without a world. */
  placeInCell(world: number, ...link: CellLink): void
  /** Row `row` of the row list `key`, whose root the cut does not hold yet, lies in HLOD 0 cell
   *  `cell` and file `file` of instance `k` — or is a row of `cell`'s actor (`actor`) —, or in none
   *  (`-1`): both count it as not resident meanwhile (`../../geometry/dag/worlds/worldFollow.ts`);
   *  nothing without a world. */
  waitRow(key: object, row: number, cell: number, k: number, file?: number, actor?: boolean): void
  /** Each page whose drawing the world's switch moved since the last call, told to `visit` by its
   *  placement and its rank there: an actor's or a placement's turned to draw or to hide
   *  (`../../geometry/dag/worlds/worldSwitched.ts`); none without a world. */
  switchedPages(visit: (world: number, rank: number) => void): void
  /** True when the cut's residency moved. */
  updateResidency(resident: PageResidency, changes?: ResidencyChanges): boolean
  /** The clusters drawn for want of their finer group, once it came in
   *  (`../../geometry/dag/finerPages.ts`). */
  readonly finer: FinerPages
  /** The cut rule's `resident(c)` of `page`, then `resident(childGroup(c))` (`geometry/cut/rule.ts`). */
  isReady(page: number): boolean
  isChildReady(page: number): boolean
  /** The next dispatch reads its cut back: the main view's readback in hand stands on no residency
   *  any more. */
  recut(): void
  /** The clusters' longest edges were measured into `edges` (`../../geometry/dag/info/measure.ts`):
   *  a cut made before read others, and stands no more (`../../geometry/dag/cutStands.ts`). */
  measured?(): void
  /** Encodes the selection. Given `shared`, the caller owns the command buffer and calls the
   *  settlement back, `true` once it is queued, `false` if dropped: no readback before `true`. A
   *  cut whose `uniforms.occlusion` runs two passes encodes its main pass alone: its post pass, the
   *  rest of the cut and its readback follow in `encodePost`, which the image encodes into the same
   *  command buffer before it is queued. */
  dispatch(uniforms: SelectionUniforms, shared?: GPUCommandEncoder): SelectionSubmission | undefined
  /** The post pass of the cut `dispatch` encoded last, into `encoder`: after the image's first
   *  raster pass and the pyramid built from its depth (`pyramid`; none once it is released, which
   *  hides nothing), before its second. True when there was one; false when the cut ran in one
   *  pass, its frame mask holding every draw. */
  encodePost(encoder: GPUCommandEncoder, pyramid: CutPyramid | undefined): boolean
  /** The pyramid the next `dispatch`'s main pass reads — the previous image's, whose matrices its
   *  uniforms carry (`OCCLUSION_TWO_PASS`) —, for that dispatch alone; none, a blank one. */
  bindPyramid(pyramid: CutPyramid | undefined): void
  peek(): GpuCut | null
  /** A cut for a view drawn beside the main one, on these tables (`../../geometry/dag/aside.ts`);
   *  `primed`, the primed pyramid's, which feeds no streaming. */
  aside(primed?: boolean): AsideCut
  /** True once released: a released selection dispatches and drains nothing more. */
  failed(): boolean
  /** Settled once the readbacks in flight have landed, nothing grown or cut again: the first
   *  step of a drain (`flush`), alone. */
  landed(): Promise<void>
  flush(): Promise<SelectionResult | null>
  dispose(): void
}

/** Uniform block of a cut, allocated once: the frame rewrites it, it does not remake it. */
export function createSelectionUniforms(): SelectionUniforms {
  return {
    planes: new Float32Array(FRUSTUM_PLANE_VALUES),
    view: new Float32Array(16),
    pixelScale: [1, 1],
    pixelError: 0,
    near: 0.1,
    cameraWorld: [0, 0, 0],
    viewProj: new Float32Array(16),
    depthMap: [0, 0],
    viewSize: [1, 1],
    clipPlane: [0, 0, 0, 0],
  }
}

/** `cam`'s uniform block at `pixelError` over `viewport`, written into `into` — the frame's, kept
 *  from frame to frame —, its projection (`writeSelectionProjection`) under `renderMatrix`. */
export function cameraSelectionUniforms(
  cam: EngineCamera,
  pixelError: number,
  viewport?: [number, number],
  into: SelectionUniforms = createSelectionUniforms(),
  renderMatrix: ArrayLike<number> = cam.viewProjection,
): SelectionUniforms {
  // View and planes are those of the RENDER FRAME (`../../camera/renderOrigin.ts`): the kernel composes
  // `view · world` in single precision on world matrices brought back to `cameraWorld`; the absolute
  // view would mix two frames. Single precision only rounds here, all above is in double. The
  // planes are the render matrix's own, its jitter included (`writeSelectionPlanes`).
  into.view.set(cam.viewRelative)
  pixelScale(into.pixelScale, cam.projection, viewport?.[0], viewport?.[1])
  for (let axis = 0; axis < 3; axis++) into.cameraWorld[axis] = cam.eye[axis]
  into.pixelError = pixelError
  into.near = cam.near
  into.perspective = cam.perspective
  writeSelectionProjection(into, cam, renderMatrix, viewport ?? [1, 1])
  writeSelectionPlanes(into, cam, renderMatrix)
  return into
}
