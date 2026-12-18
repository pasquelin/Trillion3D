import { pipelineGroup } from '../../../gpu/core/computeBindings.ts'
import { readHizSetting } from '../../../../../sdk-core/src/contracts/hizOptions.ts'
import {
  drawScreenPass,
  screenPassPipeline,
  screenPassReady,
} from '../../../diagnostic/see/screenPass.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { lightGridMode } from '../../../modules/instruments/engine.ts'
import { retireOrDestroy } from '../../../gpu/core/frameRetire.ts'
import { LIGHT_GRID_HEATMAP_WGSL } from './gridDebugWgsl.ts'
import { uniformBuffer } from '../../../gpu/core/uniformBlock.ts'

const PASS = 'Trillion3D light grid view'
/** The words of the pass's uniform. */
const PARAM_WORDS = 8

interface GridDebugState {
  readonly pipeline: ReturnType<typeof screenPassPipeline>
  readonly params: GPUBuffer
  readonly words: Uint32Array<ArrayBuffer>
}
const states = new WeakMap<WebgpuPagesRuntime, GridDebugState>()

/** Gives the pass of a runtime back, its uniform retired with the image that may still name it;
 *  whether it held one. */
export function disposeLightGridHeatmap(rt: WebgpuPagesRuntime) {
  retireOrDestroy(rt.gpu.device, states.get(rt)?.params)
  return states.delete(rt)
}

/**
 * THE LIGHT GRID VIEW (`lightGridHeatmap`, `lightGridHeatmapMax`, `lightGridHeatmapSlice`) over the display image, from the grid this image listed (`lighting/tiles/`): nothing is drawn
 * while the view is off, no light lists were built, or the pass compiles.
 */
export function encodeLightGridHeatmap(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
) {
  const { gpu, lights } = rt
  const mode = lightGridMode(rt)
  const tiles = lights.tiles
  if (!mode || !tiles?.buffer || !lights.lightsActive || !gpu.displayView || !gpu.depthView)
    return void disposeLightGridHeatmap(rt)
  let state = states.get(rt)
  if (!state)
    states.set(
      rt,
      (state = {
        pipeline: screenPassPipeline(device, PASS, LIGHT_GRID_HEATMAP_WGSL, 'fsLightGrid'),
        params: uniformBuffer(device, PASS, PARAM_WORDS * 4),
        words: new Uint32Array(PARAM_WORDS),
      }),
    )
  const pipeline = screenPassReady(device, state.pipeline, rt.run.gate)
  if (!pipeline) return
  const [width, height] = gpu.displaySize
  const slice = readHizSetting(rt, 'lightGridHeatmapSlice')
  state.words.set([
    width,
    height,
    tiles.tilesX,
    tiles.tilesY,
    mode,
    readHizSetting(rt, 'lightGridHeatmapMax'),
    slice >>> 0,
    lights.lightsActive,
  ])
  device.queue.writeBuffer(state.params, 0, state.words)
  drawScreenPass(encoder, PASS, pipeline, gpu.displayView, [
    pipelineGroup(device, pipeline, [
      { buffer: state.params },
      gpu.depthView,
      { buffer: tiles.buffer },
    ]),
  ])
}
