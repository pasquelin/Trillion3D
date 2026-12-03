// An image the frame pace puts on the canvas at its slot, a refresh or more after its frame, is
// never said shown at that frame (#1618, I4): its frame says it `drawnOwed` — drawn, not on the
// canvas, which still shows the image before —, the frame of the refresh that puts it there tells
// it shown by its number (`FrameMetrics.owedShown`) and its why row says it drawn; one dropped
// before its slot is said not drawn (`owedDropped`). On the quad paced on a 120 Hz display
// (`slot.fixture.ts`), each image two ticks after its frame, a frame drawn at refresh 1 holding its
// submit for the image owed at refresh 2.
import test from 'node:test'
import assert from 'node:assert/strict'
import { renderWebgpuPages } from '../render/render.ts'
import { awayCamera } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import { createWhyRecord } from '../../diagnostic/why/record.ts'
import { openWhy } from '../../diagnostic/why/window.ts'
import { metricsOf } from '../io/metrics.ts'
import { dropOwed, holdsImage } from './slot.ts'
import { slottedQuad } from './slot.fixture.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** The quad paced two ticks a slot, its why record open, its frames numbered in turn; `frame`
 *  draws one at `view` and gives its number, `told` what the frame of the last tick tells shown. */
async function pacedQuad() {
  const quad = await slottedQuad(2, { why: createWhyRecord() })
  const reader = openWhy(quad.rt.run.gate.why!)
  let image = 0
  const frame = (view: typeof camera) => {
    quad.rt.timing.mainImage = ++image
    renderWebgpuPages(quad.rt, view())
    return image
  }
  const told = (rt: WebgpuPagesRuntime) => metricsOf(rt).owedShown
  return { ...quad, reader, frame, told }
}

test('a paced image is drawnOwed at its frame, the canvas showing the one before, and told shown at the refresh that puts it on', async () => {
  const { rt, tick, takes, frame, told, reader } = await pacedQuad()
  tick(0, false)
  const first = frame(awayCamera)
  assert.equal(rt.run.frameVerdict, 'drawnOwed', 'not said drawn: not on the canvas')
  assert.deepEqual(takes, [], 'its frame put nothing on the canvas')
  assert.equal(told(rt), null, 'none shown')
  tick(1, false)
  const second = frame(camera)
  assert.ok(holdsImage(rt), 'the frame drawn at refresh 1 holds its submit')
  assert.equal(rt.run.frameVerdict, 'drawnOwed', 'held for its slot: not shown')
  assert.equal(told(rt), null, 'the first image owed at refresh 2, not on the canvas yet')
  assert.equal(tick(2, true).length, 1, 'the owed image on the canvas at refresh 2')
  assert.equal(told(rt), first, 'told shown at the refresh that put it on')
  await new Promise((done) => setImmediate(done))
  assert.equal(tick(3, true).length, 1, 'the held frame’s image on the canvas at its slot')
  assert.equal(told(rt), second, 'told shown in turn')
  const rows = reader.read()!.images.filter(({ role }) => role === 'main')
  assert.deepEqual(
    rows.map(({ verdict, notDrawn }) => [verdict, notDrawn]),
    [
      ['drawn', null],
      ['drawn', null],
    ],
    'each row says it drawn once it went on',
  )
  tick(4, false)
  assert.equal(told(rt), null, 'a tick that draws tells only what it puts on')
})

test('an image owed and the frame held behind it, dropped before their slot, are said not drawn', async () => {
  const { rt, tick, frame, told, reader } = await pacedQuad()
  tick(0, false)
  frame(awayCamera)
  tick(1, false)
  frame(camera)
  assert.ok(holdsImage(rt), 'the frame drawn at refresh 1 holds its submit')
  dropOwed(rt)
  const rows = reader.read()!.images.filter(({ role }) => role === 'main')
  assert.deepEqual(
    rows.map(({ verdict, notDrawn }) => [verdict, notDrawn]),
    [
      ['notDrawn', 'owedDropped'],
      ['notDrawn', 'owedDropped'],
    ],
    'never shown',
  )
  assert.equal(told(rt), null, 'none told shown')
})
