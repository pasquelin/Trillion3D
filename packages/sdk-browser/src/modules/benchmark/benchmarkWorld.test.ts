// A world that draws holds its benchmark under its module (`worldParts.ts`, `worldDrawing`): the
// page's word read as a run is asked, so a world switched off as it is made asks no code, not even
// for the run its 'auto' would make; and its module's stop ends the run under way. A world
// disposed ends its run with its own end, as before the module, never with the module's word. The
// family is a stand-in, counted, whose run waits for the test to let it end.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { ABANDONED } from '../../../../sdk-core/src/runtime/abandoned.ts'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { families } from '../../session/host/families.ts'
import { drawingWorld } from '../../session/world/drawingWorld.fixture.ts'
import { worldPartsOf } from '../../session/world/session.ts'
import { KEPT } from './benchmark.fixture.ts'
import type { runHardwareBenchmark } from './hardwareBenchmark.ts'

/** What the stand-in's run answers: a result on an adapter the device does not state, kept for
 *  none. */
const FOUND = { result: KEPT, adapter: undefined }

/** The benchmark family's stand-in: its loads counted, its run held until `ended`. */
function standIn(t: TestContext) {
  const ended = createDeferred<void>()
  const run: typeof runHardwareBenchmark = async (_options, signal) => {
    await ended.promise
    signal?.throwIfAborted()
    return FOUND
  }
  const loads = t.mock.method(families.benchmark, 'load', async () => ({
    runHardwareBenchmark: run,
  }))
  /** Turns of the event loop until a run asked its code. */
  const loaded = async () => {
    for (let turn = 0; loads.mock.callCount() === 0 && turn < 500; turn++)
      await new Promise(setImmediate)
  }
  return { ended, loads, loaded }
}

test('a world switched off as it is made asks no code; its stop ends the run under way', async (t) => {
  const { ended, loads, loaded } = standIn(t)
  const world = drawingWorld(t)
  world.modules.set('benchmark', false) // the page's word, as the world is made: 'auto' runs none
  await assert.rejects(world.quality.benchmark(), { code: 'MODULE_OFF' })
  await worldPartsOf(world)!.switches.decided() // auto's decision made: its run asked, and refused
  assert.equal(loads.mock.callCount(), 0, 'no code asked, for the page’s run nor auto’s')
  world.modules.set('benchmark', true)
  const asked = world.quality.benchmark()
  await loaded()
  assert.equal(loads.mock.callCount(), 1, 'on, a run asks its code')
  world.modules.set('benchmark', false)
  ended.resolve()
  await assert.rejects(asked, { code: 'MODULE_OFF' })
  assert.equal(world.quality.hardware, null, 'nothing found')
})

test('a world disposed refuses its run with its own end, never its module’s word; asked after, the same', async (t) => {
  const { ended, loaded } = standIn(t)
  const world = drawingWorld(t)
  const asked = world.quality.benchmark()
  await loaded()
  world.dispose()
  ended.resolve()
  await assert.rejects(asked, (error) => error === ABANDONED)
  await assert.rejects(world.quality.benchmark(), (error) => error === ABANDONED)
})
