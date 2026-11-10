// A skinned model's collision is its ragdoll, apart from its cook (`physics.json`), as an Unreal
// skeletal mesh's is its physics asset: `model.collision` false lets go of the cook alone, the
// ragdoll still running by its mode.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollWorld } from './ragdoll.fixture.ts'

test('a model that does not collide still runs its ragdoll: limp, it falls', async () => {
  const world = await ragdollWorld()
  const { model, ragdoll } = world.place()
  model.collision = false
  world.run(10)
  const standing = ragdoll.parts[0].position.y
  assert.ok(Math.abs(standing - 1) < 1e-6, `made, it stands as animated (${standing} m)`)
  ragdoll.fall()
  world.run(120)
  const pelvis = ragdoll.parts[0].position.y
  assert.ok(pelvis < 0.3, `its pelvis lies on the ground within 2 s (${pelvis.toFixed(3)} m)`)
  assert.ok(ragdoll.fallen, 'it fell')
})
