// The light shapes' visualization drawn by a running world on the mock device: each kind's run is one indexed draw of its
// mesh's edges (`frame.ts`), which the kit's pass records as it records a plain draw — never a frame that stops on it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { Light } from '../../../../sdk-core/src/world/light/light.ts'
import { engineWorld } from '../../session/world/engineWorld.fixture.ts'
import { running } from '../../session/world/restyle.fixture.ts'
import { edgeIndices, pointMesh } from './meshes.ts'
import { LIGHT_SHAPE_ENTRIES } from './lightShapeWgsl.ts'

test('a world showing the light shapes draws a point light’s sphere, indexed, and goes on drawing', async (t) => {
  const world = engineWorld(t)
  const lamp = new Light('point', { distance: 5 })
  lamp.position.set(0, 2, 0)
  const floor = object.mesh(geometry.box(4, 0.1, 4), material.meshStandard())
  world.scene.add(floor, lamp)
  await running(world, () => world.draws(floor))
  world.runtime.explorer!.setLightShape('visualizeLightShape', true)
  const shapes = () =>
    world.gpu.draws.filter((draw) => draw.entryPoint === LIGHT_SHAPE_ENTRIES.point)
  await running(world, () => shapes().length > 0)
  const [drawn] = shapes()
  assert.equal(drawn.vertexCount, edgeIndices(pointMesh()).length, 'every edge index of the sphere')
  assert.equal(drawn.instanceCount, 1, 'one point light')
  assert.deepEqual([drawn.firstIndex, drawn.baseVertex], [0, 0], 'indexed from its first edge')
  assert.deepEqual(world.said.failed, [], 'no frame stopped')
})
