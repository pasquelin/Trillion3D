// The loop's admission behind an image that missed its refresh (`interactiveFrame.ts`
// `waitsForDevice`, `../framePaceFlight.ts` `behind`), on the quad's runtime paced five refreshes an image:
// drawn at refresh 0, put on the canvas at refresh 4, due on the display at refresh 5.
import test from 'node:test'
import assert from 'node:assert/strict'
import { renderWebgpuPages } from '../render/render.ts'
import { awayCamera } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import { HZ120 } from '../scale/scaleFit.fixture.ts'
import { slottedQuad } from './slot.fixture.ts'
import { holdsWebgpuFrame } from './interactiveFrame.ts'

/** Whether `ms` is `refreshes` of 120 Hz, to the rounding of their sums. */
const at120 = (ms: number, refreshes: number) => Math.abs(ms - refreshes * HZ120) < 1e-9

/** The quad with its image of refresh 0 sent and still on the device past its slot (a slow image):
 *  the device's answer for it not come. The kit's device answers at once: its answer is let land
 *  first, then the image is held on the device — set before it, the count was lowered by that
 *  answer as the test awaited the quad, and no tick ever saw the image running. */
async function spiked() {
  const quad = await slottedQuad(4)
  quad.tick(0, false)
  renderWebgpuPages(quad.rt, awayCamera())
  await new Promise((done) => setImmediate(done))
  quad.rt.run.gpuFramesInFlight = 1
  for (let k = 1; k <= 4; k++) quad.tick(k, true)
  const { flight } = quad.rt.views.main.scale
  return { ...quad, flight, due: () => flight.dues[(flight.sent - 1) % flight.dues.length] }
}

test('an image still on the device at the tick of its refresh — a miss of under a refresh, answered at once after it — leaves that tick out and costs the frame begun next one refresh, once', async () => {
  const { rt, tick, flight, due } = await spiked()
  assert.ok(at120(due(), 5), 'due at refresh 5')
  // At its own refresh, still running: shown a refresh later at the soonest.
  tick(5, false, true)
  assert.ok(at120(due(), 6), 'due a refresh later')
  assert.ok(at120(flight.shift, 1), 'the frame begun next a refresh past its cadence')
  assert.equal(flight.missed, 1)
  // Answered: the frame the pace begins then draws, and spends the wait.
  rt.run.gpuFramesInFlight = 0
  tick(6, false)
  assert.equal(flight.shift, 0, 'spent by the frame begun')
  assert.equal(flight.missed, 1, 'one miss, one refresh')
})

test('a miss of three refreshes costs three, the image due at the refresh after the last tick left out', async () => {
  const { rt, tick, flight, due } = await spiked()
  for (let k = 5; k <= 7; k++) tick(k, false, true)
  assert.ok(at120(due(), 8), `due ${due()}`)
  assert.ok(at120(flight.shift, 3), `shift ${flight.shift}`)
  assert.equal(flight.missed, 3)
  rt.run.gpuFramesInFlight = 0
  tick(8, false)
  assert.equal(flight.shift, 0)
})

test('an image the device still runs before the tick of its refresh leaves no tick out', async () => {
  const { rt, tick, flight } = await spiked()
  // Refresh 4 is its slot, a refresh before it is due: the pace draws, nothing is late yet.
  rt.run.gpuFramesInFlight = 1
  tick(4, false)
  assert.equal(flight.missed, 0)
})

test('an image waiting for its slot behind one that missed its refresh goes on the canvas a whole refresh later, on the phase the miss set — never at its old slot, a refresh after the late one', async () => {
  // Two ticks a slot: the image of refresh 0 on the canvas at refresh 2, due on the display at 3;
  // the image of refresh 2 waits for refresh 4. The first still runs at refresh 3: shown at 4, a
  // refresh late. The second's slot moves with it, a whole refresh (`interactiveFrame.ts`
  // `waitsForDevice`): on the canvas at 5, shown at 6 — two refreshes after the late one, as their
  // frames began; at its old slot it would be shown at 5, one refresh after it.
  const { rt, tick } = await slottedQuad(2)
  tick(0, false)
  renderWebgpuPages(rt, awayCamera())
  await new Promise((done) => setImmediate(done))
  rt.run.gpuFramesInFlight = 1
  tick(1, true)
  assert.equal(tick(2, false).length, 1, 'the image of refresh 0 at its slot')
  renderWebgpuPages(rt, camera())
  assert.ok(at120(rt.run.presentDue, 3.5), 'the image of refresh 2 waits for refresh 4')
  tick(3, false, true)
  assert.ok(at120(rt.run.presentDue, 4.5), `moved a whole refresh: ${rt.run.presentDue}`)
  // The device ran the late image: the one behind it still runs.
  rt.run.gpuFramesInFlight = 1
  assert.equal(tick(4, true).length, 0, 'not at its old slot')
  assert.equal(tick(5, true).length, 1, 'on the canvas a refresh later')
})

test('the loop leaves ticks out behind a miss a pause at most, and never on a lost device', async () => {
  // A device whose answer never comes: a pause after the first miss, the loop draws.
  const stuck = await spiked()
  for (let k = 5; k <= 16; k++) stuck.tick(k, false, true)
  stuck.tick(18, false)
  // A device lost while the loop is behind: its loss, not the miss, stops the loop.
  const lost = await spiked()
  lost.tick(5, false, true)
  lost.rt.run.lost = true
  lost.tick(6, false)
})

test('a tick a capture holds still judges the image late at it: the phase moves as at any tick, never a second time after the capture', async () => {
  const { rt, tick, flight } = await spiked()
  rt.capture.capturing = true
  try {
    // Red where a held tick judged nothing: the image after it moved the phase once more.
    tick(5, false, false)
  } finally {
    rt.capture.capturing = false
  }
  assert.equal(flight.missed, 1)
})

test('the pace is told where its images go before the device’s admission reads it: a tick left out for a saturated device under a view placed over the canvas', async () => {
  const { rt, tick } = await slottedQuad(2),
    { scale } = rt.views.main,
    told: boolean[] = [],
    placed = scale.placed
  scale.placed = (slotted: boolean, alone: boolean) => {
    told.push(slotted)
    placed(slotted, alone)
  }
  rt.views.persistent.push({ ownsCanvas: false } as (typeof rt.views.persistent)[number])
  rt.run.gpuFramesInFlight = 2
  // Red where only the pace's own skip told it, which a saturated device's tick never reaches.
  tick(0, false, true)
  assert.deepEqual(told, [false])
})

test('a frame held to measure the display sends no image: the tick it began at is no explicit render’s', async () => {
  const { rt } = await slottedQuad(2),
    { scale } = rt.views.main
  Object.defineProperty(scale, 'measuring', { configurable: true, value: true })
  scale.flight.begun = 100
  assert.equal(holdsWebgpuFrame(rt), true)
  // Red where it stayed: a render after it dated as a loop image begun at that tick.
  assert.ok(Number.isNaN(scale.flight.begun))
})

test('a main image is dated as the queue took it, before what closes its submit: its flight reads the run’s date', async () => {
  const { rt, flight } = await spiked()
  // Red where the flight dated it after the submit closed: its lead long by that closing.
  assert.equal(flight.sents[(flight.sent - 1) % flight.sents.length], rt.run.delay.sentAt)
  assert.ok(Number.isFinite(rt.run.delay.sentAt))
})
