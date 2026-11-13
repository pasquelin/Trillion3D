// The loop's frame drawn after its tick's rendering update (`interactiveFrame.ts`
// `drawsAfterUpdate`, `beginsAfterUpdate`): its image dated at that tick for its slot once it
// begins, an image another render begins first shown at once, as one between two ticks is. Only
// where its lead, read high from its tick, passes the refresh: else it stays in its tick.
import test from 'node:test'
import assert from 'node:assert/strict'
import { renderWebgpuPages } from '../render/render.ts'
import { awayCamera, drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import { beginsAfterUpdate, drawsAfterUpdate } from './interactiveFrame.ts'
import { slottedQuad } from './slot.fixture.ts'

test('a frame whose image waits for its slot is drawn after the update, dated at its tick; an image begun before it shows at once', async () => {
  const { rt, tick, takes } = await slottedQuad(2)
  tick(0, false)
  rt.views.main.scale.pace.reading.cpu = 8.9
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
  unpaced.rt.views.main.scale.pace.reading.cpu = 8.9
  assert.equal(drawsAfterUpdate(unpaced.rt), false, 'its image goes with it')
  const paced = await slottedQuad(2)
  paced.tick(0, true)
  paced.rt.views.main.scale.pace.reading.cpu = 8.9
  assert.equal(drawsAfterUpdate(paced.rt), false, 'a tick left out draws no frame to date')
})

test('a frame whose lead is within the refresh, of another view or on a refresh not measured stays in its tick', async () => {
  const { rt, tick } = await slottedQuad(2)
  tick(0, false)
  const { reading } = rt.views.main.scale.pace
  // The wall page's: 1.7 ms of script before 16.1 ms of GPU time on a 120 Hz display.
  reading.cpu = 1.7
  assert.equal(drawsAfterUpdate(rt), false, 'its tick’s update hands the slot’s image in time')
  reading.cpu = 8.9
  const { views } = rt,
    main = views.main
  views.active = { ...main }
  assert.equal(drawsAfterUpdate(rt), false, 'a frame of another view is drawn in its tick')
  views.active = main
  assert.equal(drawsAfterUpdate(rt), true, 'a lead past the refresh: drawn after the update')
  const unmeasured = await drawnQuad()
  const { scale } = unmeasured.rt.views.main
  Object.defineProperty(scale, 'presentsAfter', { value: 2 })
  unmeasured.rt.run.presentFrom = 0
  scale.pace.reading.cpu = 20
  assert.equal(scale.refreshMs, null, 'no refresh measured yet')
  assert.equal(drawsAfterUpdate(unmeasured.rt), false, 'no refresh to pass: drawn in its tick')
})
