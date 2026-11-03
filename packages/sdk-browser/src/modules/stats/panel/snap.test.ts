// A snap: the picture of the next image the view presents, at the definition chosen, and its
// record — its stamp, metrics, why and time — in one zip named by the image and its time. The
// canvas and its bitmaps are stand-ins: Node draws none.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { FrameMetrics } from '../../../../../sdk-core/src/contracts/metrics.ts'
import type { TimeImage } from '../../../../../sdk-core/src/diagnostic/frameTime.ts'
import type { StatsSource } from '../collect.ts'
import { whyImage } from '../stats.fixture.ts'
import { pictureSize, snap } from './snap.ts'

test('a picture keeps the view’s aspect at its height, never past the canvas', () => {
  assert.deepEqual(pictureSize(720, 3531, 2338), { width: 1087, height: 720 })
  assert.deepEqual(pictureSize(1440, 1920, 1080), { width: 1920, height: 1080 })
  assert.deepEqual(pictureSize('native', 3531, 2338), { width: 3531, height: 2338 })
})

/** A world whose canvas is 3531 × 2338: asked a frame (`invalidate`), it files `frames` in turn
 *  (a still one held, then the one drawn), and its readers hold `records` once read. */
function snappedWorld(
  frames: Partial<FrameMetrics>[],
  records: { time: unknown[]; why: unknown[] },
) {
  const hooks = new Set<(frame: { metrics: FrameMetrics }) => void>()
  const opened: unknown[] = [],
    closed: string[] = []
  let asked = 0
  const world = {
    canvas: { width: 3531, height: 2338 },
    onFrame(hook: (frame: { metrics: FrameMetrics }) => void) {
      hooks.add(hook)
      return () => void hooks.delete(hook)
    },
    invalidate() {
      asked++
      // The engine writes its metrics in place: one object, rewritten frame after frame.
      const metrics = {} as FrameMetrics
      for (const frame of frames)
        for (const hook of [...hooks]) hook({ metrics: Object.assign(metrics, frame) })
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
  return { world: world as unknown as StatsSource, asked: () => asked, hooks, opened, closed }
}

test('a snap takes the next image drawn at its definition, with its record, in one zip named by it', async (t) => {
  const sizes: unknown[] = []
  // The page's picture makers, stood in for: Node has neither.
  const page = globalThis as { createImageBitmap?: unknown; OffscreenCanvas?: unknown }
  const saved = { bitmap: page.createImageBitmap, canvas: page.OffscreenCanvas }
  page.createImageBitmap = async (_: unknown, options: unknown) => {
    sizes.push(options)
    return { close() {} }
  }
  page.OffscreenCanvas = class {
    getContext = () => ({ drawImage() {} })
    convertToBlob = async () => new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])])
  }
  t.after(() =>
    Object.assign(page, { createImageBitmap: saved.bitmap, OffscreenCanvas: saved.canvas }),
  )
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
  assert.equal(asked(), 1, 'a frame asked, so a still view snaps too')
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
})
