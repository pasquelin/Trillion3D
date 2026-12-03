// An image the frame pace puts on the canvas at its slot, a refresh or more after its frame, is
// never said shown at that frame (#1618, I4): its frame says it `drawnOwed` — drawn, not on the
// canvas, which still shows the image before —, the first frame published after its present tells
// it shown by its number and the verdict it was asked with (`FrameMetrics.owedShown`,
// `owedShownVerdict`), even one put on at a refresh no frame was drawn at; its rows in the why
// record and in the frame's time take that verdict back, its count made then; one dropped before
// its slot is said not drawn (`owedDropped`), and the view draws again where it was its newest.
// On the quad paced on a 120 Hz display (`slot.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { renderWebgpuPages } from '../render/render.ts'
import { endCpuFrame, fileFrameTimeOf } from '../render/cpuSteps.ts'
import { awayCamera } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import { createWhyRecord } from '../../diagnostic/why/record.ts'
import { openWhy } from '../../diagnostic/why/window.ts'
import { FRAME_VERDICTS, UNSETTLED_REASONS } from '../../diagnostic/why/names.ts'
import { openTime } from '../../diagnostic/time/window.ts'
import { FRAME_WORD } from '../../diagnostic/time/record.ts'
import { rowAt } from '../../diagnostic/rowRing.ts'
import { metricsOf } from '../io/metrics.ts'
import { pyramidSources } from '../render/pyramidSources.ts'
import { dropOwed, holdsImage } from './slot.ts'
import { unsettledMask } from './unsettled.ts'
import { slottedQuad } from './slot.fixture.ts'
import {
  drawnForSlot,
  dropForSlot,
  dueImage,
  mainDrawn,
  owedForSlot,
  owedShownOf,
  shownAtSlot,
  tellOwedShown,
} from './slotShown.ts'
import { VERDICT } from '../../diagnostic/why/names.ts'
import { NO_IMAGE } from '../../gpu/core/canvasRecord.ts'
import type { WebgpuRunState } from '../backend/state/run.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { WhyCountsByName } from '../../diagnostic/why/types.ts'

/** The device's answers land (the kit's device answers at once): the loop draws at the next tick
 *  it does not leave out (`../framePaceFlight.ts` `behind`). */
const answered = () => new Promise((done) => setImmediate(done))

/** The unsettled bit of an image asked and not drawn. */
const NOT_DRAWN_BIT = 1 << UNSETTLED_REASONS.indexOf('notDrawn')

/** The quad paced `after` ticks a slot, its why record and a reader of its frame's time open, its
 *  frames numbered as the world numbers them. `frame` draws one at `view` as the loop does — drawn, its time filed,
 *  its metrics published — and gives its number and what its metrics told shown; `timed`, the
 *  verdicts the frame's time holds; `verdicts`, the main view's why counts read so far. */
async function pacedQuad(after: number) {
  const quad = await slottedQuad(after, { why: createWhyRecord() }),
    { rt } = quad
  const reader = openWhy(rt.run.gate.why!),
    time = openTime(rt.context.time!),
    counted: Record<string, number> = {}
  const frame = (view: typeof camera) => {
    // Stamped as a loop frame's entry stamps it: the world's number of the image to come.
    const image = (rt.timing.mainImage = rt.timing.clock.images)
    renderWebgpuPages(rt, view())
    endCpuFrame(rt)
    fileFrameTimeOf(rt, 1)
    const { owedShown, owedShownVerdict } = metricsOf(rt)
    return { image, told: owedShown, as: owedShownVerdict }
  }
  const timed = () => {
    const ring = rt.context.time!.frames
    return Array.from(
      { length: ring.filed },
      (_, k) => FRAME_VERDICTS[ring.rows![rowAt(ring, k) + FRAME_WORD.verdict]],
    )
  }
  /** The main view's rows read now, and its verdicts counted in every window read so far. */
  const read = () => {
    const window = reader.read()
    const counts: WhyCountsByName['verdicts'] = window?.counts.main?.verdicts ?? {}
    for (const [name, count] of Object.entries(counts))
      counted[name] = (counted[name] ?? 0) + count!
    return (window?.images ?? [])
      .filter(({ role }) => role === 'main')
      .map(({ verdict, notDrawn }) => [verdict, notDrawn])
  }
  return { ...quad, frame, timed, read, counted, closeTime: () => time.close() }
}

