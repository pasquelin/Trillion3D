import { storageTexture } from '../../gpu/core/storageTexture.ts'
import { DN_FINGERPRINT_BYTES } from './denoiseResolveWgsl.ts'
import { destroyAll } from '../../gpu/core/errorScope.ts'
import { DN_MIPS, DN_SLICES, denoiseMips } from './denoiseParams.ts'
import {
  arrayLevelView,
  arrayView,
  layerLevelView,
  levelView,
} from '../../gpu/core/textureViews.ts'

const F32 = 'rgba32float' as const
const H16 = 'rgba16float' as const
/** The room of a uniform slot (the device's offset alignment) and the slots a patch of the motion estimate uses at most, with the ones the rest of the denoiser uses. */
const DN_SLOT_BYTES = 256
/** The stride of the parameter slots on a device: its offset alignment, 256 at least. */
const slotBytesOf = (device: GPUDevice) =>
  Math.max(DN_SLOT_BYTES, device.limits.minUniformBufferOffsetAlignment)
const SLOTS_PER_PATCH = 240
const SLOTS_FIXED = 64

/** What a denoiser view keeps beyond the variance and the denoised images: the temporal stage's pyramids, the history of the features, the fusion of the variances, the sum of patches. */
export interface DenoiseNeeds {
  readonly temporal: boolean
  readonly feature: boolean
  readonly fusion: boolean
  readonly patches: number
}

/** The key that tells whether the resources made fit the needs. */
export const denoiseKey = (size: readonly [number, number], needs: DenoiseNeeds) =>
  [size[0], size[1], needs.temporal, needs.feature, needs.fusion, needs.patches].join('|')

/** The bytes the denoiser's resources of a view ask of the device. */
export function denoiseBytes(
  device: GPUDevice,
  size: readonly [number, number],
  needs: DenoiseNeeds,
) {
  const pixels = size[0] * size[1]
  const chain = needs.temporal && denoiseMips(size) === DN_MIPS ? 4 / 3 : 0
  let bytes = pixels * (2 * DN_FINGERPRINT_BYTES + 16 + 16 + 16 * (needs.temporal ? 3 : 2))
  if (needs.feature) bytes += pixels * (16 + 8 + 8)
  if (chain) {
    // Offsets, the merge and the image's own, the two pyramids and the blur's room, the seven distances, the reject map.
    bytes += pixels * 16 * (6 * chain + DN_SLICES * chain + 1)
    if (needs.fusion) bytes += pixels * 32
    bytes += pixels * 16 * Math.min(needs.patches - 1, 2)
    bytes += (SLOTS_FIXED + SLOTS_PER_PATCH * needs.patches) * slotBytesOf(device)
  } else bytes += SLOTS_FIXED * slotBytesOf(device)
  return Math.ceil(bytes)
}

/** The textures of the temporal stage's motion estimate, the pyramids with a level each for the 7 steps down to the quarter of the view's smaller side. */
export interface DenoiseMotion {
  /** The motion, its distance to the match and its total variation, written level by level. */
  readonly offsets: GPUTexture
  /** The merge before the image's own motion is taken off, and that motion. */
  readonly merged: GPUTexture
  readonly own: GPUTexture
  /** The two images of the estimate, each with its levels. */
  readonly older: GPUTexture
  readonly newer: GPUTexture
  /** The distances of the 25 shifts, 4 to a layer, with their levels, and the room of the blur. */
  readonly distances: GPUTexture
  readonly blur: GPUTexture
  readonly reject: GPUTexture
  /** The sums of the patches, two where more than two patches take turns reading one and writing the other. */
  readonly sums: readonly GPUTexture[]
  readonly fusedOlder: GPUTexture | undefined
  readonly fusedNewer: GPUTexture | undefined
  /** The views the passes bind, made with the textures: each level of the pyramids and of the motion, the distances whole, by level
   *  and by layer and level, and the textures read or written whole. */
  readonly views: {
    readonly offsets: readonly GPUTextureView[]
    readonly merged: readonly GPUTextureView[]
    readonly own: readonly GPUTextureView[]
    readonly older: readonly GPUTextureView[]
    readonly newer: readonly GPUTextureView[]
    readonly blur: readonly GPUTextureView[]
    readonly olderWhole: GPUTextureView
    readonly newerWhole: GPUTextureView
    readonly distances: GPUTextureView
    readonly distanceLevels: readonly GPUTextureView[]
    /** By layer, then by level. */
    readonly distanceLayers: readonly (readonly GPUTextureView[])[]
    readonly reject: GPUTextureView
    readonly sums: readonly GPUTextureView[]
    readonly fusedOlder: GPUTextureView | undefined
    readonly fusedNewer: GPUTextureView | undefined
  }
}

