// A still view whose pixels each miss several picks, one found after the other, holds within a few images of its last tile: the images after a
// landing hear every pixel (`hearsEveryPixel`), as a barrier's do, where the speaking pixels alone — one in 256, every other row walking its picks —
// found a pixel's next missing tile a round of the rows after its last, and the verification each find restarted never ended.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createTileCounters } from '../../../materials/virtual/counters.ts'
import { hearsEveryPixel, verifyImages } from '../barrier/convergeRules.ts'
import {
  FEEDBACK_EVERY,
  createHeardLists,
  createWebgpuTileFeedback,
} from '../../../materials/virtual/feedback.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'

/** The model view's squares of `FEEDBACK_EVERY` pixels, a row of them, its pixels, and the picks each misses: what the pool lacks at first. */
const SQUARES = 16,
  ROW = 4,
  PIXELS = SQUARES * FEEDBACK_EVERY,
  MISSING = 4

/**
 * Images until the model view holds (`counters.verifying` over a round of `phases` closed, nothing pending), at most `bound`; `hearing` says whether
 * an image hears every pixel. Each image, the pixels that speak — all of them on an image that hears every pixel, one in `FEEDBACK_EVERY` else, at
 * the image's phase — on its walking rows name their first missing pick; the pass `lag` images later lands it — the next one for a tile in hand,
 * later for one whose bytes are read —, those named since on their way meanwhile (`pending`), and counts its quiet passes as the pump does.
 */
function settle(
  hearing: (counters: ReturnType<typeof createTileCounters>) => boolean,
  phases: number,
  bound: number,
  lag = 1,
) {
  const missing = new Uint8Array(PIXELS).fill(MISSING)
  /** The image whose pass lands the pick a pixel named, `lag` images after it named it; -1 while it names none. */
  const lands = new Int32Array(PIXELS).fill(-1)
  const counters = createTileCounters()
  let dense = 0
  for (let image = 0; image < bound; image++) {
    // The pass of this image lands what was named `lag` images before; what is named since stays on its way (`pending`).
    let served = 0,
      pending = 0
    for (let p = 0; p < PIXELS; p++) {
      if (lands[p] === image) {
        missing[p] = (missing[p]! & 0x7f) - 1
        lands[p] = -1
        served++
      } else if (lands[p]! >= 0) pending++
    }
    counters.pending = pending
    counters.quiet = served || counters.pending ? 0 : counters.quiet + 1
    counters.sinceLanded = served ? 0 : counters.sinceLanded + 1
    if (!counters.pending && !counters.verifying(verifyImages(phases)))
      return { images: image, dense }
    const every = hearing(counters)
    if (every) dense++
    const round = Math.floor(image / FEEDBACK_EVERY)
    for (let p = 0; p < PIXELS; p++) {
      // A square's one speaking pixel at the image's phase, or all of them.
      if (!every && p % FEEDBACK_EVERY !== image % FEEDBACK_EVERY) continue
      // Every other row of squares walks; the rows swap each image that hears every pixel, once a round else (`feedbackSwap`).
      if ((Math.floor(p / FEEDBACK_EVERY / ROW) + (every ? image : round)) % 2 !== 0) continue
      // A pick on its way is named again and read once: nothing more to do for it.
      if (missing[p]! === 0 || missing[p]! & 0x80) continue
      missing[p] = missing[p]! | 0x80
      lands[p] = image + lag
    }
  }
  return { images: bound, dense }
}

