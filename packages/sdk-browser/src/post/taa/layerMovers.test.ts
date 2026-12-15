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

/** Image 5's verdict: the image an item's pose last moved in, whether an item is deformed or offset,
 *  and whether a deformation moves (a bank's track playing); no offset reads a clock. */
const verdict = (movedAt: number, unposed: boolean, deforming: boolean) =>
  layerMovers({
    blendState: { posesMovedAt: movedAt, unposed },
    run: { frame: 5 },
    vis: {
      deformationCompute: {},
      deformation: { tracks: { count: deforming ? 1 : 0 }, frame: { moving: [] } },
      drawnClasses: createPresentClasses(),
    },
  } as unknown as WebgpuPagesRuntime)

test('a see-through surface moves by itself where an item’s pose moved this image, or an item deformed or offset while a deformation moves; never for an opaque mover alone', () => {
  assert.equal(verdict(5, false, false), true, 'a pane’s pose moved this image')
  assert.equal(verdict(4, false, false), false, 'it moved the image before, and stands')
  assert.equal(verdict(4, false, true), false, 'a deformed opaque body moves, no item deformed')
  assert.equal(verdict(4, true, true), true, 'an item deformed while a deformation moves')
  assert.equal(verdict(4, true, false), false, 'an item deformed, no deformation moving')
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

test("a world's grass blades move the image by themselves: the wind and the pushers bend them", () => {
  const { rt, frame } = runtime()
  frame(true)
  frame(true)
  assert.equal(rt.gpu.velocity!.movers, false, 'nothing moves')
  ;(rt.context as { grassBlades?: object }).grassBlades = {
    entries: [{}],
    revision: 1,
    pushers: null,
  }
  frame(true)
  assert.equal(rt.gpu.velocity!.movers, true, 'the blades move by themselves')
})
