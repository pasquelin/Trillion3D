// The pool pressure bias under views whose asks sit at the pool's load
// (`PagedShadowCacheManager.readPoolFeedback`): a band, kept per view. Each plan's feedback measures that
// view's own asks (the keep rule takes out of the free list only the pages its frame asked), so a
// second view asking less — a page view, a planar reflection drawn every other frame — is no change
// of the first's. Red where one band was shared by every feedback: the smaller view's feedback,
// drawn at the overflow's bias or at the new one, read as the asks dropping by a margin, forgot the
// overflow; after the calm frames the bias fell toward that view's target, under the larger view's
// need, which overflowed again, every move drawing every view again (`noteBias`). A real change
// starts one run of moves that ends, each move a quantum at least or onto its target
// (`PAGED_SHADOW_PRESSURE_BIAS_STEP`): red where a fall went a tenth of the gap at each feedback until the
// f32 stalled, a still view drawn at each of hundreds of moves. A view inside its band bounds a fall
// where it rested: red where it stopped every fall, the bias left at another view's peak. Its record
// lives with it: red where it aged in every view's plans, a still view losing its band beside a view
// drawn on, and a small page age turning the band off. A view parked, or one the page stops asking
// (its last ask past its rhythm), holds the bias no longer: red where its need held every other
// view's shadows at its peak for as long as it stayed away; one asked and held at rest keeps it.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PAGED_SHADOW_POOL_PAGES,
  PAGED_SHADOW_PRESSURE_BIAS_STEP,
  PAGED_SHADOW_PRESSURE_CALM_FRAMES,
} from '../../../lighting/shadows/pagedShadow/constants.ts'
import { PagedShadowCacheManager } from './cacheManager.ts'
import { PAGED_SHADOW_DEFAULT_SHADOWS } from '../../../lighting/shadows/pagedShadow/mapSettings.ts'
import {
  GONE,
  SMALL,
  atTheLoad,
  fallsFrom,
  freeOf,
  halving,
  heavy,
  movesFrom,
  pair,
  run,
  spiking,
  type ModelView,
} from './pressureBand.fixture.ts'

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
  const cache = new PagedShadowCacheManager()
  cache.beginFrame(1, 'view1')
  // The main view's plans ask twice the pool: up to the limit.
  for (let n = 2; n < 8; n++) {
    cache.frameStamp = n
    cache.readPoolFeedback(-PAGED_SHADOW_POOL_PAGES, cache.pressureBias)
  }
  const risen = cache.pressureBias
  assert.equal(risen, 2)
  // The page view's frame drawn at none, past the load: its target is under the bias reached.
  cache.readPoolFeedback(freeOf(atTheLoad(0)), 0, 'view1')
  assert.equal(cache.pressureBias, risen)
  // The main view asks less at the limit, its overflow's bias: the page view holds no fall there.
  cache.frameStamp = 8 + PAGED_SHADOW_PRESSURE_CALM_FRAMES
  cache.readPoolFeedback(freeOf(SMALL), risen)
  assert.ok(cache.pressureBias < risen, `it falls: ${cache.pressureBias}`)
})

test('a calm feedback of a frame drawn at a coarser bias than the bias left aims above it: a fall never rises', () => {
  const cache = new PagedShadowCacheManager()
  cache.frameStamp = 1
  cache.readPoolFeedback(-PAGED_SHADOW_POOL_PAGES, 0)
  const risen = cache.pressureBias
  // At the overflow's own bias the asks dropped: a real change.
  cache.frameStamp = 2
  cache.readPoolFeedback(freeOf(SMALL), 0)
  // Past the calm frames, a frame drawn at the limit, its asks under the margin there.
  cache.frameStamp = 3 + PAGED_SHADOW_PRESSURE_CALM_FRAMES
  cache.readPoolFeedback(freeOf(0.7), 2)
  assert.equal(cache.pressureBias, risen)
})

test('a view at rest inside its band, another view’s rise taken back: the bias returns where the first rested, in a bounded run of finite moves', () => {
  // The main view rests where its overflow raised the bias; a page view's asks then raise it.
  const views: ModelView[] = [
    { id: '', settle: '', asks: halving },
    { id: 'view1', settle: 'view1', asks: spiking((frame) => frame < GONE) },
  ]
  const { biases } = run(views, (frame, engine) => {
    if (frame === GONE) engine.release(views[1])
  })
  const rested = biases[48],
    peak = biases[GONE - 2]
  assert.ok(rested > 0 && rested < 0.1 && peak > 1.5, `rested at ${rested}, raised to ${peak}`)
  assert.equal(biases.every(Number.isFinite), true, 'every move finite')
  const moves = movesFrom(biases, GONE - 2)
  assert.ok(moves <= Math.floor(16 * peak) + 1, `${moves} moves`)
  assert.equal(fallsFrom(biases, GONE), true, 'one fall, no rise')
  assert.equal(biases.at(-1), rested, `back where it rested: ${biases.at(-1)}`)
})

