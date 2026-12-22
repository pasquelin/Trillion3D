// The promoted tile of the coastal city as its tests follow it (`hlodPromotedCell.test.ts`,
// `hlodFailedActor.test.ts`): alone in an HLOD 0 cell two rungs up — 1024 m on a 256 m grid —, its
// ground carried by its HLOD 1 and HLOD 2 actors, the trees standing on it in HLOD 0 cells of their
// own, under one HLOD 2 cell and its HLOD 3 parent; the cells' engine (`hlodCells.ts`) telling the
// cut's own follower (`../dag/worlds/worldFollow.ts`) as a frame does, the actors' root pages
// resident while their cells hold them — at once, or frames after the hold landed —, and what
// draws each point of the tile counted.
import { CHAIN_ACTOR } from '../../../../sdk-core/src/manifest/worldRoots.ts'
import type { WorldRootsCluster } from '../../../../sdk-core/src/manifest/worldRootsDag.fixture.ts'
import { resolveWorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import { createHlodCells } from './hlodCells.ts'
import { hlodOf } from './worldHlod.fixture.ts'
import { packBundles, worldPage } from './worldRootsPages.fixture.ts'
import { inCullingOrder } from './worldCulling.fixture.ts'
import { noObjects, noRows } from '../../../../sdk-core/src/manifest/worldRootsRecords.fixture.ts'
import { SHARED_ROOTS_VERSION } from '../../../../sdk-core/src/manifest/worldRootsTable.ts'
import { IDENTITY_WORLD } from '../../session/host/matrixElements.ts'
import { createCellHolds } from '../partition/cellHolds.ts'
import { createStreamingSource, type StreamingSource } from '../partition/source.ts'
import { createLoadSlots } from '../partition/loadSlots.ts'
import type { LoadingCell } from '../partition/loadOrder.ts'
import type { LeafWish, Ranker } from '../partition/plan.ts'
import { looseGrid } from '../partition/sourceSet.fixture.ts'
import { packDagSelection } from '../dag/pack/pack.ts'
import { createLinkFollower } from '../dag/worlds/worldFollow.ts'
import { CELL_DRAW } from '../dag/worlds/worldLinks.ts'
import type { DagRoot } from '../dag/types.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

/** The main grid, then HLOD 0 to HLOD 4: each twice as coarse, drawn twice as far. */
const GRIDS = [
  looseGrid(128, 384, -1),
  looseGrid(256, 768, 0),
  looseGrid(512, 1536, 1),
  looseGrid(1024, 3072, 2),
  looseGrid(2048, 6144, 3),
  looseGrid(4096, 12288, 4),
]

/** The chain, cell by cell — HLOD 0 cells first, each layer after the one below —: its bounds
 *  (`min`, `max`), its parent, level, rung on its grid and grid, whether its actor is built, and
 *  what that actor carries: the tile's ground, trees, or both. The coastal city's cells 225, 167,
 *  174, 376, 340, 461, 538 and 577. */
export const CELLS = [
  { name: 'tile', box: [1024, 0, -1024, 2048, 100, 0], parent: 3, level: 0, rung: 2 },
  { name: 'trees a', box: [1058, 15, -512, 1280, 76, -256], parent: 4, level: 0, rung: 0 },
  { name: 'trees b', box: [1280, 60, -512, 1536, 107, -256], parent: 4, level: 0, rung: 0 },
  { name: 'tile HLOD 1', box: [1024, 0, -1024, 2048, 100, 0], parent: 5, level: 1, rung: 1 },
  { name: 'trees HLOD 1', box: [1051, 11, -512, 1536, 107, 0], parent: 5, level: 1, rung: 0 },
  { name: 'HLOD 2', box: [1024, 0, -1024, 2048, 114, 0], parent: 6, level: 2, rung: 0 },
  { name: 'HLOD 3', box: [0, -21, -2048, 2048, 141, 0], parent: 7, level: 3, rung: 0 },
  { name: 'HLOD 4', box: [0, -21, -4096, 3072, 618, 0], parent: -1, level: 4, rung: 0 },
] as const
/** The cells whose actor is built: every one but the top's, as the simple form of five levels
 *  builds none at its last. */
const BUILT = CELLS.map((_, cell) => cell < CELLS.length - 1)
/** Every cell's actor built, the top's too: an actor always loaded, drawn wherever its cell is
 *  not shown. */
export const ALL_BUILT = CELLS.map(() => true)
/** What each cell's actor — the next layer's — carries: the tile's actors its ground alone, the
 *  trees' theirs alone, the coarser ones both. */
const GROUND = [true, false, false, true, false, true, true, true]
const TREES = [false, true, true, false, true, true, true, true]

/** The chain as the table reads it (`WorldRoots.chain`), the actors `built` built. */
function chainOf(built: readonly boolean[]) {
  const bounds = Float64Array.from(CELLS.flatMap((cell) => cell.box))
  return {
    parent: Int32Array.from(CELLS, (cell) => cell.parent),
    level: Uint8Array.from(CELLS, (cell) => cell.level),
    actorLevel: Uint16Array.from(CELLS, (cell) => cell.level + 1),
    grid: Uint16Array.from(CELLS, (cell) => cell.level + 1),
    rung: Uint8Array.from(CELLS, (cell) => cell.rung),
    actor: Uint8Array.from(built, (made) => (made ? CHAIN_ACTOR.built : 0)),
    bounds,
    content: bounds.slice(),
  }
}

/** The world of the chain: each built actor one root cluster over its cell's box, its page alone
 *  in its own bundle, the root page its cell holds — the tile's actors three clusters in their one
 *  bundle in the cook, one here alike —, packed in the one cut and followed by its own follower. */
function worldOf(chain: ReturnType<typeof chainOf>, built: readonly boolean[]) {
  const actors = built.flatMap((made, cell) => (made ? [cell] : []))
  const pages = actors.map((_, at) => [worldPage(at).bytes])
  const { bin, bundles } = packBundles(pages, () => '0')
  const clusters: WorldRootsCluster[] = actors.map((cell, at) => {
    const [x0, y0, z0, x1, y1, z1] = CELLS[cell].box
    const centre = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2]
    const radius = Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2
    return {
      cluster: at,
      level: CELLS[cell].level + 1,
      lodError: 1,
      sphere: [...centre, radius],
      parentError: null,
      parentSphere: null,
      min: [x0, y0, z0],
      max: [x1, y1, z1],
      triangles: 1,
      material: cell,
      bundle: at,
      offset: 0,
      hlod: cell,
      page: worldPage(at).facts,
    }
  })
  const dag = inCullingOrder({ clusters, groups: [] })
  const hlod = CELLS.map((_, cell) => (built[cell] ? [actors.indexOf(cell)] : []))
  const root = hlodOf(
    {
      version: SHARED_ROOTS_VERSION,
      payload: { url: 'world-roots.bin', sha256: '0', bytes: bin.byteLength },
      pages: actors.map((_, bundle) => ({
        ...{ bundle, offset: 0, bytes: pages[bundle][0].byteLength, level: 1, lodError: 1 },
      })),
      ...{ bundles, hlod, chain, worldActors: [] },
      ...{ rows: noRows(CELLS.length), objects: noObjects(CELLS.length) },
    },
    dag,
  )
  const packed = packDagSelection(
    root.actors.map((actor) => {
      const own = root.pagesOf(actor.hlod)
      return { ...actor, pages: own, world: IDENTITY_WORLD } as unknown as DagRoot
    }),
    undefined,
    { ...root.chain, instances: 1 },
  )
  const follower = createLinkFollower({ packed, cold: () => {} })!
  return { packed, follower, world: packed.world! }
}