/** `motion` with its views (`motionViews`). */
const withViews = (motion: Omit<DenoiseMotion, 'views'>): DenoiseMotion => ({
  ...motion,
  views: motionViews(motion),
})

/** Each level of `texture`, alone. */
const levelsOf = (texture: GPUTexture) =>
  Array.from({ length: texture.mipLevelCount }, (_, level) => levelView(texture, level))

/** The views of the motion's textures (`DenoiseMotion.views`). */
function motionViews(motion: Omit<DenoiseMotion, 'views'>): DenoiseMotion['views'] {
  const mips = motion.distances.mipLevelCount
  return {
    offsets: levelsOf(motion.offsets),
    merged: levelsOf(motion.merged),
    own: levelsOf(motion.own),
    older: levelsOf(motion.older),
    newer: levelsOf(motion.newer),
    blur: levelsOf(motion.blur),
    olderWhole: motion.older.createView(),
    newerWhole: motion.newer.createView(),
    distances: arrayView(motion.distances),
    distanceLevels: Array.from({ length: mips }, (_, level) =>
      arrayLevelView(motion.distances, level),
    ),
    distanceLayers: Array.from({ length: DN_SLICES }, (_, layer) =>
      Array.from({ length: mips }, (_, level) => layerLevelView(motion.distances, layer, level)),
    ),
    reject: motion.reject.createView(),
    sums: motion.sums.map((sum) => sum.createView()),
    fusedOlder: motion.fusedOlder?.createView(),
    fusedNewer: motion.fusedNewer?.createView(),
  }
}

/** The resources of the denoiser of a view of `size`, made for `needs`, remade where either moves. */
export class DenoiseGpu {
  readonly key: string
  readonly size: readonly [number, number]
  /** The needs it was asked with last: a record of the same values as those it was made for (`key`). */
  needs: DenoiseNeeds
  /** The running mean and deviations of the pixels: one is worked on while the other holds the last finished run. */
  readonly varianceMaps: readonly [GPUBuffer, GPUBuffer]
  readonly varianceTexture: GPUTexture
  /** The spatial filter's room between its passes. */
  readonly scratch: GPUTexture
  /** The denoised images: the last one, the one the spatial stage writes and (with the temporal stage) the one it blends into, in turn. */
  readonly frames: readonly GPUTexture[]
  /** A texture of zeros, for the motion before there is one. */
  readonly empty: GPUTexture
  readonly history: { radiance: GPUTexture; albedo: GPUTexture; normal: GPUTexture } | undefined
  /** The views the passes bind, made with the textures: the variance, the scratch, each denoised image, the zeros and the history,
   *  and a binding of each variance map. */
  readonly varianceView: GPUTextureView
  readonly scratchView: GPUTextureView
  readonly frameViews: readonly GPUTextureView[]
  readonly emptyView: GPUTextureView
  readonly historyViews:
    { radiance: GPUTextureView; albedo: GPUTextureView; normal: GPUTextureView } | undefined
  readonly varianceBindings: readonly [GPUBufferBinding, GPUBufferBinding]
  /** The denoised images and the history as a copy names them. */
  readonly frameCopies: readonly GPUTexelCopyTextureInfo[]
  readonly historyCopies:
    | {
        radiance: GPUTexelCopyTextureInfo
        albedo: GPUTexelCopyTextureInfo
        normal: GPUTexelCopyTextureInfo
      }
    | undefined
  readonly motion: DenoiseMotion | undefined
  readonly params: GPUBuffer
  /** The view of the motion's drawing: its size, origin and exposure. */
  readonly view: GPUBuffer
  readonly slots: number
  readonly slotBytes: number
  /** The words of the parameters, kept between images. */
  readonly words: ArrayBuffer
  readonly device: GPUDevice
  private readonly made: { destroy(): void }[] = []

