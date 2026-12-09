/** A texture one pass draws into and a later pass samples, with its view. */
export interface AttachmentTexture {
  readonly texture: GPUTexture
  readonly view: GPUTextureView
}

/** A texture of `width` × `height` texels in `format`, labelled `label`, that a pass draws into and a
 *  later one binds (`RENDER_ATTACHMENT | TEXTURE_BINDING`), with its view: the one maker of the
 *  engine's single-layer targets it draws then reads. A target of several layers (a cube, an
 *  atlas's array), one a resource allocator counts (`resourceAllocator.ts`), one kept for a size
 *  from its spec (`sizedTexture.ts`) and one a sized image resizes from its descriptor
 *  (`post/filters/sizedImage.ts`) are made where those are. */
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
