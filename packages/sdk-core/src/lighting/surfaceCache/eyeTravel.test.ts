// The eyes' odometer (`eyeTravel.ts`): never short of how far any eye moved between two readings, still while the
// eyes are; its epoch moves with other eyes or other limits; its watch gives back the answers it passed, and those
// alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SURFACE_CACHE_RULES } from '../../contracts/surfaceCacheOptions.ts'
import { resolveSettingsInto, type SettingValues } from '../../contracts/settingRules.ts'
import { lcgRandom } from '../../../../math/src/sequence/random.ts'
import { cardLimits } from './cardResolution.ts'
import type { Vec3 } from './cardTypes.ts'
import {
  createEyeTravel,
  createWatch,
  followEyes,
  heldUntil,
  roomOf,
  type Watched,
} from './eyeTravel.ts'

const settings = {} as SettingValues<typeof SURFACE_CACHE_RULES>
resolveSettingsInto(SURFACE_CACHE_RULES, {}, settings)
const limits = cardLimits(settings, false, 20000)

test('an answer held from a reading stands for any eye that stays within its room, whatever the path', () => {
  const random = lcgRandom(5)
  for (let run = 0; run < 50; run++) {
    const travel = createEyeTravel()
    const count = 1 + (run % 2)
    const eyes: Vec3[][] = []
    const readings: number[] = []
    let eye = Array.from({ length: count }, (): Vec3 => [
      random() * 1e6,
      random() * 1e3,
      random() * 1e6,
    ])
    for (let image = 0; image < 200; image++) {
      // Steps from a hundredth of a micrometre to ten metres, some images still.
      const step = image % 7 === 0 ? 0 : 10 ** (random() * 9 - 6)
      eye = eye.map(([x, y, z]): Vec3 => [
        x + (random() - 0.5) * step,
        y + (random() - 0.5) * step,
        z,
      ])
      followEyes(travel, eye, limits, false)
      eyes.push(eye)
      readings.push(travel.reading)
    }
    for (let from = 0; from < 200; from += 13) {
      const room = random() * 50
      travel.reading = readings[from]
      const until = heldUntil(travel, room)
      for (let to = from; to < 200 && readings[to] <= until; to++)
        for (let e = 0; e < count; e++) {
          const [a, b] = [eyes[from][e], eyes[to][e]]
          const moved = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
          assert.ok(moved <= room, `run ${run}: ${moved} past ${room} from ${from} to ${to}`)
        }
    }
  }
})

test('a still eye reads no step; a room left of none holds while it is still', () => {
  const travel = createEyeTravel()
  followEyes(travel, [[1, 2, 3]], limits, false)
  const reading = travel.reading
  followEyes(travel, [[1, 2, 3]], limits, false)
  assert.equal(travel.reading, reading)
  assert.equal(heldUntil(travel, roomOf(0, 10)), reading)
  followEyes(travel, [[1, 2, 3 + 1e-9]], limits, false)
  assert.ok(travel.reading > reading, 'the least move reads a step')
  assert.equal(heldUntil(travel, Infinity), Infinity, 'an answer no eye can change')
})

test('other eyes, other limits or the translucent placements wanted move the epoch, and only they', () => {
  const travel = createEyeTravel()
  followEyes(travel, [[0, 0, 0]], limits, false)
  const first = travel.epoch
  followEyes(travel, [[5, 0, 0]], limits, false)
  assert.equal(travel.epoch, first, 'a move')
  followEyes(
    travel,
    [
      [5, 0, 0],
      [9, 0, 0],
    ],
    limits,
    false,
  )
  assert.equal(travel.epoch, first + 1, 'one eye more')
  followEyes(travel, [[5, 0, 0]], limits, false)
  assert.equal(travel.epoch, first + 2, 'one eye less')
  followEyes(travel, [[5, 0, 0]], limits, true)
  assert.equal(travel.epoch, first + 3, 'the translucent placements wanted')
  for (const key of Object.keys(limits) as (keyof typeof limits)[]) {
    const before = travel.epoch
    followEyes(travel, [[5, 0, 0]], { ...limits, [key]: limits[key] + 1 }, true)
    assert.equal(travel.epoch, before + 1, key)
    followEyes(travel, [[5, 0, 0]], limits, true)
  }
})

test('the watch gives back the answers the odometer passed, by their reading, and those alone', () => {
  const watch = createWatch<Watched & { name: number }>()
  const items = [5, 1, 9, 3, 7].map((until, name) => ({ until: 0, watchAt: -1, name }))
  items.forEach((item, at) => watch.arm(item, [5, 1, 9, 3, 7][at]))
  watch.arm(items[2], 2)
  watch.disarm(items[4])
  assert.equal(items[4].watchAt, -1)
  const passed: number[] = []
  for (let item = watch.passed(6); item; item = watch.passed(6)) passed.push(item.name)
  assert.deepEqual(passed, [1, 2, 3, 0], 'by their reading, the one moved to 2 among them')
  assert.equal(watch.size, 0)
  assert.ok(items.every((item) => item.watchAt === -1))
  watch.arm(items[0], 6)
  assert.equal(watch.passed(6), undefined, 'held until the reading itself')
  watch.clear()
  assert.equal(items[0].watchAt, -1)
})
