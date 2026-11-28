// A series of snaps: a picture at its cadence on the world's clock, for its length, each with its
// record, then one zip of the PNGs and index.json, the records in time order; stopped early, the
// zip holds what it took; cut short by a stall, it says so; every image is a record; each picture
// is the image its record names, taken where it goes on the canvas. The canvas and its bitmaps are
// stand-ins: Node draws none.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  drawnWorld,
  pictureStandIns,
  settle,
  shownIn,
  videoStandIns,
  type WithViews,
} from './capture.fixture.ts'
import { series } from './series.ts'

test("a series' picture is the image its record names, taken where that image goes on the canvas — a paced image at its slot", async (t) => {
  pictureStandIns(t)
  // Each image on the canvas at the next tick, in a task of its own: its frame's holds none.
  const { world, draw } = drawnWorld({ paced: true })
  const running = series(world, { definition: 720, everyMs: 50, forMs: 1000 }, () => null)
  await settle()
  for (let k = 0; k <= 20; k++) {
    draw(200 + k, k * 50)
    await settle()
  }
  const { index, zip } = await running
  assert.equal(index.count, 20, 'every 50 ms for 1 s')
  assert.deepEqual(
    await shownIn(zip, index.images),
    index.images.map((one) => `#${one.image}`),
    'each picture its record’s image, none blank, none the image before it',
  )
})

test('a series takes a picture at its cadence for its length, then one zip of PNGs and index.json', async (t) => {
  pictureStandIns(t)
  const { world, draw } = drawnWorld()
  const told: [number, number][] = []
  let ended = 0
  const running = series(
    world,
    { definition: 720, everyMs: 500, forMs: 2000 },
    () => ({ summary: 'shown' }),
    { progress: (count, sinceMs) => void told.push([count, sinceMs]), ended: () => void ended++ },
  )
  await settle()
  // A frame a turn, as a page draws them: the pictures of one are made before the next comes.
  for (let k = 0; k <= 26; k++) {
    draw(100 + k, k * 100)
    await settle()
  }
  const { name, zip, index } = await running
  assert.deepEqual(
    told,
    [0, 500, 1000, 1500].map((since, k) => [k + 1, since]),
  )
  assert.equal(ended, 1, 'told once its images ended')
  assert.equal(index.count, 4, 'every 0.5 s for 2 s: four pictures')
  assert.equal(index.cut, null)
  assert.deepEqual(
    index.images.map((one) => [one.image, one.picture?.file, one.time?.image]),
    [
      [100, 'trillion3d-100-00-00-000-720p.png', 100],
      [105, 'trillion3d-105-00-00-500-720p.png', 105],
      [110, 'trillion3d-110-00-01-000-720p.png', 110],
      [115, 'trillion3d-115-00-01-500-720p.png', 115],
    ],
  )
  assert.deepEqual(
    index.images.map(({ metrics }) => (metrics as unknown as WithViews).views[0].gpuFrameMs),
    [100, 105, 110, 115],
    'each image its own views, frozen at its frame',
  )
  assert.equal(name, 'trillion3d-series-100-00-00-000.zip')
  const bytes = new TextDecoder().decode(new Uint8Array(await zip.arrayBuffer()))
  assert.ok(bytes.includes('index.json') && bytes.includes('trillion3d-115-00-01-500-720p.png'))
})

test('a series stopped early zips what it took, ended at the frame after its last', async (t) => {
  pictureStandIns(t)
  const { world, draw } = drawnWorld()
  const stop = new AbortController()
  const running = series(world, { definition: 'native', everyMs: 100, forMs: null }, () => null, {
    signal: stop.signal,
  })
  await settle()
  for (let k = 0; k < 3; k++) draw(k, k * 100)
  stop.abort()
  draw(3, 300)
  const { index } = await running
  assert.equal(index.count, 3)
  assert.match(index.images[0].picture!.file, /-native\.png$/)
  assert.equal(index.cut, null, 'stopped, not cut')
})

