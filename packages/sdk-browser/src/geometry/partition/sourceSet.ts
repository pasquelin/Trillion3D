/**
 * EVERY STREAMING SOURCE OF A PARTITION AT ONCE: the camera (`source.ts`), on while the settings
 * say so (`worldStreamingCameraSource`), and the page's own (`world.partition()`, `addSource`), each of their shapes a
 * source of `source.ts`'s own over the settings as they stand, its shape's written over them
 * (`settingsOf`): a page's source asks no velocity and blocks no load. The set answers as one source does (`StreamingSource`): a cell is wished while any
 * of them that targets its grid meets it — a source names the grids it streams by their names,
 * told apart without regard to case (`targetGrids`, `targetBehavior`); a grid a root compiled before grids were named names none of them —,
 * a grid reaches as far as the farthest of them, the shape turns while one turns, and a cell
 * several wish ranks by the highest priority among those that meet it (`LoadingCell.source`),
 * then, on a loose grid, the least distance ratio, on a square one the least of the highest
 * priority's least modulated distance and the priority-weighted mean of them all. The distinct
 * eyes of the page's sources — a source's shapes standing at one place share one — are walked
 * beside the camera's (`others`, `cellIndex.ts`, `../hlod/hlodBuckets.ts`).
 *
 * Each frame reads the world's feed (`PartitionFeed`, `adopt`): once its revision moved, a source
 * added, removed or whose setting was written is made a member again, the others kept, and the
 * cells are wished again only once a member or a grid's loading range moved. Each member is posed
 * where its shape stands (`sourcePose.ts`), in the cells' frame (`pose`), its pose in the world cut
 * by the update's own `writePose` and rule (`streamingUpdate.ts`) and counted in `moves` once that
 * moved: a still camera wishes again once a source moved enough. `set` sets each member where it
 * stands with the camera. A cell is activated while a source that asks the cells activated meets
 * it, only loaded while those that meet it all ask it loaded (`activates`, `splits`, `weigh`): each
 * cell goes among the cells to activate or to load by the target state of the sources that meet
 * it; a state asked that moved moves the revision as a move
 * does. Whether a member stands, by the same cut, where the last frame keyed it (`stale`) is what a
 * query of the streaming's completion reads.
 *
 * Cost: with the camera alone, the set's tests and reaches are the camera's own functions
 * (`wire`) — no call more, no number boxed more —; O(members) per frame and per test otherwise,
 * nothing allocated but at a feed revision.
 */
import {
  activatesCells,
  type WorldStreaming,
} from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import type { StreamingSourceShapeValues } from '../../../../sdk-core/src/contracts/streamingSourceOptions.ts'
import type {
  PartitionGrid,
  TablePartition,
} from '../../../../sdk-core/src/scene/core/tablePartition.ts'
import { createStreamingSource, type SourceEyes, type StreamingSource } from './source.ts'
import type { LoadingCell } from './loadOrder.ts'
import type { PartitionFeed, SourceRecord } from './sourceFeed.ts'
import { directionInCellFrame, pointInCellFrame } from './reach.ts'
import { shapePose } from './sourcePose.ts'
import { keyIn3D, POSE_VALUES, writePose } from './streamingUpdate.ts'

/** A grid as the sources' reach reads it, and as their tests read it. */
type Reached = Pick<PartitionGrid, 'range' | 'level' | 'main'>
type Grid = Reached & Pick<PartitionGrid, 'flat' | 'name'>

/** A source as a cell's rank reads it: its priority and its tests. */
type Rank = { priority: number; source: StreamingSource }

/** One shape of a page's source: its record, its shape, its source over its settings and its rank,
 *  what of its record it was made from (`targetState` — whether it asks the cells activated —,
 *  `targetGrids`, `targetBehavior`), per grid rank whether it streams that grid (`grids`), its eye's
 *  rank among the distinct eyes (`slot`), where it stands in the cells' frame and its pose's key in
 *  the world as the last frame cut it. */
type Member = Rank &
  Pick<SourceRecord, 'targetState' | 'targetGrids' | 'targetBehavior'> & {
    record: SourceRecord
    shape: StreamingSourceShapeValues | undefined
    grids: Uint8Array
    slot: number
    eye: Float64Array
    axis: Float64Array
    key: Float64Array
  }

