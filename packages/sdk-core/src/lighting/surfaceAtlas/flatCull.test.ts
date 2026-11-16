// The cull judges each placement by its row of flat tables (`placementTable.ts`) and the walks keep their lists across
// images: every decision of every image — the placements given mesh imprints and robbed of them, in their order, the
// requests served — is the full walk's (`fullWalk.fixture.ts`, the code before both), on generated worlds of several
// seeds with placements at one distance, at a verdict's turn and an ulp either side of it, with none and with one;
// the rows hold what the placements do; and an image grows no list of the cull or the law, nor makes one.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SURFACE_ATLAS_RULES } from '../../contracts/surfaceAtlasOptions.ts'
import { resolveSettingsInto, type SettingValues } from '../../contracts/settingRules.ts'
import { lcgRandom } from '../../../../math/src/sequence/random.ts'
import { meshImprintsFromBounds } from './boundsImprints.ts'
import { imprintLimits } from './imprintResolution.ts'
import type { Vec3 } from './imprintTypes.ts'
import type { Feedback } from './feedback.ts'
import { sameDecisions, wantsImprints, type Play } from './fullWalk.fixture.ts'
import { GROUP_FLAGS, VISIBLE, groupFlags } from './placementTable.ts'
import { removePlacement, setPlacement } from './placements.ts'
import { createSurfaceAtlas, type Placement, type SurfaceAtlas } from './state.ts'
import { updateSurfaceAtlas } from './update.ts'

const defaults = {} as SettingValues<typeof SURFACE_ATLAS_RULES>
resolveSettingsInto(SURFACE_ATLAS_RULES, {}, defaults)
/** Few captures and few removes an image: placements wait to be given imprints and to lose them, the nearest first. */
const settings = {
  ...defaults,
  surfaceAtlasAtlasSize: 1024,
  surfaceAtlasImprintCapturesPerFrame: 3,
  surfaceAtlasRemovesPerFrame: 2,
}

const CUBE = meshImprintsFromBounds(0, [-0.5, -0.5, -0.5, 0.5, 0.5, 0.5])
const SLAB = meshImprintsFromBounds(1, [-3, -0.1, -1, 3, 0.1, 1])

/** Places `id` at `(x, y, z)` metres scaled by `k`, of the mesh `imprints`, emissive or translucent as told; sheared, its
 *  imprints are refused (`buildMeshImprints`) and it is marked as one that can have none. */
function put(
  cache: SurfaceAtlas,
  id: number,
  at: Vec3,
  k: number,
  kind = 0,
  imprints = CUBE,
  sheared = false,
) {
  setPlacement(cache, id, {
    world: [k, 0, 0, 0, sheared ? k : 0, k, 0, 0, 0, 0, k, 0, at[0], at[1], at[2], 1],
    imprints,
    emissive: kind === 1,
    opaqueOrMasked: kind !== 2,
  })
}

/** `count` placements of seed `seed` over 300 metres, one in eight a copy of the one before at its place — one
 *  distance for both —, a lamp or glass now and then, one in sixteen sheared. */
function world(seed: number, count: number) {
  const random = lcgRandom(seed)
  const cache = createSurfaceAtlas(settings)
  let at: Vec3 = [0, 0, 0]
  let k = 1
  for (let id = 0; id < count; id++) {
    if (id % 8 !== 1) {
      at = [(random() - 0.5) * 300, random() * 4, (random() - 0.5) * 300]
      k = 0.2 + random() * 8
    }
    put(
      cache,
      id,
      at,
      k,
      Math.floor(random() * 10) % 6,
      random() < 0.3 ? SLAB : CUBE,
      id % 16 === 3,
    )
  }
  return cache
}

/** The eyes of image `i`, centimetres: a flight in, a stop, a second view for a while, a jump, a walk back. */
function flight(i: number): Vec3[] {
  const walk: Vec3 = [-15000 + i * 120, 170, Math.sin(i / 9) * 2000]
  if (i < 60) return [walk]
  if (i < 70) return [[-7800, 170, 0]]
  if (i < 100) return [walk, [5000, 300, -5000]]
  if (i < 110) return [[12000, 170, 12000]]
  return [[12000 - (i - 110) * 300, 170, 12000 - (i - 110) * 200]]
}

