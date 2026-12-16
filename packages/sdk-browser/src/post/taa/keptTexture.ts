/** The texture of `descriptor`, kept in `kept` until the targets that own it are retired. */
export function keptTexture(
  device: GPUDevice,
  kept: GPUTexture[],
  descriptor: GPUTextureDescriptor,
) {
  const texture = device.createTexture(descriptor)
  kept.push(texture)
  return texture
}

/** The view of a `width × height` target of `format` and `usage` named `label`, its texture kept in
 *  `kept` (`keptTexture`). */
export const keptView = (
  device: GPUDevice,
  kept: GPUTexture[],
  label: string,
  format: GPUTextureFormat,
  width: number,
  height: number,
  usage: GPUTextureUsageFlags,
) => keptTexture(device, kept, { label, size: { width, height }, format, usage }).createView()
