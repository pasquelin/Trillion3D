// What the surface cache's walks cost against the full walk they replaced (`fullWalk.fixture.ts`), image by image in
// one process, on a world of 48 000 placements whose atlas is too small for its cards: the image a jump of the eye
// starts costs no more than the full walk, within the noise of one process (a quarter) — every answer is given again
// in one walk, not taken out one by one —, and
// a still image and a walking eye keep their gain.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SURFACE_CACHE_RULES } from '../../contracts/surfaceCacheOptions.ts'
import { resolveSettingsInto, type SettingValues } from '../../contracts/settingRules.ts'
import { lcgRandom } from '../../../../math/src/sequence/random.ts'
import { meshCardsFromBounds } from './boundsCards.ts'
import type { Vec3 } from './cardTypes.ts'
import { wholeImage } from './fullWalk.fixture.ts'
import { setPlacement } from './placements.ts'
import { createSurfaceCache } from './state.ts'
import { updateSurfaceCache } from './update.ts'

const settings = {} as SettingValues<typeof SURFACE_CACHE_RULES>
resolveSettingsInto(SURFACE_CACHE_RULES, { surfaceCacheAtlasSize: 1024 }, settings)
const BOX = meshCardsFromBounds(0, [-0.5, -0.5, -0.5, 0.5, 0.5, 0.5])
const PLATE = meshCardsFromBounds(1, [-2, -0.05, -2, 2, 0.05, 2])

/** 48 000 boxes and plates of 1 to 12 metres over 1 600 metres. */
function world() {
  const random = lcgRandom(7)
  const cache = createSurfaceCache(settings)
  for (let id = 0; id < 48000; id++) {
    const [k, x, y, z] = [
      1 + random() * 11,
      (random() - 0.5) * 1600,
      random() * 6,
      (random() - 0.5) * 1600,
    ]
    setPlacement(cache, id, {
      world: [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, x, y, z, 1],
      cards: id % 5 === 0 ? PLATE : BOX,
      emissive: id % 41 === 0,
    })
  }
  return cache
}

/** The least of `values`: an image's cost with the least of what the rest of the machine took from it. */
const least = (values: number[]) => Math.min(...values)

test('a jump costs no more than the full walk; a still image and a walk keep their gain', () => {
  const [kept, whole] = [world(), world()]
  const times = { still: [[], []], jump: [[], []], walk: [[], []] } as Record<string, number[][]>
  /** One image of both caches at the eye `eye`, timed under `kind`, the side served first turned each image. */
  let turn = 0
  const image = (eye: Vec3, kind?: string) => {
    const view = { origins: [eye], orthographic: false, reach: 60000 }
    const sides = [
      () => updateSurfaceCache(kept, settings, view),
      () => wholeImage(whole, settings, view),
    ]
    for (const side of turn++ % 2 ? [1, 0] : [0, 1]) {
      const start = performance.now()
      sides[side]()
      if (kind) times[kind][side].push(performance.now() - start)
    }
  }
  for (let i = 0; i < 150; i++) image([0, 170, 0])
  const spots: Vec3[] = [
    [40000, 170, 40000],
    [-50000, 170, 20000],
    [0, 170, 0],
    [30000, 170, -60000],
  ]
  for (let round = 0; round < 8; round++) {
    const [x, y, z] = spots[round % spots.length]
    image([x, y, z], 'jump')
    for (let i = 1; i <= 10; i++) image([x + i * 30, y, z], 'walk')
    for (let i = 0; i < 4; i++) image([x + 300, y, z], i === 3 ? 'still' : undefined)
  }
  const ratio = (kind: string) => least(times[kind][0]) / least(times[kind][1])
  const [jump, walk, still] = [ratio('jump'), ratio('walk'), ratio('still')]
  assert.equal(kept.stats.lockedCardsToUpdate, whole.stats.lockedCardsToUpdate, 'the same requests')
  assert.ok(jump <= 1.25, `a jump: ${jump.toFixed(2)} of the full walk`)
  assert.ok(walk <= 0.5, `a walk: ${walk.toFixed(2)} of the full walk`)
  assert.ok(still <= 0.1, `a still image: ${still.toFixed(2)} of the full walk`)
  console.log(
    `walks against the full walk: jump ${jump.toFixed(2)}, walk ${walk.toFixed(2)}, still ${still.toFixed(3)}`,
  )
})