test('a page view parked after its asks raised the bias holds it no longer: it falls back to the main view’s need in a bounded run; drawn again past the load, it rises', () => {
  const back = GONE + 60
  const views: ModelView[] = [
    { id: '', settle: '', asks: halving },
    { id: 'view1', settle: 'view1', asks: spiking((frame) => frame < GONE || frame >= back) },
  ]
  // Parked at GONE, drawn again at `back`: the engine reads `parked` at each plan meanwhile.
  const { biases } = run(views, (frame, engine) => {
    if (frame >= GONE && frame < back) engine.park(views[1])
  })
  const rested = biases[48],
    peak = biases[GONE - 2]
  assert.ok(rested < 0.1 && peak > 1.5, `rested at ${rested}, raised to ${peak}`)
  const parked = biases.slice(0, back - 1)
  assert.equal(fallsFrom(parked, GONE), true, 'it falls at the park, and never rises')
  assert.equal(parked.at(-1), rested, `back to the main view's need: ${parked.at(-1)}`)
  assert.ok(movesFrom(parked, GONE - 2) <= Math.floor(16 * peak) + 1, 'within the bound')
  assert.equal(biases.at(-1), peak, `drawn again, it rises: ${biases.at(-1)}`)
})

test('a page view the page stops asking after its asks raised the bias holds it no longer: it falls back to the main view’s need in a bounded run; one asked and held at rest keeps it', () => {
  const asked = (frame: number) => frame < GONE
  const main: ModelView = { id: '', settle: '', asks: halving }
  const gone: ModelView = { id: 'view1', settle: 'view1', asks: spiking(asked), asked }
  const { biases } = run([main, gone])
  const rested = biases[48],
    peak = biases[GONE - 2]
  assert.ok(rested < 0.1 && peak > 1.5, `rested at ${rested}, raised to ${peak}`)
  assert.equal(fallsFrom(biases, GONE), true, 'it falls once its rhythm passed, and never rises')
  assert.equal(biases.at(-1), rested, `back to the main view's need: ${biases.at(-1)}`)
  assert.ok(movesFrom(biases, GONE - 2) <= Math.floor(16 * peak) + 1, 'within the bound')
  // Asked at every frame, its plans held at rest from GONE: its record stays, the bias stands.
  const held = run([main, { ...gone, asked: () => true }]).biases
  assert.deepEqual([movesFrom(held, GONE - 2), held.at(-1)], [0, peak], 'asked and held')
})

/** A page view asking little until frame 50, then asks that raise the bias, asked by the page from then on at `asked`'s frames
 *  alone (`spiking`), beside the main view; the biases of the run. */
function unevenly(asked: (frame: number) => boolean) {
  const at = (frame: number) => frame < 50 || asked(frame)
  const main: ModelView = { id: '', settle: '', asks: halving }
  return run([main, { id: 'view1', settle: 'view1', asks: spiking(at), asked: at }]).biases
}

test('a page view asked on an uneven rhythm keeps its band: throttled by time (gaps 3, 3, 4) or at gaps 1, 2, its peak stands', () => {
  const throttled = unevenly((frame) => [0, 3, 6].includes((frame - 50) % 10))
  const alternating = unevenly((frame) => frame % 3 !== 0)
  for (const [name, biases] of [
    ['throttled', throttled],
    ['gaps 1, 2', alternating],
  ] as const) {
    const peak = biases.at(-1)!
    assert.ok(peak > 1.5, `${name}: raised to ${peak}`)
    assert.equal(movesFrom(biases, 120), 0, `${name}: no move once raised`)
  }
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
  const limit = PAGED_SHADOW_DEFAULT_SHADOWS.shadowDynamicResolutionMaxResolutionLodBias
  assert.equal(biases[GONE - 2], limit)
  // From the frame before the release: `after[k]` is the bias frame GONE - 1 + k left.
  const after = biases.slice(GONE - 2)
  const moved = after.flatMap((bias, k) => (k > 0 && bias !== after[k - 1] ? [GONE - 1 + k] : []))
  assert.ok(moved.length <= limit / PAGED_SHADOW_PRESSURE_BIAS_STEP + 1, `${moved.length} moves`)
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
  const shadows = { ...PAGED_SHADOW_DEFAULT_SHADOWS, shadowCacheMaxPageAgeSinceLastRequest: age }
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
    const shadows = { ...PAGED_SHADOW_DEFAULT_SHADOWS, shadowCacheMaxPageAgeSinceLastRequest: age }
    const { moves } = run(
      pair((bias) => (bias < 0.05 ? 0.87 : 0.5)),
      undefined,
      shadows,
    )
    assert.equal(moves.length, 1, `age ${age}: the bias moved ${moves.length} times`)
  }
})
