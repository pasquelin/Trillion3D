// The surface atlas's walks (`cullPlacements`, `planRequests`) judge and ask only what the eyes' travel or a change
// may have moved (`eyeTravel.ts`, `planMemo.ts`): over a generated world with movers, placements turned and one
// turning in place, an atlas too small for its imprints, captures cut at a budget, the feedback's finer pages, an eye
// that flies, walks, stops, is joined by another and jumps, every decision of every image — the requests served and their order, the imprints given and taken,
// the placements given mesh imprints and robbed of them, in their order — is the full walk's (`fullWalk.fixture.ts`), a
// world emptied while imprints wait for room and placed anew too; and a still view over a still world walks nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SURFACE_ATLAS_RULES } from '../../contracts/surfaceAtlasOptions.ts'
import { resolveSettingsInto, type SettingValues } from '../../contracts/settingRules.ts'
import { lcgRandom } from '../../../../math/src/sequence/random.ts'
import { meshImprintsFromBounds } from './boundsImprints.ts'
import type { Vec3 } from './imprintTypes.ts'
import type { Feedback } from './feedback.ts'
import { sameDecisions, type Play } from './fullWalk.fixture.ts'
import { removePlacement, setPlacement } from './placements.ts'
import { createSurfaceAtlas, type SurfaceAtlas } from './state.ts'

const defaults = {} as SettingValues<typeof SURFACE_ATLAS_RULES>
resolveSettingsInto(SURFACE_ATLAS_RULES, {}, defaults)
/** An atlas of 512 texels a side, far too small for the world's imprints: most wait for room. */
const settings = { ...defaults, surfaceAtlasSize: 512 }

const BOX = meshImprintsFromBounds(0, [-0.5, -0.5, -0.5, 0.5, 0.5, 0.5])
const PLATE = meshImprintsFromBounds(1, [-2, -0.05, -2, 2, 0.05, 2])

/** The matrix of a placement scaled by `k` at `(x, y, z)` metres. */
const matrix = (k: number, x: number, y: number, z: number) => [
  ...[k, 0, 0, 0],
  ...[0, k, 0, 0],
  ...[0, 0, k, 0],
  ...[x, y, z, 1],
]

/** The matrix of a placement scaled by `k`, turned by `a` radians about the vertical, at `(x, y, z)` metres. */
const yawed = (k: number, a: number, x: number, y: number, z: number) => [
  ...[Math.cos(a) * k, 0, -Math.sin(a) * k, 0],
  ...[0, k, 0, 0],
  ...[Math.sin(a) * k, 0, Math.cos(a) * k, 0],
  ...[x, y, z, 1],
]

/** The matrix of a placement scaled by `k` at `(x, y, z)` metres, its x axis leaning half its length toward y: sheared,
 *  no frame its imprints can follow (`imprintScene.ts`). */
const sheared = (k: number, x: number, y: number, z: number) => [
  ...[k, k / 2, 0, 0],
  ...[0, k, 0, 0],
  ...[0, 0, k, 0],
  ...[x, y, z, 1],
]

/** The matrix of placement `id` scaled by `k` at `(x, y, z)` metres: every nineteenth sheared, every seventh turned by
 *  `id` radians. */
function matrixOf(id: number, k: number, x: number, y: number, z: number) {
  if (id % 19 === 0) return sheared(k, x, y, z)
  return id % 7 === 0 ? yawed(k, id, x, y, z) : matrix(k, x, y, z)
}

/** Placement `id` of a world, at `(x, y, z)` scaled by `k` (`matrixOf`): boxes and plates, a lamp now and then, glass
 *  now and then, some that may copy one another, some whose imprints are refused. */
function place(cache: SurfaceAtlas, id: number, k: number, x: number, y: number, z: number) {
  setPlacement(cache, id, {
    world: matrixOf(id, k, x, y, z),
    imprints: id % 5 === 0 ? PLATE : BOX,
    emissive: id % 17 === 0,
    opaqueOrMasked: id % 23 !== 0,
    shareId: id % 3 === 0 ? 1 : -1,
  })
}

/** `count` placements of 1 to 12 metres over 400 metres, `away` metres along x from the origin. */
function world(count: number, away = 0) {
  const random = lcgRandom(3)
  const cache = createSurfaceAtlas(settings)
  for (let id = 0; id < count; id++)
    place(
      cache,
      id,
      1 + random() * 11,
      away + (random() - 0.5) * 400,
      random() * 6,
      (random() - 0.5) * 400,
    )
  return cache
}

