/** A texture of `descriptor`'s label, size, format and levels, sampled, copied to and drawn to, its first level holding `image`, its alpha left as it is. */
export function imageTexture(
  device: GPUDevice,
  descriptor: Pick<GPUTextureDescriptor, 'label' | 'size' | 'format' | 'mipLevelCount'>,
  image: unknown,
) {
  const texture = device.createTexture({
    ...descriptor,
    usage:
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.COPY_DST |
      GPUTextureUsage.RENDER_ATTACHMENT,
  })
  device.queue.copyExternalImageToTexture(
    { source: image as GPUCopyExternalImageSource },
    { texture, premultipliedAlpha: false },
    descriptor.size,
  )
  return texture
}
