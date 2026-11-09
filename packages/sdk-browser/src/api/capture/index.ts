import { readySessionOf } from '../../session/world/session.ts'

/** The size of a capture, in pixels. */
export type CaptureSize = {
  /** Width of the image, in pixels. */
  width: number
  /** Height of the image, in pixels. */
  height: number
}

/**
 * The view's pixels at `width × height`, top row first, drawn offscreen at that size
 * (`captureView`): the page's canvas keeps its size and what it shows. A capture waits for what the
 * world will draw (`readySessionOf`, `world.awaitPages`): asked as the world opens, as a model
 * loads or as its scene changes, it draws them, never the image before them nor an empty one.
 */
async function pixels(world: object, size: CaptureSize) {
  const session = await readySessionOf(world)
  const { width, height } = size
  // A family the view draws with, still on its way, arrives first (`familyUse.ts`); then the
  // scene's latest writes reach the session with a frame of the view, as the world draws it.
  await session.familiesPending()
  ;(world as { render?: () => void }).render?.()
  const bottomUp = await session.captureView(width, height)
  const data = new Uint8Array(width * height * 4)
  for (let row = 0; row < height; row++)
    data.set(
      bottomUp.subarray((height - 1 - row) * width * 4, (height - row) * width * 4),
      row * width * 4,
    )
  return { width, height, data }
}

/** The `capture` family: an image of the view, taken aside. */
export const capture = {
  /**
   * @param world - The world to capture.
   * @param size - The image's width and height.
   */
  buffer: pixels,
  /**
   * The image encoded as `type` (PNG by default).
   * @param world - The world to capture.
   * @param p - The image's size, and PNG or JPEG.
   */
  async surface(world: object, p: CaptureSize & { type?: 'image/png' | 'image/jpeg' }) {
    const { width, height, data } = await pixels(world, p)
    const page = new OffscreenCanvas(width, height)
    page
      .getContext('2d')!
      .putImageData(new ImageData(new Uint8ClampedArray(data.buffer), width, height), 0, 0)
    return page.convertToBlob({ type: p.type ?? 'image/png' })
  },
}
