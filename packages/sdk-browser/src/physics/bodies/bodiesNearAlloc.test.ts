// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { SHAPE } from '../../../../sdk-core/src/physics/layout.ts'
import { nodeMove, type CookedMadeBody } from '../cooked/cookedBodies.ts'
import type { Model } from '../tiles/tilePlace.ts'
import type { Bodied } from './bodied.ts'
import { bodiesNear, nearWalk, type NearSources } from './bodiesNear.ts'
import { createBodySlots } from './bodySlots.ts'
import { NEAR_BODY_FLOATS } from './nearBody.ts'

// The grass's frame asks the session for the moving bodies about the eye at every frame: pages'
// meshes, a compiled model's node and the character, read where they are drawn.
test('the moving bodies about a point, read at every frame, allocate nothing', () => {
  const slots = createBodySlots(16),
    velocity = new Float32Array(16 * 6)
  for (let k = 0; k < 6; k++) {
    const mesh = new Mesh(box(1, 1, 1), new Material('meshStandard'))
    mesh.physics = k & 1 ? 'kinematic' : 'dynamic'
    mesh.setPosition(k, 0.5, -k)
    slots.take({ mesh: mesh as Bodied, physics: mesh.physics!, reach: 0.7 })
  }
  const node = new Group()
  node.setPosition(3, 1, 1)
  // A cooked hull, its box the one its subtree draws, off its origin.
  const hull = { shape: SHAPE.cooked, size: [1, 1, 1] as [number, number, number], triangles: 0 }
  const at = { node, indices: [0], radius: 0.5, box: [-0.2, 0, -0.2, 0.2, 1, 0.2] }
  slots.take({
    model: {} as Model,
    body: { moves: nodeMove(at, 1, hull, [1, 1, 1]) } as CookedMadeBody,
  })
  const sources: NearSources = {
    slots,
    velocity,
    character: {
      feet: new Float64Array([1, 0, 1]),
      velocity: new Float64Array([1, 0, 0]),
      settings: { capsuleRadius: 0.34 },
    },
  }
  // Two eyes read in place, as a view's frame hands it.
  const here = new Float64Array([0, 0, 0]),
    there = new Float64Array([5, 0, 2])
  const walk = nearWalk(),
    out = new Float32Array(64 * NEAR_BODY_FLOATS)
  let found = 0
  const frame = (i: number) => {
    found +=
      i & 1
        ? bodiesNear(sources, walk, here, 22.6, out)
        : bodiesNear(sources, walk, there, 22.6, out)
  }
  frame(0)
  assert.equal(found, 8)
  const bytes = grown(frame, [frame, bodiesNear])
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
})
