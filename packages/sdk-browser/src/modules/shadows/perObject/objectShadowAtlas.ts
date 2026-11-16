import { viewKey } from '../../../frame/backend/state/viewKey.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import { arrayView } from '../../../gpu/core/textureViews.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { ObjectShadowSubject } from './objectShadowSubjects.ts'
import {
  TRANSLUCENT_SHADOW_FORMAT,
  TRANSLUCENT_SHADOW_TARGETS,
} from '../../../lighting/shadows/perObject/translucentShadowRules.ts'
import {
  packTranslucentShadows,
  sortByArea,
  type TranslucentShadowSlot,
} from '../../../lighting/shadows/perObject/transmissionAtlas.ts'

/**
 * THE TRANSLUCENT SHADOW ATLASES OF A VIEW: the two float targets (`TRANSLUCENT_SHADOW_TARGETS`) of four 16-bit channels each, one pair a
 * packed atlas, that the subjects' Fourier coefficients are added into and the lights' shadow projection reads back. A view owns its
 * atlases (`viewKey`): made when a frame has a subject, grown or shrunk when the packing needs another count or side, retired (the
 * encoders still open may bind them) when the frame has none. A frame with no pair holds nothing.
 */

/** One atlas: its side, the first layer of its pair in the array texture, and the 2D views of its two layers (the depth pass's render targets). */
interface TranslucentShadowAtlas {
  readonly side: number
  readonly layer: number
  readonly views: readonly GPUTextureView[]
}

/** What a frame's subjects were given: the atlases, and the slot of each subject (`slots[k]` for `subjects[k]`; `null` where none fits). `array` is the one 2D array view of every layer (atlas `i` at layers `2i`, `2i+1`), which the blends read their object's shadow from. */
export interface ObjectShadowAtlases {
  readonly atlases: readonly TranslucentShadowAtlas[]
  readonly slots: readonly (TranslucentShadowSlot | null)[]
  readonly texture: GPUTexture
  readonly array: GPUTextureView
}

interface Held {
  device: GPUDevice
  /** The side of every atlas. */
  side: number
  atlases: TranslucentShadowAtlas[]
  texture: GPUTexture
  /** What the frames are given, its slots written in place at each image, one a subject: cut to the image's count only where
   *  it moves. */
  readonly given: {
    readonly atlases: TranslucentShadowAtlas[]
    readonly slots: (TranslucentShadowSlot | null)[]
    readonly texture: GPUTexture
    readonly array: GPUTextureView
  }
}
const held = new WeakMap<object, Held>()

/** A subject in the packing order: its place in the frame's list and its rectangle. */
interface Ordered {
  index: number
  resolutionX: number
  resolutionY: number
}
/** The packing order, written in place with a count at each image, and the scratch it is sorted through (`sortByArea`). */
const order: Ordered[] = frameRecord([])
const orderScratch: Ordered[] = frameRecord([])

/** A view's last packing: the side and the rectangles (x then y, in the packing order) it was made from, and its slots in that
 *  order. A frame whose rectangles are the same takes it again: the packing is made only where a subject's size, their count or
 *  their order moved. */
interface Packing {
  side: number
  count: number
  readonly sizes: number[]
  packed: ReturnType<typeof packTranslucentShadows>
}
const packings = new WeakMap<object, Packing>()

/** One texture of `count` atlases, `TRANSLUCENT_SHADOW_TARGETS` layers each: a single sampled texture for the readers, one view a layer for the targets. */
function makeAtlases(device: GPUDevice, side: number, count: number): Held {
  const texture = device.createTexture({
    label: 'Trillion3D translucent object shadow',
    size: [side, side, count * TRANSLUCENT_SHADOW_TARGETS],
    format: TRANSLUCENT_SHADOW_FORMAT,
    usage:
      GPUTextureUsage.RENDER_ATTACHMENT |
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.COPY_SRC,
  })
  const atlases = Array.from({ length: count }, (_, index): TranslucentShadowAtlas => {
    const layer = index * TRANSLUCENT_SHADOW_TARGETS
    return {
      side,
      layer,
      views: Array.from({ length: TRANSLUCENT_SHADOW_TARGETS }, (_, target) =>
        texture.createView({
          dimension: '2d',
          baseArrayLayer: layer + target,
          arrayLayerCount: 1,
        }),
      ),
    }
  })
  const given = { atlases, slots: [], texture, array: arrayView(texture) }
  return { device, side, atlases, texture, given }
}

/** The packing of the first `count` of `order` into squares of `side` texels, the view's last one where it was made from the same
 *  rectangles (`Packing`). */
function packingOf(key: object, side: number, count: number) {
  let packing = packings.get(key)
  if (!packing) {
    packing = { side: -1, count: -1, sizes: [], packed: { slots: [], atlases: 0 } }
    packings.set(key, packing)
  }
  const { sizes } = packing
  let same = packing.side === side && packing.count === count
  for (let k = 0; k < count; k++) {
    const { resolutionX, resolutionY } = order[k]!
    if (sizes[k * 2] !== resolutionX || sizes[k * 2 + 1] !== resolutionY) same = false
    sizes[k * 2] = resolutionX
    sizes[k * 2 + 1] = resolutionY
  }
  if (!same) {
    packing.side = side
    packing.count = count
    packing.packed = packTranslucentShadows(order, side, count)
  }
  return packing.packed
}

/** Lets go of the view's atlases (a view leaving, or a frame with no subject). */
export function releaseObjectShadowAtlases(gpu: { viewKey?: object }) {
  const key = viewKey(gpu)
  const kept = held.get(key)
  if (!kept) return
  retire(kept.device, kept.texture)
  held.delete(key)
  packings.delete(key)
}

/**
 * The atlases for `subjects`, packed largest first into squares of `side` texels, each subject's slot beside. With no subject the view's
 * atlases are let go and nothing is made.
 */
export function objectShadowAtlasesOf(
  rt: Pick<WebgpuPagesRuntime, 'gpu'>,
  device: GPUDevice,
  subjects: readonly ObjectShadowSubject[],
  side: number,
): ObjectShadowAtlases | undefined {
  if (!subjects.length) {
    releaseObjectShadowAtlases(rt.gpu)
    return undefined
  }
  const count = subjects.length
  for (let index = 0; index < count; index++) {
    const { projection } = subjects[index]!
    const o = (order[index] ??= { index: 0, resolutionX: 0, resolutionY: 0 })
    o.index = index
    o.resolutionX = projection.resolutionX
    o.resolutionY = projection.resolutionY
  }
  sortByArea(order, count, orderScratch)
  const key = viewKey(rt.gpu)
  const packed = packingOf(key, side, count)
  let kept = held.get(key)
  if (kept?.device !== device || kept.atlases.length !== packed.atlases || kept.side !== side) {
    if (kept) retire(kept.device, kept.texture)
    held.set(key, (kept = makeAtlases(device, side, packed.atlases)))
  }
  const { slots } = kept.given
  if (slots.length !== count) slots.length = count
  for (let k = 0; k < count; k++) slots[order[k]!.index] = packed.slots[k]!
  return kept.given
}
