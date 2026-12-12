// A capture through a load that withholds the view's images from the screen (`withheld`): taken
// for no picture, the capture waiting through the load by the time since its first withheld image,
// told meanwhile and stopped when asked — a snap as a series —, refused by name past its limit;
// one withheld once it began kept as a record of no picture, on a grid of its own beside the
// cadence's. The canvas and its bitmaps are stand-ins: Node draws none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawnWorld, pictureStandIns, settle, shownIn } from './capture.fixture.ts'
import { series } from './series.ts'
import { snap } from './snap.ts'
import { pageTurns } from './pageTurns.fixture.ts'
import { LOAD_WAIT_MS } from './captureWatch.ts'

test('images withheld while a load blocks are no pictures: a series waits through them and takes the first images shown', async (t) => {
  pictureStandIns(t)
  const { world, draw } = drawnWorld()
  const running = series(world, { definition: 720, everyMs: 10, forMs: 40 }, () => null)
  await settle()
  // A view still loading draws its images and withholds them from the screen (`withheld`), then
  // shows them.
  for (let k = 0; k < 8; k++) {
    draw(k, k * 16, undefined, k < 4 ? 'withheld' : 'drawn')
    await settle()
  }
  const { index, zip } = await running
  assert.deepEqual(
    index.images.map((one) => [one.image, one.shown]),
    [
      [4, 'on the canvas'],
      [5, 'on the canvas'],
      [6, 'on the canvas'],
    ],
    'none of the withheld images, the series counted from the first shown',
  )
  assert.deepEqual(await shownIn(zip, index.images), ['#4', '#5', '#6'])
})

test('a load that never ends ends the capture by name past its own wait, told meanwhile as the load’s', async (t) => {
  pictureStandIns(t)
  const { world, draw } = drawnWorld()
  let now = 0
  t.mock.method(performance, 'now', () => now)
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const told: number[] = []
  const running = series(world, { definition: 720, everyMs: 10, forMs: 40 }, () => null, {
    loading: (sinceMs) => void told.push(sinceMs),
  })
  const refused = assert.rejects(running, /CAPTURE_LOADING/)
  await pageTurns()
  // Every image withheld, one a second: never a stall (images are drawn), never a first image.
  for (let second = 0; second * 1000 <= LOAD_WAIT_MS; second++) {
    draw(second, (now = second * 1000), undefined, 'withheld')
    await pageTurns()
    now += 1000
    t.mock.timers.tick(1000)
  }
  t.mock.timers.reset()
  await refused
  assert.ok(told.length > 0, 'the wait told as the load’s')
})

test('images withheld once the series has begun are kept as records with no picture, the index whole', async (t) => {
  pictureStandIns(t)
  const { world, draw } = drawnWorld()
  const running = series(world, { definition: 720, everyMs: 10, forMs: 80 }, () => null)
  await settle()
  for (let k = 0; k < 7; k++) {
    draw(k, k * 16, undefined, k === 2 || k === 3 ? 'withheld' : 'drawn')
    await settle()
  }
  const { index } = await running
  assert.deepEqual(
    index.images.map((one) => one.image),
    [0, 1, 2, 3, 4],
    'no image of the series left out',
  )
  assert.deepEqual(
    index.images.map((one) => one.shown !== 'on the canvas'),
    [false, false, true, true, false],
  )
})

test('a load is waited for by the time since its first withheld image, however late the watch’s steps come', async (t) => {
  pictureStandIns(t)
  const { world, draw } = drawnWorld()
  let now = 0
  t.mock.method(performance, 'now', () => now)
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const told: number[] = [],
    stop = new AbortController()
  let refusal: unknown = null
  const running = series(world, { definition: 720, everyMs: 10, forMs: 40 }, () => null, {
    signal: stop.signal,
    loading: (sinceMs) => void told.push(sinceMs),
  }).catch((error: unknown) => void (refusal = error))
  await pageTurns()
  draw(0, 0, undefined, 'withheld')
  await pageTurns()
  // A page whose timers were held back: its next step comes past the load's limit.
  now = LOAD_WAIT_MS + 1000
  draw(1, now, undefined, 'withheld')
  await pageTurns()
  t.mock.timers.tick(1000)
  await pageTurns()
  assert.deepEqual(told, [LOAD_WAIT_MS + 1000], 'the time waited, not the steps counted')
  assert.match(String(refusal), /CAPTURE_LOADING/)
  stop.abort()
  t.mock.timers.reset()
  await running
})

test('a snap tells the load it waits through, and stops when asked, refused with that reason', async (t) => {
  pictureStandIns(t)
  const { world, draw } = drawnWorld()
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const told: number[] = [],
    stop = new AbortController()
  const snapped = snap(world, 720, () => null, {
    signal: stop.signal,
    loading: (sinceMs) => void told.push(sinceMs),
  })
  const refused = assert.rejects(snapped, (error) => error === stop.signal.reason)
  await pageTurns()
  draw(0, 0, undefined, 'withheld')
  await pageTurns()
  t.mock.timers.tick(1000)
  assert.equal(told.length, 1, 'the load told')
  stop.abort()
  t.mock.timers.reset()
  await refused
})

test('an image withheld once a series has begun takes no step of its cadence: the first image shown after is taken at once', async (t) => {
  pictureStandIns(t)
  const { world, draw } = drawnWorld()
  const running = series(world, { definition: 720, everyMs: 100, forMs: 130 }, () => null)
  await settle()
  const frames = [
    [0, 0, 'drawn'],
    [1, 50, 'drawn'],
    [2, 100, 'withheld'],
    [3, 108, 'withheld'],
    [4, 116, 'drawn'],
    [5, 140, 'drawn'],
  ] as const
  for (const [image, atMs, verdict] of frames) {
    draw(image, atMs, undefined, verdict)
    await settle()
  }
  const { index } = await running
  assert.deepEqual(
    index.images.map((one) => [one.image, one.shown]),
    [
      [0, 'on the canvas'],
      [2, 'never on the canvas'],
      [4, 'on the canvas'],
    ],
    'one withheld record a step, image 4 taken though it falls in the step of image 2',
  )
})

test('a snap says its images ended once it took its image, while its zip is still being made', async (t) => {
  pictureStandIns(t)
  const { world, draw } = drawnWorld()
  let ended = 0
  const snapped = snap(world, 720, () => null, { ended: () => void ended++ })
  await settle()
  draw(0, 0)
  await snapped
  assert.equal(ended, 1, 'told once')
})
