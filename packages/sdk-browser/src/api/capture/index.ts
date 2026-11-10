import { readySessionOf } from '../../session/world/session.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { families } from '../../session/host/families.ts'
import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import type { MaterialFunction } from '../../../../sdk-core/src/world/material/graph/functions.ts'
import type { Pin } from '../../../../sdk-core/src/world/material/graph/graph.ts'
import type {
  GraphNodePreview,
  GraphNodePreviewOptions,
} from '../../materials/graph/preview/previewRun.ts'

/** The size of a capture, in pixels. */
export type CaptureSize = {
  /** Width of the image, in pixels. */
  width: number
  /** Height of the image, in pixels. */
  height: number
}

type Session = Awaited<ReturnType<typeof readySessionOf>>

/** The reference image (`WorldOptions.reference`, `referenceCapture.ts`), bottom row first: drawn at
 *  the canvas's size, refused by name where another size is asked. */
async function referenceImage(session: Session, { width, height }: CaptureSize) {
  const image = await session.capture()
  const drawn = session.reference!.last!
  if (drawn.width !== width || drawn.height !== height)
    throw new EngineError(
      'CAPTURE_SIZE',
      'In reference mode a capture is the canvas’s size: ask the size of the canvas’s drawing buffer',
      { drawn: [drawn.width, drawn.height], asked: [width, height] },
    )
  return image
}

/**
 * The view's pixels at `width × height`, top row first: drawn offscreen at that size
 * (`captureView`), the page's canvas keeping its size and what it shows; in reference mode, the
 * reference image itself (`WorldOptions.reference`), whole frames of the view accumulated at the
 * canvas's size, which is the size to ask. A capture waits for what the world will draw
 * (`readySessionOf`, `world.awaitPages`): asked as the world opens, as a model loads or as its scene
 * changes, it draws them, never the image before them nor an empty one.
 */
async function pixels(world: object, size: CaptureSize) {
  const session = await readySessionOf(world)
  const { width, height } = size
  // What the frame waits for — a family the view draws with, still on its way — arrives first
  // (`familyUse.ts`); then the scene's latest writes reach the session with a frame of the view,
  // as the world draws it.
  await session.frameWaits()
  ;(world as { render?: () => void }).render?.()
  const bottomUp = session.reference
    ? await referenceImage(session, size)
    : await session.captureView(width, height)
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
  /**
   * A preview of one node of a material graph or function, with no world: the node's value at each
   * pixel of a unit square — its texture coordinates the pixel's place, u right and v down —, as
   * display bytes (sRGB) and as the values computed (`previewGraphNode`). Its program is compiled
   * once a node and shape; it runs on a device of the previews' own, opened once, or `device`. Its
   * code is a family of its own (`graphPreview`), fetched by the first preview.
   * @param graph - The graph, or the material function, that holds the node.
   * @param pin - The node's output (the wire a node call gave).
   * @param options - The width and height (64), the time (0) and the device.
   */
  async graphNode(
    graph: MaterialGraph | MaterialFunction,
    pin: Pin,
    options?: GraphNodePreviewOptions,
  ): Promise<GraphNodePreview> {
    const code = await families.graphPreview.load()
    return code.previewGraphNode(graph, pin, options)
  },
}
