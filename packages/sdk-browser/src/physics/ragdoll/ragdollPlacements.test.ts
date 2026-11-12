import test from 'node:test'
import assert from 'node:assert/strict'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { PALETTE_FLOATS } from '../../../../sdk-core/src/world/animation/skeleton.ts'
import { writeModelNode } from '../../session/world/models/modelNodes.ts'
import { placedMatrix, placedSkeleton } from '../../session/world/models/placementPose.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'

test('two ragdolls on two placements of one model move apart, each posing its own', async () => {
  const world = await ragdollWorld()
  const standing = world.place(-1, 0),
    falling = world.place(1, 0, standing.model)
  // Compared by identity: a record told whole by a failed `equal` is its scene printed.
  assert.ok(falling.model.record === standing.model.record, 'one model, placed twice')
  world.run(2)
  falling.ragdoll.fall()
  // Within 2 s a limp humanoid lies (`ragdollCollision.test.ts`).
  world.run(120)
  const [stands, lies] = [standing, falling].map(({ ragdoll }) => ragdoll.parts[0].position.y)
  assert.ok(Math.abs(stands - 1) < 1e-3, `the animated one stands (${stands})`)
  assert.ok(lies < 0.3, `the limp one lies (${lies.toFixed(3)} m)`)
  // Each ragdoll wrote its own placement's bones; the world poses each placement with them.
  const { nodes } = standing.model.record.scene
  for (const { model } of [standing, falling])
    for (let rank = 0; rank < nodes!.length; rank++) writeModelNode(model.bone(rank)!)
  const hips = nodes![0]
  assert.equal(placedMatrix(standing.model, hips), undefined, 'the standing one at its file’s')
  assert.ok(placedMatrix(falling.model, hips)![13] < 0.3, 'the fallen one’s hips down')
  assert.equal(hips.position.y, 1, 'the file’s graph left as it was')
  // Each placement's joint matrices bend by its own bones.
  const skin = standing.model.record.scene.source.getObjectByName('body')!.children[0] as Mesh
  const palette = (placed: typeof standing) => {
    const out = new Float32Array(skin.skeleton!.bones.length * PALETTE_FLOATS)
    placedSkeleton(placed.model, skin.skeleton!).palette(skin.matrixWorld.elements, out)
    return out
  }
  const rest = new Float32Array(skin.skeleton!.bones.length * PALETTE_FLOATS)
  skin.skeleton!.palette(skin.matrixWorld.elements, rest)
  assert.deepEqual([...palette(standing)], [...rest], 'the standing one bends as filed')
  assert.notDeepEqual([...palette(falling)], [...rest], 'the fallen one bends by its fall')
})
