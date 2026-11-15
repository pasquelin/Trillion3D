// The loop's own account of the device (`deviceAccount.ts`): when each image ends by the pace's
// costs, how late the device's answers come past that end — seen at ticks the browser gave on
// time —, and the images the device runs at a tick — those whose end is to come, or every one
// awaited where the oldest, its GPU time not read, is awaited past its end by more than answers
// come; and whether a frame begun at a tick would wait behind them and be late (`drains`).
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createDeviceAccount,
  deviceTimed,
  deviceTook,
  drains,
  readDevice,
  saturated,
  type DeviceAccount,
} from './deviceAccount.ts'

/** A refresh of 120 Hz, ms. */
const P = 1000 / 120
/** The round of an image the GPU timer never reads. */
const UNTIMED = Number.NaN
/** The pace's costs: 1.7 ms of script read high, 16.1 ms of GPU on average and 16.3 high — an image
 *  ends 18 ms after its frame's tick on an idle device —, nothing read of the device's own time
 *  between two images. */
const COSTS = { cpu: 1.7, gpu: 16.3, gpuMean: 16.1, untimed: Number.NaN }

/** An image begun at tick `k` on an idle device, its answer come by tick `k + answered`: the
 *  account read at each tick from `k + 1` on, the images it says the device runs at each. */
function image(a: DeviceAccount, k: number, answered: number, costs = COSTS, spaced = true) {
  deviceTook(a, k * P, UNTIMED, false, false)
  const running: number[] = []
  for (let t = k + 1; t <= k + answered; t++) {
    readDevice(a, t < k + answered ? 1 : 0, t * P, P, spaced, costs)
    running.push(a.running)
  }
  return running
}

/** Four images whose answers were last seen still to come 7 ms past their ends (the tick three
 *  refreshes on, 25 ms after the tick, the end 18 ms after it): the answers' lateness, 7 ms. */
function sevenLate() {
  const a = createDeviceAccount()
  for (let i = 0; i < 4; i++)
    assert.deepEqual(image(a, 4 * i, 4), [1, 1, 1, 0], 'under four answers, the answers alone')
  assert.ok(Math.abs(a.lateness - 7) < 1e-9, `the answers' lateness ${a.lateness}`)
  return a
}

test('an image is on the device till its end by the account, on its way while its answer is no later than answers come, and on the device again past that: the device behind the account', () => {
  const a = sevenLate()
  assert.deepEqual(image(a, 16, 4), [1, 1, 0, 0], 'awaited 7 ms past its end: on its way')
  assert.deepEqual(image(a, 20, 5), [1, 1, 0, 1, 0], 'awaited 15.3 ms past it: on the device')
})

test("an answer awaited past the answers' lateness by less than the clock's step is on its way", () => {
  const a = sevenLate()
  // Its script read 3 µs shorter: awaited 7.003 ms past its end, within the clock's step (5 µs on
  // an isolated page, 100 µs else).
  assert.deepEqual(image(a, 16, 4, { ...COSTS, cpu: 1.697 }), [1, 1, 0, 0])
})

test("the answers' lateness is the fourth latest of the last 128: three answers late as a device behind makes them move nothing, a fourth does, and they leave", () => {
  const a = sevenLate()
  // Answers last seen awaited five refreshes on: 41.7 − 18 = 23.7 ms past their ends.
  for (let i = 0; i < 3; i++) image(a, 16 + 6 * i, 6)
  assert.ok(Math.abs(a.lateness - 7) < 1e-9, 'three late answers move nothing')
  image(a, 34, 6)
  assert.ok(Math.abs(a.lateness - (5 * P - 18)) < 1e-9, 'a fourth does')
  for (let i = 0; i < 128; i++) image(a, 40 + 4 * i, 4)
  assert.ok(Math.abs(a.lateness - 7) < 1e-9, 'gone once 128 answers came after them')
})

test('an image whose cost the pace spaces nothing on is on the device till its answer, as the answers say', () => {
  const a = sevenLate()
  assert.deepEqual(image(a, 16, 4, COSTS, false), [1, 1, 1, 0], 'the pace at every refresh')
  assert.deepEqual(image(a, 20, 4, { ...COSTS, gpuMean: 0 }), [1, 1, 1, 0], 'no GPU time read')
})

test('an image taken while the one before is awaited begins once the device ran that one by its mean, and its answer files no lateness: the queue is in it', () => {
  const a = sevenLate()
  for (let base = 20; base < 60; base += 10) {
    // A at `base`, B a refresh later while A is awaited: B begins 17.8 ms after `base`, ends 34.1.
    deviceTook(a, base * P, UNTIMED, false, false)
    readDevice(a, 1, (base + 1) * P, P, true, COSTS)
    deviceTook(a, (base + 1) * P, UNTIMED, true, false)
    for (let t = base + 2; t <= base + 3; t++) readDevice(a, 2, t * P, P, true, COSTS)
    readDevice(a, 1, (base + 4) * P, P, true, COSTS)
    assert.equal(a.running, 1, 'B runs at 33.3 ms: it ends at 34.1, not at 26.3')
    // B's answer last seen awaited 24.2 ms past its end, as a device behind would make it.
    for (let t = base + 5; t <= base + 7; t++) readDevice(a, 1, t * P, P, true, COSTS)
    readDevice(a, 0, (base + 8) * P, P, true, COSTS)
  }
  assert.ok(Math.abs(a.lateness - 7) < 1e-9, `the answers' lateness ${a.lateness}`)
})

