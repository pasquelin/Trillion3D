// A cell promoted up its grid (`rung`) beside its siblings: the far-field tile of the coastal city,
// alone in an HLOD 0 cell two rungs up — 1024 m on a 256 m grid —, whose ground its HLOD 1 and
// HLOD 2 actors carry, and the trees standing on it in HLOD 0 cells of their own, under one HLOD 2
// cell and its HLOD 3 parent. Whatever the view and wherever it moves, every point of the tile is
// drawn by one actor exactly: the cells' engine (`hlodCells.ts`) telling the cut's own follower
// (`../dag/worlds/worldFollow.ts`) as a frame does, the actors' root pages resident while their cells
// hold them — at once, or frames after the hold landed. Seen from 3 km up, the ground of three
// such tiles went missing — the sky through it — while their trees stood drawn.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CHAIN_ACTOR,
  type WorldRootsCluster,
} from '../../../../sdk-core/src/manifest/worldRoots.ts'
import { resolveWorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import { createHlodCells } from './hlodCells.ts'
import { worldRootDag } from './worldHlod.ts'
import { worldRootPages } from './worldRootPages.ts'
import { packBundles, worldPage } from './worldRootsPages.fixture.ts'
import { inCullingOrder } from './worldCulling.fixture.ts'
import { createCellHolds } from '../partition/cellHolds.ts'
import { createStreamingSource, type StreamingSource } from '../partition/source.ts'
import { createLoadSlots } from '../partition/loadSlots.ts'
import type { LoadingCell } from '../partition/loadOrder.ts'
import type { Ranker } from '../partition/plan.ts'
import { packDagSelection } from '../dag/pack/pack.ts'
import { createLinkFollower } from '../dag/worlds/worldFollow.ts'
import { CELL_DRAW } from '../dag/worlds/worldLinks.ts'
import type { DagRoot } from '../dag/types.ts'

/** A flat loose grid of `cell` metres at HLOD level `level` (-1: the main grid) streamed within
 *  `range` metres, as the simple form lays the city's out. */
const grid = (cell: number, range: number, level: number) => ({
  ...{ cell, range, priority: 0, level, blocks: false },
  ...{ files: level < 0, main: level < 0, flat: true },
})
/** The main grid, then HLOD 0 to HLOD 4: each twice as coarse, drawn twice as far. */
const GRIDS = [
  grid(128, 384, -1),
  grid(256, 768, 0),
  grid(512, 1536, 1),
  grid(1024, 3072, 2),
  grid(2048, 6144, 3),
  grid(4096, 12288, 4),
]

/** The chain, cell by cell — HLOD 0 cells first, each layer after the one below —: its bounds
 *  (`min`, `max`), its parent, level, rung on its grid and grid, whether its actor is built, and
 *  what that actor carries: the tile's ground, trees, or both. The coastal city's cells 225, 167,
 *  174, 376, 340, 461, 538 and 577. */
const CELLS = [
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
const ALL_BUILT = CELLS.map(() => true)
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

/** The world DAG of the chain: each built actor one root cluster over its cell's box, its page alone
 *  in its own bundle, the root page its cell holds — the tile's actors three clusters in their one
 *  bundle in the cook, one here alike —, packed in the one cut and followed by its own follower. */
function worldOf(chain: ReturnType<typeof chainOf>, built: readonly boolean[]) {
  const actors = built.flatMap((made, cell) => (made ? [cell] : []))
  const pages = actors.map((_, at) => [worldPage(at).bytes])
  const { bundles } = packBundles(pages, () => '0')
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
  const root = worldRootDag(
    {
      ...dag,
      url: 'world-roots.bin',
      chain,
      bundles,
      hlod,
      rows: { count: new Uint32Array(CELLS.length) },
    },
    worldRootPages,
  )!
  const packed = packDagSelection([root as unknown as DagRoot])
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
function followed(reach: Reach = {}) {
  const { lag = 0, loadingCells, fails = [], built = BUILT } = reach
  const chain = chainOf(built)
  const { packed, follower, world } = worldOf(chain, built)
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
  const base = follower.pageBase(0)
  /** Per cell whose hold landed, the frame its actor's root page is resident from. */
  const residentFrom = new Map<number, number>()
  let now = 0
  const residency = {
    length: packed.pageCount,
    flag: (page: number) => {
      const rank = page - base
      if (rank < 0 || rank >= world.hlod.length) return 0
      const from = residentFrom.get(world.hlod[rank])
      return from !== undefined && now >= from ? 1 : 0
    },
  }
  /** One frame from `eye`, looking at the tile; the holds asked then land before the next. */
  const frame = async (eye: readonly number[]) => {
    const axis = [1536 - eye[0], -eye[1], -512 - eye[2]]
    const length = Math.hypot(axis[0], axis[1], axis[2])
    source.set(
      eye,
      axis.map((v) => v / length),
    )
    cells.lend(follower)
    cells.follow(new Map(), eye, 0)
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
    await new Promise((resolve) => setImmediate(resolve))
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
          // A shown HLOD 0 cell draws its own placements: the source tile and trees, none of them
          // streamed this far out — the main grid's 384 m —, so none placed here.
          if (cell.level === 0 && shown(at)) seen.push(`${cell.name} shown, nothing placed`)
        })
        const onTrees = [1, 2].some((cell) => inside(cell, x, z))
        points.push({ at: [x, z], ground, trees: onTrees ? trees : 1, shown: seen })
      }
    return points
  }
  return { frame, covers, follower }
}

