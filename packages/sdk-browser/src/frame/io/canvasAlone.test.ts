// An image composed onto the canvas alone leaves the display unwritten: a reader composes it again
// from what its record holds (`freshDisplay`) — a capture, a flush, the image put back into a canvas
// texture a dropped frame took (`keepCanvasImage`). The record is the image's own
// (`composingOnCanvas`): a frame of the view that composed after it, then was dropped — the
// translucent object shadows' table awaited (`encodeVis.ts`), a throw, a refused submit —, rewrote
// the view's scratch and the lit image the lighting is bound to. Before, the record named them, and
// the image composed again was the dropped frame's reading: another image, an older lit image. Its
// words are the view's own copy of the uniform the image read (`own`), which a dropped frame never
// writes. A view placed on the main canvas reads the main view's display (`mainCanvasImage`): the
// main view writes it, never composed again inside that view's frame.
import test from 'node:test'
import assert from 'node:assert/strict'
import { settledRt } from '../loop/hold.fixture.ts'
import { abandonFrameEncoder } from '../render/encoder.ts'
import { writesDisplayOf } from '../render/surfaceLighting.ts'
import { composingOnCanvas, displaySubmitted, freshDisplay } from './displayRead.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { ComposedImage } from '../../lighting/deferred/program.ts'
import type { KeptComposition } from '../../lighting/deferred/deferred.ts'
import type { SurfaceBuffer } from '../../materials/surface/surfaceBuffer.ts'
import type { WebgpuView } from '../backend/state/view.ts'
import { attachmentUsage } from '../../gpu/core/attachmentTexture.ts'

type Recomposed = { color: GPUTextureView | undefined; hdr: GPUTextureView; own: GPUBuffer }

/** A settled session whose lighting composes into the display what a reader asks (`composes`). */
function canvasAlone() {
  const { device } = fakeDevice()
  const rt = settledRt()
  const display = device.createTexture({
    size: [4, 4],
    format: 'rgba8unorm',
    usage: attachmentUsage(),
  })
  const composes: Recomposed[] = []
  const recompose = (_: unknown, __: unknown, kept: KeptComposition) =>
    void composes.push({ color: kept.composed?.color, hdr: kept.hdr, own: kept.own })
  Object.assign(rt.gpu, {
    device,
    deferred: { recompose, toneLut: { restore: () => undefined } },
    displayTexture: display,
    displayView: display.createView(),
  })
  /** An image of the view composed onto the canvas alone from `composed` — none: from the lit
   *  image `hdr` —, read through the view's copy of the uniform `own`, as `composeImage` keeps it. */
  const encode = (composed: ComposedImage | undefined, hdr: GPUTextureView, own: GPUBuffer) => {
    rt.gpu.composingDisplay = rt.gpu.displayTexture
    rt.gpu.composingCanvas = composingOnCanvas(rt.gpu, {
      clear: { r: 0, g: 0, b: 0, a: 1 },
      composed,
      asIs: false,
      upscales: false,
      sharpens: false,
      composer: {} as KeptComposition['composer'],
      hdr,
      surface: {} as SurfaceBuffer,
      own,
    })
  }
  /** The image being encoded dropped. */
  const drop = () => {
    rt.timing.frameEncoder = device.createCommandEncoder()
    abandonFrameEncoder(rt)
  }
  return { rt, composes, encode, drop }
}

test('an image composed onto the canvas alone is composed again from its own record: a frame of the view composed after it and dropped leaves it', () => {
  const { rt, composes, encode, drop } = canvasAlone()
  const scratch = rt.gpu.images.composed,
    shown = {} as GPUTextureView,
    lit = {} as GPUTextureView,
    own = {} as GPUBuffer
  scratch.color = shown
  encode(scratch, lit, own)
  displaySubmitted(rt)
  // The next image, drawn into the view's scratch, composed, then dropped.
  scratch.color = {} as GPUTextureView
  encode(scratch, {} as GPUTextureView, {} as GPUBuffer)
  drop()
  assert.equal(freshDisplay(rt), true, 'the display holds the image submitted')
  assert.deepEqual(
    composes,
    [{ color: shown, hdr: lit, own }],
    'its own image and words, never the dropped frame’s',
  )
})

test('an image composed onto the canvas alone from the lit image itself names it: the next image, lit into the other target and dropped, leaves it', () => {
  const { rt, composes, encode, drop } = canvasAlone()
  const lit = {} as GPUTextureView,
    own = {} as GPUBuffer
  encode(undefined, lit, own)
  displaySubmitted(rt)
  // The lit image kept for the next image's reflections, the next lit into the other target
  // (`adoptLitImage`), which still holds the image before.
  encode(undefined, {} as GPUTextureView, own)
  drop()
  freshDisplay(rt)
  assert.deepEqual(composes, [{ color: undefined, hdr: lit, own }], 'the lit image it read')
})

test('the main view writes its display beside the canvas while a view is placed on its canvas, which puts its image back from it', () => {
  const { rt } = canvasAlone()
  const views = rt.views.persistent as unknown as Array<Partial<WebgpuView>>
  assert.equal(writesDisplayOf(rt, true, undefined), false, 'nothing reads it: the canvas alone')
  views.push({ ownsCanvas: true })
  assert.equal(writesDisplayOf(rt, true, undefined), false, 'a view on a canvas of its own')
  views.push({ ownsCanvas: false })
  assert.equal(writesDisplayOf(rt, true, undefined), true, 'a view placed on the main canvas')
})
