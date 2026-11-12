// What the surface cache's walks (`cullPlacements`, `planRequests`) cost, counted, on a world whose atlas is too
// small for its cards: the image a jump of the eye starts judges every placement and asks every card once, in one
// walk — no answer read one by one —; a walking eye judges and asks a share of them, its watches reading the answers
// that expire and those beside them, never every one they hold; a still image reads nothing, and makes nothing,
// though thousands of cards wait for room and the rays' feedback asks for finer pages. Counts, not clocks: the same
// on a machine at rest or under load.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SURFACE_CACHE_RULES } from '../../contracts/surfaceCacheOptions.ts'
import { resolveSettingsInto, type SettingValues } from '../../contracts/settingRules.ts'
import { lcgRandom } from '../../../../math/src/sequence/random.ts'
import { meshCardsFromBounds } from './boundsCards.ts'
import { cardLimits } from './cardResolution.ts'
import type { Vec3 } from './cardTypes.ts'
import { followEyes } from './eyeTravel.ts'
import type { Feedback } from './feedback.ts'
import { cullPlacements } from './placementCull.ts'
import { setPlacement } from './placements.ts'
import { planRequests } from './requests.ts'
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
 *  the answers its watches read one by one. */
function image(cache: SurfaceCache, eye: Vec3) {
  updateSurfaceCache(cache, settings, { origins: [eye], orthographic: false, reach: 60000 })
  return {
    culled: cache.stats.placementsCulled,
    placements: cache.placements.size,
    asked: cache.stats.cardsAsked,
    cards: cardsHeld(cache),
    read: cache.stats.answersRead,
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
    assert.equal(jump.read, 0, 'in one walk: no answer read one by one')
    let read = 0,
      judged = 0
    for (let i = 1; i <= 10; i++) {
      const walk = image(cache, [x + i * 30, y, z])
      assert.ok(walk.culled <= walk.placements / 2, `a walk judges ${walk.culled} placements`)
      assert.ok(walk.asked <= walk.cards / 2, `a walk asks ${walk.asked} cards`)
      read += walk.read
      judged += walk.culled + walk.asked
    }
    // An answer moves down a bucket at least each time it is read and kept: a few reads for each that expires —
    // each judged or its cards asked —, far fewer in ten images than are held.
    const held = cache.placements.size + cache.meshCards.length
    assert.ok(
      read <= 8 * judged && read < held,
      `ten images' watches read ${read} answers, for ${judged} judged or asked and ${held} held`,
    )
    for (let i = 0; i < 3; i++) image(cache, [x + 300, y, z])
    assert.deepEqual(
      ((still) => [still.culled, still.asked, still.read])(image(cache, [x + 300, y, z])),
      [0, 0, 0],
      'a still image judges, asks and reads nothing',
    )
  }
})

test('where most placements want cards at no distance, a move past every verdict held judges those alone', () => {
  // 2 000 glass boxes, which no distance gives cards, and 20 opaque ones along the eye's line, 0 to 152 metres off.
  const cache = createSurfaceCache(settings)
  for (let id = 0; id < 2020; id++)
    setPlacement(cache, id, {
      world: [4, 0, 0, 0, 0, 4, 0, 0, 0, 0, 4, 0, (id % 50) * 8, 1, Math.floor(id / 50) * 8, 1],
      cards: BOX,
      opaqueOrMasked: id < 20,
    })
  for (let i = 0; i < 20; i++) image(cache, [0, 170, 0])
  // A kilometre: past the slack of every opaque box's verdict, the glass ones' held whatever the eye does.
  const moved = image(cache, [100000, 170, 0])
  assert.ok(
    moved.read > 0 && moved.culled <= 20,
    `a move judges ${moved.culled} of ${moved.placements} placements, ${moved.read} answers read`,
  )
})

/** What the rays asked of `cache` in an image: a page of each level finer than its finest of the cards in the atlas,
 *  40 pages in all, each hit five times; none of them is there. */
