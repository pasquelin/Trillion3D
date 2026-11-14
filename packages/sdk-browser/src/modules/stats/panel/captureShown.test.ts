// A capture takes each image as it goes on the canvas: with its frame, or — held for its slot by
// the frame pace — at the tick the loop puts it there, a tick or more after its frame, told as the
// loop tells it (`../../../frame/loop/imageShown.ts`). So each picture, each video frame, is the
// image its record names: never the blank read of its frame's task, which took no canvas texture,
// nor the image before it, put on the canvas first at the tick that drew it. The canvas, its tasks
// and its bitmaps are stand-ins (`capture.fixture.ts`): Node draws none; a read gives what the
// task's texture holds, blank where the task took none, as the browser's does.
import test from 'node:test'
import assert from 'node:assert/strict'
import { capture } from './capture.ts'
import { pictureOf } from './captureZip.ts'
import { drawnWorld, pictureStandIns, settle, videoStandIns } from './capture.fixture.ts'
import { record } from './record.ts'
import { series } from './series.ts'
import { snap } from './snap.ts'

// A capture that never ends fails the test rather than holding it.
const BOUNDED = { timeout: 2_000 }

/** A capture's zip as text: its files are stored as they are, each name followed by its bytes. */
const textOf = async (zip: Blob) =>
  new TextDecoder().decode(new Uint8Array(await zip.arrayBuffer()))

/** Whether the zip's text `bytes` holds, under each picture's file, the image its record names. */
const ownPictures = (
  bytes: string,
  images: readonly { image: number | null; picture: unknown }[],
) =>
  images.every(
    ({ image, picture }) =>
      picture === null || bytes.includes(`${(picture as { file: string }).file}canvas ${image}`),
  )

test('a series at a steady pace takes each picture at its slot, the image its record names', async (t) => {
  pictureStandIns(t)
  const { world, draw, present, nextTask } = drawnWorld()
  const running = series(world, { definition: 720, everyMs: 100, forMs: 300 }, () => null)
  await settle()
  // An image every three refreshes: drawn, then put on the canvas two ticks on, at a tick the
  // loop leaves out.
  for (let k = 0; k < 3; k++) {
    nextTask()
    draw(k, k * 100, true)
    nextTask()
    nextTask()
    present(k)
    await settle()
  }
  nextTask()
  draw(3, 300, true)
  const { index, zip } = await running
  assert.deepEqual(
    index.images.map((one) => [one.image, one.picture?.file]),
    [
      [0, 'trillion3d-0-00-00-000-720p.png'],
      [1, 'trillion3d-1-00-00-100-720p.png'],
      [2, 'trillion3d-2-00-00-200-720p.png'],
    ],
  )
  assert.ok(ownPictures(await textOf(zip), index.images), 'no blank read of a frame’s task')
})

test('a series takes an image drawn at the tick the one before goes on the canvas at its own slot, never the one before', async (t) => {
  pictureStandIns(t)
  const { world, draw, present, nextTask } = drawnWorld()
  const running = series(world, { definition: 720, everyMs: 10, forMs: 50 }, () => null)
  await settle()
  nextTask()
  draw(0, 0, true)
  for (let k = 1; k <= 3; k++) {
    // The tick that draws image k puts the one before on the canvas first, its slot come.
    nextTask()
    present(k - 1)
    draw(k, k * 17, true)
    await settle()
  }
  const { index, zip } = await running
  assert.deepEqual(
    index.images.map((one) => one.image),
    [0, 1, 2],
  )
  assert.ok(ownPictures(await textOf(zip), index.images), 'each its own, not the one before')
  assert.ok(index.images.every((one) => one.picture !== null))
})

test('a snap of an image owed at its slot while the next frame is drawn waits for that slot', async (t) => {
  pictureStandIns(t)
  const { world, draw, present, nextTask } = drawnWorld()
  const snapping = snap(world, 720, () => null)
  await settle()
  nextTask()
  draw(7, 0, true)
  // The frame after it, drawn before its slot: it holds its submit till that present.
  nextTask()
  draw(8, 8, true)
  nextTask()
  present(7)
  const { record: kept, zip } = await snapping
  assert.equal(kept.image, 7)
  assert.ok((await textOf(zip)).includes(`${kept.picture.file}canvas 7`), 'its own image')
})

test('a snap of an image a render between two ticks replaced on the canvas takes that render’s image', async (t) => {
  pictureStandIns(t)
  const { world, draw, nextTask } = drawnWorld()
  const snapping = snap(world, 720, () => null)
  await settle()
  nextTask()
  draw(7, 0, true)
  // Before its slot, a render between two ticks puts its own image on the canvas with its frame:
  // the one waiting is never put on after it.
  nextTask()
  draw(8, 8)
  const { record: kept, zip } = await snapping
  assert.equal(kept.image, 8)
  assert.ok((await textOf(zip)).includes(`${kept.picture.file}canvas 8`), 'its own image')
})

