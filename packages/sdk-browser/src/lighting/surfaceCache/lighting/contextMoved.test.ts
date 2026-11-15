// The pages of a card that moved are lit the image it moves (`contextWgsl.ts`, the moved queue): the shipped kernels of the update
// context — the clear, the histogram, the selection, the cut and the listing — run in JavaScript over pages and cards laid as the
// tables lay them. A page whose card moved at or after its last update is chosen first, within half its update's budget or what the
// still pages leave of it; the still pages are chosen in the rest by the one law of the buckets and the cut. A world that never moved,
// or whose cards moved before their pages were last lit, lists what that law lists within the whole budget, the words bit for bit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { f32Bits } from '../../../../../math/src/float/bits.ts'
import { lcgRandom } from '../../../../../math/src/sequence/random.ts'
import {
  CARD_MOVED_WORD,
  CARD_WORDS,
} from '../../../../../sdk-core/src/lighting/surfaceCache/cardRecords.ts'
import { PRIORITY_HISTOGRAM_SIZE as BUCKETS } from '../../../../../sdk-core/src/lighting/surfaceCache/lightingMath.ts'
import { CARD_PAGE_WORDS } from '../../../../../sdk-core/src/lighting/surfaceCache/pageRecords.ts'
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
const FRAME = 100

/** A page: its side in texels, its card, the image of its last direct and indirect update (0 never). */
interface Page {
  readonly size: readonly [number, number]
  readonly card: number
  readonly last: readonly [number, number]
}
/** Pages, the clock each card last moved at (0 never) and each update's budget in tiles. */
interface World {
  readonly pages: readonly Page[]
  readonly movedAt: readonly number[]
  readonly budget: readonly [number, number]
}

const tilesOf = (page: Page) => (page.size[0] * page.size[1]) / 64
/** A page's bucket at speed 1 (the eye at it): 15 less the log2 of four times the images it waited, 2048 never lit — waits of a power of two. */
const bucketOf = (last: number) => 13 - Math.log2(last === 0 ? 2048 : FRAME - last)
/** Whether the card of `page` moved at or after its last update `c`. */
const owed = (world: World, page: Page, c: number) => {
  const moved = world.movedAt[page.card]
  return moved !== 0 && moved >= page.last[c]
}

interface Ranked {
  readonly page: number
  readonly tiles: number
  readonly bucket: number
}
/** The pages the law of the buckets and the cut chooses of `pages`, in the order of their index, within `budget`: those of the buckets
 *  under the one the budget ends in, and of that one by index while their tiles fit. */
