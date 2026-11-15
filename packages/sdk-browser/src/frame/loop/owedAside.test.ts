// How long the texture an owed image is drawn aside into lives (`owedAside.ts`): counted in the
// loop's frames, the ticks the pace leaves out between two of them uncounted (`ASIDE_FRAMES`) — a
// pace spacing its frames three refreshes apart, its image read at every frame (a recording, a
// display read), draws every owed image into one texture, where a count in ticks let it go before
// the next door and made one of the display's size a frame —; one read leaves none held for as long
// as frames hold their submits. On the quad paced on a 120 Hz display (`slot.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { renderWebgpuPages } from '../render/render.ts'
import { awayCamera } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { freshDisplay } from '../io/displayRead.ts'
import { holdsImage } from './slot.ts'
import { asidesOf, holding, regime, settled, slottedQuad } from './slot.fixture.ts'

/** The frames the loop begins in a pace spacing them three refreshes apart. */
const FRAMES = 6

/** A frame the loop begins at refresh `k` (`tick`), the device having run every image it held. */
function begin(
  rt: WebgpuPagesRuntime,
  tick: Awaited<ReturnType<typeof slottedQuad>>['tick'],
  k: number,
) {
  rt.run.gpuFramesInFlight = 0
  return tick(k, false)
}

test('a pace spacing its frames three refreshes apart, its image read at every frame, draws every owed image aside into one texture', async () => {
  // Each image on the canvas four refreshes after its frame: a frame begun three refreshes after
  // the one before holds its submit for the last image's slot.
  const { rt, tick } = await slottedQuad(4)
  regime(rt, true)
  const asides = asidesOf(rt)
  for (let frame = 0; frame < FRAMES; frame++) {
    const at = 3 * frame
    begin(rt, tick, at)
    renderWebgpuPages(rt, frame % 2 ? camera() : awayCamera())
    if (frame > 0) assert.ok(holdsImage(rt), `the frame begun at refresh ${at} holds its submit`)
    freshDisplay(rt)
    assert.ok(!holdsImage(rt), 'sent at the read')
    tick(at + 1, true)
    tick(at + 2, true)
  }
  assert.deepEqual(settled(rt, asides), [{ destroyed: false }], 'one texture for every door')
})

test('a texture no door drew into for two of the loop’s frames is let go while frames still hold their submits, the ticks the pace leaves out uncounted', async () => {
  const { rt, tick, asides } = await holding()
  freshDisplay(rt)
  assert.equal(tick(2, true).length, 1, 'the owed image on the canvas at its slot, refresh 2')
  assert.equal(tick(3, true).length, 1, 'its own image on the canvas at its slot, refresh 3')
  for (let k = 4; k < 8; k++) tick(k, true)
  assert.deepEqual(settled(rt, asides), [{ destroyed: false }], 'kept over the ticks left out')
  begin(rt, tick, 8)
  begin(rt, tick, 9)
  assert.deepEqual(settled(rt, asides), [{ destroyed: false }], 'kept two frames past its present')
  begin(rt, tick, 10)
  assert.ok(rt.views.main.scale.holdsSubmits, 'frames still hold their submits')
  assert.deepEqual(settled(rt, asides), [{ destroyed: true }], 'let go at the third')
})
