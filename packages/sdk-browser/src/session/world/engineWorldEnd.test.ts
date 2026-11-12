// A world on the engine's own session (`engineWorld.fixture.ts`) says nothing once its test ended:
// its notices close with it, as a world's close when it stops (`handles.ts`, `worldDiagnostic`).
// Every world's notices reach every page channel open (`worldNoticeListeners`), so what a world
// said past its end — a join its session's close left in flight — would be heard by the world of
// the test after it, and fail that test. The first proof ends with a join waiting on a compile its
// device holds; the second lands that compile and listens.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { engineWorld } from './engineWorld.fixture.ts'
import { compilingDevice, running, type CompilingDevice } from './restyle.fixture.ts'

const pause = (ms: number) => new Promise((settle) => setTimeout(settle, ms))

/** The device of the first proof's world: its compiles held past that proof's end. */
let first: CompilingDevice | undefined

test('a world ends with a join in flight, waiting on a compile its device holds', async (t) => {
  const world = engineWorld(t, undefined, { ...BACKEND, asyncPipelines: true })
  const mesh = object.mesh(geometry.box(1, 1, 1), material.meshStandard())
  world.scene.add(mesh)
  await running(world, () => world.draws(mesh))
  // From now on, every pipeline the device is asked waits until a frame of `first` lands it.
  first = compilingDevice(t, world)
  // A class the session has not compiled: its join waits on it (`classGate.ts`).
  world.scene.add(object.mesh(geometry.box(1, 2, 1), material.meshStandard({ side: 'double' })))
  for (let frame = 0; frame < 60 && !first.pending; frame++) {
    world.runtime.render()
    await pause(16)
  }
  assert.ok(first.pending > 0, 'its join waits on a compile')
})

test('a world opened after it hears nothing the world before said past its end', async (t) => {
  const world = engineWorld(t)
  assert.ok(await world.runtime.drawable(), `a session runs: ${world.said.failed}`)
  // The compiles land: the join of the world before carries on, its session gone.
  assert.ok(first?.pending, 'the world before left a compile held')
  first.frame(Number.MAX_SAFE_INTEGER, () => undefined)
  for (let turn = 0; turn < 10; turn++) await pause(0)
  assert.deepEqual([world.said.refused, world.said.failed], [[], []], 'nothing heard')
})
