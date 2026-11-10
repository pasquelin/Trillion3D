// End to end: the repository's skinned figure as the native compiler cooks it
// (`tests/fixtures/scenes/skinned-figure`, its cache compiled by `pnpm run compile:caches`), read
// from disk as a world reads a model, its cook streamed in and its fitted ragdoll made on the
// module, the figure standing on its own file's floor 2 m above the world's ground. Its collision
// is its ragdoll: its floor is its one cooked ground, and it neither hangs on its skin at rest nor
// stumbles against it. Needs the module built with the owner group (layout 26).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { compiledModel } from '../../session/world/models/compiledModel.fixture.ts'
import { createTileStreamer } from '../tiles/tiles.ts'
import { makeRagdoll } from './ragdollCode.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { heard } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** How high the figure's floor stands above the world's ground. */
const RAISED = 2

/** The figure in a ragdoll world, raised, its cook streamed in until its bodies stand still: the
 *  world and the figure's ragdoll. */
async function figureWorld(t: TestContext) {
  const model = await compiledModel(t, 'skinned-figure')
  const world = await ragdollWorld()
  model.position.set(0, RAISED, 0)
  world.scene.add(model)
  const ragdoll = makeRagdoll(model) as Ragdoll
  const failed = (error: EngineError) => {
    throw error
  }
  const tiles = createTileStreamer(world.writer, world.budget, world.bodies, () => {}, failed)
  tiles.scan(world.scene)
  // Its files are read from disk: updates until the cook has landed and its tiles are in.
  for (let round = 0, held = -1; round < 200; round++) {
    tiles.update(world.view.eye, world.view.reach)
    await new Promise((settled) => setTimeout(settled, 5))
    if (held === world.bodies.count.bodies && held > 0) break
    held = world.bodies.count.bodies
  }
  assert.equal(world.bodies.count.bodies, 1, 'its floor alone is its cooked ground')
  world.run(10)
  return { world, ragdoll }
}

test('a compiled skinned figure made limp falls onto its floor within 2 s', async (t) => {
  const { world, ragdoll } = await figureWorld(t)
  const standing = ragdoll.parts[0].position.y
  assert.ok(standing > RAISED + 0.8, `animated, it stands (${standing.toFixed(3)} m)`)
  ragdoll.fall()
  world.run(120)
  const pelvis = ragdoll.parts[0].position.y - RAISED
  assert.ok(pelvis < 0.3, `its pelvis lies on its floor (${pelvis.toFixed(3)} m above it)`)
  assert.ok(pelvis > -0.05, `not through its floor (${pelvis.toFixed(3)} m)`)
})

test('a compiled skinned figure made active stands: no balance lost in 2 s without a hit', async (t) => {
  const { world, ragdoll } = await figureWorld(t)
  const standing = ragdoll.parts[0].position.y
  ragdoll.mode = 'active'
  const told = heard(ragdoll)
  world.run(120)
  assert.ok(!told.includes('lostBalance') && !ragdoll.fallen, `it stands (${told})`)
  const pelvis = ragdoll.parts[0].position.y
  assert.ok(pelvis > standing - 0.1, `its pelvis where it stood (${pelvis.toFixed(3)} m)`)
})
