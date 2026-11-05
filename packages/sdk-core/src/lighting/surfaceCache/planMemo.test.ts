// The law's memo (`planMemo.ts`): an image that leaves unasked the mesh cards whose answers cannot have changed
// serves the very requests, takes out the very cards and counts the very texels as an image that asks the law
// about every card; and a card's slack is a span over which the law says one level.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SURFACE_CACHE_RULES } from '../../contracts/surfaceCacheOptions.ts'
import { resolveSettingsInto, type SettingValues } from '../../contracts/settingRules.ts'
import { lcgRandom } from '../../../../math/src/sequence/random.ts'
import { meshCardsFromBounds } from './boundsCards.ts'
import { cardLimits, cardResLevel, viewerDistance } from './cardResolution.ts'
import type { Vec3 } from './cardTypes.ts'
import { lawSlack, limitsStamp } from './planMemo.ts'
import { setPlacement } from './placements.ts'
import { createSurfaceCache, type SurfaceCache } from './state.ts'
import { updateSurfaceCache } from './update.ts'

const settings = {} as SettingValues<typeof SURFACE_CACHE_RULES>
resolveSettingsInto(SURFACE_CACHE_RULES, {}, settings)

/** The six cards of a box of a unit side, every placement's here. */
const UNIT_CARDS = meshCardsFromBounds(0, [-0.5, -0.5, -0.5, 0.5, 0.5, 0.5])

/** `count` boxes of 2 to 12 metres scattered over 300 metres, each a placement of the same six cards. */
function scene(count: number) {
  const random = lcgRandom(7)
  const cache = createSurfaceCache(settings)
  for (let id = 0; id < count; id++) {
    const [k, x, y, z] = [
      2 + random() * 10,
      (random() - 0.5) * 300,
      random() * 4,
      (random() - 0.5) * 300,
    ]
    setPlacement(cache, id, {
      world: [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, x, y, z, 1],
      cards: UNIT_CARDS,
    })
  }
  return cache
}

/** What the law decides in `cache` after an image: each card's wanted level, the level its coarsest mip was made
 *  for and whether it is in the atlas, the texels wanted, the requests counted, and the pages the image captures. */
function decided(cache: SurfaceCache, pages: readonly unknown[]) {
  const cards: number[] = []
  for (let index = 0; index < cache.cards.length; index++)
    if (cache.cards.has(index)) {
      const card = cache.cards.at(index)
      cards.push(index, card.desiredLockedResLevel, card.desiredOnLastAlloc, Number(card.visible))
    }
  return JSON.stringify({
    cards,
    texels: cache.stats.desiredTexels,
    asked: cache.stats.lockedCardsToUpdate,
    pages,
  })
}

/** The eyes of image `i`, centimetres: a slow walk in, a sway, a stop, a second eye, a jump. */
function eyesAt(i: number): Vec3[] {
  const walk: Vec3 = [-15000 + Math.min(i, 400) * 20, 170, Math.sin(i / 40) * 600]
  if (i >= 400 && i < 460) return [[-7000, 170, 0]]
  if (i >= 520 && i < 560) return [walk, [3000, 500, -4000]]
  if (i >= 560) return [[walk[0] + 5000, 170, walk[2] - 6000]]
  return [walk]
}

/** The settings of image `i`: few captures while the walk comes in, the default after, a fast camera for a while. */
function settingsAt(i: number) {
  if (i < 300) return { ...settings, surfaceCacheCardCapturesPerFrame: 12 }
  if (i >= 470 && i < 500) return { ...settings, surfaceCacheFastCameraMode: true }
  return settings
}

/** Plays `images` images on two copies of `scene`: one that keeps the law's memos, one that forgets them before each
 *  image; `before(i, cache)` changes both alike before image `i`. Each image must decide the same on both. */
function sameDecisions(
  make: () => SurfaceCache,
  images: number,
  eyes: (i: number) => Vec3[],
  settingsOf: (i: number) => typeof settings = () => settings,
  before: (i: number, cache: SurfaceCache) => void = () => {},
) {
  const [memo, whole] = [make(), make()]
  for (let i = 0; i < images; i++) {
    for (const cache of [memo, whole]) before(i, cache)
    // The whole side's mesh cards keep no slack before each image: every card is asked, as before the memo.
    for (let at = 0; at < whole.meshCards.length; at++)
      if (whole.meshCards.has(at)) whole.meshCards.at(at).lawSlack = 0
    const view = { origins: eyes(i), orthographic: false, reach: 20000 }
    const a = updateSurfaceCache(memo, settingsOf(i), view)
    const b = updateSurfaceCache(whole, settingsOf(i), view)
    assert.equal(decided(memo, a.pages), decided(whole, b.pages), `image ${i}`)
  }
}

/** A cache of one box of 4 metres, its centre `x` metres along from the origin. */
function oneBox(x: number) {
  return () => {
    const cache = createSurfaceCache(settings)
    setPlacement(cache, 0, {
      world: [4, 0, 0, 0, 0, 4, 0, 0, 0, 0, 4, 0, x, 0, 0, 1],
      cards: UNIT_CARDS,
    })
    return cache
  }
}

