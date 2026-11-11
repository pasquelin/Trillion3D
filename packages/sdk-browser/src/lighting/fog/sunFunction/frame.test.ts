// The sun's light function for the volumetric fog on the tests' device: a function whose graph
// reads the time leaves the image waiting, drawn again, but while a reference stands the world's
// clock (`clockStands`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { lightFunctionIdOf } from '../../../../../sdk-core/src/world/material/lightFunctionMaterial.ts'
import type { ResolvedVolumetricFog } from '../../../../../sdk-core/src/scene/core/fogVolumetric.ts'
import type { EngineCamera } from '../../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { STANDING_ASKS } from '../../../diagnostic/why/names.ts'
import { encodeSunFogFunction, sunFogWaiting } from './frame.ts'

/** The compiles of the pipelines asked land. */
const landed = () => new Promise((resolve) => setTimeout(resolve, 20))

test('a sun whose light function reads the time keeps the image waiting, but while a reference stands the world’s clock', async () => {
  const graph = material.graph('lightFunction')
  graph.output('emissive', graph.multiply(graph.constant(1, 1, 1), graph.time()))
  const pulse = material.lightFunction({ graph })
  const sun = {
    kind: 'directional',
    direction: [0, -1, 0],
    lightFunction: lightFunctionIdOf(pulse),
  }
  const rt = {
    context: {},
    gpu: { targetSize: [64, 64] },
    run: { frame: 1, graphClocks: { time: 0, realTime: 0 } },
    views: { active: { overrides: { lightFunctions: true } } },
    lights: {
      store: {
        count: 1,
        ids: ['sun'],
        lightFunctionCount: 1,
        forwardDirectionalSlot: 0,
        light: () => sun,
      },
    },
    vis: { mapLayer: new Map() },
  } as unknown as WebgpuPagesRuntime
  // A camera at the origin looking down -z, a perspective of 90°.
  const cam = {
    eye: new Float64Array(3),
    world: new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
    projection: new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, -1, 0, 0, -0.2, 0]),
    perspective: 1,
  } as unknown as EngineCamera
  const medium = { farEnd: 100 } as ResolvedVolumetricFog
  const { device } = fakeDevice({ limits: { maxTextureDimension2D: 8192 } })
  const encode = () => encodeSunFogFunction(rt, device, device.createCommandEncoder(), cam, medium)
  encode()
  await landed()
  encode()
  assert.equal(sunFogWaiting(rt), true, 'the time moves its image')
  Object.assign(rt.run, { gate: { hold: { asks: STANDING_ASKS } } })
  encode()
  assert.equal(sunFogWaiting(rt), false, 'the world’s clock stands: nothing waits')
})
