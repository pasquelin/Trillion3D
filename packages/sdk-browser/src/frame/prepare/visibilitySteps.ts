import { createVoxelSteps } from '../../visibility/passes/voxelSteps.ts'
import { releasePipelines } from '../../gpu/core/pipelineCache.ts'
import { createWebgpuBlendPipelines, type BlendedSurface } from '../../blend/pipelines.ts'
import { ensureWebgpuShadeBindings } from '../../gpu/bind/shadeBindings.ts'
import type { createWebgpuVisibilityShaders } from '../../visibility/passes/shaders.ts'
import { createWebgpuVisibilityRasterPipelines } from '../../visibility/passes/pipelines.ts'
import { createWebgpuShadePipelines } from '../../visibility/passes/shadePipelines.ts'
import { voxelWpo } from '../../visibility/shader/wpoSets.ts'
import { createShadeBins } from '../../materials/classes/shadeBins.ts'
import { pageTableBuffer } from '../render/pageTable.ts'
import { PAGE_INFO_STRIDE } from '../../visibility/types.ts'
import { SURFACE_BYTES_PER_PIXEL, SURFACE_FORMATS } from '../../materials/surface/surfaceBuffer.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { isCancelled } from '../../session/engine/common.ts'
import { families } from '../../session/host/families.ts'
import { programsResponsive } from './responsiveTarget.ts'
import { blendContext } from './contractLight.ts'
import type { BlendVariant } from '../../blend/variant.ts'
import { shadowsCode } from '../../modules/shadows/engine.ts'
import { stageVariant } from '../../diagnostic/experiments/gpuVariant.ts'

type Shaders = Awaited<ReturnType<typeof createWebgpuVisibilityShaders>>
type Variant = WebgpuPagesRuntime['context']['diagnosticGpuVariant']

/** The blend programs `built` over `items`, once the mark of the shadow pages those layers read is compiled for them (`layerMarksReady`): put
 *  in place, their first image asks the pages the programs they replace asked. None waited for without a layer or a set of maps. */
export async function withLayerMarks(
  rt: WebgpuPagesRuntime,
  items: readonly BlendedSurface[],
  built: Awaited<ReturnType<typeof createWebgpuBlendPipelines>>,
) {
  if (items.length) await shadowsCode()?.layerMarksReady(rt, built.blendPipelines.layerMarks)
  return built
}

/** The blend pipelines of `items`, the transmissive stages among them, on `layout` when the
 *  session has one, their layers' mark compiled (`withLayerMarks`); a refusal is said and builds none. */
export async function buildBlendPipelines(
  rt: WebgpuPagesRuntime,
  gpuDevice: GPUDevice,
  items: readonly BlendedSurface[],
  layout?: GPUBindGroupLayout,
  holdsTransmission?: boolean,
  world?: BlendVariant,
) {
  const { vis, diag } = rt
  try {
    const built = await createWebgpuBlendPipelines(
      gpuDevice,
      items,
      stageVariant(rt.context.diagnosticGpuVariant),
      vis.writesFeedback,
      layout,
      programsResponsive(rt),
      {
        ...blendContext(rt),
        ...(holdsTransmission === undefined ? undefined : { holdsTransmission }),
        ...(world === undefined ? undefined : { world }),
      },
    )
    return await withLayerMarks(rt, items, built)
  } catch (error) {
    diag.diagnosticFailure('forward-material-pipeline-failed', error)
    return undefined
  }
}

/** The blend pipelines; a refusal leaves the blends without a pipeline and says why. */
export async function prepareBlendPipelines(rt: WebgpuPagesRuntime, gpuDevice: GPUDevice) {
  const { vis } = rt
  const built = await buildBlendPipelines(rt, gpuDevice, blendItemsAtPrepare(rt))
  vis.blendBindGroupLayout = built?.blendBindGroupLayout
  vis.blendPipelines = built?.blendPipelines
}

/** What the transparent pass's programs are built over at prepare: its items, and the surfaces the
 *  scene declares that blend and whose pages have not joined yet (`ShadeCensus.blendedSurfaces`,
 *  #1677) — a pane, a glass, whose blend programs, front stage and transmission are compiled with
 *  the others, as for a session opened on their pages: the image they join builds none.
 *  @internal Read by visibilitySteps.test.ts. */
export function blendItemsAtPrepare(
  rt: Pick<WebgpuPagesRuntime, 'blendState' | 'vis'>,
): readonly BlendedSurface[] {
  const items = rt.blendState.blendGpu,
    declared = rt.vis.shadeCensus?.blendedSurfaces
  if (!declared?.length) return items
  return [
    ...items,
    ...declared.map((surface) => ({ surface, transmissive: surface.transmission > 0 })),
  ]
}

/** The visibility raster's pipelines, refused by name; `depthMoves`, whether a surface of the masks
 *  `shaders.visModule` was made from moves its depth (`maskMovesDepth`). */
export async function prepareRasterPipelines(
  rt: WebgpuPagesRuntime,
  gpuDevice: GPUDevice,
  shaders: Pick<Shaders, 'visModule' | 'visBindGroupLayout'>,
  variant: Variant,
  depthMoves: boolean,
) {
  const made = await rasterPipelinesOver(
    rt,
    gpuDevice,
    shaders,
    variant,
    depthMoves,
    rt.vis.rasters,
  )
  takeRasterPipelines(rt.vis, made)
}