test('an image queued behind the one before begins once the device ran that one by its mean and its own time between two images: a run of queued images is not placed early, each one more', () => {
  const a = sevenLate(),
    costs = { ...COSTS, untimed: 1.9 },
    // An image's end, ms past tick 20.
    end = (k: number) => a.ends[k % a.ends.length] - 20 * P
  // A at tick 20 on an idle device, ends 18 ms on; B taken a refresh later while A is awaited, C a
  // refresh after B: B begins 1.9 ms past A's mean, at 19.7, and ends at 36; C begins at 37.7 and
  // ends at 54 — where the account began them at 17.8 and 33.9, 1.9 and 3.8 ms early.
  deviceTook(a, 20 * P, UNTIMED, false, false)
  readDevice(a, 1, 21 * P, P, true, costs)
  deviceTook(a, 21 * P, UNTIMED, true, false)
  readDevice(a, 2, 22 * P, P, true, costs)
  deviceTook(a, 22 * P, UNTIMED, true, false)
  readDevice(a, 3, 23 * P, P, true, costs)
  assert.ok(Math.abs(end(a.took - 3) - 18) < 1e-9, `A ends ${end(a.took - 3)} ms on`)
  assert.ok(Math.abs(end(a.took - 2) - 36) < 1e-9, `B ends ${end(a.took - 2)} ms on`)
  assert.ok(Math.abs(end(a.took - 1) - 54) < 1e-9, `C ends ${end(a.took - 1)} ms on`)
})

test('an answer seen awaited at a tick the browser gave a refresh late files no lateness from it: the main thread held that tick, and the answers with it', () => {
  const a = createDeviceAccount()
  for (let i = 0; i < 4; i++) {
    // Seen awaited one and two refreshes on, then at the fourth, the third never given; answered
    // at the fifth.
    const k = 6 * i
    deviceTook(a, k * P, UNTIMED, false, false)
    for (const t of [k + 1, k + 2, k + 4]) readDevice(a, 1, t * P, P, true, COSTS)
    readDevice(a, 0, (k + 5) * P, P, true, COSTS)
  }
  assert.ok(Math.abs(a.lateness - (2 * P - 18)) < 1e-9, `seen at the second: ${a.lateness}`)
})

test("the answers' lateness is read of the last two seconds: one no answer files again leaves it, the answers alone then", () => {
  const a = sevenLate()
  // 2.1 s of ticks with nothing awaited: no answer filed.
  for (let t = 17; t <= 17 + 252; t++) readDevice(a, 0, t * P, P, true, COSTS)
  assert.equal(a.lateness, -Infinity, 'the four lags filed 2 s ago leave')
  assert.deepEqual(image(a, 270, 4), [1, 1, 1, 0], 'an answer past its end: the device behind')
})

test("an answer no tick saw awaited files nothing: 128 of them leave the answers' lateness as it was", () => {
  const a = sevenLate()
  // Each answered before the tick after its own: never seen still to come, no lag of its own.
  for (let t = 17; t < 17 + 128; t++) {
    deviceTook(a, t * P, UNTIMED, false, false)
    readDevice(a, 0, (t + 1) * P, P, true, COSTS)
  }
  assert.ok(Math.abs(a.lateness - 7) < 1e-9, `the answers' lateness ${a.lateness}`)
})

test('an image the GPU timer read running past its end moves it and the images behind it on, at once: one still awaited past its old end is on the device', () => {
  const a = sevenLate()
  // A at tick 20, round 10, ends 18 ms on; B at 22, queued behind A, ends 34.7 ms past A's tick.
  deviceTook(a, 20 * P, 10, false, false)
  readDevice(a, 1, 21 * P, P, true, COSTS)
  readDevice(a, 1, 22 * P, P, true, COSTS)
  deviceTook(a, 22 * P, 11, true, false)
  readDevice(a, 2, 23 * P, P, true, COSTS)
  // The timer: A ran 24.3 ms, 8 past its high 16.3; B's end moves 8 ms on, to 42.7.
  deviceTimed(a, 10, 24.3)
  readDevice(a, 1, 24 * P, P, true, COSTS)
  readDevice(a, 1, 25 * P, P, true, COSTS)
  assert.equal(a.running, 1, 'B on the device at 41.7 ms past A’s tick, 7 past its old end')
  const ends = Array.from(a.ends)
  deviceTimed(a, 11, 1)
  assert.deepEqual(Array.from(a.ends), ends, 'a reading under the high one moves no end')
})