function byLaw(pages: readonly Ranked[], budget: number) {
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

const rankedOf = (world: World, c: number) =>
  world.pages.map((page, at) => ({
    page: at,
    tiles: tilesOf(page),
    bucket: bucketOf(page.last[c]),
    moved: owed(world, page, c),
  }))
const tilesIn = (pages: readonly Ranked[]) => pages.reduce((sum, page) => sum + page.tiles, 0)

/** What update `c` lists: the moved pages within half the budget or what the still pages leave, the still pages in the rest. */
function expected(world: World, c: number) {
  const ranked = rankedOf(world, c)
  const moved = ranked.filter((p) => p.moved),
    still = ranked.filter((p) => !p.moved)
  const budget = world.budget[c]
  const movedBudget = Math.max(budget >> 1, budget - Math.min(tilesIn(still), budget))
  const stillBudget = budget - Math.min(tilesIn(moved), movedBudget)
  return [...byLaw(moved, movedBudget), ...byLaw(still, stillBudget)].sort((a, b) => a - b)
}

/** The tables' words of `world`: the header, a record a card holding the clock it moved at, a record a page. */
function tablesOf(world: World) {
  const cardsAt = TABLE_HEADER_WORDS,
    pagesAt = cardsAt + world.movedAt.length * CARD_WORDS
  const words = new Array<number>(pagesAt + world.pages.length * CARD_PAGE_WORDS).fill(0)
  words[TABLE_AT.cardsAt] = cardsAt
  words[TABLE_AT.cardPagesAt] = pagesAt
  world.movedAt.forEach(
    (moved, card) => (words[cardsAt + card * CARD_WORDS + CARD_MOVED_WORD] = moved),
  )
  world.pages.forEach((page, at) => {
    const record = pagesAt + at * CARD_PAGE_WORDS
    words[record] = page.card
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
function run(world: World, flags: number = LIGHTING_FLAG.historyValid) {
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
const held = (ctx: readonly number[], list: number) =>
  ctx
    .slice(CONTEXT_AT.histogram + list * BUCKETS, CONTEXT_AT.histogram + (list + 1) * BUCKETS)
    .reduce((a, b) => a + b, 0)

/** A world of `pages` pages over `cards` cards, a share `movers` of which moved at one of the last few images. */
function randomWorld(seed: number, pages: number, cards: number, movers: number): World {
  const random = lcgRandom(seed)
  const pick = (n: number) => Math.floor(random() * n)
  const side = () => 8 * (1 + pick(4))
  const last = () => (random() < 0.1 ? 0 : FRAME - 2 ** pick(7))
  const list = Array.from({ length: pages }, () => ({
    size: [side(), side()] as const,
    card: pick(cards),
    last: [last(), last()] as const,
  }))
  const total = list.reduce((sum, page) => sum + tilesOf(page), 0)
  return {
    pages: list,
    movedAt: Array.from({ length: cards }, () => (random() < movers ? FRAME - 2 ** pick(4) : 0)),
    budget: [pick(total + 4), pick(total + 4)],
  }
}

test('a world that never moved lists by the law of the buckets and the cut within the whole budget; cards that moved before their pages were last lit change no word', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const world = randomWorld(seed, 20 + seed * 4, 12, 0)
    const still = run(world)
    for (const c of [0, 1])
      assert.deepEqual(
        still.listed[c],
        byLaw(rankedOf(world, c), world.budget[c]),
        `world ${seed}, update ${c}`,
      )
    // Each card's move told before the earliest update of its pages, a card with a page never lit none.
    const movedAt = world.movedAt.map((_, card) => {
      const lasts = world.pages.filter((page) => page.card === card).flatMap((page) => page.last)
      return lasts.includes(0) ? 0 : 1
    })
    const stale = run({ ...world, movedAt })
    assert.deepEqual(stale.ctx, still.ctx, `world ${seed}: the context`)
    assert.deepEqual(
      stale.surfaceTables.slice(stale.pagesAt),
      still.surfaceTables.slice(still.pagesAt),
      `world ${seed}: the pages' records`,
    )
  }
})

test('the pages of a card that moved are lit the image it moves, though lit the image before, where still pages that waited longer fill the budget', () => {
  // Thirty still pages of 4 tiles, each waited 8 images (bucket 10); after them the mover's four pages of 4 tiles, lit last image (bucket 13).
  const still = Array.from(
    { length: 30 },
    () => ({ size: [16, 16], card: 0, last: [92, 92] }) as const,
  )
  const mover = Array.from(
    { length: 4 },
    () => ({ size: [16, 16], card: 1, last: [99, 99] }) as const,
  )
  const world: World = { pages: [...still, ...mover], movedAt: [0, FRAME - 1], budget: [60, 40] }
  const { listed } = run(world)
  for (const c of [0, 1]) {
    for (const page of [30, 31, 32, 33])
      assert.ok(listed[c].includes(page), `update ${c}: page ${page} of the mover`)
    assert.ok(
      !byLaw(rankedOf(world, c), world.budget[c]).includes(30),
      'the law alone would leave it',
    )
    assert.deepEqual(listed[c], expected(world, c))
    assert.equal(listed[c].length * 4, world.budget[c], 'the still pages fill the rest')
  }
})

test('movers past half the budget take half, the longest unlit first, and the still pages the other half by their law', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const world = randomWorld(1000 + seed, 60 + seed * 3, 10, 0.6)
    const { listed } = run(world)
    for (const c of [0, 1]) {
      assert.deepEqual(listed[c], expected(world, c), `world ${seed}, update ${c}`)
      const ranked = rankedOf(world, c)
      const tiles = (moved: boolean) =>
        tilesIn(ranked.filter((p) => p.moved === moved && listed[c].includes(p.page)))
      const budget = world.budget[c]
      const stillDemand = tilesIn(ranked.filter((p) => !p.moved))
      assert.ok(
        tiles(true) <= Math.max(budget >> 1, budget - stillDemand),
        `world ${seed}: the movers within their share`,
      )
      assert.ok(
        tiles(false) >= Math.min(stillDemand, budget - (budget >> 1)) - 16,
        `world ${seed}: the still pages keep theirs, less a page`,
      )
    }
  }
})

test('where the still pages leave more than half, the movers take it: a scene whose pages all fit lists them all', () => {
  const pages = [
    ...Array.from({ length: 10 }, () => ({ size: [32, 32], card: 1, last: [99, 98] }) as const),
    { size: [16, 16], card: 0, last: [99, 99] } as const,
  ]
  const world: World = { pages, movedAt: [0, FRAME - 1], budget: [164, 200] }
  const { listed } = run(world)
  for (const c of [0, 1])
    assert.deepEqual(
      listed[c],
      pages.map((_, at) => at),
    )
})

test('a move counts from the image whose update told it: a page lit at that clock or before, or never, is in the moved queue, one lit after in the still one; without the radiosity’s history every page of a moved card is', () => {
  // Card 1 moved this image (its update's clock 99), card 2 the image before (98), card 0 never.
  const pages: Page[] = [
    { size: [8, 8], card: 1, last: [99, 99] },
    { size: [16, 8], card: 2, last: [99, 99] },
    { size: [16, 16], card: 2, last: [98, 98] },
    { size: [32, 8], card: 2, last: [0, 0] },
    { size: [32, 32], card: 0, last: [0, 0] },
  ]
  const world: World = { pages, movedAt: [0, FRAME - 1, FRAME - 2], budget: [0, 0] }
  const { ctx } = run(world)
  for (const c of [0, 1]) {
    assert.equal(held(ctx, c + 2), 1 + 4 + 4, `update ${c}: the moved queue`)
    assert.equal(held(ctx, c), 2 + 16, `update ${c}: the still queue`)
  }
  const lost = run(world, 0).ctx
  assert.equal(held(lost, 3), 1 + 2 + 4 + 4, 'the radiosity without its history')
  assert.equal(held(lost, 1), 16)
})

test('a page listed records the image — its last update the image’s, its temporal index one more —, so the move is owed no more: the moved queue then holds the pages it left', () => {
  const world = randomWorld(77, 120, 8, 0.5)
  const { listed, surfaceTables, pagesAt } = run(world)
  const recorded = (at: number, c: number) =>
    surfaceTables[pagesAt + at * CARD_PAGE_WORDS + PAGE_LIGHTING.lastUpdate + c]
  for (const c of [0, 1])
    world.pages.forEach((page, at) => {
      const lit = listed[c].includes(at)
      assert.equal(recorded(at, c), lit ? FRAME : page.last[c])
      assert.equal(
        surfaceTables[pagesAt + at * CARD_PAGE_WORDS + PAGE_LIGHTING.temporal + c],
        lit ? 6 : 5,
      )
    })
  // The context made again over the records the listing left, the cards where they moved.
  const next = run({
    ...world,
    pages: world.pages.map((page, at) => ({ ...page, last: [recorded(at, 0), recorded(at, 1)] })),
  })
  for (const c of [0, 1]) {
    const left = rankedOf(world, c).filter((p) => p.moved && !listed[c].includes(p.page))
    assert.equal(held(next.ctx, c + 2), tilesIn(left), `update ${c}: the movers' pages left`)
  }
})