  constructor(device: GPUDevice, size: readonly [number, number], needs: DenoiseNeeds) {
    this.device = device
    this.size = size
    this.key = denoiseKey(size, needs)
    this.needs = needs
    const [width, height] = size
    const storage = GPUBufferUsage.STORAGE
    this.varianceMaps = [
      this.buffer('variance 0', width * height * DN_FINGERPRINT_BYTES, storage),
      this.buffer('variance 1', width * height * DN_FINGERPRINT_BYTES, storage),
    ]
    this.varianceTexture = this.texture('variance', F32)
    this.scratch = this.texture('spatial scratch', F32)
    this.frames = Array.from({ length: needs.temporal ? 3 : 2 }, (_, at) =>
      this.texture(`image ${at}`, F32),
    )
    this.empty = this.texture('empty', F32, 1, 1, 1, 1)
    this.history = needs.feature
      ? {
          radiance: this.texture('last radiance', F32),
          albedo: this.texture('last albedo', H16),
          normal: this.texture('last normal', H16),
        }
      : undefined
    this.varianceView = this.varianceTexture.createView()
    this.scratchView = this.scratch.createView()
    this.frameViews = this.frames.map((frame) => frame.createView())
    this.emptyView = this.empty.createView()
    this.historyViews = this.history && {
      radiance: this.history.radiance.createView(),
      albedo: this.history.albedo.createView(),
      normal: this.history.normal.createView(),
    }
    this.varianceBindings = [{ buffer: this.varianceMaps[0] }, { buffer: this.varianceMaps[1] }]
    this.frameCopies = this.frames.map((frame) => ({ texture: frame }))
    this.historyCopies = this.history && {
      radiance: { texture: this.history.radiance },
      albedo: { texture: this.history.albedo },
      normal: { texture: this.history.normal },
    }
    this.view = this.buffer('views', 32, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST)
    const mips = denoiseMips(size)
    this.slotBytes = slotBytesOf(device)
    const motionOn = needs.temporal && mips === DN_MIPS
    this.slots = SLOTS_FIXED + (motionOn ? SLOTS_PER_PATCH * needs.patches : 0)
    this.words = new ArrayBuffer(this.slots * this.slotBytes)
    this.params = this.buffer(
      'parameters',
      this.slots * this.slotBytes,
      GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    )
    this.motion = motionOn ? this.motionTextures(mips, needs) : undefined
  }

  /** The motion's textures at `mips` levels, with their views. */
  private motionTextures(mips: number, needs: DenoiseNeeds) {
    return withViews({
      offsets: this.texture('motion', F32, mips),
      merged: this.texture('merged motion', F32, mips),
      own: this.texture('own motion', F32, mips),
      older: this.texture('older pyramid', F32, mips),
      newer: this.texture('newer pyramid', F32, mips),
      distances: this.texture('distances', F32, mips, DN_SLICES),
      blur: this.texture('blur', F32, mips),
      reject: this.texture('rejection', F32),
      sums: Array.from({ length: Math.min(needs.patches - 1, 2) }, (_, at) =>
        this.texture(`patch sum ${at}`, F32),
      ),
      fusedOlder: needs.fusion ? this.texture('fused older', F32) : undefined,
      fusedNewer: needs.fusion ? this.texture('fused newer', F32) : undefined,
    })
  }

  /** A storage texture of the denoiser, of the view's size unless told, kept to be let go. */
  private texture(
    label: string,
    format: GPUTextureFormat,
    mips = 1,
    layers = 1,
    w = this.size[0],
    h = this.size[1],
  ) {
    const made = storageTexture(
      this.device,
      `Trillion3D path tracer denoiser ${label}`,
      [w, h, layers],
      format,
      {
        also: GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST,
        mips,
      },
    )
    this.made.push(made)
    return made
  }

  /** A buffer of the denoiser of `bytes` (sixteen at least), kept to be let go. */
  private buffer(label: string, bytes: number, usage: GPUBufferUsageFlags) {
    const made = this.device.createBuffer({
      label: `Trillion3D path tracer denoiser ${label}`,
      size: Math.max(16, bytes),
      usage,
    })
    this.made.push(made)
    return made
  }

  destroy() {
    destroyAll(this.made)
    this.made.length = 0
  }
}
