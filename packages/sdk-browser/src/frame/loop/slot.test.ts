// The paced image's slot on the quad's runtime, drawn through the composition into a host canvas
// that notes each texture taken from it (`slot.ts`, `../framePace.ts`): the loop's ticks on the
// document's timeline, the pace's slot and its left-out ticks set by the test.
import test from 'node:test'
import assert from 'node:assert/strict'
import { renderWebgpuPages } from '../render/render.ts'
import { awayCamera } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import { holdsImage } from './slot.ts'
import { drawsApartWebgpuFrame } from './interactiveFrame.ts'
import { slottedQuad } from './slot.fixture.ts'

test('a paced frame drawn through the composition takes no canvas texture: the loop puts its image on the canvas at its slot', async () => {
  // Paced at five refreshes: drawn at refresh 0, refreshes 1 to 4 left out.
  const { rt, tick, takes } = await slottedQuad(4)
  tick(0, false)
  // A camera moved: the frame is drawn, composed, submitted.
  renderWebgpuPages(rt, awayCamera())
  assert.equal(takes.length, 0, 'its frame takes no canvas texture')
  for (let k = 1; k < 4; k++) assert.equal(tick(k, true).length, 0, `nothing at refresh ${k}`)
  assert.equal(tick(4, true).length, 1, 'put on the canvas at refresh 4, the last of its slot')
  // The device ran its work before its refresh: its answer lands (the kit's device answers at once),
  // else the loop reads a miss at refresh 5 and leaves it out (`../framePaceFlight.ts` `behind`).
  await new Promise((done) => setImmediate(done))
  assert.equal(tick(5, false).length, 0, 'once')
  // Two images on the device: the loop begins no third, whatever the pace (`deviceSaturated`).
  rt.run.gpuFramesInFlight = 2
  tick(6, false, true)
})

test('a frame drawn before the last image went on the canvas holds its submit till that present, then follows it', async () => {
  // The images a refresh later (`framePace.ts` `late`): each on the canvas two ticks after its
  // frame, a frame begun a tick after the one before.
  const { rt, tick, takes } = await slottedQuad(2)
  tick(0, false)
  renderWebgpuPages(rt, awayCamera())
  const sent = rt.run.gpuFramesInFlight
  assert.deepEqual(tick(1, false), [], 'the image owed at refresh 2 is not put on the canvas early')
  renderWebgpuPages(rt, camera())
  assert.ok(holdsImage(rt), 'the frame drawn at refresh 1 holds its submit')
  assert.equal(rt.run.gpuFramesInFlight, sent, 'none of its work reached the device')
  assert.deepEqual(takes, [], 'nor the canvas')
  assert.deepEqual(tick(2, true), [sent], 'the owed image on the canvas at refresh 2, ahead of it')
  assert.ok(!holdsImage(rt), 'the held frame sent there')
  assert.equal(rt.run.gpuFramesInFlight, sent + 1, 'behind that present')
  // The device ran the image of refresh 0 by its refresh 3: its answer lands, else the loop reads a
  // miss there and moves the next slot a refresh on (`../framePaceFlight.ts` `behind`).
  await new Promise((done) => setImmediate(done))
  assert.equal(tick(3, true).length, 1, 'its own image on the canvas at its slot, refresh 3')
})

test('an owed image whose present throws still has the frame held behind it sent, nothing left open', async () => {
  const { rt, tick } = await slottedQuad(2)
  tick(0, false)
  renderWebgpuPages(rt, awayCamera())
  const sent = rt.run.gpuFramesInFlight
  tick(1, false)
  renderWebgpuPages(rt, camera())
  assert.ok(holdsImage(rt), 'the frame drawn at refresh 1 holds its submit')
  // The canvas fails as the owed image goes on it, at refresh 2.
  const presenter = rt.gpu.presenter!,
    holds = presenter.holds
  presenter.holds = () => {
    throw new Error('PRESENT_FAILED')
  }
  try {
    assert.throws(() => tick(2, true), /PRESENT_FAILED/)
  } finally {
    presenter.holds = holds
  }
  assert.ok(!holdsImage(rt), 'the held frame sent whatever the present threw')
  assert.equal(rt.run.gpuFramesInFlight, sent + 1, 'its work on the device')
  assert.equal(rt.timing.frameEncoder, undefined, 'its encoder settled')
})

test('a tick that puts a paced image on the canvas has its frame drawn apart, after it; one that puts none draws at once', async () => {
  const { rt, tick } = await slottedQuad(2)
  tick(0, false)
  assert.equal(drawsApartWebgpuFrame(rt), false, 'nothing on the canvas at refresh 0')
  renderWebgpuPages(rt, awayCamera())
  tick(1, false)
  assert.equal(drawsApartWebgpuFrame(rt), false, 'its image owed at refresh 2, none put on at 1')
  renderWebgpuPages(rt, camera())
  // The device ran both images: the loop begins a frame at refresh 2 (`deviceSaturated`).
  rt.run.gpuFramesInFlight = 0
  assert.equal(tick(2, false).length, 1, 'the owed image on the canvas at refresh 2')
  assert.ok(drawsApartWebgpuFrame(rt), 'the frame of refresh 2 drawn after it')
})
