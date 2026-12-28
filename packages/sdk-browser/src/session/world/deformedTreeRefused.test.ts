// Review #3 (#1867): a mesh whose deformation would take past the budget of a mesh in the scene trace's table gets no ray tree, so that
// it never takes the rays from the whole scene, and the world tells it by the mesh's name, once a cut; a mesh within it is told nothing.
// Mutant, red: the refusal unsaid.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import { RAY_TRACING_DEFORMATION_BUDGET } from '../../../../sdk-core/src/lighting/rayTracingDeformation.ts'
import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import { heardOn } from '../../diagnostic/world/worldNotices.fixture.ts'
import { createWorldCuts } from './cuts.ts'
import '../../wasm/sdkWasm.fixture.ts'

/** A mesh named `name`: a sphere of 20 301 vertices whose `targets` targets each move every vertex (19.5 MB of moves for 60). */
function morphed(name: string, targets: number) {
  const g = geometry.sphere(1, 200, 100)
  const { count } = g.attributes.position
  g.morphTargetsRelative = true
  g.morphAttributes.position = Array.from({ length: targets }, (_, t) => {
    const delta = new Float32Array(3 * count)
    for (let v = 0; v < count; v++) delta[3 * v] = 1e-4 * (1 + t + v)
    return new BufferAttribute(delta, 3)
  })
  const mesh = object.mesh(g, material.meshStandard())
  mesh.name = name
  return mesh
}

test('a mesh whose deformation is past the budget is told by name, once a cut', async () => {
  const notices = createWorldNotices(),
    cuts = createWorldCuts(notices),
    { heard, stop } = heardOn('deformed-tree-refused')
  for (const mesh of [morphed('face', 60), morphed('cheek', 2)]) await cuts.of(mesh)
  await new Promise(setImmediate)
  stop()
  cuts.dispose()
  notices.close()
  assert.equal(heard.length, 1)
  const [told] = heard as { code: string; mesh: string; bytes: number; budget: number }[]
  assert.equal(told.code, 'RAY_TRACING_DEFORMATION_BUDGET')
  assert.equal(told.mesh, 'face')
  assert.equal(told.budget, RAY_TRACING_DEFORMATION_BUDGET)
  assert.ok(told.bytes > told.budget)
})
