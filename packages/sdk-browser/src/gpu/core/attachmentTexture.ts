/** A texture one pass draws into and a later pass samples, with its view. */
export interface AttachmentTexture {
  readonly texture: GPUTexture
  readonly view: GPUTextureView
}

/** A texture of `width` × `height` texels in `format`, labelled `label`, that a pass draws into and a
 *  later one binds (`RENDER_ATTACHMENT | TEXTURE_BINDING`), with its view: the one maker of the
 *  targets the engine draws then reads. */
export function attachmentTexture(
  device: GPUDevice,
  label: string,
  format: GPUTextureFormat,
  width: number,
  height: number,
): AttachmentTexture {
  const texture = device.createTexture({
    label,
    size: { width, height },
    format,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  })
  return { texture, view: texture.createView() }
}
