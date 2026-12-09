/** A texture and its view of every level: one a pass draws into and a later pass samples, a post image. */
export interface AttachmentTexture {
  readonly texture: GPUTexture
  readonly view: GPUTextureView
}

/** A texture of `width` × `height` texels in `format`, labelled `label`, of `usage` and, where given, `mipLevelCount` levels, with its
 *  view of every level: the one maker of a single-layer texture and its view, the targets (`attachmentTexture`) and the post's images
 *  (`imageOf`, `../../post/filters/sizedImage.ts`) alike. */
export function textureAndView(
  device: GPUDevice,
  label: string,
  format: GPUTextureFormat,
  width: number,
  height: number,
  usage: GPUTextureUsageFlags,
  mipLevelCount?: number,
): AttachmentTexture {
  const texture = device.createTexture({
    label,
    size: { width, height },
    format,
    usage,
    ...(mipLevelCount !== undefined && { mipLevelCount }),
  })
  return { texture, view: texture.createView() }
}

/** The usage of a target a pass draws into and a later one binds: `RENDER_ATTACHMENT | TEXTURE_BINDING`, read where called (the
 *  globals are the page's). */
export const attachmentUsage = () =>
  GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING

/** The descriptor of a target of `size` in `format`, labelled `label`, that a pass draws into and a later one binds
 *  (`attachmentUsage`), of one layer or of several (an array, a cube): for a target a maker keeps and makes again itself; one of a
 *  single layer and its view is `attachmentTexture`. */
export const attachmentDescriptor = (
  label: string,
  size: GPUExtent3D,
  format: GPUTextureFormat,
): GPUTextureDescriptor => ({ label, size, format, usage: attachmentUsage() })

/** A texture of `width` × `height` texels in `format`, labelled `label`, that a pass draws into and a
 *  later one binds (`attachmentUsage`), with its view: the one maker of the engine's single-layer
 *  targets it draws then reads. A target of several layers, one a resource allocator counts, one kept
 *  or resized from its spec or descriptor, and one a module's own maker makes as a bare texture beside
 *  targets of other usages are made by those makers. */
export const attachmentTexture = (
  device: GPUDevice,
  label: string,
  format: GPUTextureFormat,
  width: number,
  height: number,
) => textureAndView(device, label, format, width, height, attachmentUsage())