/** A play of `flight`, translucent placements wanted for a while, changes now and then. */
const FLIGHT: Play = {
  view: (i) => ({
    origins: flight(i),
    orthographic: false,
    reach: 9000,
    addTranslucent: i >= 40 && i < 80,
  }),
  settings: () => settings,
  before: (i, cache) => {
    if (i === 50) removePlacement(cache, 5)
    if (i === 55) put(cache, 5, [-70, 1, 3], 4)
    if (i >= 80 && i < 90) put(cache, 9, [-60 + i, 1, 0], 3)
  },
}

test('the flat cull and the plan decide as the full walk, image after image, on worlds of several seeds', () => {
  for (const seed of [1, 2, 7, 11]) sameDecisions(() => world(seed, 260), 150, FLIGHT)
})

test('a scene with no placement, and one with a single placement, decide as the full walk', () => {
  sameDecisions(() => world(3, 0), 40, FLIGHT)
  sameDecisions(() => world(3, 1), 150, FLIGHT)
})

const doubles = new Float64Array(1)
const bits = new BigInt64Array(doubles.buffer)
/** The double after `x` toward +Infinity: `x` a finite number off zero. */
function nextUp(x: number) {
  doubles[0] = x
  bits[0] += x > 0 ? 1n : -1n
  return doubles[0]
}

/** The eye's coordinate on the x axis, west of the placement whose box starts at `start`, where the full walk's
 *  verdict on it turns: the last coordinate it says `wants` at, found double by double. */
function turnAt(placement: Placement, start: number, reach: number, addTranslucent: boolean) {
  const limits = imprintLimits(settings, false, reach)
  const says = (x: number) => wantsImprints(placement, start - x, limits, addTranslucent)
  let near = start - 1,
    far = start - 1e7
  assert.ok(says(near) && !says(far))
  while (nextUp(far) < near) {
    const mid = 0.5 * (near + far)
    if (says(mid)) near = mid
    else far = mid
  }
  return near
}

test('a placement whose eye stands at its verdict turn, and an ulp either side, is given and robbed of its imprints as the full walk does', () => {
  // A cube far from where its resolution turns; a lamp, its least resolution 1; a wide slab, past the reach first.
  const cases = [
    { k: 1, kind: 0, imprints: CUBE, reach: 60000 },
    { k: 1, kind: 1, imprints: CUBE, reach: 60000 },
    { k: 40, kind: 0, imprints: SLAB, reach: 3000 },
    { k: 2, kind: 2, imprints: CUBE, reach: 60000 },
  ]
  for (const { k, kind, imprints, reach } of cases) {
    const probe = createSurfaceAtlas(settings)
    put(probe, 0, [0, 0, 0], k, kind, imprints)
    const placement = probe.placements.get(0)!
    const start = placement.bounds[0]
    const turn = turnAt(placement, start, reach, kind === 2)
    const after = nextUp(turn)
    const before = -nextUp(-turn)
    const steps = [turn, after, turn, before, after, before, turn, after, after, turn]
    const centre = 0.5 * (placement.bounds[1] + placement.bounds[4])
    let robbed = 0
    sameDecisions(
      () => {
        const cache = createSurfaceAtlas(settings)
        put(cache, 0, [0, 0, 0], k, kind, imprints)
        return cache
      },
      steps.length * 3,
      {
        view: (i) => ({
          origins: [
            [steps[i % steps.length], centre, 0.5 * (placement.bounds[2] + placement.bounds[5])],
          ],
          orthographic: false,
          reach,
          addTranslucent: kind === 2,
        }),
        settings: () => settings,
        before: (_, cache) => {
          if (cache.culling.table.flags[0] & VISIBLE) robbed++
        },
      },
    )
    assert.ok(robbed > 0, 'the placement had its imprints at the turn')
  }
})

