// The rounds of the work outside the images (`outside.ts`): one a main frame, held or drawn, so a
// still camera's frames are read as any, each admitted alone at the session's cadence and on its
// own readbacks, never refusing an image; each encoder holds a pair of timestamps of a ring till
// its buffer is submitted, timed in the round it is submitted in, however many a round makes; the
// timer makes nothing per round; the idle it corrects is an upper bound, never withheld for work
// nobody timed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { frameOf, openOutside, outside, sampledImage, timedSession } from './imageTimer.fixture.ts'
import { openTime } from '../window.ts'
import { disposeTiming } from '../../../frame/prepare/timing.ts'
import { destroyRetired } from '../../../gpu/core/frameRetire.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'

installGpuGlobals()

test('a still camera closes a round each frame: every frame is read, its work outside the images timed', async () => {
  const session = timedSession()
  const { rt, time } = session
  const reader = openTime(time)
  const run = rt.run as { frameVerdict: string }
  // Two images drawn, then forty frames held still, the tiles served on each.
  for (let k = 0; k < 43; k++) {
    run.frameVerdict = k < 2 ? 'drawn' : 'still'
    frameOf(rt, () => {
      if (k < 2) sampledImage(session, 20 * k + 10, 20 * k + 16)
      if (k < 42) outside(session, 20 * k + 1, 20 * k + 2)
    })
    await reader.flush()
  }
  const { images } = reader.read()!
  reader.close()
  assert.equal(images.length, 42, 'the 2 drawn frames and the 40 still ones, the last left')
  assert.ok(
    images.every(({ outsideMs }) => outsideMs === 1),
    'each frame its round',
  )
  assert.deepEqual(
    images.slice(1, 3).map(({ frame, gpuMs }) => [frame, gpuMs]),
    [
      [2, 6],
      [3, null],
    ],
  )
})

test('the idle is the gap at most: work nobody timed in it counts in, never withholds it', async () => {
  const session = timedSession()
  const { rt, time } = session
  // Made before the reader opened: the device's own, untimed wherever it is submitted.
  const untimed = openOutside(session, 17, 18)
  assert.equal(untimed.timed, false)
  const reader = openTime(time)
  frameOf(rt, () => {
    sampledImage(session, 10, 16)
    untimed.submit()
  })
  frameOf(rt, () => {
    outside(session, 20, 21)
    sampledImage(session, 30, 36)
  })
  await reader.flush()
  frameOf(rt) // the round of image 2 lands after it: its idle corrected
  await reader.flush()
  frameOf(rt)
  const { gpu } = reader.read()!
  reader.close()
  // Image 2's gap, 16 to 30 ms, less the 1 ms timed at 20: the 1 ms untimed at 17 counted in.
  assert.deepEqual([gpu.idleAtMost!.n, gpu.idleAtMost!.mean], [1, 13])
})

test('300 encoders of work outside the images in one round are all timed, each its own pass', async () => {
  const session = timedSession()
  const { rt, time } = session
  const reader = openTime(time)
  frameOf(rt, () => {
    for (let k = 0; k < 300; k++) assert.ok(outside(session, 10 + k * 0.2, 10.1 + k * 0.2))
  })
  frameOf(rt)
  await reader.flush()
  const { images, gpu } = reader.read()!
  reader.close()
  assert.ok(Math.abs(images[0].outsideMs! - 30) < 1e-6, '300 × 0.1 ms')
  assert.equal(gpu.stages.outside.passes['Trillion3D texture tiles'].mean.toFixed(6), '30.000000')
})

test('an encoder made in one round and submitted in the next is timed in that one, and disturbs no other; its round resolves each query once', async () => {
  const session = timedSession()
  const { f, rt, time } = session
  const reader = openTime(time)
  let late!: ReturnType<typeof openOutside>
  frameOf(rt, () => {
    late = openOutside(session, 3, 5, 'Trillion3D sky capture')
    outside(session, 1, 2)
  })
  frameOf(rt, () => {
    late.submit()
    outside(session, 6, 7)
  })
  await reader.flush()
  const resolves = f.resolves.length
  frameOf(rt) // the second round closes: pairs 0 and 2, the first's 1 between them
  const queries = f.resolves
    .slice(resolves)
    .flatMap(({ first, count }) => Array.from({ length: count }, (_, k) => first + k))
  assert.equal(new Set(queries).size, queries.length, 'no query resolved twice')
  await reader.flush()
  frameOf(rt)
  const { images, gpu } = reader.read()!
  reader.close()
  assert.deepEqual(
    images.map(({ outsideMs }) => outsideMs),
    [1, 3, 0],
    'the sky capture in the round that submitted it',
  )
  assert.equal(gpu.stages.outside.passes['Trillion3D sky capture'].n, 1)
})

