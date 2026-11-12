// A capture that takes the slot puts the images the loop owes the canvas on it first, the frame
// held behind them sent (`captureAside`): while it holds the loop's frames no tick would put them
// there (`skipsWebgpuFrame`), and the canvas showed the image before them the capture's whole
// length. On the quad's runtime paced on a 120 Hz display (`slottedQuad`), the slot asked whether an
// image is owed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { renderWebgpuPages } from '../render/render.ts'
import { awayCamera } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import { NO_OVERRIDES } from '../backend/state/viewOverrides.ts'
import { slottedQuad } from '../loop/slot.fixture.ts'
import { holdsImage, owesPresent } from '../loop/slot.ts'
import { captureColorView } from './colorCapture.ts'
import { captureHdrViews } from './hdrCapture.ts'

test('an engine capture that takes the slot puts the image owed at its slot on the canvas first, before its first await', async () => {
  // Each image on the canvas two ticks after its frame: drawn at refresh 0, owed at refresh 2.
  const { rt, tick, takes } = await slottedQuad(2)
  tick(0, false)
  renderWebgpuPages(rt, awayCamera())
  assert.deepEqual(tick(1, false), [], 'not on the canvas before its slot')
  assert.ok(owesPresent(rt), 'owed at its slot')
  const revision = rt.run.imageRevision
  const drawing = captureHdrViews(rt, { size: 8, cameras: [], overrides: NO_OVERRIDES, copy() {} })
  assert.equal(takes.length, 1, 'on the canvas as the slot is taken, never after the capture')
  assert.equal(rt.run.imageRevision, revision + 1)
  assert.ok(!owesPresent(rt), 'owed no more')
  await drawing
})

test('a page capture that takes the slot puts the image owed on the canvas, then sends the frame held behind it and puts its image on as well', async () => {
  const { rt, tick, takes } = await slottedQuad(2)
  tick(0, false)
  renderWebgpuPages(rt, awayCamera())
  tick(1, false)
  renderWebgpuPages(rt, camera())
  assert.ok(holdsImage(rt), 'the frame drawn at refresh 1 holds its submit')
  const sent = rt.run.gpuFramesInFlight
  takes.length = 0
  const capturing = captureColorView(rt, awayCamera(), { width: 16, height: 16 })
  assert.deepEqual(takes, [sent, sent + 1], 'the owed image, then the held one behind its work')
  assert.ok(!holdsImage(rt) && !owesPresent(rt), 'nothing held nor owed')
  assert.ok(Number.isNaN(rt.run.presentDue))
  await capturing
})