/** The visibility raster's pipelines over the graph outputs `rasters`, made aside — none of the
 *  session's replaced (`takeRasterPipelines`) —, refused by name, the device's refusal kept as its
 *  `cause` (what tells one that may pass, `refusedFinal`); `depthMoves`, whether a surface of the
 *  masks `shaders.visModule` was made from moves its depth (`maskMovesDepth`); `clipping`, how they
 *  cut at a view's plane, the session's by default (a mirror's own: `../render/clippedRaster.ts`). */
export async function rasterPipelinesOver(
  rt: WebgpuPagesRuntime,
  gpuDevice: GPUDevice,
  shaders: Pick<Shaders, 'visModule' | 'visBindGroupLayout'>,
  variant: Variant,
  depthMoves: boolean,
  rasters: WebgpuPagesRuntime['vis']['rasters'],
  clipping = rt.setup.clipping,
) {
  const rasterPipelines = await createWebgpuVisibilityRasterPipelines(
    gpuDevice,
    shaders.visModule,
    shaders.visBindGroupLayout,
    {
      variant,
      clipping,
      wpo: voxelWpo(rasters),
      depthMoves,
      shown: rt.vis.raster,
    },
  ).catch((error: unknown) => {
    if (isCancelled(rt.signal)) throw error
    throw new Error(`WEBGPU_MATERIAL_PIPELINE_UNAVAILABLE: ${String(error)}`, { cause: error })
  })
  // A session closed while they compiled let go of what it held then: these, never its, go too.
  if (isCancelled(rt.signal)) {
    releasePipelines(rasterPipelines.raster)
    rt.signal.throwIfAborted()
  }
  return rasterPipelines
}

/** The visibility raster's pipelines `made` (`rasterPipelinesOver`) put in place of the session's,
 *  whose own are let go once these hold those they share with them. */
export function takeRasterPipelines(
  vis: WebgpuPagesRuntime['vis'],
  made: Awaited<ReturnType<typeof rasterPipelinesOver>>,
) {
  const shown = vis.raster
  ;({
    visPipelineBack: vis.visPipelineBack,
    visPipelineNone: vis.visPipelineNone,
    visPipelineFront: vis.visPipelineFront,
    raster: vis.raster,
  } = made)
  if (shown) releasePipelines(shown)
}

/** Each resolve class of the census (`preparePages.ts`), read now that the atlases are laid out,
 *  gets its pipeline, and the image its shading bins; the census is taken again at a frame entry
 *  once what it reads moved (`../loop/framePipelines.ts`). */
export async function prepareShadeClasses(
  rt: WebgpuPagesRuntime,
  gpuDevice: GPUDevice,
  shaders: Shaders,
  variant: Variant,
) {
  const { vis, diag } = rt
  const classes = vis.shadeCensus!.keys
  vis.voxelSteps ??= createVoxelSteps(gpuDevice)
  vis.shadeModule = shaders.shadeModule
  vis.shadeBins ??= await createShadeBins(gpuDevice)
  ;({ shadeBindGroupLayout: vis.shadeBindGroupLayout, shadeClasses: vis.shadeClasses } =
    await createWebgpuShadePipelines(
      gpuDevice,
      shaders.shadeModule,
      classes,
      variant,
      vis.writesFeedback,
      undefined,
      vis.writesEmissiveAo,
      () => vis.rasters,
    ))
  diag.engineDiagnostic('material-classes-ready', 'Resolve classes and their pipelines', {
    classes: classes.length,
    keys: classes,
  })
  return classes
}

/** The decoded clusters' table and the shade bindings in place; the visibility pass refused by name without
 *  its texture, its bindings, its classes or its raster. */
export async function bindShade(
  rt: WebgpuPagesRuntime,
  gpuDevice: GPUDevice,
  shaders: Shaders,
  classes: Awaited<ReturnType<typeof prepareShadeClasses>>,
) {
  const { vis, diag } = rt
  // The table of decoded clusters, one record until the cut's list sizes it (`../render/visibleTables.ts`):
  // the shade group binds it.
  vis.pageTable ??= pageTableBuffer(gpuDevice, PAGE_INFO_STRIDE)
  ensureWebgpuShadeBindings(rt, gpuDevice)
  const ab = rt.context.feedbackTargetAB === true && (await families.diagnostics.load()) // a view's
  if (ab) await ab.prepareFeedbackAb(rt, gpuDevice, shaders.shadeModule, classes)
  // The engine draws through the visibility pass alone (#1483): without it nothing draws.
  if (!vis.visTexture || !vis.shadeBindGroup || !vis.shadeClasses || !vis.visPipelineBack)
    throw new Error('WEBGPU_MATERIAL_PIPELINE_UNAVAILABLE')
  diag.engineDiagnostic('material-surfaces-ready', 'Surfaces and lighting split', {
    surfaceVersion: 1,
    formats: SURFACE_FORMATS,
    bytesPerPixel: SURFACE_BYTES_PER_PIXEL,
    lighting: 'HDR',
    globalIllumination: false,
    motionVectors: false,
  })
}
