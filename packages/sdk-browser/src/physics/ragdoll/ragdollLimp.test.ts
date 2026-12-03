import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { until } from './ragdollBehaviour.fixture.ts'

test('a limp ragdoll falls, tells it, and settles on the ground', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  const told: string[] = []
  ragdoll.on('fallen', () => told.push('fallen'))
  ragdoll.on('settled', () => told.push('settled'))
  world.run(10)
  const standing = ragdoll.parts[0].position.y
  assert.ok(
    Math.abs(standing - 1) < 1e-6,
    `animated, it stands where the animation does (${standing})`,
  )
  ragdoll.fall()
  assert.ok(
    until(world, () => ragdoll.settled, 10),
    'it came to rest within 10 s',
  )
  const pelvis = ragdoll.parts[0].position.y
  assert.ok(pelvis < 0.3, `its pelvis lies on the ground (${pelvis.toFixed(3)} m)`)
  for (const part of ragdoll.parts)
    assert.ok(part.position.y > -0.01, `no part sank through the ground (${part.position.y})`)
  assert.deepEqual(told, ['fallen', 'settled'])
  assert.ok(ragdoll.fallen && ragdoll.settled)
})