/** The eyes of image `i`, centimetres: a fast flight in, a walk with a sway, a stop, a second view joining and
 *  leaving, a jump, a faster flight across, a stop. */
function eyesAt(i: number): Vec3[] {
  const walk: Vec3 = [
    -6000 + Math.min(i - 120, 120) * 5,
    170,
    Math.sin(Math.min(i, 240) / 20) * 300,
  ]
  if (i < 120) return [[-30000 + i * 200, 300, 0]]
  if (i < 300) return [walk]
  if (i < 340) return [walk, [8000, 200, 8000]]
  if (i < 360) return [walk]
  if (i < 420) return [[9000, 170, -9000]]
  if (i < 480) return [[9000 - (i - 420) * 500, 400, -9000 + (i - 420) * 300]]
  return [[-21000, 400, 9000]]
}

/** The settings of image `i`: few captures at first, then the default; from the second view on, few placements robbed
 *  of their imprints an image, the others waiting; a fast camera for a while. */
function settingsAt(i: number) {
  if (i < 100) return { ...settings, surfaceAtlasImprintCapturesPerFrame: 16 }
  if (i < 300) return settings
  const removing = { ...settings, surfaceAtlasRemovesPerFrame: 6 }
  return i >= 380 && i < 400 ? { ...removing, surfaceAtlasFastCameraMode: true } : removing
}

/** What the rays of image `i` asked of `cache`: a page one level finer than its coarsest of a few of the imprints in
 *  the atlas, each hit five times. */
function feedbackOf(i: number, cache: SurfaceAtlas): Feedback | undefined {
  if (i % 3 !== 0) return undefined
  // The count in the first element's place, then the elements, two words each.
  const words = [0, 0]
  for (let index = 0; index < cache.imprints.length && words.length < 62; index++) {
    if (!cache.imprints.has(index) || index % 7 !== i % 7) continue
    const imprint = cache.imprints.at(index)
    if (imprint.minResLevel > imprint.maxResLevel || imprint.minResLevel >= 11) continue
    words.push(index | ((imprint.minResLevel + 1) << 24), 5 << 16)
  }
  words[0] = words.length / 2 - 1
  return { words: Uint32Array.from(words), capacity: words[0] + 1, bufferSize: 2000 }
}

/** A box stretched to a bar of 10 metres, turned by `a` radians about the vertical where it stands, at (-50, 1, 5): its
 *  ends swing toward the walk and away. */
const bar = (a: number) => [
  ...[Math.cos(a) * 10, 0, -Math.sin(a) * 10, 0],
  ...[0, 1, 0, 0],
  ...[Math.sin(a), 0, Math.cos(a), 0],
  ...[-50, 1, 5, 1],
]

/** The world's changes before image `i`: eight placements drifting a few centimetres an image, then jumping; a bar
 *  turning in place beside the walk; one grown; one gone and placed again; one that turns into a lamp; translucent
 *  ones wanted for a while. */
function change(i: number, cache: SurfaceAtlas) {
  if (i >= 150 && i < 260) {
    for (let id = 1; id <= 8; id++) place(cache, id, 3, id * 10 + (i - 150) * 0.03, 1, -20)
    setPlacement(cache, 12, { world: bar(i * 0.05), imprints: BOX, shareId: 1 })
  }
  if (i === 270) for (let id = 1; id <= 8; id++) place(cache, id, 3, -id * 10, 1, 40)
  if (i === 280) place(cache, 9, 8, 30, 2, 30)
  if (i === 200) removePlacement(cache, 10)
  if (i === 230) place(cache, 10, 4, -60, 1, 10)
  if (i === 310)
    setPlacement(cache, 11, { world: matrix(5, -55, 1, 0), imprints: BOX, emissive: true })
}

const PLAY: Play = {
  view: (i, cache) => ({
    origins: eyesAt(i),
    orthographic: false,
    reach: 20000,
    addTranslucent: i >= 430 && i < 450,
    ready: (placement) => placement % 13 !== 0 || i >= 260,
    feedback: feedbackOf(i, cache),
  }),
  settings: settingsAt,
  before: change,
}