test('a snap whose image never goes on the canvas within its wait takes the next image drawn', async (t) => {
  pictureStandIns(t)
  const { world, draw, nextTask } = drawnWorld()
  const snapping = snap(world, 720, () => null)
  await settle()
  nextTask()
  draw(7, 0, true)
  // Its slot never comes: past the wait for the frame after it, the next image drawn is taken.
  await new Promise((done) => setTimeout(done, 300))
  nextTask()
  draw(9, 300)
  const { record: kept } = await snapping
  assert.equal(kept.image, 9)
})

test('a capture taking its last image again keeps of those before it only the one that may still go on the canvas', async (t) => {
  pictureStandIns(t)
  const { world, draw, present, nextTask } = drawnWorld()
  const running = capture(
    world,
    () => 'last',
    (_, canvas) => pictureOf(canvas, 720),
  )
  await settle()
  // None goes on the canvas before the next is drawn: each taken again.
  for (const image of [7, 8, 9]) {
    nextTask()
    draw(image, image, true)
  }
  // The loop owes one image at most beside the one it draws: 7 never goes there.
  nextTask()
  present(9)
  const { taken, records } = await running
  assert.deepEqual(
    taken.map((one) => [one.metrics.image, one.shown]),
    [
      [8, false],
      [9, true],
    ],
  )
  assert.equal(records.length, 2)
})

test(
  'a snap whose images all wait for slots that never come is refused within its wait, by name',
  BOUNDED,
  async (t) => {
    pictureStandIns(t)
    t.mock.timers.enable({ apis: ['setInterval'] })
    const { world, draw, nextTask } = drawnWorld({ timed: false })
    const snapping = snap(world, 720, () => null)
    await settle()
    // An image drawn every second, each held for a slot that never comes.
    for (let k = 0; k < 6; k++) {
      nextTask()
      draw(k, k * 1000, true)
      t.mock.timers.tick(1000)
    }
    await assert.rejects(snapping, /CAPTURE_NO_PICTURE: .*never went on the canvas/)
  },
)

test('a series ends at the wait for its last image’s slot when that slot never comes, the image with no picture', async (t) => {
  pictureStandIns(t)
  const { world, draw, present, nextTask } = drawnWorld()
  const running = series(world, { definition: 720, everyMs: 10, forMs: 30 }, () => null)
  await settle()
  nextTask()
  draw(0, 0, true)
  nextTask()
  present(0)
  draw(1, 17, true)
  // Its length past, image 1 still waiting for a slot that never comes.
  nextTask()
  draw(2, 34, true)
  const { index } = await running
  assert.deepEqual(
    index.images.map((one) => [one.image, one.picture === null]),
    [
      [0, false],
      [1, true],
    ],
  )
  assert.equal(index.cut, null, 'ended past its wait, not by a stall')
})

test(
  'a record none of whose images goes on the canvas is refused at its length, by name',
  BOUNDED,
  async (t) => {
    videoStandIns(t)
    const { world, draw, nextTask } = drawnWorld({ timed: false })
    const running = record(world, { definition: 720, forMs: 40 }, () => null)
    await settle()
    // Each held for a slot that never comes.
    for (let k = 0; k < 4; k++) {
      nextTask()
      draw(k, k * 16, true)
    }
    await assert.rejects(running, /CAPTURE_NO_PICTURE: .*never went on the canvas/)
  },
)

test('an image a frame drawn after it replaced on the canvas has no picture; the next has its own', async (t) => {
  pictureStandIns(t)
  const { world, draw, present, nextTask } = drawnWorld()
  const running = series(world, { definition: 720, everyMs: 10, forMs: 100 }, () => null)
  await settle()
  nextTask()
  draw(0, 0, true)
  // A render between two ticks: its image goes on the canvas with its frame, the one waiting for
  // its slot dropped, never put on after it.
  nextTask()
  draw(1, 20)
  nextTask()
  draw(2, 40, true)
  nextTask()
  present(2)
  await settle()
  nextTask()
  draw(3, 120, true)
  const { index, zip } = await running
  assert.deepEqual(
    index.images.map((one) => [one.image, one.picture?.file ?? null]),
    [
      [0, null],
      [1, 'trillion3d-1-00-00-020-720p.png'],
      [2, 'trillion3d-2-00-00-040-720p.png'],
    ],
  )
  assert.ok(ownPictures(await textOf(zip), index.images))
})

test('a record copies each image into its video as it goes on the canvas, under its own stamp', async (t) => {
  const video = videoStandIns(t)
  const { world, draw, present, nextTask } = drawnWorld({ timed: false })
  const running = record(world, { definition: 720, forMs: 40 }, () => null)
  await settle()
  for (let k = 0; k < 3; k++) {
    nextTask()
    draw(k, k * 16, true)
    nextTask()
    present(k)
  }
  nextTask()
  draw(3, 48, true)
  const { index, zip } = await running
  assert.deepEqual(video.shown, [0, 1, 2], 'each frame copied from its own image')
  assert.deepEqual(
    video.stamps,
    index.images.map((one) => one.clock),
  )
  assert.equal(index.video.frames, 3)
  assert.ok(ownPictures(await textOf(zip), index.images), 'its PNG the first image')
})