/** The points of `points` whose ground or trees no drawn actor carries, or two do, as read. */
const miscovered = (points: ReturnType<ReturnType<typeof followed>['covers']>) =>
  points
    .filter(({ ground, trees }) => ground !== 1 || trees !== 1)
    .map(({ at, ground, trees, shown }) => `${at}: ground ${ground}, trees ${trees} [${shown}]`)

/** Above the city — the tile's HLOD 2 and HLOD 1 cells within their range — and from the
 *  hinterland view, 3 km up, where only the HLOD 3 cell around it is. */
const ABOVE = [0, 2600, 1]
const HINTERLAND = [2500, 3000, 4000]
/** Frames enough for every hold to land and every switch to settle. */
const SETTLE = 12

// Behaviour: from above the city, then from the hinterland view, every point of the tile is drawn
// by one actor carrying its ground and one carrying its trees, at every frame of the move — the
// switches settling each on its own as their loads end —, and in the end by the tile's HLOD 2
// cell's own actor alone.
test('a tile promoted up its grid keeps its ground drawn once, beside its trees, as the view leaves it', async () => {
  const { frame, covers, follower } = followed()
  for (let k = 0; k < SETTLE; k++) await frame(ABOVE)
  assert.deepEqual(miscovered(covers()), [], 'above the city')
  follower.firstImageShown()
  for (let k = 0; k < SETTLE; k++) {
    await frame(HINTERLAND)
    assert.deepEqual(miscovered(covers()), [], `from the hinterland view, frame ${k}`)
  }
  assert.deepEqual(
    [...new Set(covers().flatMap(({ shown }) => shown))],
    ['HLOD 2 actor'],
    'settled: the tile drawn by its HLOD 2 cell actor alone',
  )
})

// Behaviour: opened at the hinterland view, no move before it, the tile is drawn by its HLOD 2
// cell's actor alone once every hold has landed.
test('a tile promoted up its grid seen first from afar is drawn by the actor of the cell around it', async () => {
  const { frame, covers } = followed()
  for (let k = 0; k < SETTLE; k++) await frame(HINTERLAND)
  assert.deepEqual(miscovered(covers()), [])
  assert.deepEqual([...new Set(covers().flatMap(({ shown }) => shown))], ['HLOD 2 actor'])
})

/** Frames enough for every hold to land, its pages to arrive `lag` frames later and every switch
 *  to settle. */
const settled = (lag: number) => SETTLE + 4 * lag

/** The moves the view makes once the city is drawn: each leg's name and its eye at frame `k`. */
const LEGS: readonly [string, (k: number) => readonly number[]][] = [
  ['from the hinterland view', () => HINTERLAND],
  ['back above the city', () => ABOVE],
  // Every swap turned back before its pages arrive.
  ['to and fro at every frame', (k) => (k % 2 ? ABOVE : HINTERLAND)],
  ['from the hinterland view again', () => HINTERLAND],
]

