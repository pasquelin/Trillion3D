import type { EngineCamera } from '../../camera/engineCamera.ts'
import { createDebugLines, type DebugLines } from './debugLines.ts'
import {
  createDebugLinesGpu,
  type DebugAppendedLines,
  type DebugLinesGpu,
} from '../../modules/hair/debugLines/engine.ts'
import type { LandingGate } from '../../lighting/deferred/compileLedger.ts'

/** The boxes a text overlay hands the lines pass: none, one record for every image. */
const NO_BOXES = Object.freeze({})

/** The pixels between two lines of text in a diagnostic view's table. */
export const TEXT_LINE = 14

/**
 * THE TEXT OF A DIAGNOSTIC VIEW over the display image: the words and figures a view writes (`lines.text`, the mini font of `debugFont.ts`) and the pass that draws them as lines
 * (`../../modules/hair/debugLines/engine.ts`), made at the first image that draws any and kept by their owner, its programs' landing
 * told `gate`, the frame gate of the owner's runtime: a view at rest is drawn again with its text.
 */
export function createTextOverlay(device: GPUDevice, gate: LandingGate) {
  const lines: DebugLines = createDebugLines()
  let gpu: DebugLinesGpu | undefined
  return {
    lines,
    /** Empties the text for an image seen from `cam`. */
    begin: (cam: EngineCamera) => lines.begin(cam.eye),
    /** Draws what was written over `target` (`size` display pixels), then the lines a kernel `appended`. */
    encode(
      encoder: GPUCommandEncoder,
      target: GPUTextureView,
      size: readonly [number, number],
      cam: EngineCamera,
      appended?: DebugAppendedLines,
    ) {
      gpu ??= createDebugLinesGpu(device, gate)
      gpu.encode(encoder, target, size, cam.viewProjectionRelative, lines, NO_BOXES, appended)
    },
    /** Gives the lines pass back, retired on `holder`, the device the owner holds now — destroyed at
     *  once where it holds none (`DebugLinesGpu.dispose`). */
    dispose(holder: GPUDevice | undefined) {
      gpu?.dispose(holder)
      gpu = undefined
    },
  }
}

/** The text of a diagnostic view whose one overlay a session holds (`createTextOverlay`): made at
 *  the first image of the session's runtime that writes it (`of`), its programs' landing told the
 *  runtime's frame gate; given back with it to the device the runtime holds now (`dispose`, whether
 *  it held one). */
export function sessionTextOverlays() {
  const overlays = new WeakMap<object, ReturnType<typeof createTextOverlay>>()
  return {
    of(rt: { readonly run: { readonly gate: LandingGate } }, device: GPUDevice) {
      let overlay = overlays.get(rt)
      if (!overlay) overlays.set(rt, (overlay = createTextOverlay(device, rt.run.gate)))
      return overlay
    },
    dispose(rt: { readonly gpu: { readonly device?: GPUDevice | undefined } }) {
      overlays.get(rt)?.dispose(rt.gpu.device)
      return overlays.delete(rt)
    },
  }
}
