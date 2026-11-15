// A world that draws holds its benchmark under its module (`worldParts.ts`, `worldDrawing`): the
// page's word read as a run is asked, so a world switched off as it is made asks no code, not even
// for the run its 'auto' would make; and its module's stop ends the run under way. The family is a
// stand-in, counted, whose run waits for the test to let it end.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { families } from '../../session/host/families.ts'
import { drawingWorld } from '../../session/world/drawingWorld.fixture.ts'
import type { runHardwareBenchmark } from './hardwareBenchmark.ts'

/** What the stand-in's run answers: a result on an adapter the device does not state, kept for
 *  none. */
const FOUND = {
  result: {
    cpuIndex: 40,
    gpuIndex: 30,
    cpuSteps: [],
    gpuSteps: [],
    workScale: 10,
    gpuWorkScale: 10,
    gpuMultiplier: 1,
  },
  adapter: undefined,
}

test('a world switched off as it is made asks no code; its stop ends the run under way', async (t) => {
  const ended = createDeferred<void>()
  const run: typeof runHardwareBenchmark = async (_options, signal) => {
    await ended.promise
    signal?.throwIfAborted()
    return FOUND
  }
  const loads = t.mock.method(families.benchmark, 'load', async () => ({
    runHardwareBenchmark: run,
  }))
  const world = drawingWorld(t)
  world.modules.set('benchmark', false) // the page's word, as the world is made: 'auto' runs none
  await assert.rejects(world.quality.benchmark(), { code: 'MODULE_OFF' })
  assert.equal(loads.mock.callCount(), 0, 'no code asked, for the page’s run nor auto’s')
  world.modules.set('benchmark', true)
  const asked = world.quality.benchmark()
  for (let turn = 0; loads.mock.callCount() === 0 && turn < 500; turn++)
    await new Promise(setImmediate)
  assert.equal(loads.mock.callCount(), 1, 'on, a run asks its code')
  world.modules.set('benchmark', false)
  ended.resolve()
  await assert.rejects(asked, { code: 'MODULE_OFF' })
  assert.equal(world.quality.hardware, null, 'nothing found')
})
