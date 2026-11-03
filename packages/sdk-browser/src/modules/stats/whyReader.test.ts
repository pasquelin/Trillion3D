// The `why` tab's tally: each image joined to its own time, a session reopened never mixed in.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WhyWindow } from '../../diagnostic/why/types.ts'
import { opening, timeImage, whyImage, whyWindow } from './stats.fixture.ts'
import { timeOf, whyReader } from './whyReader.ts'

test('images held on an answer that share one number each take their own time image', () => {
  const images = [whyImage(5, 'heldOnAnswer'), whyImage(5, 'heldOnAnswer'), whyImage(5)]
  const times = [
    timeImage(5, 'heldOnAnswer', 10),
    timeImage(5, 'heldOnAnswer', 20),
    timeImage(5, 'drawn', 30),
  ]
  assert.deepEqual(
    [0, 1, 2].map((at) => timeOf(images, at, times)?.gpuMs),
    [10, 20, 30],
  )
  assert.equal(timeOf([whyImage(6)], 0, times), null, 'a frame the time reader did not read')
})

test('a session opened again empties the tally and leaves out the window read across it', async () => {
  const world = {
    diagnostic: {
      sessions: 1,
      why: {
        open: async () => ({ read: () => window, close() {} }),
      },
    },
  }
  let window: WhyWindow = whyWindow([whyImage(40)])
  const reader = whyReader(world, 250)
  reader.keepOpen(0)
  await opening()
  reader.read(250, [timeImage(40, 'drawn', 8)])
  assert.equal(reader.tally().images.length, 1)
  world.diagnostic.sessions = 2
  window = whyWindow([whyImage(41), whyImage(0)])
  assert.equal(
    reader.read(500, [timeImage(41, 'drawn', 9)]),
    null,
    'read, and given to nothing: what the tally leaves out, no window kept holds',
  )
  assert.deepEqual(
    [reader.tally().images, reader.tally().times, reader.tally().frames],
    [[], [], null],
    'the window across the change is left out',
  )
  window = whyWindow([whyImage(1)])
  reader.read(750, [timeImage(1, 'drawn', 7)])
  assert.deepEqual(
    reader.tally().images.map(({ frame }) => frame),
    [1],
    'the next one is the new session alone',
  )
  assert.equal(reader.tally().times.length, 1)
  reader.stop()
})

test('a pause leaves out the next why window, as a session opened; a reader opened anew spans none', async () => {
  let window: WhyWindow | null = whyWindow([whyImage(40)])
  const world = { diagnostic: { why: { open: async () => ({ read: () => window, close() {} }) } } }
  const reader = whyReader(world, 250)
  reader.keepOpen(0)
  await opening()
  assert.equal(reader.read(250, null), window)
  reader.skip()
  window = whyWindow([whyImage(41), whyImage(42)])
  assert.equal(reader.read(30_000, null), null, 'the window across the pause given to nothing')
  assert.deepEqual(
    reader.tally().images.map(({ frame }) => frame),
    [40],
    'nor folded into the tally',
  )
  window = whyWindow([whyImage(43)])
  assert.equal(reader.read(30_250, null), window, 'the next one is read')
  reader.skip()
  reader.release()
  reader.keepOpen(31_000)
  await opening()
  assert.equal(reader.read(31_250, null), window, 'opened anew: its first window spans no pause')
  reader.stop()
})

test('the tally spans one opening of the reader: an idle close and an opening again start it anew, a release empties it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const window = whyWindow([whyImage(40)])
  const world = { diagnostic: { why: { open: async () => ({ read: () => window, close() {} }) } } }
  const reader = whyReader(world, 250)
  const read = async (now: number) => {
    reader.keepOpen(now)
    await opening()
    reader.read(now, null)
  }
  await read(0)
  await read(250)
  assert.deepEqual(
    [reader.tally().images.length, reader.tally().counts.main?.verdicts.drawn],
    [1, 1],
  )
  // The page hidden: no report keeps the reader open, and it closes on its own.
  t.mock.timers.tick(3000)
  assert.equal(reader.state(), 'closed')
  reader.keepOpen(60_000)
  assert.deepEqual(
    [reader.tally().images, reader.tally().counts, reader.tally().frames],
    [[], {}, null],
    'opened again: nothing read before the gap',
  )
  await opening()
  reader.read(60_250, null)
  assert.equal(reader.tally().images.length, 1)
  const held = reader.tally()
  held.frames = null
  held.progress = null
  reader.release()
  assert.deepEqual(
    [reader.tally().images, reader.tally().counts],
    [[], {}],
    'released: its counts and images let go too',
  )
  reader.stop()
})