test('a still view hears every pixel on the images after a landing, tiles on their way or not; a view that moves hears as before', () => {
  assert.equal(
    hearsEveryPixel(true, { sinceLanded: 0 }),
    true,
    'a pass landed tiles: this image hears every pixel',
  )
  assert.equal(hearsEveryPixel(true, { sinceLanded: 1 }), true, 'and the next, for the other rows')
  assert.equal(
    hearsEveryPixel(true, { sinceLanded: 2 }),
    false,
    'both rows heard: the verification goes on as ever',
  )
  // Tiles on their way stop no hearing after a landing (#1677), nor hold it on: `sinceLanded` grows while nothing lands (`closePass`).
  assert.equal(
    hearsEveryPixel(true, { sinceLanded: 9 }),
    false,
    'tiles on their way, none landed for nine images: the speaking pixels alone',
  )
  assert.equal(
    hearsEveryPixel(false, { sinceLanded: 0 }),
    false,
    'a view that moves hears its speaking pixels alone',
  )
  const grown = (since: number) => hearsEveryPixel(true, { sinceLanded: 9 }, since)
  assert.equal(grown(0), true, 'the pool grew: what it refused is asked again')
  assert.equal(grown(1), true, 'and on the other rows')
  assert.equal(grown(2), false, 'then the view verifies as ever')
})

test('a still view whose pixels miss four picks each holds within a few images of its last tile, where the speaking pixels alone never let it hold', () => {
  for (const phases of [1, 8, 32]) {
    const heard = settle((counters) => hearsEveryPixel(true, counters), phases, 4096)
    // A pick a landing, two images to hear both rows and one for the feedback's lag, then a quiet round.
    const bound = 4 * (MISSING + 1) + verifyImages(phases) + 2
    assert.ok(
      heard.images <= bound,
      `${phases} phases: held after ${heard.images} images, bound ${bound}`,
    )
    assert.ok(heard.dense <= 2 * (MISSING + 1), `${heard.dense} images heard every pixel`)
    const sparse = settle(() => false, phases, 4 * FEEDBACK_EVERY)
    assert.equal(
      sparse.images,
      4 * FEEDBACK_EVERY,
      `${phases} phases: the speaking pixels alone still find tiles a thousand images on`,
    )
  }
})

test('a still view whose tiles take images to read holds within a few images a pick, never waiting for the slowest of a round to hear the next (#1677)', () => {
  for (const lag of [2, 4])
    for (const phases of [1, 8, 32]) {
      const heard = settle((counters) => hearsEveryPixel(true, counters), phases, 4096, lag)
      // A pick a read, two images to hear both rows, then a quiet round.
      const bound = (lag + 2) * (MISSING + 1) + verifyImages(phases) + 2
      assert.ok(
        heard.images <= bound,
        `lag ${lag}, ${phases} phases: held after ${heard.images} images, bound ${bound}`,
      )
    }
})

test('an image of a still view that hears every pixel speaks so in every pass that asks its word, the reduction’s included, until the next image says otherwise', () => {
  const feedback = createWebgpuTileFeedback(fakeDevice().device, 4)
  const every = (word: number) => (word & FEEDBACK_EVERY) !== 0
  assert.equal(every(feedback.phaseWord(false)), false, 'an ordinary image: its speaking pixels')
  feedback.hearEvery(true)
  assert.equal(every(feedback.phaseWord(false, true)), true, 'the opaque resolve’s word')
  assert.equal(every(feedback.phaseWord(false)), true, 'a blended fragment’s and the reduction’s')
  feedback.hearEvery(false)
  assert.equal(
    every(feedback.phaseWord(false)),
    false,
    'the next image hears its speaking pixels again',
  )
  assert.equal(
    every(feedback.phaseWord(true)),
    true,
    'a barrier hears every pixel whatever the view',
  )
})

/** A seeded generator of numbers in [0, 1). */
const seeded = (seed: number) => () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32

/** The list an image's copy carries: its count, then `PIXELS` tiles — pixel and pick, `(MISSING + 1) * pixel + pick` —, then their weights. */
const copyOf = (named: readonly number[]) => {
  const view = new Uint32Array(1 + 2 * PIXELS)
  view[0] = named.length
  view.set(named, 1)
  view.fill(1, 1 + PIXELS, 1 + PIXELS + named.length)
  return view
}