test('the rows hold the placements as they stand: made, moved, given imprints, robbed of them, removed', () => {
  const cache = world(5, 120)
  for (let i = 0; i < 40; i++) {
    if (i % 5 === 0) removePlacement(cache, i)
    if (i % 7 === 0) put(cache, 200 + i, [i, 1, -i], 2)
    if (i % 3 === 0) put(cache, 30 + i, [i * 2, 0, 5], 1 + i / 10)
    updateSurfaceAtlas(cache, settings, {
      origins: flight(i * 3),
      orthographic: false,
      reach: 9000,
    })
  }
  const { boxes, extents, orders, flags } = cache.culling.table
  for (let id = 0; id < flags.length; id++) {
    const placement = cache.placements.get(id)
    if (!placement) {
      assert.equal(flags[id], 0, `the row of ${id}, removed or never made`)
      continue
    }
    assert.deepEqual(Array.from(boxes.subarray(6 * id, 6 * id + 6)), Array.from(placement.bounds))
    assert.equal(extents[id], placement.extentMax)
    assert.equal(orders[id], placement.order)
    assert.equal(flags[id], groupFlags(placement) | (placement.visible ? VISIBLE : 0))
  }
  assert.ok(
    flags.some((flag) => flag & VISIBLE) &&
      flags.some((flag) => flag & GROUP_FLAGS.placed && !(flag & VISIBLE)),
  )
  assert.ok(
    flags.some((flag) => flag & GROUP_FLAGS.placed && !(flag & GROUP_FLAGS.validMeshImprints)),
    'a sheared placement refused its imprints',
  )
})

/** What the rays asked of `cache` at image `i`: a page one level finer than its coarsest of a few imprints in the atlas,
 *  each hit five times. */
function finerPages(cache: SurfaceAtlas, i: number): Feedback {
  const words = new Uint32Array(64)
  let count = 0
  for (let index = i % 5; index < cache.imprints.length && count < 31; index += 5) {
    if (!cache.imprints.has(index)) continue
    const { minResLevel, maxResLevel } = cache.imprints.at(index)
    if (minResLevel > maxResLevel || minResLevel >= 11) continue
    count++
    words[2 * count] = index | ((minResLevel + 1) << 24)
    words[2 * count + 1] = 5 << 16
  }
  words[0] = count
  return { words, capacity: 32, bufferSize: 2000 }
}

test('an image grows no list of the cull or the law once they hold the most it lists, nor makes one', () => {
  const cache = world(9, 300)
  const image = (i: number) =>
    updateSurfaceAtlas(cache, settings, {
      origins: flight(i % 140),
      orthographic: false,
      reach: 9000,
      feedback: finerPages(cache, i),
    })
  const lists = () => {
    const { culling, law } = cache
    return [
      culling.adds.list,
      culling.removes.list,
      culling.due.list,
      culling.sorting,
      culling.nearest,
      culling.table.boxes,
      culling.table.flags,
      culling.table.distances,
      law.due.list,
      law.requests,
      law.hide.list,
      law.finer,
    ]
  }
  // The waiting mesh imprints' two lists, the one read and the one written, change places each image.
  const waiting = () => new Set([cache.law.waiting, cache.law.next])
  // Three passes of the flight grow the lists to the most it lists; a fourth lists no more.
  for (let i = 0; i < 420; i++) image(i)
  const held = lists()
  const lengths = held.map((list) => list.length)
  const pair = waiting()
  const served = cache.law.served
  // The finer pages' requests are held objects, written again: none made by an image of the fourth pass.
  const requests = cache.law.finer.slice()
  let finer = 0
  for (let i = 420; i < 560; i++) {
    image(i)
    finer += cache.stats.hiResPagesToAdd
    assert.deepEqual(waiting(), pair, 'the waiting lists are the ones held')
    assert.equal(cache.law.served, served, 'the served list is the one held')
  }
  assert.ok(finer > 0, 'the rays asked for finer pages')
  assert.ok(requests.length > 0)
  cache.law.finer.forEach((request, at) =>
    assert.equal(request, requests[at], `the finer page request ${at} is the one held`),
  )
  lists().forEach((list, at) => {
    assert.equal(list, held[at], `list ${at} is the one held`)
    assert.equal(list.length, lengths[at], `list ${at} keeps its room`)
  })
})
