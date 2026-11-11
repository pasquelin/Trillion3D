import test from 'node:test'
import assert from 'node:assert/strict'
import type {
  PreparedSceneTables,
  TableNode,
} from '../../../../../sdk-core/src/scene/core/tableContracts.ts'
import type { TableDocument } from '../../../../../sdk-core/src/scene/core/tableDocuments.ts'
import { BufferAttribute } from '../../../../../sdk-core/src/world/buffer/attribute.ts'
import { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import { animation } from '../../../../../sdk-core/src/world/animation/family.ts'
import { installRich } from '../../../../../sdk-core/src/world/animation/mixerRich.ts'
import { standardSurface } from '../graph/graph.fixture.ts'
import { preparedGraph } from './graph.ts'

const node = (fields: Partial<TableNode>): TableNode => ({
  ...{ name: '', children: [], mesh: null, camera: null, skin: null },
  ...{ weights: null, matrix: null, translation: null, rotation: null, scale: null },
  visible: true,
  ...fields,
})

test('a skinned node bends by its skin, and a clip moves a joint the file left unnamed', async () => {
  const tables = {
    scene: { name: '', nodes: [0, 1] },
    nodes: [
      node({ name: 'body', mesh: 0, skin: 0 }),
      node({ name: 'hip', children: [2] }),
      node({}),
    ],
    skins: [{ name: '', joints: [1, 2], skeleton: 1, inverseBindMatrices: null }],
    animations: [
      {
        name: 'bend',
        channels: [
          {
            node: 2,
            path: 'rotation',
            interpolation: 'LINEAR',
            times: [0, 1],
            values: [0, 0, 0, 1, 0, 0, 1, 0],
          },
        ],
      },
    ],
  } as unknown as PreparedSceneTables
  const meshes = [{ name: 'body', weights: null, primitives: [{ material: 0 }] }]
  const geometryOf = () => {
    const geometry = new Geometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(9), 3))
    return geometry
  }
  const { scene, nodes, clips } = await preparedGraph({
    tables,
    meshes: meshes as unknown as TableDocument['meshes'],
    geometryOf,
    materialOf: () => Promise.resolve(standardSurface()),
  })
  const body = nodes[0] as unknown as Mesh
  assert.ok(body instanceof Mesh)
  assert.deepEqual(body.skeleton?.bones, [nodes[1], nodes[2]])
  assert.equal(nodes[2].name, 'node_2')
  assert.equal(clips[0].name, 'bend')
  const mixer = animation.createMixer(scene)
  mixer.clipAction(clips[0]).play()
  mixer.update(0.25)
  assert.ok(Math.abs(nodes[2].quaternion.z - Math.sin(Math.PI / 8)) < 1e-6)
})

test('a clip loaded from the tables carries the events its file gives it, and its actions tell them as they play', async () => {
  const events = [
    { name: 'foot_left', time: 0.25 },
    { name: 'swing', time: 0.5, duration: 0.25 },
    { name: 'foot_right', time: 0.75 },
  ]
  const channel = { node: 0, path: 'translation', interpolation: 'LINEAR' }
  const tables = {
    scene: { name: '', nodes: [0] },
    nodes: [node({ name: 'hip' })],
    skins: [],
    animations: [
      {
        name: 'walk',
        channels: [{ ...channel, times: [0, 1], values: [0, 0, 0, 0, 1, 0] }],
        events,
      },
      { name: 'idle', channels: [{ ...channel, times: [0, 1], values: [0, 0, 0, 0, 0, 0] }] },
    ],
  } as unknown as PreparedSceneTables
  const { scene, clips } = await preparedGraph({
    tables,
    meshes: [] as unknown as TableDocument['meshes'],
    geometryOf: () => new Geometry(),
    materialOf: () => Promise.resolve(standardSurface()),
  })
  assert.deepEqual(clips[0].events, events, 'the window keeps its duration')
  assert.equal('events' in clips[1], false, 'a clip with none carries no list')
  installRich() // A listener asks the rich update, its family come.
  const heard: string[] = []
  const action = animation.createMixer(scene).clipAction(clips[0])
  action.onEvent = (name) => void heard.push(name)
  action.play()
  for (let i = 0; i < 6; i++) action.mixer.update(0.25)
  // The window opens as the clock arrives at its start, as Unreal's notify state, in each lap.
  const lap = ['foot_left', 'swing', 'foot_right']
  assert.deepEqual(heard, [...lap, ...lap.slice(0, 2)], 'a lap and its next')
})

test('a clip of events alone is as long as its tables keep it, and leaves a walk beside it its whole travel', async () => {
  const channel = { node: 0, path: 'translation', interpolation: 'LINEAR' }
  const tables = {
    scene: { name: '', nodes: [0] },
    nodes: [node({ name: 'hip' })],
    skins: [],
    animations: [
      { name: 'walk', channels: [{ ...channel, times: [0, 1], values: [0, 0, 0, 0, 1, 0] }] },
      { name: 'beat', channels: [], length: 1.2, events: [{ name: 'tick', time: 1.1 }] },
    ],
  } as unknown as PreparedSceneTables
  const { scene, clips } = await preparedGraph({
    tables,
    meshes: [] as unknown as TableDocument['meshes'],
    geometryOf: () => new Geometry(),
    materialOf: () => Promise.resolve(standardSurface()),
  })
  assert.deepEqual([clips[0].duration, clips[1].duration], [1, 1.2])
  assert.equal(clips[1].tracks.length, 0, 'no track holds its length')
  const mixer = animation.createMixer(scene)
  mixer.clipAction(clips[0]).play()
  mixer.clipAction(clips[1]).play()
  mixer.update(0.5)
  assert.equal(scene.getObjectByName('hip')!.position.y, 0.5, 'the walk’s whole travel')
})
