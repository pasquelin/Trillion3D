// A mesh whose cut fails draws nothing, and never in silence: the world says it by the mesh's name
// on `content-refused`, as it says a read that failed, and keeps it in the census a page or a bench
// reads (`world.diagnostic.refused`) — a module that refused every cut once drew a page's whole
// staging away with nothing said. A mesh whose cut succeeds is not counted.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import { heardOn } from '../../diagnostic/world/worldNotices.fixture.ts'
import { createWorldCuts } from './cuts.ts'
import '../../wasm/sdkWasm.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

/** A mesh named `name` of one triangle, its first vertex weighing joint `joint`: past 65535, a
 *  joint no page holds, which the module's cut refuses (`PAGE_SKIN_ATTRIBUTES`). */
function weighing(name: string, joint: number) {
  const positions = [0, 0, 0, 1, 0, 0, 0, 0, 1],
    joints = [joint, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    weights = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]
  const g = new Geometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  g.setAttribute('skinIndex', new BufferAttribute(new Float32Array(joints), 4))
  g.setAttribute('skinWeight', new BufferAttribute(new Float32Array(weights), 4))
  g.setIndex([0, 2, 1])
  const mesh = object.mesh(g, material.meshStandard())
  mesh.name = name
  return mesh
}

test('a mesh whose cut fails is said by name and kept in the census', async () => {
  const notices = createWorldNotices(),
    cuts = createWorldCuts(notices),
    { heard, stop } = heardOn('content-refused')
  assert.equal(await cuts.of(weighing('banner', 70000)), null, 'nothing drawn')
  assert.notEqual(await cuts.of(weighing('flag', 3)), null, 'a cut that succeeds')
  await turns(1)
  stop()
  const refused = notices.refused.slice()
  cuts.dispose()
  notices.close()
  const what = 'the geometry of mesh "banner"'
  assert.deepEqual(
    heard.map((context) => context.what),
    [what],
  )
  assert.match(String(heard[0].reason), /^its cut failed: PAGE_SKIN_ATTRIBUTES/)
  assert.deepEqual(refused, [{ what, reason: heard[0].reason }])
})
