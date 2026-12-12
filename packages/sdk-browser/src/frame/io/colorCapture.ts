import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { captureBytes, readGpuImage } from '../../gpu/core/readback.ts'
import type { ViewCamera } from '../../camera/world.ts'
import {
  assertCaptureReady,
  captureAside,
  captureImages,
  drawCaptureImages,
  drawLanded,
  drawResidentCut,
  renderForCapture,
  startCaptureAccumulation,
  stopCaptureAccumulation,
} from './captureAside.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { waitForSlot } from './captureSlot.ts'

/** `size` refused by name (`INVALID_CAPTURE`) where it is wider or taller than a texture `device`
 *  makes (`maxTextureDimension2D`), or where the buffer it is read back through (`captureBytes`,
 *  its rows padded) is larger than one the device makes (`maxBufferSize`): before a view is made
 *  or anything drawn, never a raw validation error of the device. */
function checkedDeviceSize(
  device: GPUDevice,
  { width, height }: { width: number; height: number },
) {
  const { maxTextureDimension2D: side, maxBufferSize } = device.limits
  if (width > side || height > side)
    throw new EngineError('INVALID_CAPTURE', `A capture is at most ${side} pixels a side here`, {
      width,
      height,
      side,
    })
  const bytes = captureBytes(width, height)
  if (bytes > maxBufferSize)
    throw new EngineError(
      'INVALID_CAPTURE',
      `A capture is read back through at most ${maxBufferSize} bytes here`,
      { width, height, bytes, maxBufferSize },
    )
}

/**
 * The composed image of `camera` at `width × height`, drawn aside in a view of its own
 * (`captureAside`) — never presented, so the page's canvas neither resizes nor shows it — and read
 * back bottom row first; a size past what the device makes refused by name first
 * (`checkedDeviceSize`). The main view's targets and history are left as they were. The view draws
 * `cutViewCaptureDelay` images (`captureImages`), the first being the one that finds the cut whole
 * (`drawResidentCut`), its temporal antialiasing accumulating them (`startCaptureAccumulation`,
 * `drawCaptureImages`), and the last is read; the effect chain, motion blur among it, is not drawn in
 * a capture (`effectsShown`).
 */
export async function captureColorView(
  rt: WebgpuPagesRuntime,
  camera: ViewCamera,
  size: { width: number; height: number },
) {
  // Another capture under way is waited out, never a refusal (`waitForSlot`).
  for (let waited = 0; rt.capture.drawing;) waited = await waitForSlot(rt.capture, waited)
  const { gpu, signal } = rt,
    { device: gpuDevice } = assertCaptureReady(rt),
    images = captureImages(rt)
  checkedDeviceSize(gpuDevice, size)
  return captureAside(rt, size, async () => {
    const aspect = size.width / size.height
    await renderForCapture(rt, camera, aspect)
    await drawResidentCut(rt, camera, aspect, {
      settled: () => startCaptureAccumulation(rt, images),
    })
    await drawCaptureImages(images, (accumulates) => {
      if (!accumulates) stopCaptureAccumulation(rt)
      return renderForCapture(rt, camera, aspect)
    })
    await drawLanded(rt, () => renderForCapture(rt, camera, aspect))
    if (!gpu.displayTexture) throw new Error('CAPTURE_NOT_READY')
    // The session's signal, as a read of the image reads by (`readbackImage`): a close ends it alike.
    return readGpuImage(gpuDevice, gpu.displayTexture, size.width, size.height, signal)
  })
}
