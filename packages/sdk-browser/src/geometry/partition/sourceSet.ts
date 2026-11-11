/**
 * EVERY STREAMING SOURCE OF A PARTITION AT ONCE: the camera (`source.ts`), on while the settings
 * say so (`worldStreamingCameraSource`, the reference's player controller's
 * `bEnableStreamingSource`), and the page's own (`world.partition()`, `addSource`: the reference's
 * `UWorldPartitionStreamingSourceComponent`), each of their shapes (`FStreamingSourceShape`) a
 * source of `source.ts`'s own over the settings as they stand, its shape's written over them
 * (`settingsOf`): a page's source asks no velocity and blocks no load, as the reference's component
 * asks neither. The set answers as one source does (`StreamingSource`): a cell is wished while any
 * of them that targets its grid meets it — a source names the grids it streams by their names,
 * told apart without regard to case (`targetGrids`, `targetBehavior`, `FStreamingSourceShapeHelper::
 * IsSourceAffectingGrid`); a grid a root compiled before grids were named names none of them —,
 * a grid reaches as far as the farthest of them, the shape turns while one turns, and a cell
 * several wish ranks as the reference's cell merges its sources
 * (`UWorldPartitionRuntimeCellData::AppendStreamingSourceInfo`, the spatial hash's
 * `MergeStreamingSourceInfo`): by the highest priority among those that meet it (`LoadingCell.source`),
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
 * it, only loaded while those that meet it all ask it loaded (`activates`, `splits`, `weigh`): the
 * reference's `GetStreamingCells` puts each cell among the cells to activate or to load by the
 * target state of the sources that meet it; a state asked that moved moves the revision as a move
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

/** Whether a source of `record` streams a grid named `name` (`IsSourceAffectingGrid`): every grid
 *  when it names none to include; the names told apart without regard to case, as the reference's
 *  are; a grid with no name — its root compiled before grids were named — named by no list. */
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
 *  `ranks` that meet it, else over every one of them: their highest priority, and their least
 *  distance — on a square grid the reference's merge of priority-weighted distances. */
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
    if (loose) {
      distance = Math.min(distance, scratch.distance)
      continue
    }
    // `UWorldPartitionRuntimeCellDataSpatialHash::MergeStreamingSourceInfo`.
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
  partition: Pick<TablePartition, 'scheme' | 'flat'> & { hlod: { grids: readonly Grid[] } },
) {
  const loose = partition.scheme === 'hashSet'
  const { grids } = partition.hlod
  const rankOf = new Map<object, number>(grids.map((grid, at) => [grid, at]))
  /** Each grid's loading range as the last revision read it: one written moves the wishes. */
  const ranges = Float64Array.from(grids, (grid) => grid.range)
  let members: Member[] = [],
    seen = NaN,
    own = 0,
    moves = 0,
    views = 0,
    viewActivates = true,
    activating = true,
    splits = false
  /** Every source: the camera while on, and the members. */
  const all: Among = { list: members, camera: true }
  const others: SourceEyes = { view: true, eyes: new Float64Array(0), count: 0 }
  /** The sources that rank a cell of `grid`: the camera while on, and the members that target it. */
  const ranks: Rank[] = [],
    viewRank: Rank = { priority: 0, source: camera }
  /** Whether `member` streams `grid`: every grid not the partition's. */
  const streams = (member: Member, grid: object) => {
    const rank = rankOf.get(grid)
    return rank === undefined || member.grids[rank] === 1
  }
  const ranking = (grid: Grid) => {
    ranks.length = 0
    viewRank.priority = streaming.priority
    if (all.camera) ranks.push(viewRank)
    for (let k = 0; k < members.length; k++) if (streams(members[k], grid)) ranks.push(members[k])
    return ranks
  }
  /** How far the sources reach on a grid: the farthest that streams it. */
  const radius = (grid: Reached, covered?: boolean) => {
    let reach = all.camera ? camera.radius(grid, covered) : 0
    for (let k = 0; k < members.length; k++)
      if (streams(members[k], grid))
        reach = Math.max(reach, members[k].source.radius(grid, covered))
    return reach
  }
  /** The farthest the sources of `among` that stream a grid reach on any cell of it
   *  (`StreamingSource.farthest`). */
  const farthestAmong = (among: Among) => (grid: Reached) => {
    const { list } = among
    let reach = among.camera ? camera.farthest(grid) : 0
    for (let k = 0; k < list.length; k++)
      if (streams(list[k], grid)) reach = Math.max(reach, list[k].source.farthest(grid))
    return reach
  }
  /** Whether a source's shape turns with its pose. */
  const turns = () => {
    if (all.camera && camera.turns()) return true
    for (let k = 0; k < members.length; k++) if (members[k].source.turns()) return true
    return false
  }
  /** Whether a source of `among` that streams `grid` — one that asks the cells activated when
   *  `activating` — meets the bounds `bounds` at `at`. */
  const meetsAmong =
    (among: Among, activating: boolean) =>
    (bounds: ArrayLike<number>, at: number, grid: Grid, covered = true) => {
      if (among.camera && (!activating || viewActivates) && camera.meets(bounds, at, grid, covered))
        return true
      const { list } = among
      for (let k = 0; k < list.length; k++) {
        const member = list[k]
        if (activating && !activatesCells(member)) continue
        if (streams(member, grid) && member.source.meets(bounds, at, grid, covered)) return true
      }
      return false
    }
  const meets = meetsAmong(all, false),
    farthest = farthestAmong(all)
  /** The set's tests and reaches: the camera's own functions while it is the one source, every
   *  source's otherwise. */
  const wire = () => {
    const alone = all.camera && !members.length
    set.radius = alone ? camera.radius : radius
    set.farthest = alone ? camera.farthest : farthest
    set.turns = alone ? camera.turns : turns
    set.meets = alone ? camera.meets : meets
  }
  /** `member`'s pose cut under the settings `settings` — its key 3D when `threeD` — into `probe`
   *  (`writePose`): whether it is the key the member holds. */
  const cutKey = (member: Member, settings: WorldStreaming, threeD: boolean) => {
    shapePose(member.record.object, member.shape, partition.flat, point, way)
    writePose(probe, 0, angles, settings, threeD, point, way, way)
    return keeps(member.key)
  }
  /** Whether a grid's loading range moved since the last revision, each kept. */
  const rangesMoved = () => {
    let moved = false
    grids.forEach((grid, at) => {
      moved ||= ranges[at] !== grid.range
      ranges[at] = grid.range
    })
    return moved
  }
  /** The members `next`, of `eyes` distinct eyes, made the set's: what moved counted. */
  const adoptMembers = (next: Member[], eyes: number) => {
    const same = next.length === members.length && next.every((one, at) => one === members[at])
    members = next
    all.list = next
    if (others.count !== eyes) others.eyes = new Float64Array(3 * eyes)
    others.count = eyes
    const viewing = new Set<number>()
    for (const member of next)
      if (grids.some((grid, at) => grid.main && member.grids[at])) viewing.add(member.slot)
    views = viewing.size
    wire()
    return !same
  }
  const set = {
    /** The camera's pose (`StreamingSource.set`), and each member set where it stands now. */
    set(at: ArrayLike<number>, axis: ArrayLike<number>, aim = axis, velocity?: ArrayLike<number>) {
      camera.set(at, axis, aim, velocity)
      for (let k = 0; k < members.length; k++) {
        const { source, eye, axis: toward, slot } = members[k]
        const before = source.revision
        source.set(eye, toward)
        if (source.revision !== before) own++
        others.eyes.set(eye, 3 * slot)
      }
    },
    /** Advances whenever what `meets` or `activates` reads moved: the camera's, a member's, the
     *  sources, or the state they ask (`weigh`). */
    get revision() {
      return camera.revision + own
    },
    /** How far the sources reach on a grid: the farthest that streams it (`wire`). */
    radius: camera.radius,
    /** The farthest any source reaches on any cell of a grid (`StreamingSource.farthest`). */
    farthest: camera.farthest,
    /** Whether a source's shape turns with its pose. */
    turns: camera.turns,
    /** Whether a source that streams `grid` meets the bounds `bounds` at `at`. */
    meets: camera.meets,
    /** Whether a source that streams `grid` and asks the cells activated meets the bounds `bounds`
     *  at `at`: what a cell is activated by, read while the sources split (`splits`). */
    activates: meetsAmong(all, true),
    /** Whether some source asks the cells activated and some only loaded: each cell is then
     *  activated by those that meet it (`activates`); else every cell the sources wish is in the
     *  one state they ask (`activating`). */
    get splits() {
      return splits
    },
    /** Whether a source that streams asks the cells activated, as `weigh` read it. */
    get activating() {
      return activating
    },
    /** What ranks the bounds `bounds` at `at` of `grid` (of loading range `range`) by its sources
     *  (`merge`); the camera's own rank, its priority, while it is the one source. */
    ranked(bounds: ArrayLike<number>, at: number, range: number, out: LoadingCell, grid: Grid) {
      if (!members.length) {
        out.source = streaming.priority
        return camera.ranked(bounds, at, range, out, grid)
      }
      return merge(loose, ranking(grid), bounds, at, grid, out)
    },
    /** The distinct eyes the walks read besides the camera's: none while the camera is the one
     *  source. */
    get others(): SourceEyes | undefined {
      return all.camera && !members.length ? undefined : others
    },
    /** How many eyes hold the main grids' cells: the camera's while on, and each distinct eye of
     *  the members that stream a main grid — what the rows are sized by (`sizing.ts`). */
    get views() {
      return (all.camera ? 1 : 0) + views
    },
    /** How many times a source moved enough, the sources changed or a grid's loading range was
     *  written: what the update reads beside the camera's pose (`streamingUpdate.ts`). */
    get moves() {
      return moves
    },
    /** The camera on or off as the settings say; once `feed` moved, the members of the page's
     *  sources made again where theirs changed, the cells wished again once they or a grid's
     *  loading range moved. */
    adopt(feed: PartitionFeed | undefined) {
      if (all.camera !== streaming.cameraSource) {
        own++
        all.camera = others.view = streaming.cameraSource
        wire()
      }
      const revision = feed?.revision ?? NaN
      if (Object.is(revision, seen)) return
      seen = revision
      const made = membersOf(feed?.sources, streaming, partition, members)
      const changed = adoptMembers(made.members, made.eyes),
        ranged = rangesMoved()
      if (changed || ranged) {
        own++
        moves++
      }
    },
    /** Each member posed where its shape stands, in the cells' frame of the root's world `at`, its
     *  key cut in the world as the update cuts the camera's; one that moved enough counted
     *  (`moves`). */
    pose(at: ArrayLike<number>) {
      const threeD = keyIn3D(streaming, partition.scheme)
      for (let k = 0; k < members.length; k++) {
        const member = members[k]
        if (!cutKey(member, streaming, threeD)) {
          member.key.set(probe)
          moves++
        }
        pointInCellFrame(at, point[0], point[1], point[2], member.eye)
        directionInCellFrame(at, way, member.axis)
      }
    },
    /** What the sources ask of the cells this frame, the camera asking the settings' target state:
     *  whether one that streams asks them activated, as the reference activates a cell any source
     *  activates; the camera's own while it is the one. Whether they split is read here
     *  (`splits`); once that or the camera's state moved, so did what `activates` and the cells'
     *  states read, and `revision` with them: a still view tests its cells again. */
    weigh() {
      const viewed = viewActivates,
        split = splits
      viewActivates = activating = activatesCells(streaming)
      splits = false
      if (members.length) {
        let lit = all.camera && viewActivates,
          loading = all.camera && !viewActivates
        for (let k = 0; k < members.length; k++)
          if (activatesCells(members[k])) lit = true
          else loading = true
        splits = lit && loading
        activating = lit
      }
      if (viewActivates !== viewed || splits !== split) own++
      return activating
    },
    /** Whether a page's source — one of `records`, every one when none are given — stands, under
     *  the settings `settings`, past the key the last frame cut for it (`writePose`): what that
     *  frame streamed is not what it wishes now. Nothing kept. */
    stale(records: readonly SourceRecord[] | undefined, settings: WorldStreaming) {
      const threeD = keyIn3D(settings, partition.scheme)
      for (const member of members) {
        if (records && !records.includes(member.record)) continue
        if (!cutKey(member, settings, threeD)) return true
      }
      return false
    },
    /** The feed revision the members were last made from. */
    get seen() {
      return seen
    },
    /** The page's sources `records` alone, as the frame last set them: the eyes of their members,
     *  whether one meets the bounds of a grid's cell, whether one asking the cells activated does,
     *  and how far they reach on a grid — what a query of the streaming's completion tests
     *  (`cellsStreamed.ts`). */
    only(records: readonly SourceRecord[]) {
      const chosen: Among = {
        list: members.filter((member) => records.includes(member.record)),
        camera: false,
      }
      return {
        eyes: chosen.list.map(({ eye }) => eye),
        meets: meetsAmong(chosen, false),
        activates: meetsAmong(chosen, true),
        farthest: farthestAmong(chosen),
      }
    },
    /** The camera's own source, and whether it streams. */
    camera,
    get cameraOn() {
      return all.camera
    },
  }
  return set
}

export type SourceSet = ReturnType<typeof createSourceSet>
