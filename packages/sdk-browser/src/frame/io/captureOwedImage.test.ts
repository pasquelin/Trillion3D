// A capture that takes the slot puts the image the loop owes the canvas on it first, the frame held
// behind it sent, that frame's image left for its own slot (`captureAside`, `presentFirstWaiting`),
// which a tick the capture holds reaches (`skipsWebgpuFrame`, `presentWhileHeld`), else the first
// after it: the canvas never shows the image before them the capture's whole length, nor one put on
// over another unseen. On the quad's runtime paced on a 120 Hz display (`slottedQuad`), the slot
// asked whether an image is owed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { renderWebgpuPages } from '../render/render.ts'
import { awayCamera } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import { NO_OVERRIDES } from '../backend/state/viewOverrides.ts'
import { surfaceRewritePipeline } from '../../lighting/deferred/surfaceOverride.ts'
import { slottedQuad } from '../loop/slot.fixture.ts'
import { holdsImage } from '../loop/slot.ts'
import { captureColorView } from './colorCapture.ts'
import { captureHdrViews } from './hdrCapture.ts'

test('an engine capture that takes the slot puts the image owed at its slot on the canvas first, before its first await', async () => {
  // Each image on the canvas two ticks after its frame: drawn at refresh 0, owed at refresh 2.
  const { rt, tick, takes } = await slottedQuad(2)
  tick(0, false)
  renderWebgpuPages(rt, awayCamera())
  assert.deepEqual(tick(1, false), [], 'not on the canvas before its slot')
  assert.ok(Number.isFinite(rt.run.owed?.due), 'owed at its slot')
  const revision = rt.run.imageRevision
  const drawing = captureHdrViews(rt, { size: 8, cameras: [], overrides: NO_OVERRIDES, copy() {} })
  assert.equal(takes.length, 1, 'on the canvas as the slot is taken, never after the capture')
  assert.equal(rt.run.imageRevision, revision + 1)
  assert.ok(!Number.isFinite(rt.run.owed?.due), 'owed no more')
  await drawing
})

// A capture's program landing — the surfaces' rewrite, compiled after the first image — moves
// nothing of the slot: the paced image drawn after it waits for its slot like any other.
test('a paced frame drawn after a capture’s program landed takes no canvas texture before its slot, one at it', async () => {
  const { rt, tick, takes } = await slottedQuad(4)
  await surfaceRewritePipeline(rt.gpu.device!).prepare()
  tick(0, false)
  renderWebgpuPages(rt, awayCamera())
  assert.deepEqual(takes, [], 'nothing on the canvas with its frame')
  for (let k = 1; k < 4; k++) assert.deepEqual(tick(k, true), [], `nothing at refresh ${k}`)
  assert.equal(tick(4, true).length, 1, 'on the canvas at its slot, refresh 4')
})

/** The quad's frame drawn at refresh 1 holding its submit for the image owed at refresh 2, and a
 *  capture of the colour view taken then (`captureColorView`): what the canvas took as it began. */
async function captureWhileHeld() {
  const quad = await slottedQuad(2)
  const { rt, tick, takes } = quad
  tick(0, false)
  renderWebgpuPages(rt, awayCamera())
  tick(1, false)
  renderWebgpuPages(rt, camera())
  assert.ok(holdsImage(rt), 'the frame drawn at refresh 1 holds its submit')
  const sent = rt.run.gpuFramesInFlight
  takes.length = 0
  const capturing = captureColorView(rt, awayCamera(), { width: 16, height: 16 })
  assert.deepEqual(takes, [sent], 'the owed image alone, before the held work')
  assert.ok(!holdsImage(rt) && !Number.isFinite(rt.run.owed?.due), 'nothing held nor owed')
  assert.ok(rt.run.gpuFramesInFlight > sent, 'the held frame sent')
  assert.ok(Number.isFinite(rt.run.presentDue), 'the held image due at its slot')
  return { ...quad, capturing }
}

// One image a task: the held frame's image put on behind the owed one, in the same task, would leave
// the owed one never seen. It waits for its own slot, which a tick the capture holds reaches
// (`presentWhileHeld`).
test('a page capture that takes the slot puts the image owed on the canvas and sends the frame held behind it, whose image goes on at its own slot while the capture holds the frames', async () => {
  const { rt, tick, capturing } = await captureWhileHeld()
  assert.deepEqual(tick(2, false), [], 'not before its slot, the capture holding the frames')
  assert.equal(tick(3, false).length, 1, 'on the canvas at its slot, refresh 3')
  assert.ok(Number.isNaN(rt.run.presentDue))
  await capturing
})

test('a capture that takes the slot puts the image owed on the canvas and sends the frame held behind it, whose image waits for its own slot: the first tick after the capture puts it on', async () => {
  const { tick, capturing } = await captureWhileHeld()
  await capturing
  assert.deepEqual(tick(2, true), [], 'not on the canvas before its slot')
  assert.equal(tick(3, true).length, 1, 'on the canvas at its slot, refresh 3')
})
