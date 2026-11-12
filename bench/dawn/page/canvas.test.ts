// The bench's canvas as the frames of its page's browser find it: its `webgpu` context keeps one
// texture across animation frames — what every bench play and proof draws on —, and, asked to hand
// it as a browser does (`freshTextureEachFrame`), a new one at the first take of each frame of the
// browser's frame pump, the same one at the later takes of that frame.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installBrowser } from './dom.ts'

/** A texture the device made: its size, and whether it was given back. */
type Made = { width: number; height: number; destroyed: boolean; destroy(): void }

/** The page's browser holding one canvas of 4 × 4 pixels, `options` set on it (none: its
 *  defaults), its `webgpu` context configured on a device that lists every texture it makes. */
function page(options: { freshTextureEachFrame?: boolean } = {}) {
  const browser = installBrowser({ width: 4, height: 4, ratio: 1 }, 'file:///page/', ['view'], [])
  const canvas = Object.assign(browser.canvases[0]!, options)
  const made: Made[] = []
  const createTexture = ({ size }: { size: [number, number] }) => {
    const texture: Made = {
      width: size[0],
      height: size[1],
      destroyed: false,
      destroy: () => void (texture.destroyed = true),
    }
    made.push(texture)
    return texture
  }
  const context = canvas.getContext('webgpu') as GPUCanvasContext & { current: unknown }
  // A usage of its own: making a texture then reads none of WebGPU's globals, which this process
  // does not hold.
  context.configure({
    device: { createTexture },
    format: 'rgba8unorm',
    usage: 16,
  } as unknown as GPUCanvasConfiguration)
  return { context, made, frame: () => browser.frame(performance.now()) }
}

test('the canvas keeps one texture across animation frames by default', () => {
  const { context, made, frame } = page()
  const first = context.getCurrentTexture()
  frame()
  assert.equal(context.getCurrentTexture(), first, 'the next frame: the same texture')
  assert.equal(made.length, 1)
})

test('a canvas that hands its texture as a browser does: a new one at the first take of each animation frame, the same at its later takes, the one before given back', () => {
  const { context, made, frame } = page({ freshTextureEachFrame: true })
  const first = context.getCurrentTexture()
  assert.equal(context.getCurrentTexture(), first, 'a second take in the frame: the same texture')
  frame()
  const second = context.getCurrentTexture()
  assert.notEqual(second, first, 'the next frame: another texture')
  assert.deepEqual(
    made.map(({ destroyed }) => destroyed),
    [true, false],
    'made anew, the one before given back',
  )
  frame()
  assert.equal(context.current, second, 'a frame that takes none: the canvas shows the last')
  assert.equal(made.length, 2, 'and nothing is made')
})
