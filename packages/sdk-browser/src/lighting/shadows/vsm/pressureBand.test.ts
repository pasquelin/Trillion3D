// The pool pressure bias under views whose asks sit at the pool's load
// (`VsmCacheManager.readPoolFeedback`): a band, kept per view. Each plan's feedback measures that
// view's own asks (the keep rule takes out of the free list only the pages its frame asked), so a
// second view asking less — a page view, a planar reflection drawn every other frame — is no change
// of the first's. Red where one band was shared by every feedback: the smaller view's feedback,
// drawn at the overflow's bias or at the new one, read as the asks dropping by a margin, forgot the
// overflow; after the calm frames the bias fell toward that view's target, under the larger view's
// need, which overflowed again, every move drawing every view again (`noteBias`). A real change
// starts one run of moves that ends, each move a quantum at least or onto its target
// (`VSM_PRESSURE_BIAS_STEP`): red where a fall went a tenth of the gap at each feedback until the
// f32 stalled, a still view drawn at each of hundreds of moves. A view inside its band bounds a fall
// where it rested: red where it stopped every fall, the bias left at another view's peak. Its record
// lives with it: red where it aged in every view's plans, a still view losing its band beside a view
// drawn on, and a small page age turning the band off.
import test from 'node:test'
import assert from 'node:assert/strict'
import { VSM_POOL_PAGES, VSM_PRESSURE_BIAS_STEP, VSM_PRESSURE_CALM_FRAMES } from './constants.ts'
import { VsmCacheManager } from './cacheManager.ts'
import type { VsmFramePlan } from './frameSetup.ts'
import { VSM_DEFAULT_SHADOWS } from './mapSettings.ts'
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

/** A view of the model: its name in the cache (`WebgpuView.id`), the settle its images read
 *  (`settleKeyOf`: a page view its own, a planar reflection the main view's), and the share of the
 *  pool its plan asks at a bias at a frame — none where it plans nothing that frame. */
interface ModelView {
  id: string
  settle: string
  asks: (bias: number, frame: number) => number | undefined
}

/** What the engine does to a view at a frame, before the frame plans: lets it go (its cache
 *  records and its settle, as `releaseWebgpuView`), or lands a feedback of a frame of it drawn
 *  before (`share` of the pool asked at the bias the frame starts with). */
interface Engine {
  release(view: ModelView): void
  land(view: ModelView, share: number): void
}

/** The free pages of a frame that asked `share` of the pool. */
const freeOf = (share: number) => VSM_POOL_PAGES - Math.round(share * VSM_POOL_PAGES)

/**
 * `views` over `frames` frames. Each frame, every view that plans reads the bias the frame starts
 * with, and their feedbacks land after, in turn, each tagged with its view: views drawn for any
 * cause, the band's worst case. A bias that moved wakes every settle (`noteBias`). The images
 * counted are those the shadows' settle asks: a view awake is drawn, planned at the bias, its count
 * landed with no page drawn; one at rest is asked none. `event` runs at each frame's start.
 * Returns the bias after each frame, its moves, the images of each settle and the frames they were
 * drawn at.
 */
function run(
  views: readonly ModelView[],
  event?: (frame: number, engine: Engine) => void,
  shadows = VSM_DEFAULT_SHADOWS,
) {
  const cache = new VsmCacheManager()
  cache.shadows = shadows
  let drawn = ''
  const settles = createVsmViewSettles(() => drawn)
  const keys = new Set(views.map((view) => view.settle))
  const drawnAt: Record<string, number[]> = Object.fromEntries([...keys].map((key) => [key, []]))
  const biases: number[] = []
  let stamp = 0
  const land = (view: ModelView, share: number) =>
    settles.noteBias(cache.readPoolFeedback(freeOf(share), cache.pressureBias, view.id))
  const release = (view: ModelView) => {
    cache.dropView(view.id)
    settles.drop(view.settle)
    keys.delete(view.settle)
  }
  for (let frame = 1; frame <= FRAMES; frame++) {
    event?.(frame, { release, land })
    const at = cache.pressureBias
    for (const view of views) {
      const share = view.asks(at, frame)
      if (share === undefined) continue
      cache.beginFrame(++stamp, view.id)
      settles.noteBias(cache.readPoolFeedback(freeOf(share), at, view.id))
    }
    biases.push(cache.pressureBias)
    for (const key of keys) {
      drawn = key
      const settle = settles.current
      if (!vsmUnsettled(settle, true)) continue
      drawnAt[key].push(frame)
      const copy = {} as GPUBuffer
      noteVsmFrame(settle, frame, PLAN, 0, cache.pressureBias, true)
      stampVsmStats(settle, copy, frame)
      settles.land(copy, 0)
    }
  }
  const images = Object.fromEntries(Object.entries(drawnAt).map(([key, at]) => [key, at.length]))
  return { biases, images, drawnAt, moves: movesOf(biases) }
}

