import { waterFogWaits } from '../../../frame/render/encodeClouds.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { programSwapped } from '../../../lighting/deferred/compileLedger.ts'
import { preparedPipeline } from '../../../lighting/deferred/fullscreen.ts'
import { OVER, TRANSMIT } from '../../../materials/surface/materialBlending.ts'
import { HDR_FORMAT } from '../../../scene/targetFormats.ts'
import { STAGE, VERTEX_FRAGMENT } from '../waterLayout.ts'
import {
  behindWater,
  type WaterSceneGroups,
  type WaterSettings,
  type WaterTargets,
} from '../waterTargets.ts'
import { waterViewOf } from '../waterView.ts'
import {
  waterFogCopyShader,
  WATER_FOG_COPY_BINDINGS as B,
  WATER_FOG_COPY_ENTRY,
  WATER_SKY_TILE_ENTRY,
} from './waterFogCopyWgsl.ts'

const LABEL = 'Trillion3D water scene fog'

/** The draw of the fog on the scene's copy, over the fog pass's group 0 `fogLayout`: over the whole copy, and over the listed tiles. */
function fogCopyStage(device: GPUDevice, fogLayout: GPUBindGroupLayout, fogSphere: boolean) {
  const texture = (binding: number, sampleType: GPUTextureSampleType): GPUBindGroupLayoutEntry => ({
    binding,
    visibility: STAGE.fragment,
    texture: { sampleType },
  })
  const layout = device.createBindGroupLayout({
    label: LABEL,
    entries: [
      { binding: B.params, visibility: VERTEX_FRAGMENT, buffer: { type: 'uniform' } },
      { binding: B.tiles, visibility: STAGE.vertex, buffer: { type: 'read-only-storage' } },
      { binding: B.mask, visibility: STAGE.vertex, buffer: { type: 'read-only-storage' } },
      texture(B.linear, 'unfilterable-float'),
      texture(B.water, 'depth'),
    ],
  })
  const module = device.createShaderModule({ label: LABEL, code: waterFogCopyShader(fogSphere) })
  const [whole, tiled] = ['fullscreen', WATER_SKY_TILE_ENTRY].map((entryPoint) =>
    preparedPipeline(device, {
      label: LABEL,
      layout: device.createPipelineLayout({ bindGroupLayouts: [fogLayout, layout] }),
      vertex: { module, entryPoint },
      fragment: {
        module,
        entryPoint: WATER_FOG_COPY_ENTRY,
        targets: [{ format: HDR_FORMAT, blend: { color: OVER, alpha: TRANSMIT } }],
      },
      primitive: { topology: 'triangle-list' },
    }),
  )
  return {
    layout,
    whole: whole!,
    tiled: tiled!,
    groups: new WeakMap<WaterSceneGroups, GPUBindGroup>(),
  }
}

/** The draw of each fog pass, by its layout: made as the first image with water meets it, whether a fog shows or not, so that a fog the
 *  world takes later compiles nothing. */
const stages = new WeakMap<GPUBindGroupLayout, ReturnType<typeof fogCopyStage>>()

/** The draw of the fog on the scene's copy of this image, its programs asked, with the fog pass's group; not `ready` while they compile. None
 *  where the image has no fog pass, which then lays no fog over the water either. */
export function waterFogCopy(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const fog = rt.gpu.deferred?.fogBinding()
  if (!fog) return undefined
  let stage = stages.get(fog.layout)
  if (!stage) stages.set(fog.layout, (stage = fogCopyStage(device, fog.layout, fog.fogSphere)))
  const whole = programSwapped(device, stage.whole, rt.run.gate)
  const tiled = programSwapped(device, stage.tiled, rt.run.gate)
  return { stage, fog: fog.group, ready: whole && tiled }
}

/** Draws the fog on the scene behind the water, `pass` drawing into its copy, or into the image the water reads in place of one, over the
 *  whole of it or, `tiled`, the listed tiles. `scene` the groups of the image, the depth it reads theirs (`behindWater`). */
export function drawWaterFogCopy(
  device: GPUDevice,
  pass: GPURenderPassEncoder,
  { stage, fog }: NonNullable<ReturnType<typeof waterFogCopy>>,
  targets: WaterTargets,
  scene: WaterSceneGroups,
  tiled: boolean,
) {
  let group = stage.groups.get(scene)
  if (!group) {
    group = device.createBindGroup({
      label: LABEL,
      layout: stage.layout,
      entries: [
        { binding: B.params, resource: { buffer: targets.params } },
        { binding: B.tiles, resource: { buffer: targets.tileList } },
        { binding: B.mask, resource: { buffer: targets.tileMask } },
        { binding: B.linear, resource: behindWater(targets, scene).depth },
        { binding: B.water, resource: targets.views.waterDepth },
      ],
    })
    stage.groups.set(scene, group)
  }
  pass.setPipeline((tiled ? stage.tiled : stage.whole).get()!)
  pass.setBindGroup(0, fog)
  pass.setBindGroup(1, group)
  if (tiled) pass.drawIndirect(targets.tileArgs, 0)
  else pass.draw(3)
}

/** The words of the image's fog on the scene's copy, rewritten each image. */
const words = new Float32Array(4)

/** Which fog the scene's copy takes this image (`water.fogs`), into the one array it returns: under the sky where the image lays a fog, a
 *  haze or the loading mist over the water once it is shaded, its light left to the fog's own textures where it is drawn into them; over
 *  the surfaces where a height or distance fog or a fog sphere is laid so and `thinWaterUnderwaterFogWhenCameraIsAboveWater` asks it. */
export function waterFogsOf(rt: WebgpuPagesRuntime, settings: WaterSettings) {
  const waits = waterViewOf(rt).stage === 'after' && waterFogWaits(rt)
  const look = waits ? rt.gpu.fogSeparate?.look : undefined
  const fogged = !!rt.lights.store.environment?.fog || (rt.gpu.fogSphere?.plan.count ?? 0) > 0
  words[0] = waits ? (look ? 2 : 1) : 0
  words[1] = waits && fogged && settings.thinWaterUnderwaterFogWhenCameraIsAboveWater ? 1 : 0
  words[2] = look?.amountScale ?? 0
  words[3] = look?.amountPower ?? 1
  return words
}
