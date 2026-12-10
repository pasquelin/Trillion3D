// Where a capture takes each image's picture: in the task that puts that image on the canvas — its
// frame's where it goes there with its frame or is drawn there by it, its slot's where it is paced
// —, paired with its record by its number and its world; none of an image not put there, its
// record saying whether it never will or did not while the capture ran; an image of no number
// pairs and passes none; nothing of a capture left hearing the canvas once it ended, nor following
// it or watching for a stall once its world refused its hook; an image withheld while a load
// blocks taken for none, the capture waiting through the load; two captures at once, each its own;
// two worlds on one canvas, each its own; a world whose clock of images is not known refused,
// saying so. The canvas and its bitmaps are stand-ins: Node draws none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { canvasFollowed, drawnWorld, pictureStandIns, settle, shownIn } from './capture.fixture.ts'
import { IMAGE_WAIT_MS, LOAD_WAIT_MS } from './capture.ts'
import { series } from './series.ts'
import { snap } from './snap.ts'
import { pageTurns } from './pageTurns.fixture.ts'

test('an image put on the canvas with its frame, or drawn there by it, is taken in its frame’s task; a paced one at its slot', async (t) => {
  pictureStandIns(t)
  const { world, draw } = drawnWorld({ paced: true })
  const running = series(world, { definition: 720, everyMs: 10, forMs: 80 }, () => null)
  await settle()
  // With its frame; a view drawn onto the canvas in its frame, that waits for no slot; at its slot.
  const goes = ['frame', 'own', 'slot', 'own', 'frame', 'frame'] as const
  for (let k = 0; k < goes.length; k++) {
    draw(k, k * 16, goes[k])
    await settle()
  }
  const { index, zip } = await running
  assert.deepEqual(
    await shownIn(zip, index.images),
    ['#0', '#1', '#2', '#3', '#4'],
    'each its own image, however it went on the canvas',
  )
})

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
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const told: (string | undefined)[] = []
  const running = series(world, { definition: 720, everyMs: 10, forMs: 40 }, () => null, {
    progress: (_n, _ms, waiting) => void told.push(waiting),
  })
  const refused = assert.rejects(running, /CAPTURE_LOADING/)
  await pageTurns()
  // Every image withheld, one a second: never a stall (images are drawn), never a first image.
  for (let second = 0; second * 1000 <= LOAD_WAIT_MS; second++) {
    draw(second, second * 1000, undefined, 'withheld')
    await pageTurns()
    t.mock.timers.tick(1000)
  }
  t.mock.timers.reset()
  await refused
  assert.ok(told.includes('load'), 'the wait told as the load’s')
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

test('an image never put on the canvas — replaced before its slot — has no picture, and its record says so', async (t) => {
  pictureStandIns(t)
  const { world, draw } = drawnWorld({ paced: true })
  const running = series(world, { definition: 720, everyMs: 10, forMs: 64 }, () => null)
  await settle()
  for (let k = 0; k < 5; k++) {
    draw(k, k * 16, k === 2 ? 'never' : 'slot')
    await settle()
  }
  const { index, zip } = await running
  assert.deepEqual(
    index.images.map((one) => [one.image, one.shown]),
    [
      [0, 'on the canvas'],
      [1, 'on the canvas'],
      [2, 'never on the canvas'],
      [3, 'on the canvas'],
    ],
  )
  assert.deepEqual(
    await shownIn(zip, index.images),
    ['#0', '#1', null, '#3'],
    'no picture of it, never the next image in its place',
  )
})

test('a series stopped between its choice of an image and that image’s slot ends without it, nothing of it hearing the canvas after', async (t) => {
  let bitmaps = 0
  pictureStandIns(t, () => void bitmaps++)
  const { world, draw, tick } = drawnWorld({ paced: true })
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const stop = new AbortController()
  const running = series(world, { definition: 720, everyMs: 10, forMs: null }, () => null, {
    signal: stop.signal,
  })
  await pageTurns()
  draw(0, 0)
  await pageTurns()
  // Image 0 on the canvas at this tick, its picture taken; image 1 chosen, waiting for its slot.
  draw(1, 16)
  await pageTurns()
  stop.abort()
  // No frame after it, nor its slot, within the wait for the frame after the last.
  t.mock.timers.tick(250)
  t.mock.timers.reset()
  const { index } = await running
  assert.deepEqual(
    index.images.map((one) => [one.image, one.shown]),
    [
      [0, 'on the canvas'],
      [1, 'not on the canvas while the capture ran'],
    ],
    'still due as it ended: never is not known of it',
  )
  assert.equal(bitmaps, 1)
  // Image 1 goes on the canvas once the series ended.
  tick()
  await pageTurns()
  assert.equal(bitmaps, 1, 'no picture made once it ended: nothing of it hears the canvas')
})

