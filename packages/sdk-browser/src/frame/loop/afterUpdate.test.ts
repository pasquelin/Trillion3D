// The loop's frame drawn after its tick's rendering update (`interactiveFrame.ts`
// `drawsAfterUpdate`, `beginsAfterUpdate`): its image dated at that tick for its slot once it
// begins, an image another render begins first shown at once, as one between two ticks is.
import test from 'node:test'
import assert from 'node:assert/strict'
import { renderWebgpuPages } from '../render/render.ts'
import { awayCamera } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import { beginsAfterUpdate, drawsAfterUpdate } from './interactiveFrame.ts'
import { slottedQuad } from './slot.fixture.ts'

test('a frame whose image waits for its slot is drawn after the update, dated at its tick; an image begun before it shows at once', async () => {
  const { rt, tick, takes } = await slottedQuad(2)
  tick(0, false)
  assert.equal(drawsAfterUpdate(rt), true, 'its image waits two ticks for its slot')
  // A render that begins before the loop's frame — a page's own, an explicit one — dates nothing.
  renderWebgpuPages(rt, awayCamera())
  assert.equal(takes.length, 1, 'that image goes on the canvas at once')
  beginsAfterUpdate(rt)
  assert.equal(rt.views.main.scale.flight.begun, 0, 'the frame dated at its tick, its due with it')
  renderWebgpuPages(rt, camera())
  assert.equal(takes.length, 1, 'the loop’s frame takes no canvas texture: its image waits')
  assert.equal(tick(1, true).length, 0, 'nothing at the next tick')
  assert.equal(tick(2, true).length, 1, 'on the canvas at its slot, two ticks after its tick')
})

test('a frame whose image goes on the canvas with it, or of a tick left out, is drawn in its tick', async () => {
  const unpaced = await slottedQuad(0)
  unpaced.tick(0, false)
  assert.equal(drawsAfterUpdate(unpaced.rt), false, 'its image goes with it')
  const paced = await slottedQuad(2)
  paced.tick(0, true)
  assert.equal(drawsAfterUpdate(paced.rt), false, 'a tick left out draws no frame to date')
})
