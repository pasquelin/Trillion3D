// The texture views the field-sky occlusion's groups bind, made by the kit's device for its tests.

/** A view of a 4 × 4 texture of `format` on `device`, of `layers` layers (an array view past one) or a volume of them, bound as a
 *  texture. */
export const textureView = (
  device: GPUDevice,
  format: GPUTextureFormat,
  layers = 1,
  dimension: GPUTextureDimension = '2d',
) =>
  device
    .createTexture({
      size: [4, 4, layers],
      format,
      dimension,
      usage: GPUTextureUsage.TEXTURE_BINDING,
    })
    .createView(
      dimension === '3d' ? { dimension: '3d' } : layers > 1 ? { dimension: '2d-array' } : {},
    )
