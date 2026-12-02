// A world that draws holds its benchmark under its module (`worldParts.ts`, `worldDrawing`): the
// page's word read as a run is asked, so a world switched off as it is made asks no code, not even
// for the run its 'auto' would make; and its module's stop ends the run under way. A world
// disposed ends its run with its own end, as before the module, never with the module's word. Under
// 'auto' with nothing kept, the world never waits for the run: its first image is drawn at a level
// safe anywhere while the run measures, and the run's answer is drawn once it lands. A
// preparation's world (`prepareEngine`) draws at that level and measures nothing, its image shown
// to none. The family is a stand-in, counted, whose run waits for the test to let it end.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { ABANDONED } from '../../../../sdk-core/src/runtime/abandoned.ts'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { QUALITY_GROUPS } from '../../../../sdk-core/src/runtime/renderSettings.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { families } from '../../session/host/families.ts'
import { canvasOf } from '../../session/world/engineWorld.fixture.ts'
import {
  STEP_MS,
  drawingWorld,
  framed,
  quietPage,
} from '../../session/world/drawingWorld.fixture.ts'
import { openWorld } from '../../session/world/world.ts'
import { worldPartsOf } from '../../session/world/session.ts'
import type { World } from '../../session/world/world.ts'
import { KEPT } from './benchmark.fixture.ts'
import type { runHardwareBenchmark } from './hardwareBenchmark.ts'

/** What the stand-in's run answers by default: a result on an adapter the device does not state,
 *  kept for none. */
const FOUND = { result: KEPT, adapter: undefined }

/** The benchmark family's stand-in: its loads counted, its run held until `ended`, answering
 *  `found` — and ended with its test at the latest: the measures of an adapter run one after the
 *  other, a stopped one until it ends (`measureOf`), so a run held past its test would hold every
 *  measure of the tests after it. */
function standIn(t: TestContext, found = FOUND) {
  const ended = createDeferred<void>()
  t.after(() => ended.resolve())
  const run: typeof runHardwareBenchmark = async (_options, signal) => {
    await ended.promise
    signal?.throwIfAborted()
    return found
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
  await worldPartsOf(world)!.switches.decided() // auto's levels written: its run asked, refused at once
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

/** The level of every group of `world`, the distinct ones. */
const levelsOf = (world: World) => new Set(QUALITY_GROUPS.map((group) => world.quality.get(group)))

/** `world` with a box, its drawn frames heard. */
function heard(world: World) {
  const drawn: number[] = []
  world.onFrame(({ time }) => void drawn.push(time))
  world.scene.add(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
  return drawn
}

test('auto with nothing kept draws its first image while the measure runs, at balanced: a measure that never ends holds no image', async (t) => {
  const { loads, loaded } = standIn(t) // its run never ends while the test runs
  const world = drawingWorld(t)
  const drawn = heard(world)
  await world.awaitPages() // its session open, the measure never waited for
  await framed(world, drawn)
  await loaded()
  assert.equal(loads.mock.callCount(), 1, 'the measure asked, and still under way')
  assert.deepEqual(levelsOf(world), new Set(['balanced']), 'a level safe on any machine')
  assert.equal(world.quality.preset, 'auto')
  assert.equal(world.quality.hardware, null, 'nothing found yet')
  await framed(world, drawn) // the frames go on beside it
})

test('auto: the measure’s answer, once it lands, draws its levels from the next image, no image held', async (t) => {
  // Indices that give the groups above balanced: the graphics ones `max`, the others `fine`.
  const measured = { ...KEPT, cpuIndex: 60, gpuIndex: 200 }
  const { ended, loaded } = standIn(t, { result: measured, adapter: undefined })
  const world = drawingWorld(t)
  const drawn = heard(world)
  await world.awaitPages()
  await framed(world, drawn)
  await loaded()
  assert.deepEqual(levelsOf(world), new Set(['balanced']))
  ended.resolve()
  for (let turn = 0; !world.quality.hardware && turn < 500; turn++) await new Promise(setImmediate)
  assert.equal(world.quality.hardware?.gpuIndex, 200, 'the answer landed')
  assert.deepEqual(levelsOf(world), new Set(['max', 'fine']), 'its levels drawn')
  assert.equal(world.quality.get('textures'), 'max')
  assert.equal(world.quality.get('shadows'), 'fine')
  await framed(world, drawn) // the next image drawn, none held
})

test('a preparation’s world draws at auto’s measuring level and runs no benchmark, its image shown', async (t) => {
  const { loads } = standIn(t)
  const gpu = quietPage(t)
  const options = { interactive: false, device: gpu.device, fixedTimeStep: STEP_MS }
  const world = openWorld(canvasOf(gpu.device), options, undefined, true)
  t.after(() => world.dispose())
  const drawn = heard(world)
  await world.awaitPages()
  await framed(world, drawn)
  await framed(world, drawn)
  for (let turn = 0; turn < 50; turn++) await new Promise(setImmediate)
  assert.equal(loads.mock.callCount(), 0, 'no run asked its code')
  assert.deepEqual(levelsOf(world), new Set(['balanced']), 'the level auto opens a world with')
  assert.equal(world.quality.hardware, null, 'nothing found')
})
