import { oncePerSharedDevice, oncePerSharedDeviceKey } from './deviceTenure.ts'
import { texelBytesOf } from './textureBytes.ts'

/**
 * The engine's one stand-in texture: what a program binds where its real texture does not exist
 * yet and no pixel reads it — `side` × `side` texels of `format`, `layers` of them (the depth of a
 * `'3d'` `dimension`), sampled only, at zero; bound as storage too with `storage`, where a
 * program's store of it is folded away. Given
 * `fill`, every byte of its first layer is `fill`: the white a tile pool lane without layers
 * samples. Given `texels`, every layer holds those texels (a cube's six faces).
 */
export function standInTexture(
  device: Pick<GPUDevice, 'createTexture' | 'queue'>,
  label: string,
  format: GPUTextureFormat,
  {
    side = 1,
    layers = 1,
    fill,
    texels,
    storage = false,
    dimension = '2d',
  }: {
    side?: number
    layers?: number
    fill?: number
    /** The texels of one layer (`side` × `side` of `format`, in the typed array's words), written to every layer: the value a stand-in
     *  holds where a byte of `fill` is not it. */
    texels?: ArrayBufferView
    storage?: boolean
    dimension?: GPUTextureDimension
  } = {},
) {
  const copied = fill === undefined && !texels ? 0 : GPUTextureUsage.COPY_DST
  const texture = device.createTexture({
    label,
    size: [side, side, layers],
    dimension,
    format,
    usage:
      GPUTextureUsage.TEXTURE_BINDING | copied | (storage ? GPUTextureUsage.STORAGE_BINDING : 0),
  })
  const row = side * texelBytesOf(format)
  if (texels) {
    const layer = new Uint8Array(texels.buffer, texels.byteOffset, texels.byteLength)
    const bytes = new Uint8Array(layer.length * layers)
    for (let at = 0; at < layers; at++) bytes.set(layer, at * layer.length)
    device.queue.writeTexture({ texture }, bytes, { bytesPerRow: row, rowsPerImage: side }, [
      side,
      side,
      layers,
    ])
  } else if (fill !== undefined) {
    const bytes = new Uint8Array(side * row).fill(fill)
    device.queue.writeTexture({ texture }, bytes, { bytesPerRow: row }, [side, side])
  }
  return texture
}

/** The view of a stand-in texture of `format` (`standInTexture`, given `options`), its texture added to `made`, which its owner
 *  destroys at its release. */
export function standInView(
  device: GPUDevice,
  label: string,
  format: GPUTextureFormat,
  options: Parameters<typeof standInTexture>[3],
  made: GPUTexture[],
) {
  const texture = standInTexture(device, label, format, options)
  made.push(texture)
  return texture.createView()
}

/** The engine's one zero image of each `format`: a texel of zero (`standInTexture`), made once in
 *  the device's tenure for a format (`deviceTenure.ts`), which a program binds where the image it
 *  reads is not made — a filter's unused slot, a scene with no rect light picture or no clouds, a
 *  frame with no depth or stencil. Sampled only: no program writes it. */
export const zeroImage = oncePerSharedDeviceKey((device: GPUDevice, format: GPUTextureFormat) =>
  standInTexture(device, `Trillion3D zero ${format}`, format),
)

/** The one-cell half-float 3D volume (zero) a program binds where the volume it samples is not made: the translucent light volume's and the
 *  translucency global illumination volume's, which their views say none is made. One for the device. */
export const clearVolumeView = oncePerSharedDevice((device: GPUDevice) =>
  standInTexture(device, 'Trillion3D volume none', 'rgba16float', { dimension: '3d' }).createView({
    dimension: '3d',
  }),
)

/**
 * The engine's one stand-in buffer: what a program binds where its real buffer does not exist yet
 * and no invocation reads it — `bytes` long (zeros), of `usage`: the caller's alone, `COPY_DST`
 * included when the stand-in is ever written.
 */
export const standInBuffer = (
  device: Pick<GPUDevice, 'createBuffer'>,
  label: string,
  bytes: number,
  usage: GPUBufferUsageFlags,
) => device.createBuffer({ label, size: bytes, usage })
