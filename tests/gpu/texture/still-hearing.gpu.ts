// A still view holds with every tile it reads, within a few images of the last (`hearsEveryPixel`, `modules/virtualTextures/barrier/convergeRules.ts`): the
// helmet walked up to, its five maps each read finer, a pixel missing several tiles at once. Its speaking pixels alone — one in 256 —
// named a pixel's next missing tile a round of the rows after its last, so the view either drew on, or held with tiles a barrier then
// served. Once held, a barrier (`flush`) serves nothing: the image at rest lacks no tile the pose reads. Under a pool smaller than what
// the pose reads, the view holds all the same within those frames: what the pool refuses is neither pending nor asked again
// (`modules/virtualTextures/pump.ts`), as Unreal's streaming pool over budget keeps its choice.
//
//   node bench/dawn/proofs.ts tests/gpu/texture/still-hearing.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { runOnDawn } from '../../kit/device/onDawn.ts'
import { compiledFrame } from '../../kit/device/frame.ts'
import { measurementSdk, proofCanvas } from '../../kit/device/renderHarness.ts'
import { benchManifest } from '../world/proofWorld.ts'

/** Frames the walked-up view gets to hold: its tiles land a pass of 32 at most an image, each pick of a pixel heard two images after the last. */
const HELD_WITHIN = 240

/** A texture pool the walked-up helmet's finer tiles do not fit in: a few hundred places of its five maps' thousand. */
const SMALL_POOL_BYTES = 4 * 1024 * 1024

/** The helmet's first point of interest, then the same view `share` of the way to its target, drawn until it holds: the frames that took, and
 *  the tiles served by then and after a barrier; `texturePoolBytes` the pool's budget, the engine's default when not given. */
async function walkedUp(share: number, texturePoolBytes?: number) {
  const { openMeasuredWorld } = await measurementSdk()
  // The engine's defaults but a fixed render scale: the live images and the barrier draw one image size, and read the same tiles.
  const world = await openMeasuredWorld(proofCanvas('still-hearing'), {
    manifestUrl: benchManifest('damaged-helmet'),
    scope: 'full',
    width: 480,
    height: 320,
    pixelRatio: 1,
    temporalAntialiasing: false,
    pixelError: 0,
    renderScale: 1,
    ...(texturePoolBytes === undefined ? {} : { texturePoolBytes }),
  })
  try {
    const { pose } = world.pointsOfInterest()[0]!
    world.setPose(pose)
    await world.awaitPages()
    const [x, y, z] = pose.position,
      [tx, ty, tz] = pose.target
    const position: [number, number, number] = [
      tx + (x - tx) * share,
      ty + (y - ty) * share,
      tz + (z - tz) * share,
    ]
    const near = { ...pose, position }
    let frames = 0,
      served: number | null | undefined,
      refused: number | null | undefined
    for (; frames < 2 * HELD_WITHIN; frames++) {
      await compiledFrame(world.gpuDevice)
      const metrics = world.render(near)
      served = metrics?.textureTilesServed
      refused = metrics?.textureTilesRefused
      if (metrics?.frameHeld) break
    }
    await world.flush()
    const last = world.render(near)
    return {
      frames,
      served,
      after: last?.textureTilesServed,
      refused,
      refusedAfter: last?.textureTilesRefused,
    }
  } finally {
    world.dispose()
  }
}

test('a still view holds with every tile it reads within a few images of the last, a barrier after it serving none', async () => {
  const errors: string[] = []
  const walked = await runOnDawn(() => walkedUp(0.3), null, errors)
  assert.deepEqual(errors, [])
  console.log(JSON.stringify(walked))
  assert.ok(walked.frames < HELD_WITHIN, `held after ${walked.frames} frames`)
  assert.ok((walked.served ?? 0) > 0, 'the walk asked finer tiles')
  assert.equal(walked.after, walked.served, 'the barrier found nothing the held image lacked')
})

test('a still view whose texture demand exceeds its pool holds within the same frames, what the pool refuses asked no more', async () => {
  const errors: string[] = []
  const walked = await runOnDawn(() => walkedUp(0.3, SMALL_POOL_BYTES), null, errors)
  assert.deepEqual(errors, [])
  console.log(JSON.stringify(walked))
  assert.ok((walked.refused ?? 0) > 0, 'the pool refused tiles the pose reads')
  assert.ok(walked.frames < HELD_WITHIN, `held after ${walked.frames} frames`)
})
