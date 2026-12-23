import { joined } from '../../../../../sdk-core/src/runtime/joined.ts'
import type { Bloom } from '../../../../../sdk-core/src/world/effect/bloom.ts'
import type { PostFrame } from '../../../post/finish/finish.ts'
import type { ValuesOf } from '../world/kindSwitches.ts'
import type { createBloomPrograms } from './bloomPrograms.ts'
import { createGaussianGlow } from './bloomGaussian.ts'
import type { BloomTargets } from './bloomTargets.ts'
import { createConvolution } from './convolution/convolutionSet.ts'
import type { Vec4 } from './convolution/kernelStats.ts'

/** A bloom's passes (`createBloomSet`). */
export type BloomSet = ReturnType<typeof createBloomSet>

type BloomPrograms = Awaited<ReturnType<typeof createBloomPrograms>>

/** What one method of a bloom draws with, made by `make` at the first image that asks for it and
 *  given back by `drop`. */
function createMethodSlot<Method extends { dispose(): void }>(make: () => Method) {
  let held: Method | undefined
  return {
    ask: () => (held ??= make()),
    drop() {
      held?.dispose()
      held = undefined
    },
    get held() {
      return held
    },
  }
}

/**
 * ONE BLOOM'S PASSES, over the images the chain's blooms share (`BloomTargets`), by the bloom's
 * method: the Gaussian glow (`createGaussianGlow`) or the convolution's (`createConvolution`), made
 * on the first image that asks for it and given back when the bloom changes method. A bloom holds
 * its own uniforms and bind groups, kept while the size and its settings hold, and a frame allocates
 * none.
 */
export function createBloomSet(device: GPUDevice, programs: BloomPrograms, targets: BloomTargets) {
  const gaussian = createMethodSlot(() => createGaussianGlow(device, programs, targets))
  const convolution = createMethodSlot(() => createConvolution(device, targets.convolution))
  const set = joined({
    /** The glow the last `encode` drew, none when nothing drew. */
    view: undefined as GPUTextureView | undefined,
    /** What the image keeps of its light under the last convolution, none for a Gaussian glow. */
    tint: undefined as Vec4 | undefined,
    /** Whether the last `encode` drew a convolution. */
    usedConvolution: false,
    /** Whether the last `encode` drew a Gaussian glow. */
    usedGaussian: false,
    /** Whether the last `encode` drew a setup, and so the chain under it. */
    get usedSetup() {
      return gaussian.held?.usedSetup ?? false
    },
    /** Bytes the convolution's kernel holds. */
    get bytes() {
      return convolution.held?.bytes ?? 0
    },
    /**
     * Draws `bloom`'s glow over `image`, the frame's image, as `settings` ask, the scene's chain
     * `post` shares; returns the passes drawn, 0 when nothing draws: every level left out, a kernel
     * of no light. The quality `'off'` is no pass that draws (`KIND_RULES.bloom.off`).
     */
    encode(
      encoder: GPUCommandEncoder,
      bloom: Bloom,
      post: PostFrame,
      settings: ValuesOf<'bloom'>,
      image: GPUTextureView,
    ) {
      set.view = set.tint = undefined
      set.usedConvolution = set.usedGaussian = false
      if (bloom.method !== 'convolution') {
        convolution.drop()
        const glow = gaussian.ask()
        glow.reset()
        const drawn = glow.encode(encoder, bloom, post, settings)
        set.usedGaussian = drawn > 0
        set.view = glow.view
        return drawn
      }
      gaussian.drop()
      const made = convolution.ask().encode(encoder, bloom, post, settings, image)
      if (!made) return 0
      set.usedConvolution = true
      set.view = made.glow
      set.tint = made.sceneTint
      return made.passes
    },
    dispose() {
      gaussian.drop()
      convolution.drop()
      set.view = set.tint = undefined
    },
  })
  return set
}
