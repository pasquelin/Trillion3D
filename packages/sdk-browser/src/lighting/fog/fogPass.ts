import { OVER, TRANSMIT } from '../../materials/surface/materialBlending.ts'
import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { drawFullscreenTriangle } from '../../gpu/shader/fullscreenTriangle.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { namedEntries } from '../../gpu/core/computeBindings.ts'
import type { SurfaceBuffer } from '../../materials/surface/surfaceBuffer.ts'
import { HEIGHT_FOG_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { HDR_FORMAT } from '../../scene/targetFormats.ts'
import { DEFERRED_BINDINGS } from '../deferred/bindings.ts'
import { startedFullscreenPipeline } from '../deferred/fullscreen.ts'
import { loadedColourTarget } from '../../gpu/core/passTargets.ts'
import { fogBehindWaterLayoutEntries, heightFogLayoutEntries } from '../deferred/layoutEntries.ts'
import { createPassGroup } from '../deferred/passGroup.ts'
import { fogReadBindEntries, type FogRead } from './read.ts'
import {
  FOG_BEHIND_WATER_ENTRY,
  FOG_PASS_BINDINGS,
  HEIGHT_FOG_ENTRY,
  fogBehindWaterWgsl,
  heightFogWgsl,
} from './fogPassWgsl.ts'

/** The fog laid over the image, premultiplied: its inscattering added, what was there kept by what
 *  the fog's coverage (the pass's alpha, one minus the transmittance) lets through, the image's alpha,
 *  the share of the background left visible, kept the same way. A fog that holds its light out
 *  (`SceneHeightFog.holdout`) adds its coverage to that alpha instead, punching a hole in it. */
const FOG_OVER: GPUBlendState = {
  color: OVER,
  alpha: TRANSMIT,
}
const FOG_HOLDOUT: GPUBlendState = {
  color: FOG_OVER.color,
  alpha: OVER,
}

/** What the fog pass is bound to: the frame's resources, each by its stand-in where the image has none. */
export interface FogPassResources {
  surface: SurfaceBuffer
  depth: GPUTextureView
  /** The light buffer (the fog's blocks, the atmosphere's and the haze's view). */
  lights: GPUBuffer
  fog: FogRead
  lightShaft: GPUTextureView
  /** The volume of the haze, a 3D texture (`AirResources.hazeVolume`), or its stand-in. */
  haze: GPUTextureView
}

/** What the loading mist's programs and module are named: their own word, so a trace of the
 *  compiles tells them from the fog's. The pass that draws them is the fog's (`HEIGHT_FOG_PASS`).
 *  @internal */
export const LOADING_MIST_PROGRAM = 'Trillion3D height fog loading mist'

/** The pipeline of the fog pass for a blend, compiled now, off the frame: asked — the frames wait
 *  for it — where `asked` says so, else started, no frame held. */
function fogPipelineOf(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  fogSphere: boolean,
  failed: (error: unknown) => void,
  behindWater = false,
  mist = false,
  asked = true,
) {
  const label = mist ? LOADING_MIST_PROGRAM : HEIGHT_FOG_PASS
  const module = device.createShaderModule({
    label,
    code: wgslModule(behindWater ? fogBehindWaterWgsl(fogSphere) : heightFogWgsl(fogSphere, mist)),
  })
  return (blend: GPUBlendState) =>
    startedFullscreenPipeline(
      device,
      module,
      layout,
      behindWater ? FOG_BEHIND_WATER_ENTRY : HEIGHT_FOG_ENTRY,
      [{ format: HDR_FORMAT, blend }],
      label,
      failed,
      asked,
    )
}

/** The entries of the pass's group over the resources of an image. */
function fogEntries(
  bindings: ReturnType<typeof FOG_PASS_BINDINGS>,
  view: GPUBuffer,
  r: FogPassResources,
) {
  return [
    ...namedEntries(DEFERRED_BINDINGS, {
      words: r.surface.stores()[1],
      depth: r.depth,
      view: { buffer: view },
      lights: { buffer: r.lights },
      hazeVolume: r.haze,
    }),
    ...fogReadBindEntries(bindings, r.fog, r.lightShaft),
  ]
}

/** The fog behind the water: its own layout, pipeline and group. */
function behindWaterPass(d: GPUDevice, local: boolean, failedWith: (error: unknown) => void) {
  const behindLayout = d.createBindGroupLayout({ entries: fogBehindWaterLayoutEntries(local) })
  const pipeline = fogPipelineOf(d, behindLayout, local, failedWith, true)(FOG_OVER)
  const { target: attachment, descriptor } = loadedColourTarget(HEIGHT_FOG_PASS)
  return { pipeline, group: createPassGroup(d, behindLayout), attachment, descriptor }
}

/** Lays the fog over `target` at the water's linear depths, once the program is compiled. */
function drawBehindWater(
  encoder: GPUCommandEncoder,
  behind: ReturnType<typeof behindWaterPass>,
  entries: () => GPUBindGroupEntry[],
  r: FogPassResources,
  target: GPUTextureView,
  waterDepth: GPUTextureView,
  width: number,
  height: number,
) {
  if (!behind.pipeline.ready) return
  const bound = behind.group.get(fogDependencies(r, waterDepth), () => [
    ...entries(),
    { binding: DEFERRED_BINDINGS.waterLinearDepth, resource: waterDepth },
  ])
  behind.attachment.view = target
  drawFullscreenTriangle(encoder, behind.descriptor, behind.pipeline.get(), bound, width, height)
}

/** The resources the fog's group 0 names, and the water's depths when it is the group behind the water. */
function fogDependencies(r: FogPassResources, waterDepth?: GPUTextureView) {
  const named: object[] = [
    r.surface,
    r.depth,
    r.lights,
    r.fog,
    r.fog.cubemap,
    r.fog.volume,
    r.fog.tiles,
    r.lightShaft,
    r.haze,
  ]
  if (waterDepth) named.push(waterDepth)
  return named
}

/** The pass's group 0 over `r`, made again when a resource it names is replaced. */
function fogGroup(
  group: ReturnType<typeof createPassGroup>,
  bindings: ReturnType<typeof FOG_PASS_BINDINGS>,
  view: GPUBuffer,
  r: FogPassResources,
) {
  return group.get(fogDependencies(r), () => fogEntries(bindings, view, r))
}

/** The fog behind the water of a pass over `bindings` and `view`: its own layout, program and group, made at the first image that asks. */
function behindWaterDrawing(
  device: GPUDevice,
  fogSphere: boolean,
  failed: (error: unknown) => void,
  bindings: ReturnType<typeof FOG_PASS_BINDINGS>,
  view: GPUBuffer,
) {
  let behind: ReturnType<typeof behindWaterPass> | undefined
  return {
    draw(
      encoder: GPUCommandEncoder,
      target: GPUTextureView,
      r: FogPassResources,
      waterDepth: GPUTextureView,
      width: number,
      height: number,
    ) {
      behind ??= behindWaterPass(device, fogSphere, failed)
      drawBehindWater(
        encoder,
        behind,
        () => fogEntries(bindings, view, r),
        r,
        target,
        waterDepth,
        width,
        height,
      )
    },
    release: () => behind?.group.release(),
  }
}

/** The loading mist's pipeline of a blend, the holdout's or not (`createHeightFogPass`): its module
 *  made at the first image the mist stands in, and its programs, one a blend: started, never asked
 *  — no image waits for them —, bound only while the mist stands. A scene whose world loads with no
 *  mist makes none. */
function mistPipelines(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  fogSphere: boolean,
  failed: (error: unknown) => void,
) {
  let mistOf: ReturnType<typeof fogPipelineOf> | undefined
  let mistOver: ReturnType<ReturnType<typeof fogPipelineOf>> | undefined
  let mistHoldout: ReturnType<ReturnType<typeof fogPipelineOf>> | undefined
  return (holdout: boolean) => {
    mistOf ??= fogPipelineOf(device, layout, fogSphere, failed, false, true, false)
    return holdout ? (mistHoldout ??= mistOf(FOG_HOLDOUT)) : (mistOver ??= mistOf(FOG_OVER))
  }
}

/**
 * The fog pass of a device (`HEIGHT_FOG_ENTRY`): its pipeline asked now, off the frame, and the
 * frames waiting for it (`preparedPipeline`); its group made again when a resource it names is
 * replaced. `fogSphere`, the project switch `fogSphereSupport`: whether the program holds the
 * fog spheres' code. `view` is the lighting's view uniform.
 */
export function createHeightFogPass(
  device: GPUDevice,
  view: GPUBuffer,
  fogSphere: boolean,
  failed: (error: unknown) => void,
) {
  const bindings = FOG_PASS_BINDINGS(fogSphere)
  const layout = device.createBindGroupLayout({ entries: heightFogLayoutEntries(fogSphere) })
  const pipelineOf = fogPipelineOf(device, layout, fogSphere, failed)
  const pipeline = pipelineOf(FOG_OVER)
  // The holdout's blend, made at the first image that holds the fog out.
  let holdoutPipeline: ReturnType<typeof pipelineOf> | undefined
  const mistPipeline = mistPipelines(device, layout, fogSphere, failed)
  const group = createPassGroup(device, layout)
  const behind = behindWaterDrawing(device, fogSphere, failed, bindings, view)
  const { target: attachment, descriptor } = loadedColourTarget(HEIGHT_FOG_PASS)
  const groupOf = (r: FogPassResources) => fogGroup(group, bindings, view, r)
  return joined({
    /** The layout of the pass's group 0, `fogSphere` the project switch it was made for, and its group over `r`: a pass that lays the
     *  fog over a layer of its own binds them (`fogOverModules`). */
    layout,
    fogSphere,
    groupOf,
    /** Whether the pipeline is compiled: a frame that finds it not draws no fog. */
    get ready() {
      return pipeline.ready
    },
    /** Lays the fog over the `width` × `height` pixels of `hdr`, holding its light out (`holdout`),
     *  the loading mist over it while one stands (`mist`, `../../frame/render/loadingMist.ts`): by the
     *  mist's program of the same blend once compiled, never waited for — till then, the fog's alone. */
    draw(
      encoder: GPUCommandEncoder,
      hdr: GPUTextureView,
      r: FogPassResources,
      width: number,
      height: number,
      holdout = false,
      mist = false,
    ) {
      const fog = holdout ? (holdoutPipeline ??= pipelineOf(FOG_HOLDOUT)) : pipeline
      const misted = mist ? mistPipeline(holdout) : undefined
      const drawn = misted?.ready ? misted : fog
      if (!drawn.ready) return
      const bound = groupOf(r)
      attachment.view = hdr
      drawFullscreenTriangle(encoder, descriptor, drawn.get(), bound, width, height)
    },
    /** Lays the fog over the scene without the water (`target`, the water pass's colour copy) at the surface depths its linear depth
     *  (`waterDepth`) holds, `width` × `height` texels; nothing while the program is not compiled. */
    drawBehindWater: behind.draw,
    release: () => {
      group.release()
      behind.release()
    },
  })
}

/** The fog pass of a device. */