test('a series stopped before its first image is refused as stopped (an AbortError)', async () => {
  const { world } = drawnWorld()
  const stop = new AbortController()
  stop.abort()
  await assert.rejects(
    series(world, { definition: 720, everyMs: 500, forMs: null }, () => null, {
      signal: stop.signal,
    }),
    { name: 'AbortError' },
  )
})

test('a series takes each picture at the size of the canvas at its image, and goes on without one that failed', async (t) => {
  let calls = 0
  pictureStandIns(t, () => {
    if (++calls === 2) throw new Error('lost')
  })
  const { world, draw, canvas } = drawnWorld()
  const running = series(world, { definition: 720, everyMs: 100, forMs: 250 }, () => null)
  await settle()
  for (let k = 0; k < 4; k++) {
    if (k === 2) Object.assign(canvas, { width: 1080, height: 1080 })
    draw(k, k * 100)
    await settle()
  }
  const { index, zip } = await running
  assert.deepEqual(
    index.images.map((one) => one.picture),
    [
      { file: 'trillion3d-0-00-00-000-720p.png', width: 1280, height: 720 },
      null,
      { file: 'trillion3d-2-00-00-200-720p.png', width: 720, height: 720 },
    ],
  )
  const bytes = new TextDecoder().decode(new Uint8Array(await zip.arrayBuffer()))
  assert.ok(!bytes.includes('trillion3d-1-00-00-100'), 'no file for the picture that failed')
})

test('a series refused by a reader closes the one it opened', async (t) => {
  pictureStandIns(t)
  const { world, reader } = drawnWorld()
  let closed = false
  reader.close = () => void (closed = true)
  const diagnostic = (world as unknown as { diagnostic: Record<string, unknown> }).diagnostic
  diagnostic.why = { open: async () => Promise.reject(new Error('WHY_REFUSED')) }
  await assert.rejects(
    series(world, { definition: 720, everyMs: 100, forMs: null }, () => null),
    /WHY_REFUSED/,
  )
  assert.ok(closed)
})

test('a series that could make no picture is refused', async (t) => {
  pictureStandIns(t, () => {
    throw new Error('lost')
  })
  const { world, draw } = drawnWorld()
  const refused = assert.rejects(
    series(world, { definition: 720, everyMs: 100, forMs: 150 }, () => null),
    /CAPTURE_NO_PICTURE/,
  )
  await settle()
  for (let k = 0; k < 3; k++) {
    draw(k, k * 100)
    await settle()
  }
  await refused
})

test('a series of a cadence not a number, or below 0, is refused', async () => {
  const { world } = drawnWorld()
  for (const everyMs of [Number.NaN, -1])
    await assert.rejects(
      series(world, { definition: 720, everyMs, forMs: null }, () => null),
      /CAPTURE_EVERY/,
    )
})

test('a series of every image (0 ms) is a record: one video', async (t) => {
  const video = videoStandIns(t)
  const { world, draw } = drawnWorld()
  const running = series(world, { definition: 720, everyMs: 0, forMs: 40 }, () => null)
  await settle()
  for (let k = 0; k < 5; k++) draw(k, k * 16)
  const { index } = await running
  assert.equal(index.schema, 'trillion3d-record/1')
  assert.equal(video.frames, 3)
})

test('a series whose images stop coming ends, cut by the stall, and says so', async (t) => {
  pictureStandIns(t)
  const { world, draw } = drawnWorld()
  t.mock.timers.enable({ apis: ['setInterval'] })
  const turn = async () => {
    for (let k = 0; k < 10; k++) await new Promise((done) => setImmediate(done))
  }
  const running = series(world, { definition: 720, everyMs: 100, forMs: null }, () => null)
  await turn()
  for (let k = 0; k < 3; k++) {
    draw(k, k * 100)
    await turn()
  }
  t.mock.timers.tick(5000)
  const { index } = await running
  assert.deepEqual(index.cut, { kept: 3, sinceMs: 200, by: 'stall' })
})
