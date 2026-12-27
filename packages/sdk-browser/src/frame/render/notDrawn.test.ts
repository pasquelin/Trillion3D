// No image is reported drawn unless it was drawn with the frame's pose and submitted (#1618, I4):
// a frame the hold asks that draws nothing — a target missing, its encode thrown — is `notDrawn`, with why, never `drawn`; it keeps neither its poses
// (`posesDrawn`) nor its temporal clocks (`undoTaaFrame`), and the next frame asks again
// (`notDrawn`, `../loop/unsettled.ts`). The real frame on the kit's device (`drawnQuad`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import { renderWebgpuPages } from './render.ts'
import { createWhyRecord } from '../../diagnostic/why/record.ts'
import { openWhy } from '../../diagnostic/why/window.ts'
import { UNSETTLED_REASONS } from '../../diagnostic/why/names.ts'
import { unsettledMask } from '../loop/unsettled.ts'
import { pendingWebgpuFrame } from '../loop/interactiveFrame.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** The unsettled bit of an image asked and not drawn. */
const NOT_DRAWN_BIT = 1 << UNSETTLED_REASONS.indexOf('notDrawn')

/** A drawn quad with the why record open, the poses and temporal clocks it stands at. */
async function quad() {
  const { rt } = await drawnQuad({ why: createWhyRecord() })
  // The last image drawn laid something over its water (`laidOverWater`).
  rt.gpu.temporal!.frame.laid = true
  const reader = openWhy(rt.run.gate.why!)
  return { rt, reader }
}

/** What an image moves when it is drawn: the poses the next frame keeps, the temporal clocks. */
const clocksOf = (rt: WebgpuPagesRuntime) => {
  const frame = rt.gpu.temporal!.frame
  return {
    stochastic: frame.stochasticSample,
    guide: frame.guideDraw,
    sample: frame.sample,
    accumulated: frame.accumulated,
    laid: frame.laid,
  }
}

/** One frame of the main view, drawn after `before`: its verdict, its record's last image, and
 *  whether its poses were kept for the next frame. */
async function frameAfter(
  rt: WebgpuPagesRuntime,
  reader: ReturnType<typeof openWhy>,
  before: () => void = () => {},
) {
  // Moved: the hold asks an image.
  rt.run.gate.movedInPlace(0)
  before()
  const clocks = clocksOf(rt),
    numbered = { frame: rt.run.frame, images: rt.run.images, world: rt.timing.clock.images }
  let threw: unknown
  try {
    renderWebgpuPages(rt, camera())
  } catch (error) {
    threw = error
  }
  const image = reader.read()!.images.at(-1)!
  const posesKept = rt.run.gpuSelection!.poses.kept.drawn
  const after = { frame: rt.run.frame, images: rt.run.images, world: rt.timing.clock.images }
  return { image, clocks, after: clocksOf(rt), posesKept, threw, numbered, numberedAfter: after }
}

/** The frame not drawn said so and moved nothing it would have, and the next frame is asked. */
async function assertNotDrawn(
  rt: WebgpuPagesRuntime,
  seen: Awaited<ReturnType<typeof frameAfter>>,
  reason: string,
) {
  assert.equal(rt.run.frameVerdict, 'notDrawn', 'never reported drawn')
  assert.equal(rt.run.drawnBecause, null, 'drawn for nothing')
  assert.deepEqual([seen.image.verdict, seen.image.notDrawn], ['notDrawn', reason], 'said why')
  assert.ok(seen.image.because, 'the record keeps the reason it was asked by')
  assert.equal(seen.posesKept, false, 'the poses the last drawn frame drew are kept')
  assert.deepEqual(seen.after, seen.clocks, 'no temporal clock nor history advanced')
  // No image counted, the session's nor the world's — the noise's clock counts the images —: the
  // next drawn one's. The frame moves on: every pass's memo of one frame keyed on it (the temporal
  // measure, the primed pyramid) is made anew by the retry.
  assert.deepEqual(
    seen.numberedAfter,
    { ...seen.numbered, frame: seen.numbered.frame + 1 },
    'no image counted, the frame moved on',
  )
  assert.equal(rt.run.frameHeld, false, 'not a still frame')
  assert.ok(unsettledMask(rt) & NOT_DRAWN_BIT, 'unsettled: the next frame draws it')
  assert.equal(await pendingWebgpuFrame(rt), true, 'the loop asks the next frame')
}

test('a frame whose tables grow cuts on the ones in place and is drawn, the new ones in place at the next entry', async () => {
  const { rt, reader } = await quad()
  // Other list caps lay the cut's flags out again: the tables grow beside the ones in place. The
  // session's settings, read-only, are changed as the engine changes them: a context of its own.
  const seen = await frameAfter(
    rt,
    reader,
    () => void (rt.context = { ...rt.context, cutMaxNodes: 64 }),
  )
  const cut = rt.run.gpuSelection!
  assert.ok(cut.growing, 'the tables are being made again')
  assert.equal(rt.run.frameVerdict, 'drawn', 'cut on the tables in place, never held')
  assert.equal(seen.image.notDrawn, null)
  assert.equal(seen.posesKept, true, 'its poses kept for the next frame')
  // Made beside, behind the reads in flight: in place only at a frame's entry.
  await cut.growing
  assert.ok(cut.growing, 'made, waiting for a frame to put them in place')
  const next = await frameAfter(rt, reader)
  assert.equal(cut.growing, undefined, 'in place at the frame entry')
  assert.equal(rt.run.frameVerdict, 'drawn', 'drawn on the new tables')
  assert.equal(next.image.notDrawn, null)
  assert.equal(next.after.stochastic, next.clocks.stochastic + 1, 'its sample advanced')
})

test('a frame whose targets are missing is not drawn', async () => {
  const { rt, reader } = await quad()
  const seen = await frameAfter(rt, reader, () => void (rt.gpu.displayView = undefined))
  await assertNotDrawn(rt, seen, 'targets')
})

test('a frame whose encode throws is not drawn', async () => {
  const { rt, reader } = await quad()
  const seen = await frameAfter(rt, reader, () =>
    Object.defineProperty(rt.vis, 'concatPos', {
      configurable: true,
      get() {
        throw new Error('encode')
      },
    }),
  )
  assert.ok(seen.threw, 'the failure is the caller’s')
  await assertNotDrawn(rt, seen, 'encodeFailed')
})
