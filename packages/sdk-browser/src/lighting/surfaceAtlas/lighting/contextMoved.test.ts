// The pages of an imprint that moved are lit the image it moves (`contextWgsl.ts`, the moved queue): the shipped kernels of the update
// context — the clear, the histogram, the selection, the cut and the listing — run in JavaScript over pages and imprints laid as the
// tables lay them. A page whose imprint moved at or after its last update is chosen first, within half its update's budget or what the
// still pages leave of it; the still pages are chosen in the rest by the one law of the buckets and the cut. A world that never moved,
// or whose imprints moved before their pages were last lit, lists what that law lists within the whole budget, the words bit for bit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { IMPRINT_PAGE_WORDS } from '../../../../../sdk-core/src/lighting/surfaceAtlas/pageRecords.ts'
import { PAGE_LIGHTING } from './layout.ts'
import {
  FRAME,
  byLaw,
  expected,
  held,
  randomWorld,
  rankedOf,
  run,
  tilesIn,
  type Page,
  type World,
} from './contextMoved.fixture.ts'

test('a world that never moved lists by the law of the buckets and the cut within the whole budget; imprints that moved before their pages were last lit change no word', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const world = randomWorld(seed, 20 + seed * 4, 12, 0)
    const still = run(world)
    for (const c of [0, 1])
      assert.deepEqual(
        still.listed[c],
        byLaw(rankedOf(world, c), world.budget[c]),
        `world ${seed}, update ${c}`,
      )
    // Each imprint's move told before the earliest update of its pages, an imprint with a page never lit none.
    const movedAt = world.movedAt.map((_, imprint) => {
      const lasts = world.pages
        .filter((page) => page.imprint === imprint)
        .flatMap((page) => page.last)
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

test('the pages of an imprint that moved are lit the image it moves, though lit the image before, where still pages that waited longer fill the budget', () => {
  // Thirty still pages of 4 tiles, each waited 8 images (bucket 10); after them the mover's four pages of 4 tiles, lit last image (bucket 13).
  const still = Array.from(
    { length: 30 },
    () => ({ size: [16, 16], imprint: 0, last: [92, 92] }) as const,
  )
  const mover = Array.from(
    { length: 4 },
    () => ({ size: [16, 16], imprint: 1, last: [99, 99] }) as const,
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
    ...Array.from({ length: 10 }, () => ({ size: [32, 32], imprint: 1, last: [99, 98] }) as const),
    { size: [16, 16], imprint: 0, last: [99, 99] } as const,
  ]
  const world: World = { pages, movedAt: [0, FRAME - 1], budget: [164, 200] }
  const { listed } = run(world)
  for (const c of [0, 1])
    assert.deepEqual(
      listed[c],
      pages.map((_, at) => at),
    )
})

test('a move counts from the image whose update told it: a page lit at that clock or before, or never, is in the moved queue, one lit after in the still one; without the radiosity’s history every page of a moved imprint is', () => {
  // Imprint 1 moved this image (its update's clock 99), imprint 2 the image before (98), imprint 0 never.
  const pages: Page[] = [
    { size: [8, 8], imprint: 1, last: [99, 99] },
    { size: [16, 8], imprint: 2, last: [99, 99] },
    { size: [16, 16], imprint: 2, last: [98, 98] },
    { size: [32, 8], imprint: 2, last: [0, 0] },
    { size: [32, 32], imprint: 0, last: [0, 0] },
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
    surfaceTables[pagesAt + at * IMPRINT_PAGE_WORDS + PAGE_LIGHTING.lastUpdate + c]
  for (const c of [0, 1])
    world.pages.forEach((page, at) => {
      const lit = listed[c].includes(at)
      assert.equal(recorded(at, c), lit ? FRAME : page.last[c])
      assert.equal(
        surfaceTables[pagesAt + at * IMPRINT_PAGE_WORDS + PAGE_LIGHTING.temporal + c],
        lit ? 6 : 5,
      )
    })
  // The context made again over the records the listing left, the imprints where they moved.
  const next = run({
    ...world,
    pages: world.pages.map((page, at) => ({ ...page, last: [recorded(at, 0), recorded(at, 1)] })),
  })
  for (const c of [0, 1]) {
    const left = rankedOf(world, c).filter((p) => p.moved && !listed[c].includes(p.page))
    assert.equal(held(next.ctx, c + 2), tilesIn(left), `update ${c}: the movers' pages left`)
  }
})
