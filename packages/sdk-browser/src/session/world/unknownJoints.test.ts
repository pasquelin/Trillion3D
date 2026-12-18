// A mesh whose vertices weigh joints past the skeleton it is drawn through: its cut leaves those
// weights out (`runtimeUnknownJoints.test.ts`), and the world tells it by the mesh's name, once a
// cut, as the compiler tells a model's (`SKIN_JOINT_UNKNOWN`); a skeleton holding every joint
// named, or none bound, is told nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { Skeleton } from '../../../../sdk-core/src/world/animation/engine.ts'
import { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import { heardOn } from '../../diagnostic/world/worldNotices.fixture.ts'
import { createWorldCuts } from './cuts.ts'
import '../../wasm/sdkWasm.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

/** A mesh named `name` of one quad, its four vertices weighing joints 0 to 3, one each, drawn
 *  through a skeleton of `bones` bones where one is given. */
function rigged(name: string, bones?: number) {
  const positions = [0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 1],
    joints = [0, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 3, 0, 0, 0],
    weights = joints.map((_, k) => (k % 4 ? 0 : 1))
  const g = new Geometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  g.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(joints), 4))
  g.setAttribute('skinWeight', new BufferAttribute(new Float32Array(weights), 4))
  g.setIndex([0, 2, 1, 1, 2, 3])
  const mesh = object.mesh(g, material.meshStandard())
  mesh.name = name
  if (bones !== undefined)
    mesh.skeleton = new Skeleton(Array.from({ length: bones }, () => new Object3D()))
  return mesh
}

test('a mesh weighing joints past its skeleton is told by name, once a cut', async () => {
  const notices = createWorldNotices(),
    cuts = createWorldCuts(notices),
    { heard, stop } = heardOn('skin-joint-unknown')
  const arm = rigged('arm', 2)
  for (const mesh of [arm, rigged('leg', 4), rigged('tail')]) await cuts.of(mesh)
  // Another mesh of the same skin and skeleton wears the same cut: nothing more is told.
  const twin = object.mesh(arm.geometry, material.meshStandard())
  twin.skeleton = arm.skeleton
  await cuts.of(twin)
  await turns(1)
  stop()
  cuts.dispose()
  notices.close()
  const told = { kind: 'warning', code: 'SKIN_JOINT_UNKNOWN', mesh: 'arm', joints: 2 }
  assert.deepEqual(heard, [{ ...told, joint: 3, weights: 2 }])
})
