// The eyes' odometer (`eyeTravel.ts`): never short of how far any eye moved between two readings, still while the
// eyes are; its epoch moves with other eyes or other limits; an answer held from a reading is passed as soon as the
// eyes may have travelled past its room; its watch gives back the answers it passed under their epoch.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SURFACE_ATLAS_RULES } from '../../contracts/surfaceAtlasOptions.ts'
import { resolveSettingsInto, type SettingValues } from '../../contracts/settingRules.ts'
import { lcgRandom } from '../../../../math/src/sequence/random.ts'
import { imprintLimits } from './imprintResolution.ts'
import type { Vec3 } from './imprintTypes.ts'
import {
  createEyeTravel,
  createWatch,
  followEyes,
  heldUntil,
  roomOf,
  type EyeTravel,
} from './eyeTravel.ts'

const settings = {} as SettingValues<typeof SURFACE_ATLAS_RULES>
resolveSettingsInto(SURFACE_ATLAS_RULES, {}, settings)
const limits = imprintLimits(settings, false, 20000)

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
  assert.equal(heldUntil(travel, roomOf(0)), reading)
  followEyes(travel, [[1, 2, 3 + 1e-9]], limits, false)
  assert.ok(travel.reading > reading, 'the least move reads a step')
  assert.equal(
    heldUntil(travel, Infinity),
    2 ** 52,
    'an answer no eye can change: held to the most the odometer reads, which it never passes',
  )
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

test('an eye that is not a point moves the epoch, on its image and on the next: a jump through it is never lost', () => {
  const travel = createEyeTravel()
  followEyes(travel, [[0, 0, 0]], limits, false)
  const first = travel.epoch
  followEyes(travel, [[Number.NaN, 0, 0]], limits, false)
  assert.equal(travel.epoch, first + 1, 'not a number')
  followEyes(travel, [[1e6, 0, 0]], limits, false)
  assert.equal(travel.epoch, first + 2, 'the eye after it')
  followEyes(travel, [[Infinity, 0, 0]], limits, false)
  assert.equal(travel.epoch, first + 3, 'not finite')
  assert.ok(Number.isFinite(travel.reading))
})

test('a reading that would pass the steps a double counts exactly moves the epoch and starts again from 0', () => {
  const travel = createEyeTravel()
  followEyes(travel, [[0, 0, 0]], limits, false)
  const first = travel.epoch
  followEyes(travel, [[1e30, 0, 0]], limits, false)
  assert.deepEqual([travel.epoch, travel.reading], [first + 1, 0], 'an eye too far to count on')
  followEyes(travel, [[0, 0, 0]], limits, false)
  assert.deepEqual([travel.epoch, travel.reading], [first + 2, 0], 'and back')
  travel.reading = 2 ** 52 - 10
  followEyes(travel, [[1, 0, 0]], limits, false)
  assert.deepEqual([travel.epoch, travel.reading], [first + 3, 0], 'a long travel')
  followEyes(travel, [[2, 0, 0]], limits, false)
  assert.equal(travel.epoch, first + 3, 'counted again from 0')
  assert.ok(travel.reading >= 1e5, 'a centimetre')
})

/** An odometer at `reading`, under the epoch `epoch`. */
const at = (reading: number, epoch = 1) => ({ reading, epoch }) as EyeTravel

test('the watch lists the answers the odometer passed under their epoch; under another, it gives all again', () => {
  const watch = createWatch()
  const listed: number[] = []
  const due = { add: (index: number) => listed.push(index) }
  assert.equal(watch.due(at(0), due), -1, 'a new epoch: all given again')
  ;[5, 1, 9, 3, 7, 20].forEach((until, index) => watch.arm(index, until))
  assert.ok(watch.due(at(6), due) >= 3)
  assert.deepEqual(
    listed.sort((a, b) => a - b),
    [0, 1, 3],
    'the passed, by the expiry queue',
  )
  watch.disarm(4)
  assert.equal(watch.due(at(8, 2), due), -1, 'another epoch')
  listed.length = 0
  watch.arm(0, 9)
  watch.arm(1, 30)
  assert.ok(watch.due(at(10, 2), due) >= 0)
  assert.deepEqual(listed, [0], 'the answers of before let go with their epoch')
})

test('an answer is held while the eyes travel within its room, and not a step of the odometer farther', () => {
  const travel = createEyeTravel()
  followEyes(travel, [[0, 0, 0]], limits, false)
  // A room that ends between two steps of the odometer, a tenth of a micrometre each.
  const room = 1.0000049
  const until = heldUntil(travel, room)
  followEyes(travel, [[1.000005, 0, 0]], limits, false)
  assert.ok(travel.reading > until, `an eye moved 1.000005 cm passed a room of ${room} cm`)
  assert.equal(
    heldUntil(travel, 1e300),
    2 ** 52,
    'a room past what the odometer counts: held to its most',
  )
})
