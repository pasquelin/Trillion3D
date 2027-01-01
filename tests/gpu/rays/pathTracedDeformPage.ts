// The page of the path tracer's deformation proof (`path-traced-deform.gpu.ts`): the post of `deformedPost.ts` — deformed or its rigid
// twin, at rest or posed — on a floor under the sun, drawn by the path tracer until its samples are gathered and the world holds,
// then captured.
import { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { proofCanvas } from '../../kit/device/renderHarness.ts'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { listenToWorldDevices } from '../../kit/device/worldErrors.ts'
import { PROOF_QUALITY } from '../../kit/device/proofQuality.ts'
import { openedDevice } from '../world/proofWorld.ts'
import { holdWorld } from '../reflections/reflectionRead.ts'
import { deformedPost, type PostKind } from './deformedPost.ts'

/** The samples a pixel gathers: few, the same random numbers in every world (`pathTracingFixedSeed`). */
const SAMPLES = 32

async function draw(kind: PostKind, limit: number) {
  const { errors: worldErrors } = await listenToWorldDevices()
  const canvas = proofCanvas(`path-traced-${kind}`)
  const world = createWorld(canvas, { quality: PROOF_QUALITY })
  world.scene.background = math.color('#000000')
  const floor = object.mesh(
    geometry.box(20, 0.2, 20),
    material.meshStandard({ color: [0.6, 0.6, 0.6], roughness: 0.8 }),
  )
  floor.position.y = -0.1
  world.scene.add(floor)
  world.scene.add(
    deformedPost(world, kind, material.meshStandard({ color: [0.9, 0.45, 0.15], roughness: 0.5 })),
  )
  world.scene.add(light.directional({ intensity: 3, position: [4, 9, 6], castShadow: true }))
  world.camera.set({ position: [0.5, 2.4, 6.5], target: [0.3, 1.2, 0], fov: 45 })
  world.pathTracing = {
    pathTracing: true,
    pathTracingPixelSamples: SAMPLES,
    pathTracingDenoiseKind: false,
    pathTracingProgressBar: false,
    pathTracingFixedSeed: true,
  }
  try {
    await world.ready
    const hold = await holdWorld(world, await openedDevice(world, kind), limit)
    const pixels = Array.from(new Uint8Array(await sessionOf(world).capture()))
    return { pixels, hold, worldErrors }
  } finally {
    world.dispose()
    canvas.remove()
  }
}

export const run = ({ kind, limit }: { kind: PostKind; limit: number }) =>
  runOnDevice<Awaited<ReturnType<typeof draw>>>(async (_device, _events, result) => {
    Object.assign(result, await draw(kind, limit))
  })
