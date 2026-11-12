// RAGDOLL_TUNE (`ragdollLayout.ts`, `ragdoll.cpp` tune): the table that fits a ragdoll's
// behaviours to its body, whole or refused. Realism: a body is tuned once, in full; a table of
// another length is a page's mistake, reported, never read askew. (Its effect on an edge:
// `ragdollBehaviourTeeter.test.ts`.)
import test from 'node:test'
import assert from 'node:assert/strict'
import { writeRagdollTune } from '../../../../sdk-core/src/physics/ragdoll/ragdollCommands.ts'
import { RAGDOLL_TUNING_COUNT } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { made } from './ragdollBehaviour.fixture.ts'

test('a tuning of the whole table is taken; one value short is a bad command', async () => {
  const world = await ragdollWorld()
  const { ragdoll, id } = made(world)
  ragdoll.mode = 'active'
  writeRagdollTune(world.writer, id, new Float32Array(RAGDOLL_TUNING_COUNT).fill(0.5))
  world.run(1)
  writeRagdollTune(world.writer, id, new Float32Array(RAGDOLL_TUNING_COUNT - 1).fill(0.5))
  assert.throws(() => world.run(1), /BAD_COMMAND/)
})
