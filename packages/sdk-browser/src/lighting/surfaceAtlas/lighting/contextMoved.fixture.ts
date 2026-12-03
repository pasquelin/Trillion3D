// The moved-queue test's world: pages and imprints laid as the tables lay them, the law the lists must follow, and the shipped
// kernels of the update context run over them in JavaScript (`contextMoved.test.ts`).
import { f32Bits } from '../../../../../math/src/float/bits.ts'
import { lcgRandom } from '../../../../../math/src/sequence/random.ts'
import {
  IMPRINT_MOVED_WORD,
  IMPRINT_WORDS,
} from '../../../../../sdk-core/src/lighting/surfaceAtlas/imprintRecords.ts'
import { PRIORITY_HISTOGRAM_SIZE as BUCKETS } from '../../../../../sdk-core/src/lighting/surfaceAtlas/lightingMath.ts'
import { IMPRINT_PAGE_WORDS } from '../../../../../sdk-core/src/lighting/surfaceAtlas/pageRecords.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { wgslConstants } from '../../../materials/texture/shaderRule.fixture.ts'
import { TABLE_AT, TABLE_HEADER_WORDS } from '../layout.ts'
import { CONTEXT_WGSL } from './contextWgsl.ts'
import {
  CONTEXT_AT,
  CONTEXT_LISTS,
  CUT_CHUNK,
  LIGHTING_FLAG,
  PAGE_LIGHTING,
  contextLayout,
} from './layout.ts'

/** The image's update clock: a move told by this image's update holds the clock before it, `FRAME - 1`. */
export const FRAME = 100

/** A page: its side in texels, its imprint, the image of its last direct and indirect update (0 never). */
export interface Page {
  readonly size: readonly [number, number]
  readonly imprint: number
  readonly last: readonly [number, number]
}
/** Pages, the clock each imprint last moved at (0 never) and each update's budget in tiles. */
export interface World {
  readonly pages: readonly Page[]
  readonly movedAt: readonly number[]
  readonly budget: readonly [number, number]
}

const tilesOf = (page: Page) => (page.size[0] * page.size[1]) / 64
/** A page's bucket at speed 1 (the eye at it): 15 less the log2 of four times the images it waited, 2048 never lit — waits of a power of two. */
const bucketOf = (last: number) => 13 - Math.log2(last === 0 ? 2048 : FRAME - last)
/** Whether the imprint of `page` moved at or after its last update `c`. */
const owed = (world: World, page: Page, c: number) => {
  const moved = world.movedAt[page.imprint]
  return moved !== 0 && moved >= page.last[c]
}

interface Ranked {
  readonly page: number
  readonly tiles: number
  readonly bucket: number
}
/** The pages the law of the buckets and the cut chooses of `pages`, in the order of their index, within `budget`: those of the buckets
 *  under the one the budget ends in, and of that one by index while their tiles fit. */
export function byLaw(pages: readonly Ranked[], budget: number) {
  const histogram = new Array<number>(BUCKETS).fill(0)
  for (const page of pages) histogram[page.bucket] += page.tiles
  let limit = 0,
    sum = 0
  while (limit < BUCKETS && sum + histogram[limit] < budget) sum += histogram[limit++]
  let running = 0
  return pages
    .filter((p) => p.bucket < limit || (p.bucket === limit && (running += p.tiles) <= budget - sum))
    .map((p) => p.page)
}

export const rankedOf = (world: World, c: number) =>
  world.pages.map((page, at) => ({
    page: at,
    tiles: tilesOf(page),
    bucket: bucketOf(page.last[c]),
    moved: owed(world, page, c),
  }))
export const tilesIn = (pages: readonly Ranked[]) =>
  pages.reduce((sum, page) => sum + page.tiles, 0)

/** What update `c` lists: the moved pages within half the budget or what the still pages leave, the still pages in the rest. */
export function expected(world: World, c: number) {
  const ranked = rankedOf(world, c)
  const moved = ranked.filter((p) => p.moved),
    still = ranked.filter((p) => !p.moved)
  const budget = world.budget[c]
  const movedBudget = Math.max(budget >> 1, budget - Math.min(tilesIn(still), budget))
  const stillBudget = budget - Math.min(tilesIn(moved), movedBudget)
  return [...byLaw(moved, movedBudget), ...byLaw(still, stillBudget)].sort((a, b) => a - b)
}