/** Sources a test reads: members of the page's, and the camera too while `camera`. */
type Among = { list: readonly Member[]; camera: boolean }

/** A source's one sphere of each grid's range, when it names no shape. */
const SPHERE = { useGridRange: true, rangeScale: 1, sector: false, sectorAngle: 360 }
const ORIGIN = [0, 0, 0]
const point = [0, 0, 0],
  way = [0, 0, 0],
  angles = new Float64Array(2),
  /** A pose's key as a frame or a query cuts it, before it is compared. */
  probe = new Float64Array(POSE_VALUES),
  scratch: LoadingCell = { key: 0, extent: 0, level: 0, priority: 0, distance: 0, raw: 0 },
  /** Per source a cell's merge reads, whether it meets the cell: each tested once. */
  met: number[] = []

/** The settings a member reads: the session's as they stand, its shape's written over them, no
 *  velocity added. */
function settingsOf(streaming: WorldStreaming, shape: StreamingSourceShapeValues | undefined) {
  const own = Object.create(streaming) as WorldStreaming
  const { useGridRange, rangeScale, sector, sectorAngle } = shape ?? SPHERE
  return Object.assign(
    own,
    { useGridRange, rangeScale, sector, sectorAngle, useVelocity: false },
    shape && { radius: shape.radius },
  )
}

/** Whether a source of `record` streams a grid named `name`: every grid
 *  when it names none to include; the names told apart without regard to case; a grid with no name — its root compiled before grids were named — named by no list. */
function targets(record: SourceRecord, name: string | undefined) {
  const named = name?.toLowerCase()
  const listed =
    named !== undefined && record.targetGrids.some((one) => one.toLowerCase() === named)
  return record.targetBehavior === 'include' ? listed || !record.targetGrids.length : !listed
}

/** Whether `member` stands for `shape` of `record` as its settings stand now: made from them. */
const madeFrom = (member: Member, record: SourceRecord, shape: Member['shape']) =>
  member.record === record &&
  member.shape === shape &&
  member.priority === record.priority &&
  member.targetState === record.targetState &&
  member.targetGrids === record.targetGrids &&
  member.targetBehavior === record.targetBehavior

/** Whether two members stand at one eye: shapes of one source at one location — its up part
 *  aside where the grids lie `flat`, which drops it (`sourcePose.ts`). */
const oneEye = (a: Member, b: Member, flat: boolean) => {
  if (a.record !== b.record) return false
  const [x, y, z] = a.shape?.location ?? ORIGIN,
    [u, v, w] = b.shape?.location ?? ORIGIN
  return x === u && z === w && (flat || y === v)
}

/** The members of the feed's `records`, one per shape of each source that streams, a member of
 *  `before` kept where its record's settings stand as it was made from them; each one's eye ranked
 *  among the distinct eyes (`Member.slot`). */
function membersOf(
  records: readonly SourceRecord[] | undefined,
  streaming: WorldStreaming,
  partition: Parameters<typeof createStreamingSource>[1] &
    Pick<TablePartition, 'flat'> & { hlod: { grids: readonly Grid[] } },
  before: readonly Member[],
) {
  const members: Member[] = []
  for (const record of records ?? [])
    if (record.enabled)
      for (const shape of record.shapes.length ? record.shapes : [undefined])
        members.push(
          before.find((one) => madeFrom(one, record, shape) && !members.includes(one)) ?? {
            record,
            shape,
            priority: record.priority,
            targetState: record.targetState,
            targetGrids: record.targetGrids,
            targetBehavior: record.targetBehavior,
            grids: Uint8Array.from(partition.hlod.grids, (grid) =>
              Number(targets(record, grid.name)),
            ),
            source: createStreamingSource(settingsOf(streaming, shape), partition),
            slot: 0,
            eye: new Float64Array(3),
            axis: new Float64Array(3),
            key: new Float64Array(POSE_VALUES).fill(NaN),
          },
        )
  let eyes = 0
  members.forEach((member, at) => {
    const shared = members.slice(0, at).find((other) => oneEye(other, member, partition.flat))
    member.slot = shared ? shared.slot : eyes++
  })
  return { members, eyes }
}

