import { isImageSize } from '../../../math/src/scalar/integers.ts'
import type { CameraPose } from '../../../sdk-core/src/contracts/base.ts'
import { devicePixels } from '../session/engine/common.ts'
import type { MeasuredWorldOptions } from '../session/options.ts'
import type { Engine } from '../session/engine/types.ts'
import type { ViewCamera } from '../camera/world.ts'
import { hostPoint } from '../scene/host/scan/graphObjects.ts'
import { poseCamera } from '../frame/schedule/sessionState.ts'
import { askDrawingSize, drawingSize } from '../gpu/core/drawingSize.ts'

/** The shape a frame is drawn at: the canvas's drawing size (`drawingSize`), its width over its
 *  height. */
export function drawnAspect(canvas: HTMLCanvasElement) {
  const { width, height } = drawingSize(canvas)
  return width / Math.max(1, height)
}

/** Asks the canvas's drawing buffer for a CSS box at the host's ratio (`devicePixels`): at opening
 *  and at every resize, one truncation. The canvas takes it with the first image drawn at it
 *  (`askDrawingSize`): it never shows a blank frame meanwhile. */
export function sizeDrawingBuffer(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  pixelRatio: number | undefined,
) {
  askDrawingSize(canvas, devicePixels(width, pixelRatio), devicePixels(height, pixelRatio))
}

type Inputs = {
  check: () => void
  engine: Engine
  setCapturingSurface: (value: boolean) => void
  camera: ViewCamera
  canvas: HTMLCanvasElement
  viewport: [number, number]
  options: MeasuredWorldOptions
}

export function createExplorerViewportApi(inputs: Inputs) {
  const { check, engine, setCapturingSurface, camera, canvas, viewport, options } = inputs
  return {
    async captureSurfaceView(
      pose: CameraPose,
      size: { width: number; height: number; signal?: AbortSignal },
    ) {
      check()
      // A view of its own, drawn with its material surfaces.
      const view = camera.clone()
      view.aspect = size.width / size.height
      poseCamera(view, pose, hostPoint(0, 0, 0))
      setCapturingSurface(true)
      try {
        return await engine.captureSurfaceView(view, size)
      } finally {
        setCapturingSurface(false)
      }
    },
    resize(width: number, height: number) {
      check()
      if (!isImageSize(width, height)) throw new Error('Invalid viewport size')
      sizeDrawingBuffer(canvas, width, height, options.pixelRatio)
      camera.aspect = drawnAspect(canvas)
      camera.updateProjectionMatrix()
      const drawn = drawingSize(canvas)
      viewport[0] = drawn.width
      viewport[1] = drawn.height
    },
  }
}