/** The tables' words of `world`: the header, a record an imprint holding the clock it moved at, a record a page. */
function tablesOf(world: World) {
  const imprintsAt = TABLE_HEADER_WORDS,
    pagesAt = imprintsAt + world.movedAt.length * IMPRINT_WORDS
  const words = new Array<number>(pagesAt + world.pages.length * IMPRINT_PAGE_WORDS).fill(0)
  words[TABLE_AT.imprintsAt] = imprintsAt
  words[TABLE_AT.imprintPagesAt] = pagesAt
  world.movedAt.forEach(
    (moved, imprint) => (words[imprintsAt + imprint * IMPRINT_WORDS + IMPRINT_MOVED_WORD] = moved),
  )
  world.pages.forEach((page, at) => {
    const record = pagesAt + at * IMPRINT_PAGE_WORDS
    words[record] = page.imprint
    words[record + 2] = f32Bits(page.size[0])
    words[record + 3] = f32Bits(page.size[1])
    for (const c of [0, 1]) {
      words[record + PAGE_LIGHTING.lastUpdate + c] = page.last[c]
      words[record + PAGE_LIGHTING.temporal + c] = 5
    }
  })
  return { words, pagesAt }
}

/** The image's context over `world` as the kernels make it, the eye at every page: the pages each update lists, the context's words and
 *  the tables' after the listing. */
export function run(world: World, flags: number = LIGHTING_FLAG.historyValid) {
  const pages = world.pages.length
  const { words: surfaceTables, pagesAt } = tablesOf(world)
  const layout = contextLayout(world.budget[0], world.budget[1], 0)
  const ctx = new Array<number>(layout.words).fill(0xdead)
  const lp = {
    pages,
    frame: FRAME,
    flags,
    directTiles: world.budget[0],
    indirectTiles: world.budget[1],
    directPagesAt: layout.directPagesAt,
    indirectPagesAt: layout.indirectPagesAt,
    firstClipmapRcp: 0,
  }
  const kernels = shaderRun<Record<string, (...args: unknown[]) => void>>(
    CONTEXT_WGSL,
    ['contextClear', 'contextHistogram', 'contextSelect', 'contextCut', 'contextList'],
    {
      ...wgslConstants(CONTEXT_WGSL),
      lp,
      ctx,
      surfaceTables,
      traces: [7],
      feedback: [],
      // The cut's workgroup as one lane, which its scan and runs then cover whole.
      WORKGROUP_THREADS: 1,
      laneSums: [0, 0],
      cutAt: 0,
      cutBlock: 0,
      cutBase: 0,
      chunkTiles: new Array<number>(CUT_CHUNK).fill(0),
      workgroupBarrier: () => {},
      pageView: () => ({ distance: 0, near: false }),
    },
  )
  const one = [1, 1, 1]
  for (let lane = 0; lane < 64; lane++) kernels.contextClear(lane)
  for (let page = 0; page < pages; page++) kernels.contextHistogram([page, 0, 0], one)
  for (let list = 0; list < CONTEXT_LISTS; list++) kernels.contextSelect(list)
  kernels.contextCut(0)
  for (let page = 0; page < pages; page++) kernels.contextList([page, 0, 0], one)
  const listed = (c: number) => {
    const at = c === 0 ? layout.directPagesAt : layout.indirectPagesAt
    return ctx.slice(at, at + ctx[CONTEXT_AT.pagesListed + c]).sort((a, b) => a - b)
  }
  return { listed: [listed(0), listed(1)], ctx, surfaceTables, pagesAt }
}

/** The tiles the histogram of list `list` holds in the context's words `ctx`. */
export const held = (ctx: readonly number[], list: number) =>
  ctx
    .slice(CONTEXT_AT.histogram + list * BUCKETS, CONTEXT_AT.histogram + (list + 1) * BUCKETS)
    .reduce((a, b) => a + b, 0)

/** A world of `pages` pages over `imprints` imprints, a share `movers` of which moved at one of the last few images. */
export function randomWorld(seed: number, pages: number, imprints: number, movers: number): World {
  const random = lcgRandom(seed)
  const pick = (n: number) => Math.floor(random() * n)
  const side = () => 8 * (1 + pick(4))
  const last = () => (random() < 0.1 ? 0 : FRAME - 2 ** pick(7))
  const list = Array.from({ length: pages }, () => ({
    size: [side(), side()] as const,
    imprint: pick(imprints),
    last: [last(), last()] as const,
  }))
  const total = list.reduce((sum, page) => sum + tilesOf(page), 0)
  return {
    pages: list,
    movedAt: Array.from({ length: imprints }, () => (random() < movers ? FRAME - 2 ** pick(4) : 0)),
    budget: [pick(total + 4), pick(total + 4)],
  }
}