/** How the pages reach the cut: each actor's root page resident `lag` frames after its cell's hold
 *  landed, and gone with the hold — the pool's cover kept no longer —; the cells loading at once
 *  (`maxLoadingCells`), none held back when left out; the cells whose hold fails for good, its
 *  bundle unreadable (`fails`); and the actors built (`built`), every one but the top's when left
 *  out. */
type Reach = {
  lag?: number
  loadingCells?: number
  fails?: readonly number[]
  built?: readonly boolean[]
}
/** A grid as the load order ranks a cell of it. */
type Graded = Parameters<StreamingSource['ranked']>[4]

/** The cells followed from eye to eye as a frame does (`../partition/cells.ts`): the cells told,
 *  their turns to load taken in the load order — every one at once unless `reach` bounds them —,
 *  the cut's follower switching them; each actor's root page resident as `reach` says. */
export function followed(reach: Reach = {}) {
  const { lag = 0, loadingCells, fails = [], built = BUILT } = reach
  const chain = chainOf(built)
  const { packed, follower, world } = worldOf(chain, built)
  /** Per packed page, the cell whose actor it is of. */
  const cellOf = (packed.worldSources as DagRoot[]).flatMap(({ pages, hlod }) =>
    pages.map(() => hlod!.cell),
  )
  const hold = async (cell: number) => {
    if (fails.includes(cell)) throw new Error(`cell ${cell}'s bundle is unreadable`)
  }
  const table = { table: { chain } as never, hold, release() {} }
  const streaming = resolveWorldStreaming(
    loadingCells === undefined ? {} : { worldStreamingMaxLoadingCells: loadingCells },
  )
  const source: StreamingSource = createStreamingSource(streaming, {
    scheme: 'hashSet',
    hlod: { grids: GRIDS },
  })
  const slots =
    loadingCells === undefined
      ? { loads: () => true, priorityOf: () => 0, admit: (_: LoadingCell[], __: boolean) => {} }
      : createLoadSlots(streaming, 'hashSet')
  const cells = createHlodCells(table, createCellHolds(table), GRIDS, source, slots)
  /** The load order's records, as the plan ranks a cell (`../partition/plan.ts`, `createRanker`). */
  const ranker = {
    restart() {},
    ranked(key: number, bounds: ArrayLike<number>, at: number, grid: Graded, level: number) {
      const extent = (bounds[at + 3] - bounds[at]) / 2
      const cell = { key, extent, level, priority: 0, distance: 0, raw: 0 }
      return source.ranked(bounds, at, grid.range, cell, grid)
    },
  } as unknown as Ranker
  /** Per cell whose hold landed, the frame its actor's root page is resident from. */
  const residentFrom = new Map<number, number>()
  let now = 0
  const residency = {
    length: packed.pageCount,
    flag: (page: number) => {
      const from = residentFrom.get(cellOf[page])
      return from !== undefined && now >= from ? 1 : 0
    },
  }
  /** One frame from `eye`, looking at the tile, the plan placing the HLOD 0 cells `leaves` around
   *  it — activated, every cell file of them placed —, none by default, the main grid's 384 m
   *  reaching none of them from afar; the holds asked then land before the next. */
  const frame = async (eye: readonly number[], leaves: readonly number[] = []) => {
    const axis = [1536 - eye[0], -eye[1], -512 - eye[2]]
    const length = Math.hypot(axis[0], axis[1], axis[2])
    source.set(
      eye,
      axis.map((v) => v / length),
    )
    cells.lend(follower)
    const placed: LeafWish = { wished: true, activated: true, placed: true, lost: false }
    cells.follow(new Map(leaves.map((cell) => [cell, placed])), eye, 0)
    const waiting: LoadingCell[] = []
    cells.waiting(waiting, ranker)
    slots.admit(waiting, false)
    cells.start()
    cells.lend(undefined)
    for (let cell = 0; cell < CELLS.length; cell++)
      if (!cells.landed(cell)) residentFrom.delete(cell)
      else if (!residentFrom.has(cell)) residentFrom.set(cell, now + lag)
    follower.residency(residency)
    follower.sync()
    now++
    await turns(1)
  }
  /** Per point of the tile, how many drawn actors carry its ground, and how many its trees: an
   *  actor counts where its word says it draws and its root page was resident at the last frame. */
  const covers = () => {
    const resident = (cell: number) => (residentFrom.get(cell) ?? Infinity) < now
    const draws = (cell: number) => follower.draws(0, cell) && resident(cell)
    const shown = (cell: number) => (world.states[cell] & CELL_DRAW.placements) !== 0
    const inside = (cell: number, x: number, z: number) => {
      const [x0, , z0, x1, , z1] = CELLS[cell].box
      return x >= x0 && x <= x1 && z >= z0 && z <= z1
    }
    const points: { at: [number, number]; ground: number; trees: number; shown: string[] }[] = []
    for (let i = 0; i < 8; i++)
      for (let j = 0; j < 8; j++) {
        const x = 1024 + 64 + 128 * i,
          z = -1024 + 64 + 128 * j
        let ground = 0,
          trees = 0
        const seen: string[] = []
        CELLS.forEach((cell, at) => {
          if (!inside(at, x, z)) return
          // A cell of no actor built stands for nothing, whatever its word.
          if (built[at] && draws(at)) {
            ground += Number(GROUND[at])
            trees += Number(TREES[at])
            seen.push(`${cell.name} actor`)
          }
          // A shown HLOD 0 cell draws its own placements — what its actor carries —, those the plan
          // placed (`frame`).
          if (cell.level === 0 && shown(at)) {
            ground += Number(GROUND[at])
            trees += Number(TREES[at])
            seen.push(`${cell.name} shown`)
          }
        })
        const onTrees = [1, 2].some((cell) => inside(cell, x, z))
        points.push({ at: [x, z], ground, trees: onTrees ? trees : 1, shown: seen })
      }
    return points
  }
  return { frame, covers, follower, cells }
}