/** Whether `key` holds the pose `probe` holds. */
const keeps = (key: Float64Array) => {
  for (let at = 0; at < POSE_VALUES; at++) if (key[at] !== probe[at]) return false
  return true
}

/** The cell `out` ranks by, of the bounds `bounds` at `at` of `grid`, merged over the sources of
 *  `ranks` that meet it, else over every one of them: their highest priority, their nearest view
 *  band (`viewStep`), and their least
 *  distance — on a square grid the merge of priority-weighted distances. */
function merge(
  loose: boolean,
  ranks: readonly Rank[],
  bounds: ArrayLike<number>,
  at: number,
  grid: Grid,
  out: LoadingCell,
) {
  let meeting = 0
  for (let k = 0; k < ranks.length; k++)
    meeting += met[k] = ranks[k].source.meets(bounds, at, grid) ? 1 : 0
  let best = 256,
    distance = Infinity,
    raw = Infinity,
    step = Infinity,
    total = 0,
    weighted = 0,
    heaviest = 0,
    seen = 0
  for (let k = 0; k < ranks.length; k++) {
    const { priority, source } = ranks[k]
    if (meeting && !met[k]) continue
    source.ranked(bounds, at, grid.range, scratch, grid)
    best = Math.min(best, priority)
    raw = Math.min(raw, scratch.raw)
    step = Math.min(step, scratch.step ?? Infinity)
    if (loose) {
      distance = Math.min(distance, scratch.distance)
      continue
    }
    //.
    const weight = 1 - priority / 255
    total += weight
    weighted += scratch.distance * weight
    if (seen++ === 0 || (scratch.distance < distance && weight >= heaviest)) {
      distance = scratch.distance
      heaviest = weight
    }
  }
  if (!loose && total > 0) distance = Math.min(distance, weighted / total)
  out.source = best
  out.distance = distance
  out.raw = raw
  out.step = step === Infinity ? undefined : step
  return out
}

/**
 * The sources of a partition of `scheme` whose grids are `hlod.grids`: the `camera` — a source over
 * the session's settings `streaming` —, on while they say so, and the page's, read from the world's
 * feed at each frame (`adopt`, `pose`).
 */
export function createSourceSet(
  camera: StreamingSource,
  streaming: WorldStreaming,
  partition: SetPartition,
) {
  return new PartitionSources(camera, streaming, partition)
}

export type SourceSet = ReturnType<typeof createSourceSet>

/** The partition a source set streams: its scheme, whether its grids lie flat, and its grids. */
type SetPartition = Pick<TablePartition, 'scheme' | 'flat'> & { hlod: { grids: readonly Grid[] } }

/** The sources of a partition (`createSourceSet`). Its tests and reaches (`radius`, `farthest`,
 *  `turns`, `meets`) are fields, the camera's own functions while it is the one source (`wire`). */
class PartitionSources {
  /** The camera's own source, and whether it streams (`cameraOn`). */
  readonly camera: StreamingSource
  private readonly streaming: WorldStreaming
  private readonly partition: SetPartition
  private readonly loose: boolean
  private readonly grids: readonly Grid[]
  private readonly rankOf: Map<object, number>
  /** Each grid's loading range as the last revision read it: one written moves the wishes. */
  private readonly ranges: Float64Array
  private feedSeen = NaN
  private own = 0
  private moveCount = 0
  private viewCount = 0
  private viewActivates = true
  private activatingNow = true
  private splitting = false
  /** Every source: the camera while on, and the members. */
  private readonly all: Among
  private readonly eyesBeside: SourceEyes = { view: true, eyes: new Float64Array(0), count: 0 }
  /** The sources that rank a cell of `grid`: the camera while on, and the members that target it. */
  private readonly ranks: Rank[] = []
  private readonly viewRank: Rank
  /** Every source's tests and reaches, as `wire` sets them when the camera is not alone. */
  private readonly every: Pick<PartitionSources, 'radius' | 'farthest' | 'turns' | 'meets'>
  /** How far the sources reach on a grid: the farthest that streams it (`wire`). */
  radius: StreamingSource['radius']
  /** The farthest any source reaches on any cell of a grid (`StreamingSource.farthest`). */
  farthest: StreamingSource['farthest']
  /** Whether a source's shape turns with its pose. */
  turns: StreamingSource['turns']
  /** The camera's view step of bounds (`StreamingSource.viewStep`): the view the session's
   *  first image is drawn from, whatever the page's sources. */
  readonly viewStep: StreamingSource['viewStep']
  /** Whether a source that streams `grid` meets the bounds `bounds` at `at`. */
  meets: (bounds: ArrayLike<number>, at: number, grid: Grid, covered?: boolean) => boolean
  /** Whether a source that streams `grid` and asks the cells activated meets the bounds `bounds`
   *  at `at`: what a cell is activated by, read while the sources split (`splits`). */
  readonly activates: (
    bounds: ArrayLike<number>,
    at: number,
    grid: Grid,
    covered?: boolean,
  ) => boolean

