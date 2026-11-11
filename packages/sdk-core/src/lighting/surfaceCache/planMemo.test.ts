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
import { sameDecisions } from './fullWalk.fixture.ts'
import { lawSlack } from './planMemo.ts'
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

/** A play of the eyes `eyes`, under the settings `settingsOf`, `before(i, cache)` changing the scene before image
 *  `i`. */
const play = (
  eyes: (i: number) => Vec3[],
  settingsOf: (i: number) => typeof settings = () => settings,
  before?: (i: number, cache: SurfaceCache) => void,
) => ({
  view: (i: number) => ({ origins: eyes(i), orthographic: false, reach: 20000 }),
  settings: settingsOf,
  before,
})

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
  sameDecisions(() => scene(400), 600, play(eyesAt, settingsAt))
})

test('a placement that grows where it stands is asked again, though the eye did not move', () => {
  // A box 10 metres from a still eye, settled, then three times larger.
  sameDecisions(
    oneBox(10),
    80,
    play(
      () => [[0, 170, 0]],
      undefined,
      (i, cache) => {
        if (i === 60) moved(cache, 0, 3)
      },
    ),
  )
})

test('a placement that moves keeps its answers only while the eye stays within their slack in its space', () => {
  // A box 10 metres from a still eye, settled, then carried a centimetre an image, then a metre at once.
  sameDecisions(
    oneBox(10),
    140,
    play(
      () => [[0, 170, 0]],
      undefined,
      (i, cache) => {
        if (i >= 60 && i < 120) moved(cache, 0, 1, [0.01, 0, 0])
        if (i === 120) moved(cache, 0, 1, [-1, 0, 0])
      },
    ),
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
  sameDecisions(oneBox(40), 80, play(eyes))
})

test('a placement whose axes stand a hair off a right angle asks the law again once its eye left the slack in its space', () => {
  // An x axis 9e-5 off the y axis, a placement still (`cardScene.ts`): a step of the eye along x and y together is
  // longer in the space of its mesh cards than in the world, by some 4.5e-5 of it.
  const k = 4
  const world = [k, k * 9e-5, 0, 0, 0, k, 0, 0, 0, 0, k, 0, 0, 0, 0, 1]
  const view = (eye: Vec3) => ({ origins: [eye], orthographic: false, reach: 60000 })
  const start: Vec3 = [-900, -900, 150]
  const along = [Math.SQRT1_2, Math.SQRT1_2, 0]
  let beyond = 0
  for (let step = 0; step <= 100; step++) {
    const cache = createSurfaceCache(settings)
    setPlacement(cache, 0, { world, cards: UNIT_CARDS })
    for (let i = 0; i < 40; i++) updateSurfaceCache(cache, settings, view(start))
    const { lawSlack: slack, rotation: r } = cache.meshCards.at(0)
    assert.ok(slack > 1 && slack < Infinity, `asked, its answers held for ${slack} cm`)
    // From 1e-4 short of the slack to the slack itself, by millionths of it.
    const go = slack * (1 - 1e-4 + step * 1e-6)
    updateSurfaceCache(
      cache,
      settings,
      view([start[0] - go * along[0], start[1] - go * along[1], 150]),
    )
    let travel = 0
    for (let row = 0; row < 3; row++)
      travel += (go * (r[row * 3] * along[0] + r[row * 3 + 1] * along[1])) ** 2
    if (Math.sqrt(travel) <= slack) continue
    beyond++
    assert.ok(
      cache.stats.cardsAsked > 0,
      `a step of ${go} cm, ${Math.sqrt(travel)} in its space past ${slack}`,
    )
  }
  assert.ok(beyond > 20, `${beyond} steps past the slack in its space`)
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
