import '../../../wasm/sdkWasm.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { animation } from '../../../../../sdk-core/src/world/animation/engine.ts'
import { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import { Group } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import { BufferAttribute } from '../../../../../sdk-core/src/world/buffer/attribute.ts'
import { LoadedModel, placeModel, type ModelRecord } from './loadedModel.ts'
import { placedRowOf } from './placedRows.ts'
import { clipsOf } from '../../../scene/host/prepared/motion.ts'
import type { PreparedSceneTables } from '../../../../../sdk-core/src/scene/core/tableContracts.ts'
import { createDeformationFrame } from '../../../deformation/frame.ts'
import { deformedOf } from '../../../deformation/source.ts'
import { recordLayout } from '../../../deformation/layout.ts'

test('a compiled morph clip writes the exact weights its placement uploads, the others left', () => {
  const geometry = new Geometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(9), 3))
  geometry.morphAttributes.position = [new BufferAttribute(new Float32Array(9), 3)]
  const mesh = new Mesh(geometry)
  mesh.name = 'AnimatedMorphCube'
  const source = new Group().add(mesh)
  const tables = {
    animations: [
      {
        name: 'morph',
        channels: [
          { node: 0, path: 'weights', interpolation: 'LINEAR', times: [0, 1], values: [0, 1] },
        ],
      },
    ],
  } as unknown as PreparedSceneTables
  const clips = clipsOf(tables, [mesh])
  const model = new LoadedModel({
    scene: { source, nodes: [mesh], clips, partitions: [] },
  } as unknown as ModelRecord)
  const other = placeModel(model)
  // Each placement's row reads the object it draws of the mesh (`placedRowOf`).
  const deformed = (placed: LoadedModel) =>
    deformedOf(
      placedRowOf(placed, mesh),
      { deformation: { joints: [], targets: [1] } },
      mesh.matrixWorld,
    )!
  animation.createMixer(model).clipAction(model.animations[0]).seek(0.5)
  const [mine, theirs] = [deformed(model), deformed(other)]
  const frame = createDeformationFrame([mine, theirs])
  frame.update()
  assert.equal((model.getObjectByName('AnimatedMorphCube') as Mesh).morphTargetInfluences![0], 0.5)
  assert.equal(mesh.morphTargetInfluences![0], 0, 'the file’s weights are left')
  const at = recordLayout(mine.shape).weights,
    next = frame.bases[1] - frame.bases[0] + at
  assert.deepEqual([...frame.block.slice(at, at + 2)], [0.5, 0.5], 'its weights, both frames')
  assert.deepEqual([...frame.block.slice(next, next + 2)], [0, 0], 'the other placement’s')
  animation.createMixer(model).clipAction(model.animations[0]).seek(0.75)
  assert.equal(frame.pending(), true)
  assert.equal(frame.update(), true)
  assert.deepEqual([...frame.block.slice(at, at + 2)], [0.75, 0.5], 'a clip moves it, nothing else')
})