/** The pass of a model view: every list heard lands the tile it names if the pixel still misses that pick; how many landed. */
function serveHeard(
  heard: ReturnType<ReturnType<typeof createHeardLists>['take']>,
  missing: Uint8Array,
) {
  let served = 0
  for (const hits of heard)
    for (let i = 0; i < hits.count; i++) {
      const pixel = Math.floor(hits.index[i]! / (MISSING + 1)),
        pick = hits.index[i]! % (MISSING + 1)
      if (missing[pixel]! > 0 && MISSING - missing[pixel]! === pick) {
        missing[pixel]!--
        served++
      }
    }
  return served
}

/**
 * The model view of `settle` with the feedback's copies on their way: image `image`'s copy lands before the pass of image `image + lag()`, the
 * GPU answering in order (never before an earlier copy), and each pass hears what landed since the last (`createHeardLists`), counting as quiet
 * only if it heard a copy or none is on its way (`closePass`). Pixels miss `missing(pixel)` picks. Returns the image the view holds at and the
 * picks still missing then.
 */
function settleLate(lag: () => number, missingOf: (pixel: number) => number, bound = 4096) {
  const missing = new Uint8Array(PIXELS).map((_, pixel) => missingOf(pixel))
  const counters = createTileCounters()
  const lists = createHeardLists(PIXELS)
  const onTheirWay = new Map<number, Uint32Array[]>()
  let inFlight = 0,
    last = 0
  for (let image = 0; image < bound; image++) {
    for (const copy of onTheirWay.get(image) ?? []) lists.land(copy)
    inFlight -= onTheirWay.get(image)?.length ?? 0
    onTheirWay.delete(image)
    const heard = lists.take()
    const served = serveHeard(heard, missing)
    const quiet = heard.length || !inFlight ? 1 : 0
    counters.quiet = served || counters.pending ? 0 : counters.quiet + quiet
    counters.sinceLanded = served ? 0 : counters.sinceLanded + quiet
    if (!counters.pending && !counters.verifying(verifyImages(1)))
      return { image, short: missing.reduce((sum, picks) => sum + picks, 0) }
    const every = hearsEveryPixel(true, counters),
      round = Math.floor(image / FEEDBACK_EVERY),
      named: number[] = []
    for (let p = 0; p < PIXELS; p++) {
      if (!every && p % FEEDBACK_EVERY !== image % FEEDBACK_EVERY) continue
      if ((Math.floor(p / FEEDBACK_EVERY / ROW) + (every ? image : round)) % 2 !== 0) continue
      if (missing[p]! > 0) named.push((MISSING + 1) * p + MISSING - missing[p]!)
    }
    last = Math.max(last, image + lag())
    onTheirWay.set(last, [...(onTheirWay.get(last) ?? []), copyOf(named)])
    inFlight++
  }
  return { image: bound, short: -1 }
}

test('two copies of the feedback landing before one pass are both heard, in order, and the lists handed are read until the next take', () => {
  const lists = createHeardLists(4)
  lists.land(Uint32Array.of(2, 7, 8, 0, 0, 3, 5, 0, 0))
  lists.land(Uint32Array.of(1, 9, 0, 0, 0, 4, 0, 0, 0))
  const heard = lists.take()
  assert.deepEqual(
    heard.map((hits) => [...hits.index.subarray(0, hits.count)]),
    [[7, 8], [9]],
    'the earlier image heard too, before the later',
  )
  assert.deepEqual([...heard[0]!.weight.subarray(0, 2)], [3, 5], 'with its weights')
  assert.equal(lists.take().length, 0, 'each copy heard once')
})

test('a still view whose feedback comes back one to three images late, the lag varying, holds with nothing short: every copy that landed is heard', () => {
  for (const longest of [2, 3])
    for (let seed = 1; seed <= 40; seed++) {
      const lag = seeded(seed),
        sparse = seeded(seed * 7)
      // A pose nearly settled: a few pixels miss up to four picks, most none.
      const held = settleLate(
        () => 1 + Math.floor(lag() * longest),
        () => (sparse() < 0.02 ? Math.floor(sparse() * (MISSING + 1)) : 0),
      )
      assert.equal(
        held.short,
        0,
        `lag 1 to ${longest}, seed ${seed}: held at image ${held.image}, ${held.short} picks short`,
      )
    }
})
