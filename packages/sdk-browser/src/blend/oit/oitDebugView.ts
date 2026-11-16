// THE SORTED TRANSLUCENCY'S FIGURES over the display image (`oitDebug`): the global figures, and
// those of the pixel under the cursor the sorted pass copied (`./oitDebug.ts`, `copyOitPixel`),
// written by the debug views' code (`../../modules/instruments/debugViewsCode.ts`), which a page that
// asks none never fetches.
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesCore, WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { createTextOverlay, TEXT_LINE } from '../../diagnostic/see/textOverlay.ts'
import { DEBUG_COLORS } from '../../diagnostic/see/debugLines.ts'
import {
  OIT_PASS_REGULAR,
  OIT_PASS_SEPARATE,
  oitSampleCount,
  readOrderIndependentTranslucencySetting as read,
} from '../../../../sdk-core/src/contracts/orderIndependentTranslucencyOptions.ts'
import { oitSceneDepth } from './oitCodec.ts'
import {
  disposeOitDebug,
  oitDebugAsked,
  oitDebugCursor,
  oitDebugFigures,
  type OitPixelFigures,
} from './oitDebug.ts'

/** The figures start at the pixel (50, 80), the cursor's own at the cursor. */
const GLOBAL_LEFT = 50
const GLOBAL_TOP = 80
const PIXEL_OFFSET = 14

const f = (v: number) => v.toFixed(4)
const triple = (v: readonly number[]) => v.map(f).join(' ')

/** @internal The lines of the figures: the global ones (method, samples, pass), then the pixel's; `depthOf` turns a sample's normalized depth into the scene depth shown. */
export function oitDebugLines(
  method: number,
  samples: number,
  passes: number,
  pass: number,
  pixel: readonly [number, number],
  figures: OitPixelFigures | undefined,
  depthOf: (z: number) => number = (z) => z,
) {
  const global = [
    `Method          : ${method === 0 ? 'K-Buffer' : 'MLAB'}`,
    `Max Sample Count: ${samples}`,
    `Current Pass    : ${pass & OIT_PASS_REGULAR ? 'Regular Translucency' : 'Separate Translucency'}`,
    `Transp. Regular : ${passes & OIT_PASS_REGULAR ? 'On' : 'Off'}`,
    `Transp. Separate: ${passes & OIT_PASS_SEPARATE ? 'On' : 'Off'}`,
  ]
  const own = figures
    ? [
        `Pixel Coord.: ${pixel[0]} ${pixel[1]}`,
        `Sample Count: ${figures.count} ${samples}`,
        `Method: ${method === 0 ? 'K-Buffer' : 'MLAB'}`,
        ...figures.samples.flatMap((s) => [
          `Depth ${f(depthOf(s.depth))}`,
          `Color ${triple(s.colour)}`,
          `Trans. ${triple(s.trans)}`,
        ]),
      ]
    : []
  return { global, own }
}

/** The text of each session's figures, made at the first image that writes them. */
const overlays = new WeakMap<object, ReturnType<typeof createTextOverlay>>()

/** Gives the figures' text of a session back; whether it held one. */
export function disposeOitDebugView(rt: WebgpuPagesCore) {
  overlays.get(rt)?.dispose(rt.gpu.device)
  return overlays.delete(rt)
}

/** The figures, written over the display image where the render-size pixel of the cursor lies, when this image sorted layers; where they are not asked,
 *  their text and the sorted pass's readback given back. */
export function encodeOitDebug(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  const { gpu } = rt
  const state = oitDebugFigures(rt)
  if (!oitDebugAsked(rt)) {
    disposeOitDebug(rt)
    disposeOitDebugView(rt)
    return
  }
  const pixel = oitDebugCursor(rt)
  // The reference writes nothing, the global figures included, where the cursor is out of the view or the pass did not run: the state is kept for the next image.
  if (!gpu.displayView || !pixel || !state?.taken) return
  state.taken = false
  const [width, height] = gpu.targetSize
  const left = Math.round((pixel[0] * gpu.displaySize[0]) / width),
    top = Math.round((pixel[1] * gpu.displaySize[1]) / height)
  const { global, own } = oitDebugLines(
    read(rt, 'oitMethod'),
    oitSampleCount(read(rt, 'oitMaxSampleCount')),
    read(rt, 'oitPassType'),
    OIT_PASS_SEPARATE,
    pixel,
    state.figures,
    (z) => oitSceneDepth(cam.projection, z),
  )
  let overlay = overlays.get(rt)
  if (!overlay) overlays.set(rt, (overlay = createTextOverlay(device)))
  overlay.begin(cam)
  global.forEach((line, at) =>
    overlay.lines.text(line, GLOBAL_LEFT, GLOBAL_TOP + at * TEXT_LINE, DEBUG_COLORS.yellow),
  )
  own.forEach((line, at) =>
    overlay.lines.text(line, left + PIXEL_OFFSET, top + at * TEXT_LINE, DEBUG_COLORS.white),
  )
  overlay.encode(encoder, gpu.displayView, gpu.displaySize, cam)
}
