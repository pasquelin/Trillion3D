// A see-through surface moves by itself only where a transparent item does (`layerMovers`, #1598): its
// pose moved in this very image (`WebgpuBlendState.posesMovedAt`), or, for an item deformed or offset
// (`unposed`), a deformation or an offset that reads a clock moves. A car driving below a glass tower
// moves something by itself (`imageMovers`) but no pane: the reflections' front surface, which has no
// vector, then stands (`reflectionFrontStill`), where it was held moving as long as anything moved.
// Mutants, each red here: `layerMovers` returning `movers` (`velocity.layerMovers = velocity.movers`);
// the image's stamp not compared (`posesMovedAt >= 0`); the `unposed` term dropped, or taken without
// a deformation moving.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPresentClasses } from '../../gpu/core/presentClasses.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { layerMovers } from './velocityFrame.ts'
import { runtime } from './frame.fixture.ts'
import { servedFamily } from '../../frame/slots/passSlot.fixture.ts'

/** Image 5's verdict: the image an item's pose last moved in, whether an item is deformed or offset,
 *  and whether a deformation moves (a bank’s track posed otherwise: one that stands is still), as this view
 *  drew it last, 7 poses in); no offset reads a clock. */
const verdict = (movedAt: number, unposed: boolean, deforming: boolean) =>
  layerMovers({
    gpu: { velocity: { frame: { tracksSeen: 7 } } },
    blendState: { posesMovedAt: movedAt, unposed },
    run: { frame: 5 },
    vis: {
      deformationCompute: {},
      deformation: { tracks: { count: 1, poses: deforming ? 8 : 7 }, frame: { moving: [] } },
      drawnClasses: createPresentClasses(),
    },
  } as unknown as WebgpuPagesRuntime)

test('a see-through surface moves by itself where an item’s pose moved this image, or an item deformed or offset while a deformation moves; never for an opaque mover alone', () => {
  assert.equal(verdict(5, false, false), true, 'a pane’s pose moved this image')
  assert.equal(verdict(4, false, false), false, 'it moved the image before, and stands')
  assert.equal(verdict(4, false, true), false, 'a deformed opaque body moves, no item deformed')
  assert.equal(verdict(4, true, true), true, 'an item deformed while a deformation moves')
  assert.equal(verdict(4, true, false), false, 'an item deformed, its track stands')
})

test('the velocity stage tells a see-through surface’s motion apart from the image’s: an opaque placement moving moves none, a pane’s pose moved this image does', () => {
  const { rt, frame } = runtime()
  const selection = rt.run.gpuSelection as unknown as { posesMoving: boolean }
  const told = () => [rt.gpu.velocity!.movers, rt.gpu.velocity!.layerMovers]
  // The first image compares the scene with none (`scan`): anything may move.
  frame(true)
  assert.deepEqual(told(), [true, true], 'the first image')
  // A car drives: a placement moves by itself, no transparent item.
  selection.posesMoving = true
  frame(true)
  assert.deepEqual(told(), [true, false], 'a car drives')
  // The next image's walk of the poses finds a pane moved.
  rt.blendState.posesMovedAt = rt.run.frame + 1
  frame(true)
  assert.deepEqual(told(), [true, true], 'a pane moved')
  // Nothing moves: no see-through surface either.
  selection.posesMoving = false
  rt.blendState.posesMovedAt = rt.run.frame + 1
  frame(true)
  assert.deepEqual(told(), [false, false], 'nothing moves')
})

// A row of the pass slots moves the image by itself only while what it drew moves (`movesBySelf`):
// a world that grows blades with no wind nor push leaves it still, where the blades held at all
// once kept every view moving and its history from converging.
test("a pass slot's row moves the image by itself only while what it drew moves: grass standing leaves it still", async (t) => {
  let moving = false
  const served = servedFamily('grassBlades', async () => ({
    passSlot: { movesBySelf: () => moving },
  }))
  served.open()
  t.after(served.restore)
  await served.demand.load()
  const { rt, frame } = runtime()
  ;(rt.context as { grassBlades?: object }).grassBlades = {
    entries: [{}],
    revision: 1,
    pushers: null,
  }
  frame(true)
  frame(true)
  assert.equal(rt.gpu.velocity!.movers, false, 'the blades stand: nothing moves')
  moving = true
  frame(true)
  assert.equal(rt.gpu.velocity!.movers, true, 'the wind bends them: they move by themselves')
})

// Quality review of #1874 (#1867): the second view drawn at a step of the clock found its track posed already by the first, and took a character that
// moves in it for still. Red before: still, the count of the poses read by no view.
test('a banked character moves in each view until that view draws its pose, whichever drew it first', () => {
  const { rt, frame } = runtime()
  const tracks = { poses: 0 }
  Object.assign(rt.vis, {
    deformationCompute: {},
    deformation: { tracks, frame: { moving: [] } },
  })
  frame(true)
  frame(true)
  assert.equal(rt.gpu.velocity!.movers, false, 'its track stands')
  tracks.poses++
  frame(true)
  assert.equal(rt.gpu.velocity!.movers, true, 'posed for another view, new to this one')
  frame(true)
  assert.equal(rt.gpu.velocity!.movers, false, 'drawn here, it stands')
})
