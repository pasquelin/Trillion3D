import { retire } from '../../gpu/core/frameRetire.ts'
import { bindableBuffer } from '../../gpu/core/storageBuffer.ts'
import { textureBytesOf } from '../../gpu/core/textureBytes.ts'
import { sum } from '../../../../math/src/scalar/quantile.ts'

/** A texture of a view and the view the passes bind it through. */
export interface ViewTexture {
  readonly texture: GPUTexture
  readonly view: GPUTextureView
}

/**
 * The buffers and textures of one view of the distance fields' programs, named `name` after
 * `label`, and kept to be given back together (`dispose`, after the frames in flight): a buffer is
 * never under a vector's, a texture never under a texel. `sizes` names the buffers' bytes for `sized`.
 * Its `dispose` retires each one with its own bytes, the one owner of them: the budget's admissions
 * call it while an image may still name them (`ledgerAdmitted`), so no caller retires a view whole
 * around it, which would declare its bytes a second time and hold them one more image.
 */
export function viewResources<Sizes extends Record<string, number> = Record<string, number>>(
  device: GPUDevice,
  label: string,
  sizes: Sizes = {} as Sizes,
) {
  const made: { destroy(): void }[] = []
  const buffer = (name: string, bytes: number, usage: number) => {
    const gpu = bindableBuffer(device, `${label} ${name}`, bytes, usage)
    made.push(gpu)
    return gpu
  }
  return {
    buffer,
    /** The buffer `name` of `sizes`, of its bytes. */
    sized: (name: keyof Sizes & string, usage: number) => buffer(name, sizes[name], usage),
    texture(
      name: string,
      size: readonly number[],
      format: GPUTextureFormat,
      usage: number,
      mipLevelCount = 1,
    ): ViewTexture {
      const gpu = device.createTexture({
        label: `${label} ${name}`,
        size: [Math.max(size[0], 1), Math.max(size[1], 1)],
        format,
        usage,
        mipLevelCount,
      })
      made.push(gpu)
      return { texture: gpu, view: gpu.createView() }
    },
    // Each retired with its bytes: the image being encoded may still name it; `replaced`: the
    // device was replaced, so none will ever be submitted and each goes at once.
    dispose: (replaced = false) => {
      for (const resource of made) retire(device, resource, replaced)
    },
  }
}

/** The bytes of a view's 2D texture of `size` in `format`. */
export const planeBytes = (size: readonly number[], format: GPUTextureFormat) =>
  textureBytesOf({ size: [size[0], size[1]], format }) ?? 0

/** The bytes of a view's buffers of `sizes`. */
export const buffersBytes = (sizes: Record<string, number>) => sum(Object.values(sizes))
