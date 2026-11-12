// An image composed onto the canvas alone leaves the display unwritten: a reader composes it again
// from what its record holds (`freshDisplay`) — a capture, a flush, the image put back into a canvas
// texture a dropped frame took (`keepCanvasImage`). The record is the image's own
// (`composingOnCanvas`): a frame of the view that composed after it, then was dropped — the
// translucent object shadows' table awaited (`encodeVis.ts`), a throw, a refused submit —, rewrote
// the view's scratch, the size words and the lit image the lighting is bound to. Before, the record
// named them, and the image composed again was the dropped frame's reading: another image, an older
// lit image, other words. A view placed on the main canvas reads the main view's display
// (`mainCanvasImage`): the main view writes it, never composed again inside that view's frame.
import test from 'node:test'
import assert from 'node:assert/strict'
import { settledRt } from '../loop/hold.fixture.ts'
import { abandonFrameEncoder } from '../render/encoder.ts'
import { writesDisplayOf } from '../render/surfaceLighting.ts'
import { composingOnCanvas, displaySubmitted, freshDisplay } from './displayRead.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { ComposedImage } from '../../lighting/deferred/program.ts'
import type { ComposeSource } from '../../lighting/deferred/deferred.ts'
import type { WebgpuView } from '../backend/state/view.ts'

type Composed = { color: GPUTextureView; drawn: number[]; surface: number[] }

/** A settled session whose lighting composes into the display what a reader asks (`composes`). */
function canvasAlone() {
  const { device } = fakeDevice()
  const rt = settledRt()
  const display = device.createTexture({
    size: [4, 4],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  })
  const composes: Composed[] = []
  const compose = (...args: unknown[]) => {
    const image = args[4] as ComposedImage,
      source = args[6] as ComposeSource
    composes.push({ color: image.color, drawn: [...source.drawn], surface: [...source.surface!] })
  }
  Object.assign(rt.gpu, {
    device,
    deferred: { compose, toneLut: { restore: () => undefined }, uniform: {} },
    displayTexture: display,
    displayView: display.createView(),
  })
  const source = { drawn: [4, 4], shown: [4, 4], surface: [4, 4] }
  /** An image of the view composed onto the canvas alone from `composed` — none: from the lit
   *  image — at `source`'s sizes, as `composeImage` writes it. */
  const encode = (composed: ComposedImage | undefined) => {
    rt.gpu.composingDisplay = rt.gpu.displayTexture
    rt.gpu.composingCanvas = composingOnCanvas(
      rt.gpu,
      { r: 0, g: 0, b: 0, a: 1 },
      composed,
      false,
      source,
    )
  }
  /** The image being encoded dropped. */
  const drop = () => {
    rt.timing.frameEncoder = device.createCommandEncoder()
    abandonFrameEncoder(rt)
  }
  return { rt, composes, source, encode, drop }
}

test('an image composed onto the canvas alone is composed again from its own record: a frame of the view composed after it and dropped leaves it', () => {
  const { rt, composes, source, encode, drop } = canvasAlone()
  const scratch = rt.gpu.images.composed,
    shown = {} as GPUTextureView
  scratch.color = shown
  encode(scratch)
  displaySubmitted(rt)
  // The next image, drawn at another size into the view's scratch, composed, then dropped.
  scratch.color = {} as GPUTextureView
  source.drawn[0] = source.surface[0] = 2
  encode(scratch)
  drop()
  assert.equal(freshDisplay(rt), true, 'the display holds the image submitted')
  assert.deepEqual(
    composes,
    [{ color: shown, drawn: [4, 4], surface: [4, 4] }],
    'its own image and size words, never the dropped frame’s',
  )
})

test('an image composed onto the canvas alone from the lit image itself names it: the next image, lit into the other target and dropped, leaves it', () => {
  const { rt, composes, encode, drop } = canvasAlone()
  const lit = {} as GPUTextureView
  rt.gpu.hdrView = lit
  encode(undefined)
  displaySubmitted(rt)
  // The lit image kept for the next image's reflections, the next lit into the other target
  // (`adoptLitImage`), which still holds the image before.
  rt.gpu.hdrView = {} as GPUTextureView
  encode(undefined)
  drop()
  freshDisplay(rt)
  assert.equal(composes[0]?.color, lit, 'the lit image the image submitted read')
})

test('the main view writes its display beside the canvas while a view is placed on its canvas, which puts its image back from it', () => {
  const { rt } = canvasAlone()
  const shown = {} as GPUTextureView,
    views = rt.views.persistent as unknown as Array<Partial<WebgpuView>>
  assert.equal(writesDisplayOf(rt, shown, undefined), false, 'nothing reads it: the canvas alone')
  views.push({ ownsCanvas: true })
  assert.equal(writesDisplayOf(rt, shown, undefined), false, 'a view on a canvas of its own')
  views.push({ ownsCanvas: false })
  assert.equal(writesDisplayOf(rt, shown, undefined), true, 'a view placed on the main canvas')
})
