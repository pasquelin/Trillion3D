// How a loaded model its page takes away is let go (`contents.ts`, `letModelGo`): one replaced is
// parked in the write that draws its copy — its cells followed no more —; one brought and destroyed
// before a frame, joined meanwhile, held hidden till the prologue, draws in no image and is no
// removal, whatever else that frame brought; the family
// that tells a copy drawn whole (`models/modelArrivalCode.ts`) is asked by the prologue that applies
// the change set awaiting it, not once the copy joined. The engine's own session over the mock
// device, on the full compiles of the repository's test scenes (`models/compiledModel.fixture.ts`).
// The walk that tells a copy whole goes on from frame to frame in the set that awaits it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as pause } from 'node:timers/promises'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { families } from '../host/families.ts'
import { compiledModel, modelOfSources } from './models/compiledModel.fixture.ts'
import { drawingModel, handedOn, joinedIn, pageFrames } from './replaced.fixture.ts'
import { stepUntil } from '../../../../../tests/kit/turns.ts'

test('a model of cells replaced lets its cells go in the write that draws its copy', async (t) => {
  const { world, model, draws } = await drawingModel(t, () => compiledModel(t, 'kinetic-garden'))
  const copy = await modelOfSources(t, 'skinned-figure')
  const explorer = world.runtime.explorer!,
    leave = explorer.leavePartitions!.bind(explorer),
    render = world.runtime.render.bind(world.runtime)
  let frames = 0,
    leftAt = -1
  explorer.leavePartitions = (partitions) => ((leftAt = frames), leave(partitions))
  world.runtime.render = (...asked) => (frames++, render(...asked))
  world.scene.remove(model)
  world.scene.add(copy)
  const led = await pageFrames(world, () => [model, copy], draws)
  handedOn(led, model, copy, 'cells')
  const swapped = led.findIndex(({ live }) => live?.[0] === copy) + 1
  assert.equal(leftAt, swapped, 'in the frame that draws the copy')
})

test('a model brought and destroyed before a frame, joined meanwhile, draws in no image', async (t) => {
  const { world, model, sources, draws } = await drawingModel(t, () =>
    modelOfSources(t, 'kinetic-garden'),
  )
  const brief = await modelOfSources(t, 'skinned-figure')
  const explorer = world.runtime.explorer!,
    add = explorer.addPlacements!.bind(explorer)
  let flying = 0
  explorer.addPlacements = async (...asked) => {
    flying++
    return add(...asked).finally(() => flying--)
  }
  // A mesh brought with it, which draws a frame or more after: what the frame brought.
  world.scene.add(brief, object.mesh(geometry.sphere(1, 16, 8), material.meshStandard()))
  await stepUntil(() => !flying && joinedIn(sources, brief), 400, pause, 5)
  await pause(5)
  assert.ok(joinedIn(sources, brief), 'joined between two frames')
  assert.equal(draws(brief), false, 'held hidden till the prologue applies its change set')
  brief.destroy()
  assert.equal(world.runtime.leftBehind(), undefined, 'no removal: nothing waits on it')
  // What the frame brought never draws whole: nothing it took away may wait on it.
  world.runtime.explorer!.sourceResident = () => false
  const led = await pageFrames(world, () => [model, brief], draws, { frames: 8 })
  assert.ok(
    led.every(({ live }) => !live?.includes(brief)),
    'never drawn',
  )
  assert.deepEqual(world.said.failed, [], 'no error')
})

test('the family that tells a copy drawn whole is asked by the prologue applying its change set', async (t) => {
  const { world, model } = await drawingModel(t, () => modelOfSources(t, 'kinetic-garden'))
  const copy = await modelOfSources(t, 'skinned-figure')
  const asked = t.mock.method(families.modelArrival, 'get')
  world.scene.remove(model)
  world.scene.add(copy)
  world.runtime.render()
  assert.ok(asked.mock.callCount() > 0, 'asked before the copy joins')
})

test('a change set keeps the walk of the model it awaits from one frame to the next', async (t) => {
  const { world, model, draws } = await drawingModel(t, () => modelOfSources(t, 'kinetic-garden'))
  const copy = await modelOfSources(t, 'skinned-figure')
  const code = await families.modelArrival.load(),
    handed: object[] = []
  t.mock.method(families.modelArrival, 'get', () => ({
    ...code,
    drawnWhole: (...asked: Parameters<typeof code.drawnWhole>) => (
      asked[1] === copy && handed.push(asked[2]),
      code.drawnWhole(...asked)
    ),
  }))
  // Its pages missing: the copy is asked a frame after another till its warm-up ends.
  const explorer = world.runtime.explorer!
  explorer.sourceResident = () => false
  explorer.sourcePages = () => 'missing'
  world.scene.remove(model)
  world.scene.add(copy)
  await pageFrames(world, () => [model, copy], draws)
  assert.ok(handed.length > 1, `asked ${handed.length} frames`)
  assert.ok(
    handed.every((walks) => walks === handed[0]),
    'the walks of its one set',
  )
})
