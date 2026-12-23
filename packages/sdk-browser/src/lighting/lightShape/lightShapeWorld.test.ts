// The light shapes' visualization drawn by a running world on the mock device: each kind's run is one indexed draw of its
// mesh's edges (`frame.ts`), which the kit's pass records as it records a plain draw — never a frame that stops on it.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { Light } from '../../../../sdk-core/src/world/light/light.ts'
import { engineWorld } from '../../session/world/engineWorld.fixture.ts'
import { FRAME_MS, running } from '../../session/world/restyle.fixture.ts'
import { runtimeKeepingEngine } from '../../../../../tests/kit/device/pagesRuntime.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { edgeIndices, pointMesh } from './meshes.ts'
import { LIGHT_SHAPE_ENTRIES } from './lightShapeWgsl.ts'

/** `world` with a floor and a point light, running, its light shapes then switched on and drawn: the draws of the light's sphere. */
async function shapesDrawn(world: ReturnType<typeof engineWorld>) {
  const lamp = new Light('point', { distance: 5 })
  lamp.position.set(0, 2, 0)
  const floor = object.mesh(geometry.box(4, 0.1, 4), material.meshStandard())
  world.scene.add(floor, lamp)
  await running(world, () => world.draws(floor))
  world.runtime.explorer!.setLightShape('visualizeLightShape', true)
  const shapes = () =>
    world.gpu.draws.filter((draw) => draw.entryPoint === LIGHT_SHAPE_ENTRIES.point)
  await running(world, () => shapes().length > 0)
  assert.deepEqual(world.said.failed, [], 'no frame stopped')
  return shapes()
}

test('a world showing the light shapes draws a point light’s sphere, indexed, and goes on drawing', async (t) => {
  const [drawn] = await shapesDrawn(engineWorld(t))
  assert.equal(drawn.vertexCount, edgeIndices(pointMesh()).length, 'every edge index of the sphere')
  assert.equal(drawn.instanceCount, 1, 'one point light')
  assert.deepEqual([drawn.firstIndex, drawn.baseVertex], [0, 0], 'indexed from its first edge')
})

/** Whether the light shapes still fade in at the first image that draws them, in a world opened with `reference`; `still`: its clock stands at 0. */
async function fadingAsDrawn(t: TestContext, reference: boolean, still = false) {
  const { factory, runtime } = runtimeKeepingEngine()
  const realClock = new Float64Array(1)
  const world = engineWorld(t, undefined, BACKEND, {
    given: { reference, engine: factory, realClock },
    ended: () => void (realClock[0]! += still ? 0 : FRAME_MS / 1000),
  })
  await shapesDrawn(world)
  return runtime()!.lights.lightShape!.animating
}

test('in reference mode the light shapes are whole at once, their fade’s clock standing while a capture draws', async (t) => {
  assert.equal(await fadingAsDrawn(t, false), true, 'outside the mode they fade in')
  assert.equal(await fadingAsDrawn(t, true), false)
})

test('in reference mode the light shapes are drawn from the world’s first instant, its clock at 0', async (t) => {
  assert.equal(await fadingAsDrawn(t, true, true), false)
})