function finerPages(cache: SurfaceCache): Feedback {
  // The count in the first element's place, then the elements, two words each.
  const words = new Uint32Array(82)
  let count = 0
  for (let index = 0; index < cache.cards.length && count < 40; index++) {
    if (!cache.cards.has(index)) continue
    const card = cache.cards.at(index)
    if (!card.visible) continue
    for (let level = card.maxResLevel + 1; level <= 11 && count < 40; level++) {
      count++
      words[count * 2] = index | (level << 24)
      words[count * 2 + 1] = 5 << 16
    }
  }
  words[0] = count
  return { words, capacity: 41, bufferSize: 2000 }
}

/** The bytes the heap grows by, at the median of nine runs of twenty, an image of `walks` makes, the code as hot as a
 *  running engine's — its numbers in registers, not boxed. */
function madeAnImage(walks: () => void) {
  for (let i = 0; i < 2000; i++) walks()
  const bytes: number[] = []
  for (let run = 0; run < 9; run++) {
    const before = process.memoryUsage().heapUsed
    for (let i = 0; i < 20; i++) walks()
    bytes.push((process.memoryUsage().heapUsed - before) / 20)
  }
  return bytes.sort((a, b) => a - b)[4]
}

test('a still image makes nothing, though cards and placements wait for room and the rays ask for finer pages', () => {
  const cache = world(400)
  const view = { origins: [[-3000, 170, 500] as Vec3], orthographic: false, reach: 60000 }
  for (let i = 0; i < 200; i++) updateSurfaceCache(cache, settings, view)
  const limits = cardLimits(settings, view.orthographic, view.reach)
  const feedback = finerPages(cache)
  /** The walks of one image, the captures left out: what waits, waits as it did; the feedback on, as by default. */
  const walks = () => {
    followEyes(cache.travel, view.origins, limits, false)
    cullPlacements(cache, view, limits)
    planRequests(cache, view, limits, feedback)
  }
  // No placement robbed of its mesh cards from now on: 60 sent 9 km away wait to lose them.
  cache.settings = { ...settings, surfaceCacheRemovesPerFrame: 0 }
  const at = (x: number) => [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, x, 1, 5, 1]
  for (let id = 40; id < 100; id++)
    setPlacement(cache, id, {
      world: at(9000),
      cards: id % 5 === 0 ? PLATE : BOX,
      emissive: id % 41 === 0,
    })
  const served = madeAnImage(walks)
  assert.ok(settings.surfaceCacheFeedback, 'the feedback is on')
  assert.ok(cache.law.requestCount > 2000, `${cache.law.requestCount} cards wait for room`)
  assert.ok(cache.law.served.length > 0, 'and some are served at each image')
  const asked = feedback.words[0]
  assert.ok(
    asked === 40 && cache.stats.hiResPagesToAdd === asked,
    `and the rays ask for ${asked} finer pages`,
  )
  // The removes one image notes: the cull's lists are emptied once read (`cullPlacements`).
  cache.stats.removeOps.fill(0)
  walks()
  const removing = cache.stats.removeOps[0]
  assert.ok(removing >= 30, `${removing} placements wait to lose cards`)
  assert.ok(served < 1024, `a still image that serves requests makes ${served.toFixed(0)} bytes`)
  // No placement given mesh cards either, and no request served: 120 new ones beside the eye wait to be given them.
  cache.settings = { ...cache.settings, surfaceCacheCardCapturesPerFrame: 0 }
  for (let id = 0; id < 120; id++)
    setPlacement(cache, 6000 + id, { world: at(-60 + id), cards: BOX })
  const waiting = madeAnImage(walks)
  const adding = cache.stats.meshCardsToAdd
  assert.ok(adding >= 60, `${adding} placements wait for cards`)
  assert.ok(waiting < 1024, `a still image whose placements wait makes ${waiting.toFixed(0)} bytes`)
})