test('an image queued behind a run the account does not know begins at its own ready, unfiled: answers on the ticks behind unspaced first images leave one image on the device at 60 Hz, not two', () => {
  const a = createDeviceAccount(),
    period = 1000 / 60,
    costs = { ...COSTS, gpu: 16.1 },
    running: number[] = []
  for (let t = 0; t < 16; t++) {
    // Image k ends 17.8 ms on, answered half a millisecond past the tick after: awaited at k + 2.
    // Images 0 and 1 placed while the pace spaces nothing; each taken behind one awaited.
    const awaited = Math.min(t, 2)
    readDevice(a, awaited, t * period, period, t >= 3, costs)
    if (t >= 10) running.push(a.running)
    deviceTook(a, t * period, UNTIMED, awaited > 0, false)
  }
  assert.deepEqual(running, [1, 1, 1, 1, 1, 1], 'the image before ended by the account, on its way')
  assert.ok(Math.abs(a.lateness - (2 * period - 17.8)) < 1e-9, `lateness ${a.lateness}`)
})

test('a part held for its slot and sent at a later tick is on the device from that tick, its script long run; a frame’s own submit after its script read high', () => {
  const a = sevenLate(),
    // A frame of 7.2 ms of script read high, 4 ms of GPU.
    costs = { ...COSTS, cpu: 7.2, gpu: 4, gpuMean: 4 }
  // Sent at its slot's tick 20: ends 4 ms on, run out by tick 21, its answer on its way.
  deviceTook(a, 20 * P, UNTIMED, false, true)
  readDevice(a, 1, 21 * P, P, true, costs)
  assert.equal(a.running, 0, 'ended 4.3 ms before the tick after its release')
  readDevice(a, 0, 22 * P, P, true, costs)
  // A frame's own submit at tick 22: its script first, ends 11.2 ms on, past tick 23.
  deviceTook(a, 22 * P, UNTIMED, false, false)
  readDevice(a, 1, 23 * P, P, true, costs)
  assert.equal(a.running, 1, 'its script read high, then its GPU time: still on the device')
})

test('an image the GPU timer read is on its way once its end passed, however late its answer, and no frame waits for it; one it did not read, awaited past its end by more than answers come, begins a spell its reading ends', () => {
  const a = sevenLate()
  // Read as placed, 16.3 ms: awaited 15.3 ms past its end at tick 24, its answer late.
  deviceTook(a, 20 * P, 7, false, false)
  readDevice(a, 1, 21 * P, P, true, COSTS)
  deviceTimed(a, 7, 16.3)
  for (let t = 22; t <= 24; t++) readDevice(a, 1, t * P, P, true, COSTS)
  assert.equal(a.running, 0, 'on its way')
  assert.equal(drains(a, 24 * P, 27 * P), false, 'a frame begun now ends 7 ms before its due')
  readDevice(a, 0, 25 * P, P, true, COSTS)
  // Not read: on the device, the answers alone say when it ran out.
  deviceTook(a, 30 * P, 8, false, false)
  for (let t = 31; t <= 34; t++) readDevice(a, 1, t * P, P, true, COSTS)
  assert.equal(a.running, 1, 'on the device')
  assert.equal(drains(a, 34 * P, 37 * P), true, 'the spell holds')
  // Its reading lands, 30 ms: it ended 31.7 ms past its tick, and the spell with the reading.
  deviceTimed(a, 8, 30)
  readDevice(a, 1, 35 * P, P, true, COSTS)
  assert.equal(a.running, 0, 'ended by the reading, its answer on its way')
  assert.equal(drains(a, 35 * P, 38 * P), false, 'a frame begun now is due at its slot')
  assert.equal(drains(a, 35 * P, 35 * P + 17), true, 'one due before its work ends is late')
})

test('images the account never took, or more than it keeps, are on the device till their answers', () => {
  const a = createDeviceAccount()
  readDevice(a, 2, 0, P, true, COSTS)
  assert.equal(a.running, 2, 'a count raised by no image the device took')
  // Nine images, each on an idle device by its tick, all but the last ended by the account at 30.
  const many = sevenLate()
  for (let i = 0; i < 9; i++) deviceTook(many, (20 + i) * P, UNTIMED, false, false)
  readDevice(many, 9, 30 * P, P, true, COSTS)
  assert.equal(many.running, 9, 'nine awaited, eight kept')
})

test('the device is saturated with two images on it by the account, or four answers awaited', () => {
  const at = (running: number, awaited: number) =>
    saturated({ ...createDeviceAccount(), running, awaited })
  assert.deepEqual(
    [at(1, 1), at(2, 2), at(1, 3), at(0, 4)],
    [false, true, false, true],
    'one on it, two, one with two on their way, none with four on their way',
  )
})
