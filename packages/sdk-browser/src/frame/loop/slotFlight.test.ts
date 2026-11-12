// The loop's admission after a late image (`interactiveFrame.ts` `waitsForDevice`, `slot.ts`
// `sendImage`, `../framePace.ts` `overdue`), on the quad's runtime paced five refreshes an image:
// drawn at refresh 0, put on the canvas at refresh 4, due on the display at refresh 5.
import test from 'node:test'
import assert from 'node:assert/strict'
import { renderWebgpuPages } from '../render/render.ts'
import { awayCamera } from '../backend/drawnQuad.fixture.ts'
import { slottedQuad } from './slot.fixture.ts'

/** The quad with its image of refresh 0 sent and still on the device past its slot (a spike): the
 *  device's answer for it not come. */
async function spiked() {
  const quad = await slottedQuad(4)
  quad.tick(0, false)
  renderWebgpuPages(quad.rt, awayCamera())
  quad.rt.run.gpuFramesInFlight = 1
  for (let k = 1; k <= 4; k++) quad.tick(k, true)
  return quad
}

test('an image still on the device a refresh past its vsync holds the loop’s frames till the device ran it all: the next frame begins on an idle device', async () => {
  const { rt, tick } = await spiked()
  // At its own vsync it may yet end before it: a frame begins.
  tick(5, false)
  // A refresh past it, still running: shown late whatever comes, and any frame begun behind it.
  tick(6, false, true)
  tick(7, false, true)
  rt.run.gpuFramesInFlight = 0
  tick(8, false)
})

test('the loop waits for the device a pause at most, and never on a lost device', async () => {
  // A device whose answer never comes: a pause after the wait began, the loop draws.
  const stuck = await spiked()
  for (let k = 6; k < 18; k++) stuck.tick(k, false, true)
  stuck.tick(19, false)
  // A device lost while the loop waits: its loss, not the wait, stops the loop.
  const lost = await spiked()
  lost.tick(6, false, true)
  lost.rt.run.lost = true
  lost.tick(7, false)
})
