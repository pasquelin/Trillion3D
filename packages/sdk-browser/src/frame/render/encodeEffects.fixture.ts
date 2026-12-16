// A settled WebGPU runtime drawing an effect chain into the kit's encoder, for the effect chain's
// tests (`encodeEffects.test.ts`, `encodeEffectsOutput.test.ts`).
import type { EffectChain } from '../../../../sdk-core/src/world/effect/chain.ts'
import { settledRt } from '../loop/hold.fixture.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { floats } from '../../../../../tests/kit/fakeDevice/fakeBuffers.ts'
import type { AccumulatedImage } from '../../lighting/deferred/program.ts'
import { families } from '../../session/host/families.ts'
import { exposureSettings } from '../../post/exposure/frame.ts'
import { beginFinishScene, encodeFinish } from '../../post/finish/frame.ts'
import { commitSubmitted } from '../../gpu/core/frameRetire.ts'

// The effects' code, which a frame that draws them waits for (`familyUse.ts`), arrived.
await families.effects.load()

export const input = { color: {} } as AccumulatedImage
/** The kit's encoder the chains draw into, and the passes they begin there. */
const { device: encoding, passes, computePasses } = fakeDevice()
export { passes, computePasses }
export const encoder = encoding.createCommandEncoder()

/** The view uniform the finishing copies the exposure from. */
const view = encoding.createBuffer({
  size: 1024,
  usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
})

/** A settled runtime drawing `chain`, in the beauty view, with no pass drawn yet; its lit program
 *  in place and settled (`usesContract`, `settle`), its composition compiled with the finishing
 *  (`composesFinish`). */
export function drawing(chain: EffectChain) {
  const rt = settledRt()
  rt.context.effects = chain
  Object.assign(rt.run, { diagnostic: 'beauty' })
  // Targets allocated at the size drawn: a frame that draws again keeps it, and its occluders.
  Object.assign(rt.gpu, { targetSize: [8, 4], displaySize: [8, 4], allocatedSize: [8, 4] })
  Object.assign(rt.gpu, {
    deferred: {
      usesContract: true,
      settle: async () => {},
      composesFinish: () => true,
      uniform: view,
    },
  })
  return rt
}

/** What the finishing shares with the chain for the image `color` of `size` pixels, begun as the
 *  renderer begins it, in an encoder of the kit's then submitted: the settings the image finished
 *  with are what the view shows (`finishMoving`); none where it leaves the image as it is. */
export function framed(
  rt: ReturnType<typeof drawing>,
  device: GPUDevice,
  color: GPUTextureView = input.color,
  size: readonly number[] = [8, 4],
) {
  const image = encoding.createCommandEncoder()
  const scene = beginFinishScene(rt, device, image, color, size, false)
  const post = encodeFinish(rt, device, image, scene, exposureSettings(rt))
  commitSubmitted(image)
  return post
}

/** The finishing's uniform among the buffers `buffers` of a fake device (`Trillion3D display
 *  finish`), read as floats. */
export function finishUniform(buffers: ReturnType<typeof fakeDevice>['buffers']) {
  return floats(buffers.find(({ label }) => label === 'Trillion3D display finish')!.data)
}