test('an image put on at a refresh no frame is drawn at is told by the next frame published', async () => {
  // Two refreshes a frame, each image on the canvas the refresh after its frame.
  const { rt, tick, takes, frame, timed, read } = await pacedQuad(1)
  tick(0, false)
  const first = frame(awayCamera)
  assert.equal(rt.run.frameVerdict, 'drawnOwed', 'not said drawn: not on the canvas')
  assert.deepEqual(takes, [], 'its frame put nothing on the canvas')
  assert.equal(first.told, null, 'none shown')
  assert.deepEqual(read(), [['drawnOwed', null]], 'its row waits for its present')
  assert.equal(
    tick(1, true).length,
    1,
    'on the canvas at refresh 1, a refresh no frame is drawn at',
  )
  await answered()
  tick(2, false)
  const second = frame(camera)
  assert.deepEqual([second.told, second.as], [first.image, 'drawn'], 'told by the next frame')
  assert.deepEqual(timed(), ['drawn', 'drawnOwed'], 'its time row says it drawn once it went on')
  assert.equal(frame(camera).told, null, 'told once')
})

test('a frame held for an owed image: each told at its present, its rows and counts settled there', async () => {
  // The images a refresh later: each on the canvas two ticks after its frame, the frame drawn at
  // refresh 1 holding its submit for the image owed at refresh 2.
  const { rt, tick, frame, timed, read, counted } = await pacedQuad(2)
  tick(0, false)
  const first = frame(awayCamera)
  tick(1, false)
  const second = frame(camera)
  assert.ok(holdsImage(rt), 'the frame drawn at refresh 1 holds its submit')
  assert.equal(rt.run.frameVerdict, 'drawnOwed', 'held for its slot: not shown')
  assert.equal(pyramidSources.get(rt.gpu)?.drawn, false, 'its pyramid stands for none till sent')
  assert.equal(second.told, null, 'the first image owed at refresh 2, not on the canvas yet')
  assert.deepEqual(read(), [
    ['drawnOwed', null],
    ['drawnOwed', null],
  ])
  assert.deepEqual(counted, {}, 'counted in no verdict till settled')
  assert.equal(tick(2, true).length, 1, 'the owed image on the canvas at refresh 2')
  assert.equal(pyramidSources.get(rt.gpu)?.drawn, true, 'sent behind it: its pyramid stands')
  await answered()
  tick(3, false)
  const third = frame(awayCamera)
  assert.deepEqual([third.told, third.as], [second.image, 'drawn'], 'the newest put on, told')
  assert.ok(first.image < second.image)
  read()
  assert.deepEqual(counted, { drawn: 2 }, 'counted drawn as each went on, never drawnOwed')
  assert.deepEqual(timed().slice(0, 2), ['drawn', 'drawn'], 'each time row says it drawn')
})

test('an image owed and the frame held behind it, dropped before their slot, are said not drawn, and the view draws again', async () => {
  const { rt, tick, frame, read, counted } = await pacedQuad(2)
  tick(0, false)
  frame(awayCamera)
  tick(1, false)
  frame(camera)
  assert.ok(holdsImage(rt), 'the frame drawn at refresh 1 holds its submit')
  dropOwed(rt)
  assert.deepEqual(
    read(),
    [
      ['notDrawn', 'owedDropped'],
      ['notDrawn', 'owedDropped'],
    ],
    'never shown',
  )
  assert.deepEqual(counted, { notDrawn: 2 }, 'counted once dropped')
  assert.equal(metricsOf(rt).owedShown, null, 'none told shown')
  assert.ok(unsettledMask(rt) & NOT_DRAWN_BIT, 'its newest image dropped: the view draws again')
})

test('an image due at its slot the canvas already holds is shown there, never dropped', async () => {
  const { rt, tick, frame, read } = await pacedQuad(1)
  tick(0, false)
  const first = frame(awayCamera)
  // The canvas holds the display colour as presented: presenting it again puts nothing new on it.
  const presenter = rt.gpu.presenter!,
    holds = presenter.holds
  presenter.holds = () => true
  try {
    tick(1, true)
  } finally {
    presenter.holds = holds
  }
  await answered()
  tick(2, false)
  assert.equal(frame(camera).told, first.image, 'told shown')
  assert.deepEqual(read()[0], ['drawn', null], 'its row says it drawn')
})

test('an image due at its slot is not shown by a canvas that holds another image', async () => {
  const { rt, tick, frame, read } = await pacedQuad(1)
  tick(0, false)
  frame(awayCamera)
  const presenter = rt.gpu.presenter!,
    holds = presenter.holds
  // The canvas holds the display as presented, the display an image before the one due.
  presenter.holds = () => true
  rt.gpu.displayImage -= 1
  try {
    tick(1, true)
  } finally {
    presenter.holds = holds
  }
  await answered()
  tick(2, false)
  assert.equal(frame(camera).told, null, 'never told shown')
  assert.deepEqual(read()[0], ['notDrawn', 'owedDropped'], 'dropped')
})

