// What the surface cache's walks (`cullPlacements`, `planRequests`) cost, counted, on a world whose atlas is too
// small for its cards: the image a jump of the eye starts judges every placement and asks every card once, in one
// walk — no answer taken out of its watch one by one —; a walking eye judges and asks a share of them, its watches
// reading about as many answers they keep as answers that expire, never every one they hold; a still image reads
// nothing, not even the watches' numbers, and makes nothing, though thousands of cards wait for room. Counts, not
// clocks: the same on a machine at rest or under load.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SURFACE_CACHE_RULES } from '../../contracts/surfaceCacheOptions.ts'
import { resolveSettingsInto, type SettingValues } from '../../contracts/settingRules.ts'
import { lcgRandom } from '../../../../math/src/sequence/random.ts'
import { meshCardsFromBounds } from './boundsCards.ts'
import { cardLimits } from './cardResolution.ts'
import type { Vec3 } from './cardTypes.ts'
import { followEyes } from './eyeTravel.ts'
import { setPlacement } from './placements.ts'
import { cullPlacements, planRequests } from './requests.ts'
import { createSurfaceCache, type SurfaceCache } from './state.ts'
import { updateSurfaceCache } from './update.ts'

const settings = {} as SettingValues<typeof SURFACE_CACHE_RULES>
resolveSettingsInto(SURFACE_CACHE_RULES, { surfaceCacheAtlasSize: 1024 }, settings)
const BOX = meshCardsFromBounds(0, [-0.5, -0.5, -0.5, 0.5, 0.5, 0.5])
const PLATE = meshCardsFromBounds(1, [-2, -0.05, -2, 2, 0.05, 2])

/** 6 000 boxes and plates of 1 to 12 metres over `across` metres, a lamp now and then. */
function world(across = 1600) {
  const random = lcgRandom(7)
  const cache = createSurfaceCache(settings)
  for (let id = 0; id < 6000; id++) {
    const [k, x, y, z] = [
      1 + random() * 11,
      (random() - 0.5) * across,
      random() * 6,
      (random() - 0.5) * across,
    ]
    setPlacement(cache, id, {
      world: [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, x, y, z, 1],
      cards: id % 5 === 0 ? PLATE : BOX,
      emissive: id % 41 === 0,
    })
  }
  return cache
}

/** The cards of the mesh cards `cache` holds: what a walk of them all asks. */
function cardsHeld(cache: SurfaceCache) {
  let cards = 0
  for (let index = 0; index < cache.meshCards.length; index++)
    if (cache.meshCards.has(index)) cards += cache.meshCards.at(index).numCards
  return cards
}

/** What an image of `cache` at the eye `eye` walked: the placements judged and held, the cards asked and held, and
 *  the watches' passes over their numbers, answers listed one by one and answers read and kept. */
function image(cache: SurfaceCache, eye: Vec3) {
  const { culling, law } = cache
  const before = [culling.watch.counts.scans, culling.watch.counts.listed, law.watch.counts.scans]
  const listedBefore = law.watch.counts.listed
  const keptBefore = culling.watch.counts.kept + law.watch.counts.kept
  updateSurfaceCache(cache, settings, { origins: [eye], orthographic: false, reach: 60000 })
  return {
    culled: cache.stats.placementsCulled,
    placements: cache.placements.size,
    asked: cache.stats.cardsAsked,
    cards: cardsHeld(cache),
    scans: culling.watch.counts.scans - before[0] + law.watch.counts.scans - before[2],
    listed: culling.watch.counts.listed - before[1] + law.watch.counts.listed - listedBefore,
    kept: culling.watch.counts.kept + law.watch.counts.kept - keptBefore,
  }
}

test('a jump walks everything once, in one walk; a walk a share of it; a still image nothing', () => {
  const cache = world()
  for (let i = 0; i < 150; i++) image(cache, [0, 170, 0])
  const spots: Vec3[] = [
    [40000, 170, 40000],
    [-50000, 170, 20000],
    [0, 170, 0],
    [30000, 170, -60000],
  ]
  for (let round = 0; round < 8; round++) {
    const [x, y, z] = spots[round % spots.length]
    const jump = image(cache, [x, y, z])
    assert.equal(jump.culled, jump.placements, `round ${round}: a jump judges every placement once`)
    assert.equal(jump.asked, jump.cards, 'and asks every card once')
    assert.equal(jump.listed, 0, 'in one walk: no answer taken out one by one')
    assert.ok(jump.scans <= 4, `and each watch reads its numbers twice at most: ${jump.scans}`)
    let listed = 0,
      kept = 0
    for (let i = 1; i <= 10; i++) {
      const walk = image(cache, [x + i * 30, y, z])
      assert.ok(walk.culled <= walk.placements / 2, `a walk judges ${walk.culled} placements`)
      assert.ok(walk.asked <= walk.cards / 2, `a walk asks ${walk.asked} cards`)
      assert.equal(walk.scans, 0, 'a walk reads no watch through')
      listed += walk.listed
      kept += walk.kept
    }
    // An answer moves down at most once a bucket: a few reads for each that expires, far fewer than are held.
    const held = cache.placements.size + cache.meshCards.length
    assert.ok(
      kept <= 8 * listed && kept < held,
      `a walk's watches read ${kept} answers they keep, for ${listed} expired and ${held} held`,
    )
    for (let i = 0; i < 3; i++) image(cache, [x + 300, y, z])
    assert.deepEqual(
      ((still) => [still.culled, still.asked, still.scans, still.listed])(
        image(cache, [x + 300, y, z]),
      ),
      [0, 0, 0, 0],
      'a still image judges, asks and reads nothing',
    )
  }
})

test('a still image makes nothing, though thousands of cards wait for room in the atlas', () => {
  const cache = world(400)
  const view = { origins: [[-3000, 170, 500] as Vec3], orthographic: false, reach: 60000 }
  for (let i = 0; i < 200; i++) updateSurfaceCache(cache, settings, view)
  const limits = cardLimits(settings, view.orthographic, view.reach)
  /** The walks of one image, the captures left out: what waits, waits as it did. */
  const walks = () => {
    followEyes(cache.travel, view.origins, limits, false)
    cullPlacements(cache, view, limits)
    planRequests(cache, view, limits)
  }
  for (let i = 0; i < 200; i++) walks()
  const bytes: number[] = []
  for (let run = 0; run < 9; run++) {
    const before = process.memoryUsage().heapUsed
    for (let i = 0; i < 20; i++) walks()
    bytes.push((process.memoryUsage().heapUsed - before) / 20)
  }
  const { requestCount } = cache.law
  assert.ok(requestCount > 2000, `${requestCount} cards wait for room`)
  const made = bytes.sort((a, b) => a - b)[4]
  assert.ok(made < 1024, `a still image makes ${made.toFixed(0)} bytes`)
})