/** The frames whose bias differs from the frame before's (0 before the first). */
const movesOf = (biases: readonly number[]) =>
  biases.filter((bias, k) => bias !== (biases[k - 1] ?? 0))

/** Asks that sit at the load (0.85): past it at the finest bias, under its margin once a little
 *  coarser — a clipmap level that a small bias drops. */
const atTheLoad = (bias: number) => (bias < 0.05 ? 0.87 : 0.78)
/** Asks past the load until a whole level coarser, under its margin from there. */
const heavy = (bias: number) => (bias < 1 ? 0.95 : 0.78)
/** A view whose asks take three tenths of the pool, at every bias. */
const SMALL = 0.3

/** A page view whose plans ask `larger`, and the main view asking less, drawn on every frame. */
const pair = (larger: ModelView['asks']): ModelView[] => [
  { id: 'view1', settle: 'view1', asks: larger },
  { id: '', settle: '', asks: () => SMALL },
]

test('two views of unequal asks, the larger at the pool’s load: over twenty calm windows the bias moves once and both rest', () => {
  const { moves, images } = run(pair(atTheLoad))
  assert.equal(moves.length, 1, `the bias moved ${moves.length} times`)
  assert.deepEqual(images, { view1: 1, '': 1 }, 'each view drew its first image alone')
})

test('the main view at the load and a planar reflection, added once the bias rose, drawn every other frame asking less: the bias moves once', () => {
  const mirror: ModelView = {
    ...{ id: 'view2', settle: '' },
    asks: (_, frame) => (frame >= 3 && frame % 2 === 0 ? SMALL : undefined),
  }
  const { moves, images } = run([{ id: '', settle: '', asks: atTheLoad }, mirror])
  assert.equal(moves.length, 1, `the bias moved ${moves.length} times`)
  assert.deepEqual(images, { '': 1 })
})

test('an overflow measured at a bias finer than the one another view’s overflow raised it to leaves it, and holds it no higher than its own target: a rise never lowers', () => {
  const cache = new VsmCacheManager()
  cache.beginFrame(1, 'view1')
  // The main view's plans ask twice the pool: up to the limit.
  for (let n = 2; n < 8; n++) {
    cache.frameStamp = n
    cache.readPoolFeedback(-VSM_POOL_PAGES, cache.pressureBias)
  }
  const risen = cache.pressureBias
  assert.equal(risen, 2)
  // The page view's frame drawn at none, past the load: its target is under the bias reached.
  cache.readPoolFeedback(freeOf(atTheLoad(0)), 0, 'view1')
  assert.equal(cache.pressureBias, risen)
  // The main view asks less at the limit, its overflow's bias: the page view holds no fall there.
  cache.frameStamp = 8 + VSM_PRESSURE_CALM_FRAMES
  cache.readPoolFeedback(freeOf(SMALL), risen)
  assert.ok(cache.pressureBias < risen, `it falls: ${cache.pressureBias}`)
})

test('a calm feedback of a frame drawn at a coarser bias than the bias left aims above it: a fall never rises', () => {
  const cache = new VsmCacheManager()
  cache.frameStamp = 1
  cache.readPoolFeedback(-VSM_POOL_PAGES, 0)
  const risen = cache.pressureBias
  // At the overflow's own bias the asks dropped: a real change.
  cache.frameStamp = 2
  cache.readPoolFeedback(freeOf(SMALL), 0)
  // Past the calm frames, a frame drawn at the limit, its asks under the margin there.
  cache.frameStamp = 3 + VSM_PRESSURE_CALM_FRAMES
  cache.readPoolFeedback(freeOf(0.7), 2)
  assert.equal(cache.pressureBias, risen)
})

/** The frame the larger view stops being drawn at, in the cases below. */
const GONE = 100

/** Whether `biases` fell at frame `from` — under the bias the frame before left — and never rose
 *  after. */
function fallsFrom(biases: readonly number[], from: number) {
  const after = biases.slice(from - 2)
  return after.every((bias, k) => k === 0 || bias <= after[k - 1]) && after.at(-1)! < after[0]
}

test('a view at rest inside its band, another view’s rise taken back: the bias returns where the first rested, in a bounded run of finite moves', () => {
  // The main view's asks halve a level coarser: past the load at none, it rests at the bias its
  // overflow raised the bias to, under the load. A page view's asks then raise it some 1.5 levels.
  const views: ModelView[] = [
    { id: '', settle: '', asks: (bias) => 0.9 * 2 ** -bias },
    {
      ...{ id: 'view1', settle: 'view1' },
      asks: (bias, frame) => (frame < 50 ? SMALL : frame < GONE ? 2.4 * 2 ** -bias : undefined),
    },
  ]
  const { biases } = run(views, (frame, engine) => {
    if (frame === GONE) engine.release(views[1])
  })
  const rested = biases[48],
    peak = biases[GONE - 2]
  assert.ok(rested > 0 && rested < 0.1 && peak > 1.5, `rested at ${rested}, raised to ${peak}`)
  assert.equal(biases.every(Number.isFinite), true, 'every move finite')
  const after = biases.slice(GONE - 2)
  const moves = after.filter((bias, k) => k > 0 && bias !== after[k - 1]).length
  assert.ok(moves <= Math.floor(16 * peak) + 1, `${moves} moves`)
  assert.equal(fallsFrom(biases, GONE), true, 'one fall, no rise')
  assert.equal(biases.at(-1), rested, `back where it rested: ${biases.at(-1)}`)
})

