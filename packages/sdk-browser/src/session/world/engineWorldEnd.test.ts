// A world on the engine's own session (`engineWorld.fixture.ts`) says nothing once its test ended:
// its notices close with it, as a world's close when it stops (`handles.ts`, `worldDiagnostic`).
// Every world's notices reach every page channel open (`worldNoticeListeners`), so what a world
// said past its end — a join its session's close left in flight — would be heard by the world of
// the test after it, and fail that test. The first step ends with a join waiting on a compile its
// device holds; the second lands that compile, waits for that join to end, and listens.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { engineWorld } from './engineWorld.fixture.ts'
import { compilingDevice, running, type CompilingDevice, type World } from './restyle.fixture.ts'

test('what a world ended with in flight says past its end reaches no world opened after it', async (t) => {
  /** The world of the first step, ended, and its device's compiles, held past that end. */
  let before: { world: World; compiles: CompilingDevice } | undefined
  await t.test(
    'a world ends with a join in flight, waiting on a compile its device holds',
    async (step) => {
      const world = engineWorld(step, undefined, { ...BACKEND, asyncPipelines: true })
      const mesh = object.mesh(geometry.box(1, 1, 1), material.meshStandard())
      world.scene.add(mesh)
      await running(world, () => world.draws(mesh))
      // From now on, every pipeline the device is asked waits until a frame of its own lands it. Made
      // for the whole proof: its gaps read the proof's end, not this step's.
      const compiles = compilingDevice(t, world)
      // A class the session has not compiled: its join waits on it (`classGate.ts`).
      world.scene.add(object.mesh(geometry.box(1, 2, 1), material.meshStandard({ side: 'double' })))
      // Each gap ends once the world's work settled, or waits on a compile held here alone.
      for (let frame = 0; frame < 60 && !compiles.pending; frame++) {
        world.runtime.render()
        await compiles.gap(world.runtime.settled())
      }
      assert.ok(compiles.pending > 0, 'its join waits on a compile')
      before = { world, compiles }
    },
  )
  await t.test(
    'a world opened after it hears nothing the world before said past its end',
    async (step) => {
      assert.ok(before, 'the world before ended with a compile held')
      const world = engineWorld(step)
      assert.ok(await world.runtime.drawable(), `a session runs: ${world.said.failed}`)
      // The compiles land: the join of the world before carries on, its session gone, until it is
      // through — what the world before still has on its way (`runtime.settled`).
      before.compiles.frame(Number.MAX_SAFE_INTEGER, () => undefined)
      await before.compiles.gap(before.world.runtime.settled())
      assert.deepEqual([world.said.refused, world.said.failed], [[], []], 'nothing heard')
    },
  )
})
