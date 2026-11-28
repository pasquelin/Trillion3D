// A snap: the picture of the next image the view presents, at the definition chosen, and its
// record — its stamp, metrics, why and time — in one zip named by the image and its time; a paced
// image's picture taken at its slot, however far apart the world draws its images. The canvas and
// its bitmaps are stand-ins: Node draws none.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { FrameMetrics } from '../../../../../sdk-core/src/contracts/metrics.ts'
import type { TimeImage } from '../../../../../sdk-core/src/diagnostic/frameTime.ts'
import type { StatsSource } from '../collect.ts'
import { whyImage } from '../stats.fixture.ts'
import { pictureOfCanvas } from './capture.ts'
import { drawnWorld, pictureStandIns, settle, shownCanvas, shownIn } from './capture.fixture.ts'
import { snap } from './snap.ts'

test('a picture keeps the view’s aspect at its height, never past the canvas', () => {
  assert.deepEqual(pictureOfCanvas(720, { width: 3531, height: 2338 } as HTMLCanvasElement), {
    width: 1087,
    height: 720,
  })
  assert.deepEqual(pictureOfCanvas(1440, { width: 1920, height: 1080 } as HTMLCanvasElement), {
    width: 1920,
    height: 1080,
  })
  assert.deepEqual(pictureOfCanvas('native', { width: 3531, height: 2338 } as HTMLCanvasElement), {
    width: 3531,
    height: 2338,
  })
})

/** A world whose canvas is 3531 × 2338: asked a frame (`invalidate`), it files `frames` in turn
 *  (a still one held, then the one drawn, put on the canvas with its frame), and its readers hold
 *  `records` once read. */
function snappedWorld(
  frames: Partial<FrameMetrics>[],
  records: { time: unknown[]; why: unknown[] },
) {
  const hooks = new Set<(frame: { metrics: FrameMetrics }) => void>()
  const opened: unknown[] = [],
    closed: string[] = []
  const shown = shownCanvas(3531, 2338)
  let asked = 0
  const world = {
    canvas: shown.canvas,
    onFrame(hook: (frame: { metrics: FrameMetrics }) => void) {
      hooks.add(hook)
      return () => void hooks.delete(hook)
    },
    invalidate() {
      asked++
      // The engine writes its metrics in place: one object, rewritten frame after frame.
      const metrics = {} as FrameMetrics
      for (const frame of frames) {
        if (!frame.frameHeld) shown.put(frame.image!)
        for (const hook of [...hooks]) hook({ metrics: Object.assign(metrics, frame) })
        shown.ended()
      }
    },
    diagnostic: {
      time: {
        open: async (options: unknown) => (
          opened.push(options),
          {
            read: () => ({ images: records.time }),
            flush: async () => {},
            close: () => void closed.push('time'),
          }
        ),
      },
      why: {
        open: async () => ({
          read: () => ({ images: records.why }),
          close: () => void closed.push('why'),
        }),
      },
    },
  }
  shown.drawnBy(world)
  return { world: world as unknown as StatsSource, asked: () => asked, hooks, opened, closed }
}

test('a snap takes the next image drawn at its definition, with its record, in one zip named by it', async (t) => {
  const sizes: unknown[] = []
  pictureStandIns(t, (options) => void sizes.push(options))
  const drawn = { image: 42, imageAtMs: 61_234, frame: 7, frameVerdict: 'drawn' as const }
  const time = { image: 42, frame: 7, verdict: 'drawn', atMs: 61_234 } as unknown as TimeImage
  const heldOnAnswer = { ...time, verdict: 'heldOnAnswer' } as unknown as TimeImage
  const why = { ...whyImage(7), image: 42, atMs: 61_234 }
  const { world, asked, hooks, opened, closed } = snappedWorld(
    [
      { ...drawn, frameHeld: true, frameVerdict: 'still' },
      { ...drawn, frameHeld: false },
    ],
    { time: [heldOnAnswer, time], why: [why, whyImage(8)] },
  )
  const taken = await snap(world, 720, () => ({ summary: 'shown' }))
  assert.equal(asked(), 2, 'a frame asked, so a still view snaps too; then the next, ending it')
  assert.deepEqual(opened, [{ every: 1, drawStill: true }], 'its own reader: the image drawn')
  assert.deepEqual(closed, ['time', 'why'], 'its readers closed once taken')
  assert.equal(hooks.size, 0, 'the frame hook removed once it took the image')
  assert.deepEqual(sizes, [{ resizeWidth: 1087, resizeHeight: 720, resizeQuality: 'high' }])
  assert.equal(taken.name, 'trillion3d-42-01-01-234.zip')
  const { record } = taken
  assert.deepEqual(
    [record.image, record.clock, record.picture.file, record.picture.width],
    [42, '#42 · 01:01.234', 'trillion3d-42-01-01-234-720p.png', 1087],
  )
  assert.equal(record.metrics.frameHeld, false, 'the drawn frame’s metrics, copied')
  assert.equal(record.time, time, 'the drawn row, not one held on an answer of the same number')
  assert.deepEqual(record.why, [why], 'the records of that image only')
  assert.deepEqual(record.report, { summary: 'shown' })
  const names = new TextDecoder().decode(new Uint8Array(await taken.zip.arrayBuffer()))
  assert.ok(names.includes('trillion3d-42-01-01-234-720p.png'))
  assert.ok(names.includes('trillion3d-42-01-01-234.json'))
  assert.deepEqual(await shownIn(taken.zip, [record]), ['#42'], 'the image drawn, with its frame')
})

test("a snap's picture is the image its record names, taken where that image goes on the canvas — a paced image at its slot", async (t) => {
  pictureStandIns(t)
  const { world, draw } = drawnWorld({ width: 3531, height: 2338, paced: true })
  const taken = snap(world, 720, () => null)
  await settle()
  // Image 42 goes on the canvas at the tick of the next frame, in a task of its own.
  draw(42, 1016)
  draw(43, 1033)
  const { record, zip } = await taken
  assert.equal(record.image, 42, 'the next image drawn')
  assert.deepEqual(await shownIn(zip, [record]), ['#42'], 'that image, not a blank picture')
})

test('a snap of a world drawing three images a second takes its picture at that image’s slot, a third of a second on', async (t) => {
  pictureStandIns(t)
  const { world, draw } = drawnWorld({ paced: true, intervalMs: 333 })
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const turn = async () => {
    for (let k = 0; k < 10; k++) await new Promise((done) => setImmediate(done))
  }
  const taken = snap(world, 720, () => null)
  await turn()
  draw(42, 0)
  await turn()
  // The next image, at whose tick image 42 goes on the canvas.
  t.mock.timers.tick(333)
  draw(43, 333)
  const { record, zip } = await taken
  assert.equal(record.shown, 'on the canvas')
  assert.deepEqual(await shownIn(zip, [record]), ['#42'], 'its picture, never refused as not shown')
})
