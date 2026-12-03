// A skin cut at run time leaves out a weight on a joint past the skeleton it is drawn through, as
// the compiler leaves it out of a model — one rule, in the SDK module
// (`Deformation::leave_unknown_joints`) —: its pages weigh no such joint, and the cut tells the
// highest joint named and how many weights went, through its packing too (`packDrawn`). Where no
// skeleton is known, every weight is kept, as the compiler keeps a mesh no node skins.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import { drawnTriangles } from '../../../../sdk-core/src/world/geometry/drawn.ts'
import { cutRuntimePrimitive } from './runtimePrimitive.ts'
import { cutDrawnTriangles } from './runtimeCut.ts'
import { packDrawn } from './runtimePack.ts'
import { served } from '../streaming/served.ts'
import { decodeGeometryPage } from '../codec/geometryPage.ts'
import type { PageCutPayload } from '../../../../sdk-core/src/page/taskContracts.ts'
import '../../wasm/sdkWasm.fixture.ts'

/** A sheet of 4 × 4 vertices, vertex `v` weighing joint `v` at full weight: joints 0 to 15. */
function sheet() {
  const positions: number[] = [],
    joints: number[] = [],
    index: number[] = []
  for (let z = 0; z < 4; z++)
    for (let x = 0; x < 4; x++) {
      const v = z * 4 + x
      positions.push(x * 0.25, x * z * 0.01, z * 0.25)
      joints.push(v, 0, 0, 0)
      if (x < 3 && z < 3) index.push(v, v + 1, v + 4, v + 1, v + 5, v + 4)
    }
  const weights = joints.map((_, k) => (k % 4 ? 0 : 1))
  const g = new Geometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  g.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(joints), 4))
  g.setAttribute('skinWeight', new BufferAttribute(new Float32Array(weights), 4))
  g.setIndex(index)
  return g
}

/** The highest joint any page of `cut` weighs a vertex by. */
function highestWeighed(cut: PageCutPayload) {
  let highest = -1
  for (const page of cut.pages) {
    const { attributes } = decodeGeometryPage(new Uint8Array(page.geometry))
    attributes.skinWeight.forEach((weight, k) => {
      if (weight !== 0) highest = Math.max(highest, attributes.skinIndex[k])
    })
  }
  return highest
}

test('a run-time cut leaves out and tells the weights on joints past its skeleton', async () => {
  const drawn = drawnTriangles(sheet(), 'triangles', { skinJoints: 10 })!
  const cut = await cutDrawnTriangles(drawn, true, false, false)
  assert.deepEqual(cut.unknownJoints, { joint: 15, weights: 6 })
  assert.equal(highestWeighed(cut), 9)
  const packed = await cutRuntimePrimitive(packDrawn(drawn, false, false), drawn)
  served.release(packed.urls)
  assert.deepEqual(packed.unknownJoints, cut.unknownJoints, 'through its packing')
  const free = await cutDrawnTriangles(drawnTriangles(sheet(), 'triangles')!, true, false, false)
  assert.equal(free.unknownJoints, undefined)
  assert.equal(highestWeighed(free), 15, 'no skeleton known: every weight kept')
  const whole = drawnTriangles(sheet(), 'triangles', { skinJoints: 16 })!
  assert.equal((await cutDrawnTriangles(whole, true, false, false)).unknownJoints, undefined)
})
