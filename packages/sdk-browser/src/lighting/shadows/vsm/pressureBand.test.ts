// The pool pressure bias under two still views whose asks sit at the pool's load
// (`VsmCacheManager.readPoolFeedback`): a band. The bias rises past the load toward where the asks
// take a margin under it, and falls only once the views ask a margin less than when the pool last
// overflowed, two shares measured at one bias. Red at the base: the bias rose to where the asks fit
// the load, fell back after each calm window as soon as they took less, and overflowed again. Each
// move drew both views again (`noteBias`), so two still views never rested.
import test from 'node:test'
import assert from 'node:assert/strict'
import { VSM_POOL_PAGES, VSM_PRESSURE_CALM_FRAMES } from './constants.ts'
import { VsmCacheManager } from './cacheManager.ts'
import type { VsmFramePlan } from './frameSetup.ts'
import {
  createVsmViewSettles,
  noteVsmFrame,
  stampVsmStats,
  vsmUnsettled,
} from '../../../frame/backend/state/vsmSettle.ts'

/** A plan with maps, none drawn uncached, no distant light owed. */
const PLAN = {
  ...{ uncachedDrawn: false, distantOwed: false, overflow: false, projectionCount: 1 },
} as VsmFramePlan
/** Twenty calm windows, and the frame before them. */
const FRAMES = 20 * (VSM_PRESSURE_CALM_FRAMES + 1) + 1

/** Two still views whose asks take the share `asks(bias, frame)` of the pool at the bias their
 *  frames are drawn at, over `frames` frames, each feedback read back at once.
 *  A bias that moved wakes both (`noteBias`). A view awake is drawn: planned at the bias, its count
 *  landed with no page drawn. A view at rest is held. Returns the bias after each frame and the
 *  images each view drew. */
function stillPair(asks: (bias: number, frame: number) => number, frames = FRAMES) {
  const cache = new VsmCacheManager()
  let drawn = ''
  const settles = createVsmViewSettles(() => drawn)
  const images: Record<string, number> = { '': 0, view1: 0 }
  const biases: number[] = []
  for (let frame = 1; frame <= frames; frame++) {
    cache.frameStamp = frame
    const at = cache.pressureBias
    const free = VSM_POOL_PAGES - Math.round(asks(at, frame) * VSM_POOL_PAGES)
    settles.noteBias(cache.readPoolFeedback(free, at))
    biases.push(cache.pressureBias)
    for (const view of Object.keys(images)) {
      drawn = view
      const settle = settles.current
      if (!vsmUnsettled(settle, true)) continue
      images[view]++
      const copy = {} as GPUBuffer
      noteVsmFrame(settle, frame, PLAN, 0, cache.pressureBias, true)
      stampVsmStats(settle, copy, frame)
      settles.land(copy, 0)
    }
  }
  return { biases, images, moves: biases.filter((bias, k) => bias !== (biases[k - 1] ?? 0)) }
}

/** Asks that sit at the load (0.85): past it at the finest bias, under its margin once a little
 *  coarser — a clipmap level that a small bias drops. */
const atTheLoad = (bias: number) => (bias < 0.05 ? 0.87 : 0.78)

test('two still views whose asks sit at the pool’s load: over twenty calm windows the bias moves once and both rest', () => {
  const { moves, images } = stillPair(atTheLoad)
  assert.equal(moves.length, 1, `the bias moved ${moves.length} times`)
  assert.deepEqual(images, { '': 1, view1: 1 }, 'each view drew its first image alone')
})

test('asks that drop, a view gone, move the bias again: one real change, one more fall', () => {
  // The same pair; from frame 100 the views ask half.
  const asks = (bias: number, frame: number) => (frame < 100 ? atTheLoad(bias) : 0.5)
  const { biases } = stillPair(asks)
  const held = biases[98]
  assert.equal(
    biases.slice(1, 99).every((bias) => bias === held),
    true,
    'held before the change',
  )
  assert.ok(biases[FRAMES - 1] < held, 'falls after it')
})