test('two captures at once each take their own images where they go on the canvas', async (t) => {
  pictureStandIns(t)
  const { world, draw } = drawnWorld({ paced: true })
  const running = series(world, { definition: 720, everyMs: 10, forMs: 48 }, () => null)
  const snapped = snap(world, 720, () => null)
  await settle()
  for (let k = 0; k < 4; k++) {
    draw(10 + k, k * 16)
    await settle()
  }
  const [{ index, zip }, one] = await Promise.all([running, snapped])
  assert.deepEqual(await shownIn(zip, index.images), ['#10', '#11', '#12'], 'the series’ own')
  assert.equal(one.record.image, 10)
  assert.deepEqual(await shownIn(one.zip, [one.record]), ['#10'], 'the snap’s own')
})

test('an image of no number put on the canvas between the choice of an image and its slot leaves that image waiting: it keeps its picture', async (t) => {
  pictureStandIns(t)
  const { world, draw, shown } = drawnWorld({ paced: true })
  const running = series(world, { definition: 720, everyMs: 10, forMs: 48 }, () => null)
  await settle()
  for (let k = 0; k < 4; k++) {
    draw(k, k * 16)
    // In a task of its own, before the slot of the image just chosen.
    shown.put()
    shown.ended()
    await settle()
  }
  const { index, zip } = await running
  assert.deepEqual(await shownIn(zip, index.images), ['#0', '#1', '#2'], 'each its own image')
})

test('a capture whose world refuses its frame hook is refused with that refusal, nothing of it following the canvas nor watching for a stall', async (t) => {
  pictureStandIns(t)
  const { world, shown } = drawnWorld({ paced: true })
  Object.assign(world, {
    onFrame() {
      throw new Error('HOOK_REFUSED')
    },
  })
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const refused = assert.rejects(
    series(world, { definition: 720, everyMs: 10, forMs: null }, () => null),
    /HOOK_REFUSED/,
  )
  await pageTurns()
  await refused
  assert.equal(canvasFollowed(shown), false, 'nothing of it hears the images put on the canvas')
  // Past the wait for an image: no watch of it is left to end it once more.
  assert.doesNotThrow(() => t.mock.timers.tick(IMAGE_WAIT_MS))
})

test('a capture of one of two worlds drawing on one canvas takes its own images, never the other’s of the same number', async (t) => {
  pictureStandIns(t)
  const one = drawnWorld({ paced: true })
  // The other world's images go on the same canvas with their frames, under the same numbers.
  const other = drawnWorld({ on: one.canvas, mark: 1000 })
  const running = series(one.world, { definition: 720, everyMs: 10, forMs: 48 }, () => null)
  await settle()
  for (let k = 0; k < 4; k++) {
    one.draw(k, k * 16)
    other.draw(k, k * 16)
    await settle()
  }
  const { index, zip } = await running
  assert.deepEqual(await shownIn(zip, index.images), ['#0', '#1', '#2'], 'its own, at its slots')
})

test('a capture of a world whose clock of images is not known is refused, saying so', async (t) => {
  pictureStandIns(t)
  const { world, draw, hooks } = drawnWorld({ paced: true })
  // The world's own ways on an object no world registered: no clock known numbers its images.
  const unregistered = { ...world }
  const refused = assert.rejects(
    snap(unregistered, 720, () => null),
    /CAPTURE_NO_CLOCK/,
  )
  await settle()
  draw(0, 0)
  draw(1, 16)
  await refused
  assert.equal(hooks.size, 0, 'nothing of it set on the world’s frames')
})
