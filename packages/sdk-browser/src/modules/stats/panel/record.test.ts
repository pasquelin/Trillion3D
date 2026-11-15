// A record: every image the view draws for its length, each a frame of one video showing its
// image's stamp, fitted to the video when the canvas is resized, each with its record in
// index.json, the first also a PNG. The canvas, its stream, the encoder and the bitmaps are
// stand-ins: Node has none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawnWorld, settle, videoStandIns } from './capture.fixture.ts'
import { record } from './record.ts'

test('a record takes every image drawn for its length, each a frame of its video, with its record', async (t) => {
  const video = videoStandIns(t)
  const { world, draw, canvas } = drawnWorld({ width: 3840, height: 2160, timed: false })
  const told: [number, number][] = []
  const running = record(world, { definition: 720, forMs: 100 }, () => null, {
    progress: (count, sinceMs) => void told.push([count, sinceMs]),
  })
  await settle()
  for (let k = 0; k < 12; k++) {
    if (k === 6) Object.assign(canvas, { width: 2160, height: 2160 })
    draw(50 + k, k * 16)
  }
  const { name, zip, index } = await running
  assert.equal(index.count, 7, 'the images within 100 ms of the first')
  assert.deepEqual(
    told,
    [
      [1, 0],
      [7, 96],
    ],
    'told at most every 100 ms, and the last as the images ended',
  )
  assert.equal(video.frames, 7, 'one video frame an image')
  assert.deepEqual(video.drawn[0], [0, 0, 1280, 720], 'each image drawn at the definition')
  assert.deepEqual(video.drawn[6], [280, 0, 720, 720], 'a canvas resized fitted, its aspect kept')
  assert.deepEqual(
    video.stamps,
    index.images.map((one) => one.clock),
    'each frame shows the stamp of its image',
  )
  assert.equal(video.stamps[1], '#51 · 00:00.016')
  assert.equal(video.type, 'video/webm;codecs=vp8', 'the first type the browser encodes')
  assert.deepEqual(
    index.images.map((one) => [one.image, one.picture?.file ?? null]),
    [50, 51, 52, 53, 54, 55, 56].map((image, k) => [
      image,
      k === 0 ? 'trillion3d-50-00-00-000-720p.png' : null,
    ]),
  )
  assert.deepEqual(index.video, {
    file: 'record.webm',
    type: 'video/webm;codecs=vp8',
    frames: 7,
    stamp: 'top-left',
    copiedWhenShown: true,
    error: null,
  })
  assert.equal(index.cut, null)
  assert.equal(name, 'trillion3d-record-50-00-00-000.zip')
  const bytes = new TextDecoder().decode(new Uint8Array(await zip.arrayBuffer()))
  assert.ok(bytes.includes('record.webm') && bytes.includes('index.json'))
})

test('a record names its video by the type the browser encodes, and keeps what an encoder that failed made', async (t) => {
  videoStandIns(t, { encodes: 'video/mp4', fails: true })
  const { world, draw } = drawnWorld({ width: 3840, height: 2160, timed: false })
  const running = record(world, { definition: 720, forMs: 20 }, () => null)
  await settle()
  for (let k = 0; k < 3; k++) draw(k, k * 16)
  const { index, zip } = await running
  assert.equal(index.video.file, 'record.mp4')
  assert.equal(index.video.type, 'video/mp4')
  assert.match(String(index.video.error), /EncodingError/)
  assert.equal(index.count, 2)
  const bytes = new TextDecoder().decode(new Uint8Array(await zip.arrayBuffer()))
  assert.ok(bytes.includes('record.mp4'))
})

test('a record whose frame cannot be copied is refused, its hook taken off the world', async (t) => {
  videoStandIns(t, {
    copy() {
      throw new Error('InvalidStateError: the canvas is 0 x 0')
    },
  })
  const { world, draw, canvas, hooks } = drawnWorld({ width: 3840, height: 2160, timed: false })
  Object.assign(canvas, { width: 0, height: 0 })
  const running = record(world, { definition: 720, forMs: null }, () => null)
  await settle()
  draw(1, 0)
  await assert.rejects(running, /InvalidStateError/)
  assert.equal(hooks.size, 0)
})

test('a record in a browser that records no video is refused, said so', async (t) => {
  videoStandIns(t)
  delete (globalThis as { MediaRecorder?: unknown }).MediaRecorder
  const { world, draw } = drawnWorld({ width: 3840, height: 2160, timed: false })
  const refused = assert.rejects(
    record(world, { definition: 720, forMs: null }, () => null),
    /CAPTURE_NO_VIDEO/,
  )
  await settle()
  draw(1, 0)
  await refused
})