test('every image decides as the full walk: a full atlas, waiting imprints, movers, turns, an eye that flies and stops', () => {
  const walked = sameDecisions(() => world(400), 520, PLAY)
  const all = walked.reduce((sum, image) => sum + image.culled, 0)
  // Judged against a full walk's 400 an image: a share of it.
  assert.ok(all < 400 * 520 * 0.5, `${all} placements judged in all`)
})

test('a still view over a still world judges no placement and asks no imprint; a move, its movers alone', () => {
  const walked = sameDecisions(() => world(300), 200, {
    view: () => ({ origins: [[-3000, 170, 500]], orthographic: false, reach: 20000 }),
    settings: () => settings,
    before: (i, cache) => {
      const at = i === 100 ? 0 : i === 150 ? 0.01 : i === 151 ? 50 : Number.NaN
      if (at === at) for (let id = 1; id <= 6; id++) place(cache, id, 3, id * 10 + at, 1, -20)
    },
  })
  assert.ok(walked[0].culled === 300 && walked[0].asked > 0, 'the first image walks them all')
  for (const image of walked.slice(120, 150)) assert.deepEqual(image, { culled: 0, asked: 0 })
  assert.equal(walked[150].culled, 6, 'a move of a centimetre: the movers judged')
  assert.equal(
    walked[150].asked,
    0,
    'and no imprint asked: the eyes stay within their slack in its space',
  )
  assert.equal(walked[151].culled, 6, 'a move of half a hundred metres: the movers judged')
  assert.ok(
    walked[151].asked > 0 && walked[151].asked <= 6 * 6,
    'and their imprints asked, no other',
  )
  for (const image of walked.slice(160)) assert.deepEqual(image, { culled: 0, asked: 0 })
})

test('every placement taken out while imprints wait for room, then new ones placed, decides as the full walk', () => {
  // Image 40 takes every placement out, some of their mesh imprints waiting for room; image 41 has none; image 42 places
  // five anew, whose mesh imprints take the first indices again, below those that waited.
  let waited = -1
  sameDecisions(() => world(300), 60, {
    view: () => ({ origins: [[-3000, 170, 500]], orthographic: false, reach: 20000 }),
    settings: () => settings,
    before: (i, cache) => {
      if (i === 40) {
        for (let at = 0; at < cache.law.waitingCount; at++)
          waited = Math.max(waited, cache.law.waiting[at])
        for (const id of [...cache.placements.keys()]) removePlacement(cache, id)
      }
      if (i === 42) for (let id = 0; id < 5; id++) place(cache, id, 3, id * 10 - 30, 1, 5)
    },
  })
  assert.ok(waited >= 5, `the mesh imprints up to ${waited} waited for room as the placements went`)
})

test('an image whose eye is not a point is followed by the same decisions as the full walk', () => {
  const eyes = (i: number): Vec3 =>
    i < 30 ? [-3000, 170, 0] : i === 30 ? [Number.NaN, 170, 0] : [2000, 170, 4000]
  sameDecisions(() => world(150), 60, {
    view: (i) => ({ origins: [eyes(i)], orthographic: false, reach: 20000 }),
    settings: () => settings,
  })
})

test('an image whose eye is a point too far for the odometer to count on is followed by the full walk', () => {
  const eyes = (i: number): Vec3 =>
    i < 30 ? [-3000, 170, 0] : i === 30 ? [1e30, 170, 0] : [2000 + (i - 31) * 500, 170, 4000]
  sameDecisions(() => world(150), 90, {
    view: (i) => ({ origins: [eyes(i)], orthographic: false, reach: 20000 }),
    settings: () => settings,
  })
})

test('a world a million kilometres from the origin decides as the full walk, its eye stepping by hairs and by metres', () => {
  // There a coordinate in centimetres is a double of steps of some 1.5e-5: the arithmetic of a distance rounds at
  // that size, far above the room's margin of a micrometre (`roomOf`).
  const away = 1e9
  const eyes = (i: number): Vec3 => [
    away * 100 - 3000 + (i < 100 ? i * 3e-4 : 0.03 + (i - 100) * 150),
    170,
    Math.sin(i / 10) * (i < 100 ? 1e-3 : 300),
  ]
  sameDecisions(() => world(150, away), 160, {
    view: (i) => ({ origins: [eyes(i)], orthographic: false, reach: 20000 }),
    settings: () => settings,
  })
})