  constructor(camera: StreamingSource, streaming: WorldStreaming, partition: SetPartition) {
    this.camera = camera
    this.streaming = streaming
    this.partition = partition
    this.loose = partition.scheme === 'hashSet'
    this.grids = partition.hlod.grids
    this.rankOf = new Map<object, number>(this.grids.map((grid, at) => [grid, at]))
    this.ranges = Float64Array.from(this.grids, (grid) => grid.range)
    this.all = { list: [], camera: true }
    this.viewRank = { priority: 0, source: camera }
    this.every = {
      radius: this.reachAll(),
      farthest: this.farthestAmong(this.all),
      turns: this.turnsAll(),
      meets: this.meetsAmong(this.all, false),
    }
    this.radius = camera.radius
    this.farthest = camera.farthest
    this.turns = camera.turns
    this.viewStep = camera.viewStep
    this.meets = camera.meets
    this.activates = this.meetsAmong(this.all, true)
  }

  /** The camera's pose (`StreamingSource.set`), and each member set where it stands now. */
  set(at: ArrayLike<number>, axis: ArrayLike<number>, aim = axis, velocity?: ArrayLike<number>) {
    this.camera.set(at, axis, aim, velocity)
    const { members } = this
    for (let k = 0; k < members.length; k++) {
      const { source, eye, axis: toward, slot } = members[k]
      const before = source.revision
      source.set(eye, toward)
      if (source.revision !== before) this.own++
      this.eyesBeside.eyes.set(eye, 3 * slot)
    }
  }

  /** Advances whenever what `meets` or `activates` reads moved: the camera's, a member's, the
   *  sources, or the state they ask (`weigh`). */
  get revision() {
    return this.camera.revision + this.own
  }

  /** Whether some source asks the cells activated and some only loaded: each cell is then
   *  activated by those that meet it (`activates`); else every cell the sources wish is in the
   *  one state they ask (`activating`). */
  get splits() {
    return this.splitting
  }

  /** Whether a source that streams asks the cells activated, as `weigh` read it. */
  get activating() {
    return this.activatingNow
  }

  /** What ranks the bounds `bounds` at `at` of `grid` (of loading range `range`) by its sources
   *  (`merge`); the camera's own rank, its priority, while it is the one source. */
  ranked(bounds: ArrayLike<number>, at: number, range: number, out: LoadingCell, grid: Grid) {
    if (!this.members.length) {
      out.source = this.streaming.priority
      return this.camera.ranked(bounds, at, range, out, grid)
    }
    return merge(this.loose, this.ranking(grid), bounds, at, grid, out)
  }

  /** The distinct eyes the walks read besides the camera's: none while the camera is the one
   *  source. */
  get others(): SourceEyes | undefined {
    return this.all.camera && !this.members.length ? undefined : this.eyesBeside
  }

  /** How many eyes hold the main grids' cells: the camera's while on, and each distinct eye of
   *  the members that stream a main grid — what the rows are sized by (`sizing.ts`). */
  get views() {
    return (this.all.camera ? 1 : 0) + this.viewCount
  }

