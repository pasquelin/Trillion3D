import { families } from '../../session/host/families.ts'
import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import type { MaterialPart } from '../../../../sdk-core/src/world/material/graph/functions.ts'
import type { Pin } from '../../../../sdk-core/src/world/material/graph/graph.ts'
import type {
  GraphNodePreview,
  GraphNodePreviewOptions,
} from '../../materials/graph/preview/previewRun.ts'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'
import type { ModelCaptureOptions } from './modelCapture.ts'
import { capturedRows } from './rows.ts'

/** What `capture.model` frames a model's image by: its size and the direction it is seen along. */
export type { ModelCaptureOptions } from './modelCapture.ts'

/** The size of a capture, in pixels. */
export type CaptureSize = {
  /** Width of the image, in pixels. */
  width: number
  /** Height of the image, in pixels. */
  height: number
}

/**
 * The view's pixels at `width × height`, top row first: drawn offscreen at that size
 * (`captureView`), the page's canvas keeping its size and what it shows; in reference mode, the
 * reference image itself (`WorldOptions.reference`), whole frames of the view accumulated at the
 * canvas's size, which is the size to ask. A capture waits for what the world will draw
 * (`readySessionOf`, `world.awaitPages`): asked as the world opens, as a model loads or as its scene
 * changes, it draws them, never the image before them nor an empty one.
 */
const pixels = (world: object, size: CaptureSize) =>
  // In reference mode, the reference image (`referenceCapture.ts`), drawn at the canvas's size:
  // another size is refused by name before any sample.
  capturedRows(world, size.width, size.height, (session) =>
    session.reference ? session.capture(size) : session.captureView(size.width, size.height),
  )

/** The `capture` family: an image of the view, taken aside. */
export const capture = {
  /**
   * @param world - The world to capture.
   * @param size - The image's width and height.
   * @throws `INVALID_CAPTURE` for a width or a height that is no whole number of pixels from 1, at
   *   once, or that is past the widest texture the device makes (`maxTextureDimension2D`), or an
   *   image read back through a buffer larger than the device makes (`maxBufferSize`), once the
   *   world is drawn.
   * @throws `WORLD_DISPOSED` once the world is disposed before the image is read (`readAcrossReopens`).
   */
  buffer: pixels,
  /**
   * The image encoded as `type` (PNG by default).
   * @param world - The world to capture.
   * @param p - The image's size, and PNG or JPEG.
   * @throws `INVALID_CAPTURE` for a size `capture.buffer` refuses.
   * @throws `WORLD_DISPOSED` once the world is disposed before the image is read (`readAcrossReopens`).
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
   * An image of a compiled model alone, taken in the world that holds it without changing its view:
   * its box's sphere framed by a camera of its own — a field of 30°, from a thumbnail orbit or
   * along `direction` —, lit as the world lights it, every other object left out of it and of its
   * shadows, top row first. Its code is a family of its own (`modelCapture`), fetched by the first
   * call.
   * @param world - The world that holds the model.
   * @param model - The model, shown in the world (a camera's `hidden` list keeps it out of the view).
   * @param options - The width and height (256 a side) and the way the camera looks.
   * @throws `INVALID_CAPTURE` for a size `capture.buffer` refuses, a direction that is not finite
   *   or of no length, or a model with no box once the world is drawn.
   * @throws `WORLD_DISPOSED` once the world is disposed before the image is read (`readAcrossReopens`).
   */
  async model(world: object, model: LoadedModel, options?: ModelCaptureOptions) {
    const code = await families.modelCapture.load()
    return code.captureModel(world, model, options)
  },
  /**
   * A preview of one node of a material graph or function, with no world: the node's value at each
   * pixel of a unit square — its texture coordinates the pixel's place, u right and v down —, as
   * display bytes (sRGB) and as the values computed (`previewGraphNode`). Its program is compiled
   * once a node and shape; it runs on a device of the previews' own, opened once, or `device`. Its
   * code is a family of its own (`graphPreview`), fetched by the first preview.
   * @param graph - The graph, or the material part, that holds the node.
   * @param pin - The node's output (the wire a node call gave).
   * @param options - The width and height (64), the time (0) and the device.
   */
  async graphNode(
    graph: MaterialGraph | MaterialPart,
    pin: Pin,
    options?: GraphNodePreviewOptions,
  ): Promise<GraphNodePreview> {
    const code = await families.graphPreview.load()
    return code.previewGraphNode(graph, pin, options)
  },
}