test('what a frame tells shown is read alike by every reader of its metrics, at any time', async () => {
  const { rt, tick, frame } = await pacedQuad(1)
  tick(0, false)
  const first = frame(awayCamera)
  tick(1, true)
  await answered()
  tick(2, false)
  assert.equal(frame(camera).told, first.image)
  assert.equal(metricsOf(rt).owedShown, first.image, 'a second reader reads it too')
  assert.equal(metricsOf(rt).owedShownCount, 1)
})

test('a frame a capture holds tells nothing it told before: once a frame, whatever its path', async () => {
  const { rt, tick, frame } = await pacedQuad(1)
  tick(0, false)
  const first = frame(awayCamera)
  tick(1, true)
  await answered()
  tick(2, false)
  assert.equal(frame(camera).told, first.image)
  // A capture draws aside: the frame the loop asks is not drawn, and published all the same.
  Object.assign(rt.capture, { capturing: true, surfaceRenderAllowed: false })
  try {
    renderWebgpuPages(rt, camera())
  } finally {
    Object.assign(rt.capture, { capturing: false })
  }
  assert.equal(metricsOf(rt).owedShown, null, 'nothing put on since: nothing told again')
})

/** A run of the main view for the slot's steps alone, its main image `image`, no record open. */
function slotRun(image: number) {
  return {
    run: { gate: {}, frameVerdict: 'drawnOwed', owed: undefined } as unknown as WebgpuRunState,
    timing: { mainImage: image },
    views: { main: { role: 0 } },
    context: {},
  } as unknown as WebgpuPagesRuntime
}

test('two images put on since the frame before are told as many, the newest by its number, a final one by its verdict', () => {
  const rt = slotRun(4)
  drawnForSlot(rt, VERDICT.noiseFinal, -1, -1)
  owedForSlot(rt.run)
  rt.timing.mainImage = 5
  drawnForSlot(rt, VERDICT.drawn, -1, -1)
  shownAtSlot(rt, 'owed')
  shownAtSlot(rt, 'due')
  tellOwedShown(rt.run)
  assert.deepEqual({ ...owedShownOf(rt.run) }, { image: 5, verdict: VERDICT.noiseFinal, count: 2 })
  tellOwedShown(rt.run)
  assert.equal(owedShownOf(rt.run), null, 'told by one frame')
})

test('a session that goes drops the image due, owed or not, and the view draws again where it was its newest', () => {
  const rt = slotRun(4)
  drawnForSlot(rt, VERDICT.drawn, -1, -1)
  dropOwed(rt)
  assert.equal(dueImage(rt.run), NO_IMAGE, 'dropped')
  assert.equal(rt.run.frameVerdict, 'notDrawn', 'its newest image: drawn again')
  drawnForSlot(rt, VERDICT.drawn, -1, -1)
  // A main image drawn after it, with its frame.
  rt.timing.mainImage = 5
  mainDrawn(rt.run, 5)
  rt.run.frameVerdict = 'drawn'
  dropOwed(rt)
  assert.equal(rt.run.frameVerdict, 'drawn', 'an image after it drawn: nothing to draw again')
})

// A main image in no count (`composedImageNumber`: `NO_IMAGE`, an explicit render after the loop's
// image) is no newer image of the view: an owed image dropped after it is still its newest.
test('a main image in no count leaves the owed image the newest: dropped, the view draws again', () => {
  const rt = slotRun(4)
  drawnForSlot(rt, VERDICT.drawn, -1, -1)
  mainDrawn(rt.run, NO_IMAGE)
  rt.run.frameVerdict = 'drawn'
  dropOwed(rt)
  assert.equal(rt.run.frameVerdict, 'notDrawn', 'its newest image: drawn again')
})

test("an owed image dropped after a frame held still is the view's newest still: the view draws again", () => {
  const rt = slotRun(4)
  drawnForSlot(rt, VERDICT.drawn, -1, -1)
  owedForSlot(rt.run)
  // A frame stamped 5 at its entry, held still: no image drawn.
  rt.timing.mainImage = 5
  rt.run.frameVerdict = 'still'
  dropForSlot(rt, 'owed')
  assert.equal(rt.run.frameVerdict, 'notDrawn', 'the canvas shows no image the view asked')
})