/** The points of `points` whose ground or trees no drawn actor carries, or two do, as read. */
export const miscovered = (points: ReturnType<ReturnType<typeof followed>['covers']>) =>
  points
    .filter(({ ground, trees }) => ground !== 1 || trees !== 1)
    .map(({ at, ground, trees, shown }) => `${at}: ground ${ground}, trees ${trees} [${shown}]`)

/** What draws on the tile at `points`, each once, sorted. */
export const drawers = (points: ReturnType<ReturnType<typeof followed>['covers']>) =>
  [...new Set(points.flatMap(({ shown }) => shown))].sort()

/** Above the city — the tile's HLOD 2 and HLOD 1 cells within their range — and from the
 *  hinterland view, 3 km up, where only the HLOD 3 cell around it is. */
export const ABOVE = [0, 2600, 1]
export const HINTERLAND = [2500, 3000, 4000]
/** Frames enough for every hold to land and every switch to settle. */
export const SETTLE = 12

/** Frames enough for every hold to land, its pages to arrive `lag` frames later and every switch
 *  to settle. */
export const settled = (lag: number) => SETTLE + 4 * lag

/** The moves the view makes once the city is drawn: each leg's name and its eye at frame `k`. */
export const LEGS: readonly [string, (k: number) => readonly number[]][] = [
  ['from the hinterland view', () => HINTERLAND],
  ['back above the city', () => ABOVE],
  // Every swap turned back before its pages arrive.
  ['to and fro at every frame', (k) => (k % 2 ? ABOVE : HINTERLAND)],
  ['from the hinterland view again', () => HINTERLAND],
]