  /** How many times a source moved enough, the sources changed or a grid's loading range was
   *  written: what the update reads beside the camera's pose (`streamingUpdate.ts`). */
  get moves() {
    return this.moveCount
  }

  /** The camera on or off as the settings say; once `feed` moved, the members of the page's
   *  sources made again where theirs changed, the cells wished again once they or a grid's
   *  loading range moved. */
  adopt(feed: PartitionFeed | undefined) {
    const { all, streaming } = this
    if (all.camera !== streaming.cameraSource) {
      this.own++
      all.camera = this.eyesBeside.view = streaming.cameraSource
      this.wire()
    }
    const revision = feed?.revision ?? NaN
    if (Object.is(revision, this.feedSeen)) return
    this.feedSeen = revision
    const made = membersOf(feed?.sources, streaming, this.partition, this.members)
    const changed = this.adoptMembers(made.members, made.eyes),
      ranged = this.rangesMoved()
    if (changed || ranged) {
      this.own++
      this.moveCount++
    }
  }

  /** Each member posed where its shape stands, in the cells' frame of the root's world `at`, its
   *  key cut in the world as the update cuts the camera's; one that moved enough counted
   *  (`moves`). */
  pose(at: ArrayLike<number>) {
    const threeD = keyIn3D(this.streaming, this.partition.scheme)
    const { members } = this
    for (let k = 0; k < members.length; k++) {
      const member = members[k]
      if (!this.cutKey(member, this.streaming, threeD)) {
        member.key.set(probe)
        this.moveCount++
      }
      pointInCellFrame(at, point[0], point[1], point[2], member.eye)
      directionInCellFrame(at, way, member.axis)
    }
  }

  /** What the sources ask of the cells this frame, the camera asking the settings' target state:
   *  whether one that streams asks them activated; the camera's own while it is the one. Whether they split is read here
   *  (`splits`); once that or the camera's state moved, so did what `activates` and the cells'
   *  states read, and `revision` with them: a still view tests its cells again. */
  weigh() {
    const viewed = this.viewActivates,
      split = this.splitting
    const { members } = this
    this.viewActivates = this.activatingNow = activatesCells(this.streaming)
    this.splitting = false
    if (members.length) {
      let lit = this.all.camera && this.viewActivates,
        loading = this.all.camera && !this.viewActivates
      for (let k = 0; k < members.length; k++)
        if (activatesCells(members[k])) lit = true
        else loading = true
      this.splitting = lit && loading
      this.activatingNow = lit
    }
    if (this.viewActivates !== viewed || this.splitting !== split) this.own++
    return this.activatingNow
  }

  /** Whether a page's source — one of `records`, every one when none are given — stands, under
   *  the settings `settings`, past the key the last frame cut for it (`writePose`): what that
   *  frame streamed is not what it wishes now. Nothing kept. */
  stale(records: readonly SourceRecord[] | undefined, settings: WorldStreaming) {
    const threeD = keyIn3D(settings, this.partition.scheme)
    for (const member of this.members) {
      if (records && !records.includes(member.record)) continue
      if (!this.cutKey(member, settings, threeD)) return true
    }
    return false
  }

  /** The feed revision the members were last made from. */
  get seen() {
    return this.feedSeen
  }

  /** The page's sources `records` alone, as the frame last set them: the eyes of their members,
   *  whether one meets the bounds of a grid's cell, whether one asking the cells activated does,
   *  and how far they reach on a grid — what a query of the streaming's completion tests
   *  (`cellsStreamed.ts`). */
  only(records: readonly SourceRecord[]) {
    const chosen: Among = {
      list: this.members.filter((member) => records.includes(member.record)),
      camera: false,
    }
    return {
      eyes: chosen.list.map(({ eye }) => eye),
      meets: this.meetsAmong(chosen, false),
      activates: this.meetsAmong(chosen, true),
      farthest: this.farthestAmong(chosen),
    }
  }

  get cameraOn() {
    return this.all.camera
  }

  /** Whether `member` streams `grid`: every grid not the partition's. */
  private streams(member: Member, grid: object) {
    const rank = this.rankOf.get(grid)
    return rank === undefined || member.grids[rank] === 1
  }

