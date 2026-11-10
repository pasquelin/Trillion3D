// Behaviour: a box of a compiled model's placement spans its content where it stands; its
// `skeleton`, the file's nodes at rest, is no mesh's bones and never read as world positions.
import '../../../wasm/sdkWasm.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group, Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import { Box3 } from '../../../../../sdk-core/src/world/math/box3.ts'
import { Skeleton } from '../../../../../sdk-core/src/world/animation/skeleton.ts'
import { LoadedModel, type ModelRecord } from './loadedModel.ts'

/** A model whose file holds a skinned two-metre box over a hip bone. */
function model() {
  const root = new Group(),
    hips = new Object3D()
  hips.name = 'hips'
  hips.position.set(0, 1, 0)
  const skin = new Mesh(geometry.box(2, 2, 2), new Material('meshStandard'))
  root.add(hips, skin)
  root.updateMatrixWorld(true)
  skin.skeleton = new Skeleton([hips])
  const record = {
    base: 'file:///cache/',
    manifestUrl: 'file:///cache/manifest.json',
    metadataUrl: 'file:///cache/clusters.json',
    metadata: { primitives: [{ mesh: 0, primitive: 0, pages: [] }] },
    scene: {
      source: root,
      nodes: [hips, skin],
      associations: new Map([[skin, { meshes: 0 }]]),
      partitions: [],
      textureCaches: [],
    },
  } as unknown as ModelRecord
  return new LoadedModel(record)
}

test('a box of a compiled model spans its content where it stands, its skeleton read as no bones', () => {
  const placed = model()
  assert.ok(placed.skeleton.bones.length > 0, 'the model has a skeleton')
  placed.position.set(10, 0, 0)
  const scene = new Object3D()
  scene.add(placed)
  const box = new Box3().setFromObject(scene)
  assert.deepEqual(
    [box.min.toArray(), box.max.toArray()],
    [
      [9, -1, -1],
      [11, 1, 1],
    ],
  )
})
