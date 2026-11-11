import { texelBytesOf } from '../../gpu/core/textureBytes.ts'

/**
 * The size of a texture's picture in pixels, as the GPU copies it: a video's frame size
 * (`videoWidth`), not the box its element is laid out in (`width`, zero unless set), and a
 * video frame's display size; anything else by its `width` and `height`. At least one pixel each
 * way, so a video not yet playing still has a texture to hold its first frame.
 */
export function pictureSize(image: unknown): [number, number] {
  const [width, height] = pictureExtent(image)
  return [Math.max(1, width), Math.max(1, height)]
}

/** The size of a picture as `pictureSize` reads it, zero where it holds no pixels: an image not
 *  decoded yet, a canvas of no size. */
export function pictureExtent(image: unknown): [number, number] {
  const picture = image as {
    videoWidth?: number
    videoHeight?: number
    displayWidth?: number
    displayHeight?: number
    naturalWidth?: number
    naturalHeight?: number
    width?: number
    height?: number
  } | null
  const width =
      picture?.videoWidth ?? picture?.displayWidth ?? picture?.naturalWidth ?? picture?.width ?? 0,
    height =
      picture?.videoHeight ??
      picture?.displayHeight ??
      picture?.naturalHeight ??
      picture?.height ??
      0
  return [width, height]
}

/** `HTMLMediaElement.HAVE_CURRENT_DATA`, written in the clear: this table is also read from Node. */
const HAVE_CURRENT_DATA = 2

/** Whether a picture is a video that holds no frame for its current position, which a copy of it refuses. */
export function videoWithoutFrame(image: unknown) {
  const video = image as { readyState?: number; videoWidth?: number } | null | undefined
  const readyState = video?.readyState
  return (
    readyState !== undefined && !(readyState >= HAVE_CURRENT_DATA && (video?.videoWidth ?? 0) > 0)
  )
}

/** Bytes of `width` × `height` RGBA8 texels, rows packed, the one texel table's (`texelBytesOf`):
 *  a decoded bitmap's, a tail level's, a texel image's, a working texture's source. */
export const rgbaBytes = (width: number, height: number) =>
  width * height * texelBytesOf('rgba8unorm')
