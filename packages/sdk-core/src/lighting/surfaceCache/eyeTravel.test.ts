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
  type EyeTravel,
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

test('the watch lists the answers the odometer passed, and those alone; most of them at once, all given again', () => {
  const watch = createWatch()
  const listed: number[] = []
  const due = { add: (index: number) => listed.push(index) }
  assert.equal(watch.due(at(0), due), true, 'a new epoch: all given again')
  ;[5, 1, 9, 3, 7, 20, 30, 40, 50, 60].forEach((until, index) => watch.arm(index, until))
  watch.arm(2, 2)
  watch.disarm(4)
  assert.equal(watch.due(at(6), due), false)
  assert.deepEqual(
    listed.sort((a, b) => a - b),
    [0, 1, 2, 3],
    'the one moved to 2 among them, the one let go not',
  )
  listed.length = 0
  assert.equal(watch.due(at(6), due), false)
  assert.deepEqual(listed, [], 'each passed once')
  watch.arm(0, 6)
  assert.equal(watch.due(at(6), due), false)
  assert.deepEqual(listed, [], 'held until the reading itself')
  assert.equal(watch.due(at(45), due), true, 'four of six passed: all given again')
  assert.deepEqual(listed, [])
  watch.arm(3, 50)
  assert.equal(watch.due(at(40, 2), due), true, 'another epoch')
})

test('the watch lists what a scan of every reading held lists, at every image, its readings up to the most', () => {
  const random = lcgRandom(11)
  const watch = createWatch()
  /** The readings held by index, `Infinity` where none: what the watch must answer, read by a plain scan. */
  const held = new Float64Array(300).fill(Infinity)
  const listed = new Set<number>()
  const due = { add: (index: number) => listed.add(index) }
  let epoch = 1,
    reading = 0,
    jumps = 0,
    passes = 0,
    fresh = true
  for (let image = 0; image < 4000; image++) {
    if (random() < 0.002) {
      epoch++
      reading = 0
      fresh = true
    } else {
      const scale = 2 ** Math.floor(random() * 52)
      reading = Math.min(reading + Math.floor(random() * scale) * (random() < 0.3 ? 0 : 1), 2 ** 52)
    }
    let passed = 0,
      kept = 0
    for (const until of held)
      if (until < reading) passed++
      else if (until < Infinity) kept++
    listed.clear()
    const all = watch.due(at(reading, epoch), due)
    if (all) {
      assert.ok(
        fresh || passed > kept,
        `image ${image}: ${passed} passed, ${kept} kept, all given again`,
      )
      if (!fresh) jumps++
      fresh = false
      held.fill(Infinity)
      assert.equal(listed.size, 0, 'all given again: none listed')
    } else {
      assert.ok(passed <= kept, `image ${image}: ${passed} passed, ${kept} kept, not given again`)
      for (let index = 0; index < held.length; index++) {
        assert.equal(listed.has(index), held[index] < reading, `image ${image}: index ${index}`)
        if (held[index] < reading) held[index] = Infinity
      }
      if (passed > 0) passes++
    }
    for (let k = Math.floor(random() * 40); k > 0; k--) {
      const index = Math.floor(random() * held.length)
      if (random() < 0.2) {
        watch.disarm(index)
        held[index] = Infinity
      } else {
        const room =
          random() < 0.05 ? Infinity : Math.floor(random() * 2 ** Math.floor(random() * 54))
        watch.arm(index, reading + room)
        // One past the most the odometer reads is held until the most; one held for ever, not held.
        held[index] = room === Infinity ? Infinity : Math.min(reading + room, 2 ** 52)
      }
    }
  }
  assert.ok(jumps > 10 && passes > 500, `${jumps} images all given again, ${passes} listing`)
})
