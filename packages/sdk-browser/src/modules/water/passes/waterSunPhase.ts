import { ComputeRun } from '../../../gpu/core/lazyComputePass.ts'
import { loadedColourTarget } from '../../../gpu/core/passTargets.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'
import { WATER_SUN_SHADOW_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import { shadowsCode, type PagedShadowWaterSunSource } from '../../shadows/engine.ts'
import type { WaterFrame } from './waterFrame.ts'
import { waterSunShadowGroup } from './waterGroups.ts'

const SUN_SHADOW = frameRecord(loadedColourTarget(WATER_SUN_SHADOW_PASS)),
  sunShadowRun = new ComputeRun()

/** The forward sun's share multiplied into the separated sun, over the listed tiles, from the layer of `mask` the frame's sun is. */
function drawSunShadow(f: WaterFrame, pipeline: GPURenderPipeline, mask: GPUTextureView) {
  SUN_SHADOW.target.view = f.targets.views.sun!
  const pass = f.encoder.beginRenderPass(SUN_SHADOW.descriptor)
  pass.setViewport(0, 0, f.width, f.height, 0, 1)
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, waterSunShadowGroup(f.device, f.targets, mask))
  pass.drawIndirect(f.targets.tileArgs, 0)
  pass.end()
}

/** What the sun's shadow on the water reads of the image's targets (`encodeSunShadow`), written again at each image: the passes read it as
 *  they are encoded; a frame record, a closed session's targets let go (`frameRecord`). */
const sunSource: PagedShadowWaterSunSource = frameRecord({
  depth: undefined as never,
  normals: undefined as never,
  tiles: undefined as never,
  count: undefined as never,
  dispatch: undefined as never,
})

/** The sun's shadow on the water, over the listed tiles: the suns projected onto its surface from the shadow maps (the projection of
 *  the shadow maps, input `water`) and, with the classic shadows, the sun's distance-field cascade traced on the water's depth and
 *  upsampled over the tiles (`thinWaterFieldShadow`); each multiplies the forward sun's share into the separated sun.
 *  Returns the passes encoded. */
export function encodeSunShadow(f: WaterFrame) {
  if (f.sunLayer < 0 && f.fieldSunLayer < 0) return 0
  const { rt, device, encoder, targets } = f
  const pipeline = f.stages.sunShadow.pipeline.get()
  if (!pipeline || !targets.views.sun) return 0
  // The count of the list, read by the projection as a uniform.
  encoder.copyBufferToBuffer(targets.tileArgs, 4, targets.tileCount, 0, 4)
  sunSource.depth = targets.views.waterDepth
  sunSource.normals = targets.views.normals
  sunSource.tiles = targets.tileList
  sunSource.count = targets.tileCount
  sunSource.dispatch = targets.tileDispatch
  let drawn = 0
  if (f.sunLayer >= 0) {
    const steps = sunShadowRun.begin(encoder)
    const mask = shadowsCode()?.encodeWaterSun(rt, steps, sunSource)
    steps.end()
    if (mask) {
      drawSunShadow(f, pipeline, mask)
      drawn += 2
    }
  }
  if (f.fieldSun) {
    const mask = shadowsCode()?.encodeFieldWaterSun(
      device,
      encoder,
      f.fieldSun,
      f.fieldSunLayer,
      sunSource,
    )
    if (mask) {
      drawSunShadow(f, pipeline, mask)
      drawn += 3
    }
  }
  return drawn
}
