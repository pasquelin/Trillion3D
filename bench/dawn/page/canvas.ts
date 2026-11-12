// The bench's canvas: the display's size, and a `webgpu` context whose current texture is one GPU
// texture of that size — the engine draws into it as into a window's canvas, and nothing is shown.
import { FakeElement } from './elements.ts'

/** A gradient or a pattern of the 2D context: its stops and its matrix kept nowhere. */
const noFill = () => ({ addColorStop() {}, setTransform() {} })
/** `ImageData` of `width` × `height` pixels of transparent black: what a canvas that draws nothing
 *  holds. */
const noPixels = (width: number, height: number) => ({
  width: Math.abs(width),
  height: Math.abs(height),
  data: new Uint8ClampedArray(Math.abs(width * height) * 4),
  colorSpace: 'srgb',
})
/** `createImageData` of an `ImageData`'s size, or of `width` × `height`; one number alone is
 *  refused, as a browser reads a lone argument as an `ImageData`. */
function newPixels(width: number | ImageData, height?: number) {
  if (typeof width !== 'number') return noPixels(width.width, width.height)
  if (height === undefined)
    throw new TypeError("createImageData: parameter 1 is not of type 'ImageData'")
  return noPixels(width, height)
}
/** The methods of a 2D context that hand an object back in a browser, each handing back one that
 *  holds nothing; every other method draws nothing. */
const ANSWERS = new Map<string | symbol, (...args: never[]) => unknown>([
  ['measureText', () => ({ width: 0 })],
  ['createLinearGradient', noFill],
  ['createRadialGradient', noFill],
  ['createConicGradient', noFill],
  ['createPattern', noFill],
  [
    'getImageData',
    (_x: number, _y: number, width: number, height: number) => noPixels(width, height),
  ],
  ['createImageData', newPixels],
])
const nothing = () => {}
const answerOf = (key: string | symbol) => ANSWERS.get(key) ?? nothing

/** A 2D context that draws nothing: the kit's sparklines keep their own numbers, and a page that
 *  paints a canvas for a texture loads, its canvas left blank. */
const noDrawing = () =>
  new Proxy({} as Record<string | symbol, unknown>, {
    get: (held, key) => (key in held ? held[key] : answerOf(key)),
    set: (held, key, value) => ((held[key] = value), true),
  })

/** A `webgpu` canvas context whose current texture is one GPU texture of the canvas's size. */
class TextureContext {
  #config: GPUCanvasConfiguration | null = null
  #texture: GPUTexture | null = null
  readonly canvas: FakeCanvas
  constructor(canvas: FakeCanvas) {
    this.canvas = canvas
  }
  /** The current texture given back: a new configuration, an unconfigured context or a resized
   *  canvas holds it no more, as a browser's. */
  #drop() {
    this.#texture?.destroy()
    this.#texture = null
  }
  configure(config: GPUCanvasConfiguration) {
    this.#config = config
    this.#drop()
  }
  unconfigure() {
    this.#config = null
    this.#drop()
  }
  getConfiguration() {
    return this.#config
  }
  /** The texture the last image went to, or `null` before one. */
  get current() {
    return this.#texture
  }
  getCurrentTexture() {
    const config = this.#config!,
      { width, height } = this.canvas
    if (this.#texture?.width !== width || this.#texture.height !== height) {
      this.#drop()
      this.#texture = config.device.createTexture({
        label: 'bench canvas',
        size: [width, height],
        format: config.format,
        // Readable only when the bench captures: a usage the page did not ask can change how the
        // GPU stores the texture.
        usage:
          (config.usage ?? GPUTextureUsage.RENDER_ATTACHMENT) |
          (this.canvas.readable ? GPUTextureUsage.COPY_SRC : 0),
        viewFormats: config.viewFormats ?? [],
      })
    }
    return this.#texture
  }
}

/** A canvas of the bench's display: `css` pixels laid out, `ratio` image pixels per CSS pixel. */
export class FakeCanvas extends FakeElement {
  width: number
  height: number
  #contexts = new Map<string, unknown>()
  /** Whether the bench reads the canvas's images back (`../capture/capture.ts`). */
  readable = false
  readonly css: { width: number; height: number }
  constructor(ownerDocument: unknown, css: { width: number; height: number }, ratio: number) {
    super('CANVAS', ownerDocument)
    this.css = css
    this.width = Math.round(css.width * ratio)
    this.height = Math.round(css.height * ratio)
  }
  override get clientWidth() {
    return this.css.width
  }
  override get clientHeight() {
    return this.css.height
  }
  /** Whether a `webgpu` context draws the canvas: its image lies in a GPU texture, not in pixels. */
  get drawnOnGpu() {
    return this.#contexts.has('webgpu')
  }
  getContext(kind: string) {
    if (!this.#contexts.has(kind)) {
      // A 2D context draws nothing; a `webgpu` one draws into a GPU texture.
      const made = kind === 'webgpu' ? new TextureContext(this) : kind === '2d' ? noDrawing() : null
      this.#contexts.set(kind, made)
    }
    return this.#contexts.get(kind)
  }
}