test('the larger view asks less, a real change: the bias falls to the coarsest view’s target, not the smaller view’s, and stays', () => {
  // From then on its asks halve at each level, as the targets' model reads them: it fits the
  // load's margin at log2(1.2 / 0.797) ≈ 0.59, overflows under ≈ 0.49.
  const larger = (bias: number, frame: number) => (frame < GONE ? heavy(bias) : 1.2 * 2 ** -bias)
  const { biases } = run(pair(larger))
  assert.ok(biases[GONE - 2] >= 1)
  assert.equal(fallsFrom(biases, GONE), true, 'one fall, no rise')
  assert.ok(biases.at(-1)! > 0.55, `left at the larger view's target: ${biases.at(-1)}`)
})

test('the larger view released: what the feedback said of it goes, its last feedback landing late moves nothing, and the bias falls', () => {
  const views = pair((bias, frame) => (frame < GONE ? atTheLoad(bias) : undefined))
  const { biases, drawnAt } = run(views, (frame, engine) => {
    if (frame !== GONE) return
    engine.release(views[0])
    // Its last frame's copy lands after the release: read, past the load, it would raise the bias.
    engine.land(views[0], atTheLoad(0))
  })
  const held = biases[GONE - 2]
  assert.ok(held > 0)
  assert.equal(
    biases.slice(1, GONE - 1).every((bias) => bias === held),
    true,
    'held while it lives',
  )
  assert.equal(fallsFrom(biases, GONE), true, 'it falls at the release, and never rises')
  // Within a quantum of none: one move onto it, the main view drawn once for it, then at rest.
  assert.equal(biases.at(-1), 0)
  assert.deepEqual(
    drawnAt[''].filter((frame) => frame >= GONE),
    [GONE],
  )
})

test('a real fall from the limit, the view that overflowed it released: at most 33 moves, a still view drawn once a move, then at rest', () => {
  const views = pair((_, frame) => (frame < GONE ? 2 : undefined))
  const { biases, drawnAt } = run(views, (frame, engine) => {
    if (frame === GONE) engine.release(views[0])
  })
  const limit = VSM_DEFAULT_SHADOWS.shadowDynamicResolutionMaxResolutionLodBias
  assert.equal(biases[GONE - 2], limit)
  // From the frame before the release: `after[k]` is the bias frame GONE - 1 + k left.
  const after = biases.slice(GONE - 2)
  const moved = after.flatMap((bias, k) => (k > 0 && bias !== after[k - 1] ? [GONE - 1 + k] : []))
  assert.ok(moved.length <= limit / VSM_PRESSURE_BIAS_STEP + 1, `${moved.length} moves`)
  assert.equal(after.at(-1), 0, 'it lands on none')
  // The main view's images from the release on: one at each frame the bias moved, no other.
  assert.deepEqual(
    drawnAt[''].filter((frame) => frame >= GONE),
    moved,
  )
})

test('the larger view held at rest beside the main view drawn on: its record holds the bias past the pool’s page age in the other’s plans; drawn again asking less there, a real change, it falls', () => {
  // From GONE it plans nothing — its image held — for twice the page age in the main view's plans.
  const age = 40,
    back = GONE + 2 * age
  const larger = (bias: number, frame: number) =>
    frame < GONE ? heavy(bias) : frame < back ? undefined : SMALL
  const shadows = { ...VSM_DEFAULT_SHADOWS, shadowCacheMaxPageAgeSinceLastRequest: age }
  const { biases } = run(pair(larger), undefined, shadows)
  const held = biases[GONE - 2]
  assert.ok(held >= 1, `risen a level: ${held}`)
  assert.equal(
    biases.slice(GONE - 1, back - 1).every((bias) => bias === held),
    true,
    'no move while it rests',
  )
  assert.equal(fallsFrom(biases, back), true, 'back asking less at the bias it held: it falls')
})

test('a page age under the plans between one view’s own feedbacks — none, or one with two views — leaves its band on: the bias moves once', () => {
  for (const age of [0, 1]) {
    const shadows = { ...VSM_DEFAULT_SHADOWS, shadowCacheMaxPageAgeSinceLastRequest: age }
    const { moves } = run(
      pair((bias) => (bias < 0.05 ? 0.87 : 0.5)),
      undefined,
      shadows,
    )
    assert.equal(moves.length, 1, `age ${age}: the bias moved ${moves.length} times`)
  }
})
