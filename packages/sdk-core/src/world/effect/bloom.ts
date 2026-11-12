import { definePassStores, EffectPass } from './chain.ts'
import { FIELD_KINDS } from '../fields/fieldTables.ts'
import {
  refuseKernelless,
  resolveBloom,
  resolveBloomLevels,
  type BloomLevelOptions,
  type BloomMethod,
  type BloomOptions,
  type ResolvedBloom,
  type ResolvedBloomLevel,
} from '../../contracts/bloomOptions.ts'
import {
  resolveBloomConvolution,
  type BloomConvolutionOptions,
  type ResolvedBloomConvolution,
} from '../../contracts/bloomConvolutionOptions.ts'
import {
  resolveBloomDirtMask,
  type BloomDirtMaskOptions,
  type ResolvedBloomDirtMask,
} from '../../contracts/bloomDirtOptions.ts'

export type {
  BloomLevelOptions,
  BloomMethod,
  BloomOptions,
  BloomTint,
  ResolvedBloom,
  ResolvedBloomLevel,
} from '../../contracts/bloomOptions.ts'
export type {
  BloomConvolutionOptions,
  BloomKernelImage,
  ResolvedBloomConvolution,
} from '../../contracts/bloomConvolutionOptions.ts'
export type {
  BloomDirtImage,
  BloomDirtMaskOptions,
  ResolvedBloomDirtMask,
} from '../../contracts/bloomDirtOptions.ts'

/**
 * Light that spills around what is bright, as a lens spreads it: six Gaussian blurs of the scene's
 * linear radiance at six scales, summed and added to it before exposure and tone mapping, or a
 * convolution of it with a kernel (`../../contracts/bloomOptions.ts` says each setting and its
 * default; how it is drawn — its quality above all — is the world's settings',
 * `../../contracts/bloomRules.ts`). The Gaussian glow adds light rather than moving it: an
 * intensity of 0 draws nothing, and the pass costs nothing then.
 */
export class Bloom extends EffectPass {
  readonly kind = 'bloom'
  /** @internal */ readonly fieldType = 'Bloom'
  readonly stage = 'before-tone-mapping'
  private held: ResolvedBloom
  constructor(options: BloomOptions = {}) {
    super()
    this.held = resolveBloom(this.checked(options))
  }
  /** Holds `fields`, each checked already, the one rule across them read again: a convolution
   *  needs its kernel. */
  private put(fields: Partial<ResolvedBloom>) {
    const held = { ...this.held, ...fields }
    refuseKernelless(held)
    this.held = Object.freeze(held)
    this.changed()
  }
  // Each field's unchecked store (`definePassStores`): what a bound animation writes.
  static {
    definePassStores(Bloom.prototype, Object.keys(FIELD_KINDS.Bloom), function (this: Bloom, f) {
      this.put(f)
    })
  }
  /** How the glow is made: `'gaussian'` or `'convolution'`. @defaultValue "gaussian" */
  get method(): BloomMethod {
    return this.held.method
  }
  set method(value: BloomMethod) {
    this.put(this.written({ method: value }))
  }
  /** Multiplier of the whole glow, 0 or more; 0 is off, 1 adds the glow at the tints' own
   *  strength. @defaultValue 0.675 */
  get intensity() {
    return this.held.intensity
  }
  set intensity(value: number) {
    this.put(this.written({ intensity: value }))
  }
  /** Multiplier of the Gaussian glow alone, 0 or more; 0 turns that method off.
   *  @defaultValue 1 */
  get gaussianIntensity() {
    return this.held.gaussianIntensity
  }
  set gaussianIntensity(value: number) {
    this.put(this.written({ gaussianIntensity: value }))
  }
  /** The luminance, in the image's exposed radiance, past which a pixel glows, −1 or more; −1 lets
   *  every pixel glow, in proportion to its radiance.
   *  @defaultValue -1 */
  get threshold() {
    return this.held.threshold
  }
  set threshold(value: number) {
    this.put(this.written({ threshold: value }))
  }
  /** Multiplier of every level's size, 0 or more. @defaultValue 4 */
  get sizeScale() {
    return this.held.sizeScale
  }
  set sizeScale(value: number) {
    this.put(this.written({ sizeScale: value }))
  }
  /** The six levels, finest first, each its size and tint; a write takes the fields it names and
   *  leaves the other levels and fields as they are. */
  get levels(): readonly ResolvedBloomLevel[] {
    return this.held.levels
  }
  set levels(value: readonly BloomLevelOptions[]) {
    this.put({
      levels: resolveBloomLevels(this.held.levels.map((level, at) => ({ ...level, ...value[at] }))),
    })
  }
  /** The convolution's settings, its kernel among them; a write takes the fields it names and leaves
   *  the others as they are. The method `'convolution'` needs a kernel, so a page gives one before
   *  it writes the method, or in the one call. */
  get convolution(): ResolvedBloomConvolution {
    return this.held.convolution
  }
  set convolution(value: BloomConvolutionOptions) {
    this.put({ convolution: resolveBloomConvolution({ ...this.held.convolution, ...value }) })
  }
  /** The dirt mask's settings; a write takes the fields it names and leaves the others as they
   *  are. */
  get dirtMask(): ResolvedBloomDirtMask {
    return this.held.dirtMask
  }
  set dirtMask(value: BloomDirtMaskOptions) {
    this.put({ dirtMask: resolveBloomDirtMask({ ...this.held.dirtMask, ...value }) })
  }
  /** Nothing to add at an intensity of 0, or of the method's own: the engine passes it by.
   *  @defaultValue false */
  override get idle() {
    const { intensity, method, gaussianIntensity, convolution } = this.held
    return (
      intensity <= 0 || (method === 'convolution' ? convolution.intensity : gaussianIntensity) <= 0
    )
  }
}