/** Placement `id` of `cache` scaled by `factor` and moved by `offset` metres, the scale and the move taken about
 *  where it stands. */
function moved(cache: SurfaceCache, id: number, factor: number, offset: Vec3 = [0, 0, 0]) {
  const world = [...cache.placements.get(id)!.world]
  for (const at of [0, 5, 10]) world[at] *= factor
  for (let k = 0; k < 3; k++) world[12 + k] += offset[k]
  setPlacement(cache, id, { world, cards: UNIT_CARDS })
}

test('an image that skips the settled mesh cards decides as one that asks the law about every card', () => {
  sameDecisions(() => scene(400), 600, eyesAt, settingsAt)
})

test('a placement that grows where it stands is asked again, though the eye did not move', () => {
  // A box 10 metres from a still eye, settled, then three times larger.
  sameDecisions(
    oneBox(10),
    80,
    () => [[0, 170, 0]],
    undefined,
    (i, cache) => {
      if (i === 60) moved(cache, 0, 3)
    },
  )
})

test('a placement that moves keeps its answers only while the eye stays within their slack in its space', () => {
  // A box 10 metres from a still eye, settled, then carried a centimetre an image, then a metre at once.
  sameDecisions(
    oneBox(10),
    140,
    () => [[0, 170, 0]],
    undefined,
    (i, cache) => {
      if (i >= 60 && i < 120) moved(cache, 0, 1, [0.01, 0, 0])
      if (i === 120) moved(cache, 0, 1, [-1, 0, 0])
    },
  )
})

test('an eye that goes away is told, though the one left did not move', () => {
  // A box near the second eye only: its cards fall when that eye leaves, the first one standing still.
  const eyes = (i: number): Vec3[] =>
    i < 60
      ? [
          [0, 170, 0],
          [3900, 170, 0],
        ]
      : [[0, 170, 0]]
  sameDecisions(oneBox(40), 80, eyes)
})

test("a card's slack is a span over which the law says one level", () => {
  const random = lcgRandom(11)
  for (let k = 0; k < 2000; k++) {
    const limits = cardLimits(
      { ...settings, surfaceCacheCardFixedDebugResolution: k % 9 === 0 ? 64 : 0 },
      k % 7 === 0,
      1000 + random() * 50000,
    )
    const [extent, scale, least] = [
      5 + random() * 2000,
      0.5 + random(),
      k % 5 === 0 ? 1 : limits.minResolution,
    ]
    const distance = 100 + random() * 60000
    const level = cardResLevel(distance, extent, scale, least, limits)
    const slack = lawSlack(distance, level, extent, scale, least, limits)
    for (let t = 0; t < 20; t++) {
      const other = distance + (random() * 2 - 1) * slack
      assert.equal(cardResLevel(other, extent, scale, least, limits), level, `case ${k}`)
    }
    // Under a bound: a slack still, no larger than the bound, and no smaller than the least of the two.
    const bound = slack * random() * 2 + (k % 3 === 0 ? distance / 100 : 0)
    const under = lawSlack(distance, level, extent, scale, least, limits, bound)
    assert.ok(under <= bound && under >= Math.min(bound, slack), `case ${k} under ${bound}`)
    for (let t = 0; t < 20; t++) {
      const other = distance + (random() * 2 - 1) * under
      assert.equal(cardResLevel(other, extent, scale, least, limits), level, `case ${k} under`)
    }
  }
})

test('a slack under a bound larger than the distance holds where the law reads, never below a metre', () => {
  // Small cards near the eye, some too small to be kept (-1), a bound from a larger card of their mesh up to three
  // times their distance: the law reads the distance held at a metre (`viewerDistance`), never a negative one.
  const random = lcgRandom(13)
  for (let k = 0; k < 4000; k++) {
    const limits = cardLimits(settings, false, 20000)
    const [extent, scale] = [0.5 + random() * 40, 0.5 + random()]
    const distance = viewerDistance(100 + random() * 400)
    const level = cardResLevel(distance, extent, scale, limits.minResolution, limits)
    const bound = distance * random() * 3
    const slack = lawSlack(distance, level, extent, scale, limits.minResolution, limits, bound)
    for (let t = 0; t < 20; t++) {
      const other = viewerDistance(distance + (random() * 2 - 1) * slack)
      assert.equal(
        cardResLevel(other, extent, scale, limits.minResolution, limits),
        level,
        `case ${k}`,
      )
    }
  }
})

test('the stamp of the limits moves with each of them, and only then', () => {
  const cache = createSurfaceCache(settings)
  const limits = cardLimits(settings, false, 20000)
  const first = limitsStamp(cache, limits)
  assert.equal(limitsStamp(cache, { ...limits }), first, 'the same limits')
  for (const key of Object.keys(limits) as (keyof typeof limits)[]) {
    const before = limitsStamp(cache, limits)
    assert.notEqual(limitsStamp(cache, { ...limits, [key]: limits[key] + 1 }), before, key)
  }
})