// Behaviour: the actors' root pages arriving frames after their holds land — and gone with them —,
// the cells loading one, four or all at a time, every point of the tile is drawn by one actor
// carrying its ground and one carrying its trees at every frame of a move away from the city, back,
// to and fro at every frame and away again: the actor that stands for a cell takes over from what
// the cell drew only once its pages are resident, a swap, never a hole while they are on their way.
test('a promoted tile keeps its ground drawn once while the pages of the actor taking over are on their way', async () => {
  for (const lag of [1, 4])
    for (const loadingCells of [undefined, 1, 4]) {
      const { frame, covers, follower } = followed({ lag, loadingCells })
      const what = `pages ${lag} frames late, ${loadingCells ?? 'all'} loading at once`
      for (let k = 0; k < settled(lag); k++) await frame(ABOVE)
      assert.deepEqual(miscovered(covers()), [], `${what}: above the city`)
      follower.firstImageShown()
      for (const [name, eye] of LEGS)
        for (let k = 0; k < settled(lag); k++) {
          await frame(eye(k))
          assert.deepEqual(miscovered(covers()), [], `${what}: ${name}, frame ${k}`)
        }
      assert.deepEqual([...new Set(covers().flatMap(({ shown }) => shown))], ['HLOD 2 actor'], what)
    }
})

/** The tile's HLOD 0 cell, whose actor carries the tile's ground under its HLOD 1 cell. */
const TILE = 0

// Behaviour: the hold of the tile's own actor failing for good — its bundle unreadable —, the cell
// it lies in never turns visible over it: the coarser actor that already stood for the tile draws
// on, a swap never made rather than a hole, every point of the tile drawn by one actor carrying its
// ground and one its trees at every frame of every move, the pages on time or late; and nothing
// waits for that cell to show (`shown`): no first image is held back by it. It used to turn visible
// as if the failed actor stood for nothing, the tile's area drawn by no actor: the sky through it.
test('a promoted tile whose own actor cannot be read stays drawn by the coarser actor around it', async () => {
  for (const lag of [0, 4]) {
    const { frame, covers, follower } = followed({ lag, fails: [TILE] })
    const what = `pages ${lag} frames late`
    for (let k = 0; k < settled(lag); k++) await frame(ABOVE)
    assert.deepEqual(miscovered(covers()), [], `${what}: above the city`)
    assert.equal(follower.shown, true, `${what}: no cell waits for the failed actor`)
    follower.firstImageShown()
    for (const [name, eye] of LEGS)
      for (let k = 0; k < settled(lag); k++) {
        await frame(eye(k))
        assert.deepEqual(miscovered(covers()), [], `${what}: ${name}, frame ${k}`)
      }
    assert.deepEqual([...new Set(covers().flatMap(({ shown }) => shown))], ['HLOD 2 actor'], what)
  }
})

/** The HLOD 4 cell, the chain's top: its actor always loaded. */
const TOP = CELLS.length - 1
/** A view 25 km from the city, past the top's 12 km: no cell wished. */
const FAR = [20000, 3000, 20000]

// Behaviour: the hold of the top's actor — always loaded, drawn wherever its cell is not shown —
// failing for good, the view leaving past every cell's range keeps the top shown: its children's
// actors draw on, every point of the tile drawn by one actor carrying its ground and one its trees
// at every frame, the pages on time or late, in the end by HLOD 3's actor alone. It used to hide
// as if the failed actor stood for nothing, the top's actor, never resident, drawn over the whole
// world: the sky through it.
test('a top whose own actor cannot be read stays shown as the view leaves it', async () => {
  for (const lag of [0, 4]) {
    const { frame, covers, follower } = followed({ lag, fails: [TOP], built: ALL_BUILT })
    const what = `pages ${lag} frames late`
    for (let k = 0; k < settled(lag); k++) await frame(ABOVE)
    assert.deepEqual(miscovered(covers()), [], `${what}: above the city`)
    follower.firstImageShown()
    for (let k = 0; k < settled(lag); k++) {
      await frame(FAR)
      assert.deepEqual(miscovered(covers()), [], `${what}: far away, frame ${k}`)
    }
    assert.deepEqual([...new Set(covers().flatMap(({ shown }) => shown))], ['HLOD 3 actor'], what)
  }
})
