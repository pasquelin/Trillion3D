// A light function drawn apart from the atlas — a lamp's in the surface cache's lighting, the sun's in
// the fog (`readyMaterial`) — whose graph waits for the material graph's compiler waits (`'waits'`):
// no program is weighed for it, so it is never drawn as its parameters are meanwhile, nor counted
// pending (a view at rest is not drawn again each image), and it is drawn with its graph once the
// compiler arrived. No fixture holds the compiler here: the family is the
// test's own (`servedFamily`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { servedFamily } from '../../../frame/slots/passSlot.fixture.ts'
import { readyMaterial } from './standaloneMask.ts'

test('a light function whose graph waits for the compiler waits, not pending, no program weighed for it', () => {
  const served = servedFamily(
    'materialGraph',
    () => import('../../../materials/graph/graphCode.ts'),
  )
  try {
    const graph = material.graph('lightFunction')
    graph.output('emissive', graph.constant(1, 0.5, 0.25))
    const lamp = material.lightFunction({ graph })
    let weighed = 0
    const ready = readyMaterial({} as WebgpuPagesRuntime, lamp, () => ++weighed > 0, 8)
    assert.equal(ready, 'waits', 'waits while the compiler is on its way, not pending')
    assert.equal(weighed, 0, 'no program weighed: never drawn as its parameters')
    assert.equal(served.asked(), 1, 'the compiler asked')
  } finally {
    served.restore()
  }
})
