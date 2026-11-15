// A frame the loop lives without its image (`Engine.foreseeImage`, a session that does not draw)
// asks no tick of the pace (`skipsWebgpuFrame`), so nothing would put the image waiting for its
// slot on the canvas: the frame lets everything waiting go at once (`slot.ts` `letWaitingGo`) —
// the owed image on the canvas, the frame held behind it sent, its own image put on after it, the
// texture drawn aside let go and what was retired freed —, where the held frame's encoder stayed
// open for as long as the session lived without its image, keeping back every resource retired on
// the device after it. On the quad paced two ticks a slot, its frames holding their submits
// (`slot.fixture.ts` `holding`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { renderWebgpuPages } from '../render/render.ts'
import { awayCamera } from '../backend/drawnQuad.fixture.ts'
import { backendHostApi } from '../backend/backendApi.ts'
import { freshDisplay } from '../io/displayRead.ts'
import { retireBacklog } from '../../gpu/core/frameRetire.ts'
import { awaitsSlot, holdsImage } from './slot.ts'
import { holding } from './slot.fixture.ts'

/** The frames lived after the first: none finds anything left waiting. */
const LIVED_AFTER = 4

test('a frame lived without its image while a frame holds its submit sends it, puts every image waiting on the canvas and lets the aside go: nothing held back on the device', async () => {
  const { rt, tick, takes, asides } = await holding()
  // A door draws the owed image aside and sends the held frame; the frame drawn at refresh 2 holds
  // its submit again, the texture drawn aside kept for the next door.
  freshDisplay(rt)
  // The device ran both images: the loop begins a frame at refresh 2 (`deviceSaturated`).
  rt.run.gpuFramesInFlight = 0
  assert.equal(tick(2, false).length, 1, 'the owed image at refresh 2')
  renderWebgpuPages(rt, awayCamera())
  assert.ok(holdsImage(rt), 'the frame drawn at refresh 2 holds its submit')
  assert.ok(rt.run.owed!.aside, 'the texture drawn aside kept')
  const engine = backendHostApi(rt, () => {}),
    device = rt.gpu.device!
  takes.length = 0
  engine.foreseeImage()
  assert.equal(rt.run.owed!.part, undefined, 'the held frame sent')
  assert.ok(!awaitsSlot(rt), 'no image waits for its slot')
  assert.equal(takes.length, 2, 'the owed image, then the held frame’s own: the newest shown')
  assert.equal(rt.run.owed!.aside, undefined, 'the texture drawn aside let go')
  assert.deepEqual(asides, [{ destroyed: true }], 'and destroyed, no frame submitting after it')
  const { retired, open } = retireBacklog(device)
  assert.deepEqual({ retired, open }, { retired: 0, open: 0 }, 'nothing held back on the device')
  takes.length = 0
  for (let k = 0; k < LIVED_AFTER; k++) engine.foreseeImage()
  assert.deepEqual(takes, [], 'the frames lived after it find nothing waiting')
  assert.ok(!holdsImage(rt) && !awaitsSlot(rt))
})
