// The own rays' marking and rounds (`ownRaysWgsl.ts`), the shipped WGSL run in JavaScript by `shaderRun`: the marking marks a block's texel and
// lists the block, a thread a block (`markOwnRays`); each round a thread of a listed block serves one pixel of it past its picked pixel, the
// block's other pixels one a round, every block listed served whatever their count (`reflectionOwnPixelOf`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { reflectionTraceShader } from './trace.ts'

const HARDWARE = reflectionTraceShader(false, true)

/** The listed block (1, 2), and the block (3, 0), whose second column lies past a viewport of 7 × 8. */
const FIRST = 1 | (2 << 16)
const EDGE = 3

/** The pixel the thread of rank `at` serves in the round `round`, over blocks of 2 × 2, the list holding the blocks `listed`: each block's
 *  picked pixel its second, held to a viewport of 7 × 8. */
function served(round: number, at: number, listed: number[]) {
  return shaderRun<{
    reflectionOwnPixelOf: (
      thread: number[],
      groups: number[],
    ) => { g: number[]; p: number[]; go: boolean }
  }>(HARDWARE, ['reflectionOwnPixelOf'], {
    reflectionBlock: () => [2, 2],
    reflectionViewport: () => [7, 8],
    reflectionPickedPixel: (g: number[]) => [Math.min(g[0]! * 2 + 1, 6), g[1]! * 2],
    reflectionOwnRound: round,
    pendingIn: { count: listed.length, entries: listed.map((x) => [x, 0]) },
  }).reflectionOwnPixelOf([at, 0, 0], [1, 1, 1])
}
const ROUNDS = [1, 2, 3]

// Mutants: the rounds counted from the block's first pixel, not its picked one (a round serves the picked pixel, another pixel none); the
// viewport not read.
test('the rounds serve a listed block’s other pixels one a round, never its picked pixel, none past the viewport', () => {
  const mine = ROUNDS.map((round) => served(round, 0, [FIRST, EDGE]))
  assert.deepEqual(
    mine.map(({ g, p, go }) => [g, p, go]),
    [
      [[1, 2], [2, 5], true],
      [[1, 2], [3, 5], true],
      [[1, 2], [2, 4], true],
    ],
    'past (3, 4), round about',
  )
  // The picked pixel of block (3, 0), its jitter's (7, 0) held to (6, 0): its column past the viewport is no one's.
  const edge = ROUNDS.map((round) => served(round, 1, [FIRST, EDGE]))
  assert.deepEqual(
    edge.map(({ p, go }) => [p, go]),
    [
      [[7, 0], false],
      [[6, 1], true],
      [[7, 1], false],
    ],
  )
  assert.equal(served(1, 2, [FIRST, EDGE]).go, false, 'a thread past the list')
})

// Mutant: the list's count held to the blocks the hits' buffer held a record a pixel for (a grid of 4 × 4, blocks of 2 × 2: four).
test('every block the marking listed is served, however many: no block of them keeps the blend for want of room', () => {
  const many = Array.from({ length: 40 }, () => FIRST)
  for (const at of [4, 39]) assert.equal(served(1, at, many).go, true, `the block of rank ${at}`)
})

/** What the marking of the ray of grid texel (1, 2) writes and lists, its block's pixels casting their own rays where `wanted`. */
function marked(wanted: boolean) {
  const stores: unknown[][] = []
  const appends: number[][] = []
  const pendingOut = { entries: [] as unknown[] }
  shaderRun<{ markOwnRays: (thread: number[], groups: number[]) => void }>(
    HARDWARE,
    ['markOwnRays'],
    {
      pendingIn: { count: 1, entries: [[FIRST, 0]] },
      reflectionOwnWanted: () => wanted,
      surfaceRays: undefined,
      textureStore: (_: unknown, at: number[], layer: number, value: number[]) =>
        stores.push([at, layer, value[0]! >>> 0]),
      pendingOutAppend: (n: number, lanes: number) => (appends.push([n, lanes]), 0),
      pendingOut,
    },
  ).markOwnRays([0, 0, 0], [1, 1, 1])
  return { stores, appends, entries: pendingOut.entries }
}

// Mutants: the marking not marking the block's texel (the resolve would blend its pixels, whose own rays are cast); the dispatch raised to a
// thread a pixel.
test('the marking marks the texel of a block whose pixels cast their own rays and lists the block, its dispatch a thread a block; nothing elsewhere', () => {
  assert.deepEqual(marked(true), {
    stores: [[[1, 2], 3, 0xfffffffd]],
    appends: [[1, 64]],
    entries: [[FIRST, 0]],
  })
  assert.deepEqual(marked(false), { stores: [], appends: [], entries: [] })
})
