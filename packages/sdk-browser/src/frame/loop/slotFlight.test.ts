// The loop's admission behind an image that missed its refresh (`interactiveFrame.ts`
// `waitsForDevice`, `../framePaceFlight.ts` `behind`), on the quad's runtime paced five refreshes an image:
// drawn at refresh 0, put on the canvas at refresh 4, due on the display at refresh 5.
import test from 'node:test'
import assert from 'node:assert/strict'
import { renderWebgpuPages } from '../render/render.ts'
import { awayCamera } from '../backend/drawnQuad.fixture.ts'
import { HZ120 } from '../scale/scaleFit.fixture.ts'
import { slottedQuad } from './slot.fixture.ts'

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