test('the timer makes nothing per round, an encoder straggling into the next each; a dispose with a reader open gives its set back', async () => {
  const session = timedSession()
  const { f, rt, time, device } = session
  const reader = openTime(time)
  const made = () => [f.querySets.length, f.buffers.length]
  let late: ReturnType<typeof openOutside> | undefined,
    warm: number[] = []
  for (let k = 0; k < 24; k++) {
    frameOf(rt, () => {
      late?.submit()
      late = openOutside(session, 20 * k + 1, 20 * k + 2)
      outside(session, 20 * k + 3, 20 * k + 4)
    })
    await reader.flush()
    if (k === 3) warm = made()
  }
  assert.deepEqual(made(), warm, 'no query set nor buffer made past the first rounds')
  const [set] = rt.timing.outside!.state.resources!.sets
  disposeTiming(rt)
  destroyRetired(device)
  reader.close()
  assert.ok(f.destroyed.includes(set as never), 'the query set retired, then destroyed')
})

test('a round decides alone, at the cadence counted in main frames: a still stretch samples one round in every', async () => {
  const session = timedSession()
  const { rt, time } = session
  const reader = openTime(time, { every: 12 })
  ;(rt.run as { frameVerdict: string }).frameVerdict = 'still'
  // Sixty frames held still, their number moving on, the tiles served on each.
  for (let k = 0; k <= 60; k++) {
    frameOf(rt, () => outside(session, 20 * k + 1, 20 * k + 2))
    await reader.flush()
  }
  const { images } = reader.read()!
  reader.close()
  assert.equal(images.length, 60)
  assert.deepEqual(
    images.flatMap(({ frame, outsideMs }) => (outsideMs === null ? [] : [frame])),
    [1, 13, 25, 37, 49],
    'one round in twelve, never every round after the first held',
  )
})

test("busy readbacks refuse a round alone, the image its own alone: neither reads the other's", async () => {
  const session = timedSession()
  const { rt, time } = session
  const reader = openTime(time)
  const frame = (verdict: string, draw: () => void = () => {}) => {
    ;(rt.run as { frameVerdict: string }).frameVerdict = verdict
    frameOf(rt, draw)
  }
  const tiles = () => void outside(session, 1, 2)
  // Two rounds read back, no image: the third frame's round is refused, its image sampled.
  frame('still', tiles)
  frame('still', tiles)
  frame('drawn', () => {
    sampledImage(session, 10, 16)
    tiles()
  })
  await reader.flush()
  // Two images read back: the third is refused, its round admitted.
  frame('drawn', () => sampledImage(session, 20, 26))
  frame('drawn', () => sampledImage(session, 30, 36))
  frame('drawn', () => {
    sampledImage(session, 40, 46)
    tiles()
  })
  await reader.flush()
  frame('drawn') // the last round closes, its readback lands
  await reader.flush()
  const { images } = reader.read()!
  reader.close()
  assert.deepEqual(
    images.map(({ gpuMs, outsideMs }) => [gpuMs, outsideMs]),
    [
      [null, 1],
      [null, 1],
      [6, null],
      [6, 0],
      [6, 0],
      [null, 1],
    ],
  )
})

test('a disabled timer of the work outside the images refuses its rounds alone: unmeasured, the images sampled', async () => {
  const session = timedSession()
  const { rt, time } = session
  const reader = openTime(time)
  rt.timing.outside!.state.enabled = false
  for (let k = 0; k < 3; k++) {
    frameOf(rt, () => {
      outside(session, 20 * k + 1, 20 * k + 2)
      sampledImage(session, 20 * k + 10, 20 * k + 16)
    })
    await reader.flush()
  }
  const { images } = reader.read()!
  reader.close()
  assert.deepEqual(
    images.map(({ gpuMs, outsideMs }) => [gpuMs, outsideMs]),
    [
      [6, null],
      [6, null],
    ],
  )
})

test('a device that is no session handle takes no hook: its rounds unmeasured, never a measured 0', async () => {
  const session = timedSession({ bare: true })
  const { rt, time } = session
  const reader = openTime(time)
  for (let k = 0; k < 3; k++) {
    frameOf(rt, () => assert.equal(outside(session, 1, 2), false, "the device's own encoder"))
    await reader.flush()
  }
  const { images } = reader.read()!
  reader.close()
  assert.equal(rt.timing.outside, undefined, 'no round runs')
  assert.deepEqual(
    images.map(({ outsideMs }) => outsideMs),
    [null, null],
  )
})