  /** The sources that rank a cell of `grid` (`ranks`), filled again. */
  private ranking(grid: Grid) {
    const { ranks, members } = this
    ranks.length = 0
    this.viewRank.priority = this.streaming.priority
    if (this.all.camera) ranks.push(this.viewRank)
    for (let k = 0; k < members.length; k++)
      if (this.streams(members[k], grid)) ranks.push(members[k])
    return ranks
  }

  /** How far the sources reach on a grid: the farthest that streams it. */
  private reachAll() {
    return (grid: Reached, covered?: boolean) => {
      const { members } = this
      let reach = this.all.camera ? this.camera.radius(grid, covered) : 0
      for (let k = 0; k < members.length; k++)
        if (this.streams(members[k], grid))
          reach = Math.max(reach, members[k].source.radius(grid, covered))
      return reach
    }
  }

  /** The farthest the sources of `among` that stream a grid reach on any cell of it
   *  (`StreamingSource.farthest`). */
  private farthestAmong(among: Among) {
    return (grid: Reached) => {
      const { list } = among
      let reach = among.camera ? this.camera.farthest(grid) : 0
      for (let k = 0; k < list.length; k++)
        if (this.streams(list[k], grid)) reach = Math.max(reach, list[k].source.farthest(grid))
      return reach
    }
  }

  /** Whether a source's shape turns with its pose. */
  private turnsAll() {
    return () => {
      if (this.all.camera && this.camera.turns()) return true
      const { members } = this
      for (let k = 0; k < members.length; k++) if (members[k].source.turns()) return true
      return false
    }
  }

  /** Whether a source of `among` that streams `grid` — one that asks the cells activated when
   *  `activating` — meets the bounds `bounds` at `at`. */
  private meetsAmong(among: Among, activating: boolean) {
    return (bounds: ArrayLike<number>, at: number, grid: Grid, covered = true) => {
      if (
        among.camera &&
        (!activating || this.viewActivates) &&
        this.camera.meets(bounds, at, grid, covered)
      )
        return true
      const { list } = among
      for (let k = 0; k < list.length; k++) {
        const member = list[k]
        if (activating && !activatesCells(member)) continue
        if (this.streams(member, grid) && member.source.meets(bounds, at, grid, covered))
          return true
      }
      return false
    }
  }

  /** The set's tests and reaches: the camera's own functions while it is the one source, every
   *  source's otherwise. */
  private wire() {
    const alone = this.all.camera && !this.members.length,
      { camera, every } = this
    this.radius = alone ? camera.radius : every.radius
    this.farthest = alone ? camera.farthest : every.farthest
    this.turns = alone ? camera.turns : every.turns
    this.meets = alone ? camera.meets : every.meets
  }

  /** `member`'s pose cut under the settings `settings` — its key 3D when `threeD` — into `probe`
   *  (`writePose`): whether it is the key the member holds. */
  private cutKey(member: Member, settings: WorldStreaming, threeD: boolean) {
    shapePose(member.record.object, member.shape, this.partition.flat, point, way)
    writePose(probe, 0, angles, settings, threeD, point, way, way)
    return keeps(member.key)
  }

  /** Whether a grid's loading range moved since the last revision, each kept. */
  private rangesMoved() {
    let moved = false
    this.grids.forEach((grid, at) => {
      moved ||= this.ranges[at] !== grid.range
      this.ranges[at] = grid.range
    })
    return moved
  }

  /** The members of the page's sources, as `all` lists them. */
  private get members() {
    return this.all.list
  }

  /** The members `next`, of `eyes` distinct eyes, made the set's: what moved counted. */
  private adoptMembers(next: Member[], eyes: number) {
    const { members, eyesBeside, grids } = this
    const same = next.length === members.length && next.every((one, at) => one === members[at])
    this.all.list = next
    if (eyesBeside.count !== eyes) eyesBeside.eyes = new Float64Array(3 * eyes)
    eyesBeside.count = eyes
    const viewing = new Set<number>()
    for (const member of next)
      if (grids.some((grid, at) => grid.main && member.grids[at])) viewing.add(member.slot)
    this.viewCount = viewing.size
    this.wire()
    return !same
  }
}
