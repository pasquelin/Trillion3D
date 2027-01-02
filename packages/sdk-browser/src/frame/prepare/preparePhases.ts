import { loadUnpaged } from '../../gpu/core/positions.ts'
import { askGlobalPasses } from './globalPasses.ts'
import {
  prepareDeformationCompute,
  prepareDeformationGeometry,
} from '../../modules/deformation/engine.ts'
import { prepareWebgpuBlend } from '../../blend/prepare.ts'
import { createTransparentTable } from '../../blend/transparent/table.ts'
import { holdItemRanks } from '../../blend/itemRanks.ts'
import { prepareBlendResources } from '../../blend/resources.ts'
import { createTransparentCompaction } from '../../blend/transparent/compact.ts'
import { prepareGpuCut } from './cut.ts'
import { grantFrameTargets } from './targetGrant.ts'
import { throwIfStopped } from '../io/lost.ts'
import { prepareWebgpuTextures, takeMaterialTextures } from './textures.ts'
import { wantsFeedback } from './feedbackVariant.ts'
import { wantsEmissiveAo } from './emissiveAoLayer.ts'
import { prepareWebgpuVisibility } from './visibility.ts'
import { sideBySide } from './sideBySide.ts'
import { prepareDirectLights, prepareShadowPipelines } from './lights.ts'
import { grantWebgpuPagesCache } from './cache.ts'
import { type WebgpuPagesRuntime } from '../backend/runtime.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { askFramePipelines, startProgramsAhead } from '../loop/framePipelines.ts'
import { askEffectChain } from '../render/effectsFrame.ts'
import { askSlotPrograms, slotsAsking, startSlotsAhead } from '../slots/run.ts'
import { createShadeCensus } from '../../visibility/passes/shadeCensus.ts'
import { sessionClasses, tableRows } from '../../materials/table/tableClasses.ts'
import { graphRastersHeld, graphsRefused } from './lateGraphs.ts'
import { releasePinned } from '../io/appendTexture.ts'

/** A step of prepare: refused once the backend closed or the device was lost
 *  (`preparePages.ts`). */
export type PrepareStep = <T>(name: string, work: () => Promise<T>) => Promise<T>

/** The vertices no quantized page covers, the transparent table and its compaction. */
export async function prepareGeometryAndBlend(
  rt: WebgpuPagesRuntime,
  gpuDevice: GPUDevice,
  step: PrepareStep,
) {
  const { gpu, diag, blendState } = rt,
    { allPages, blendCopies } = rt.setup,
    { packedPages, selectionRoots, clusters } = rt.layout
  // Only a cluster no quantized page covers reads its primitive's vertices, from the float vertex
  // pool (`../../geometry/pages/pool/geometryPool.ts`): they are loaded, and the clusters' records are written again from them.
  await loadUnpaged(allPages)
  clusters.infoEpoch++
  // 16 bytes: it also stands in for the cluster spans (`array<vec4u>`) of a scene without them.
  gpu.zeroUv = gpuDevice.createBuffer({
    label: 'Trillion3D zero words',
    size: 16,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  gpuDevice.queue.writeBuffer(gpu.zeroUv, 0, new Float32Array([0, 0, 0, 0]))
  blendState.transmissive = prepareWebgpuBlend(blendCopies, blendState)
  // The transparent draw order is the scene's, settled here once: an image only picks survivors.
  const table = createTransparentTable(selectionRoots, packedPages, blendState.blendGpu)
  blendState.table = table
  holdItemRanks(rt)
  // A scene with no blended item has no compaction to make: a source that brings some makes it
  // (`prepareBlendGrowth`). One whose blended pages all come with their cells has it, empty.
  blendState.compaction = await step('transparent compaction', async () =>
    table.pagedItems.length ? createTransparentCompaction(gpuDevice, table) : undefined,
  )
  // Transparent clusters are compacted on the GPU alone, from the GPU cut's mask (#1483).
  if (table.pagedItems.length && !blendState.compaction?.encode)
    throw new Error('WEBGPU_TRANSPARENT_COMPACTION_UNAVAILABLE')
  diag.engineDiagnostic('transparent-clusters', 'Transparent cluster table', {
    version: 1,
    items: blendState.table.pagedItems.length,
    clusters: blendState.table.length,
    maxVertexWords: blendState.table.maxVertexWords,
    gpuCompaction: !!blendState.compaction?.encode,
    transmissiveMeshes: blendState.transmissive,
  })
}

/** The census of the surfaces the opaque pages wear, on their geometry (`shadeCensus.ts`), and the
 *  material table's classes and slots taken by it. It reads the classes the rows carry, as the
 *  material table holds them: a value written in place that moves a surface into a class not
 *  compiled yet leaves its rows and its record as they were until that class landed, no frame held
 *  on it (`materialHold.ts`); a slot the held record reads stays resident until then, given back
 *  after. The surfaces the scene declares and no page wears yet count too
 *  (`EngineContext.declared`): a session opened before its scene's cuts landed asks what their
 *  pages will need (#1677). */
function takeShadeCensus(rt: WebgpuPagesRuntime) {
  const { vis } = rt
  vis.shadeCensus = createShadeCensus(
    rt.setup.allPages,
    vis.geometryBlocks,
    vis,
    tableRows(vis),
    rt.context.declared,
  )
  // A graph written in place waits for the rasters that hold its program too (`graphRastersHeld`),
  // unless the device refused it (`graphsRefused`): its record keeps the values it wore.
  vis.materialTable.takeClassesBy(
    sessionClasses(rt, {
      held: (surfaces) => graphRastersHeld(rt, surfaces),
      refused: (surfaces) => graphsRefused(rt, surfaces),
    }),
  )
  vis.materialTable.giveSlotsBackBy((kind, slot, texture) => releasePinned(rt, kind, slot, texture))
}

/** The deformation geometry, the cache, the targets and the material programs: a
 *  material step refused fails the image, said once. */
export async function prepareMaterials(
  rt: WebgpuPagesRuntime,
  gpuDevice: GPUDevice,
  step: PrepareStep,
) {
  const { vis, diag, blendState } = rt
  throwIfStopped(rt)
  // A geometry the device refuses fails the image, told with the material steps below.
  const geometryFailure = await prepareDeformationGeometry(rt, gpuDevice).then(
    () => undefined,
    (error: unknown) => ({ error }),
  )
  await grantWebgpuPagesCache(rt, gpuDevice)
  // The textures the scene wears, counted before its targets: one that wears none makes no feedback
  // target, and its pipelines write none (`feedbackVariant.ts`).
  const census = takeMaterialTextures(rt)
  vis.writesFeedback = wantsFeedback(rt)
  // Nor an emission-and-occlusion layer for a scene none of whose surfaces emits or occludes: the
  // census of the surfaces its opaque pages wear, on their geometry, says (`takeShadeCensus`).
  takeShadeCensus(rt)
  vis.writesEmissiveAo = wantsEmissiveAo(rt)
  await grantFrameTargets(rt, gpuDevice)
  // The deformation stage's compute, its pipelines asked at the prepare's start
  // (`deformationAhead`), is made beside the material steps and awaited after them. A refused
  // import is a geometry failure, told below: no compute without its code; a refused compile fails
  // the prepare, though no material step failed. A stop written meanwhile takes none: it is given
  // back as it lands, its stage with it.
  const deformation = prepareDeformationCompute(rt, gpuDevice).then(
    () => undefined,
    (error: unknown) => ({ error }),
  )
  try {
    if (geometryFailure) throw geometryFailure.error
    await step('textures', () => prepareWebgpuTextures(rt, gpuDevice, census))
    await step('blend resources', () => prepareBlendResources(rt, gpuDevice))
    await step('visibility programs', () => prepareWebgpuVisibility(rt, gpuDevice))
  } catch (error) {
    await deformation // a compute made meanwhile is the runtime's, released with the rest
    throwIfStopped(rt) // A close or a loss is no material failure.
    diag.diagnosticFailure('material-pipeline-failed', error)
    throw error
  }
  const deformationRefused = await deformation
  if (deformationRefused) throw deformationRefused.error
  if (blendState.blendGpu.length && !vis.blendPipelines)
    throw new Error('WEBGPU_BLEND_PIPELINE_UNAVAILABLE')
}

/** The frame's pipelines asked, the lights, the cut, the cover, then the compiles the first frame
 *  binds settled. */
export async function finishPreparation(
  rt: WebgpuPagesRuntime,
  gpuDevice: GPUDevice,
  step: PrepareStep,
) {
  const { gpu, services } = rt
  // What the first frame binds, asked as a frame entry asks it (`askFramePipelines`): compiled
  // beside the steps below, awaited at the end. What no frame waits for is started last, below.
  askFramePipelines(rt, true)
  // The lights' lists compile beside the cut (#1677): one wave, not two in turn. What reads them
  // waits for them alone — the shadow maps' pipelines and the global passes, and the asks beside
  // the adopted cut, which key the lit program by the lists (`pickKeyOf`).
  const lights = step('direct lights', () => prepareDirectLights(rt, gpuDevice))
  await sideBySide([
    async () => {
      await lights
      await sideBySide([
        () => step('shadow pipelines', () => prepareShadowPipelines(rt, gpuDevice)),
        () => step('global passes', () => askGlobalPasses(rt, gpuDevice)),
      ])
    },
    async () => {
      await prepareGpuCut(rt, gpuDevice, step)
      await lights.catch(() => undefined)
      // The passes beside the cut, asked once it is adopted: compiled behind it, awaited at the end.
      askFramePipelines(rt, true)
      await step('coverage bootstrap', () => services.bootstrapState.ensure())
    },
  ])
  // Last, the lit program of the first step; one that failed is said, and lets the unlit view by.
  // Named as a step, as is all the wait below, the opening's longest: the first image's programs.
  await step('programs of the first image', async () => gpu.deferred?.litReady)
  // What the first frame binds of the lit program once it landed — the compositions that finish its
  // image —, asked as a frame entry asks it.
  askFramePipelines(rt, true)
  const asked = slotsAsking(rt)
  // And the compiles the first frame binds, those asked (`held`): it compiles none, nor is held.
  // A candidate only started (`started`) holds neither prepare nor a frame: it compiles on behind
  // the first images, and the pass that binds it draws once it landed.
  await pipelinesSettled(gpuDevice, true)
  // A row's code that arrived during that wait, after the last ask, asks the programs the first
  // image binds of it now, waited for as those were (`askSlotPrograms`): its round was among them.
  // A row that asked at the last ask asks nothing again: no wait more for it.
  if (askSlotPrograms(rt, gpuDevice, asked, true)) await pipelinesSettled(gpuDevice, true)
  // Then what no frame waits for (`startProgramsAhead`), issued once every program the first image
  // binds landed: it never shares the compiler with them. With them, what no image waits for, the
  // first one included (#1677): the effect kinds of that sort (the motion blur, `KindRules.ahead`)
  // and the programs of the pass slots' rows of that sort (the traced reflections, the bounce,
  // `PassSlot.ahead`). The first image is drawn without them; they join once they landed.
  startProgramsAhead(rt)
  askEffectChain(rt, gpuDevice, false)
  startSlotsAhead(rt, gpuDevice)
  sayRenderPaths(rt)
}

/** The render paths the prepare made ready, said to the diagnostic (`render-capabilities`). */
function sayRenderPaths(rt: WebgpuPagesRuntime) {
  const { gpu, run, diag, capabilities } = rt
  diag.engineDiagnostic('render-capabilities', 'Render paths ready', {
    surfaceVersion: gpu.surfaces?.version ?? null,
    deferredLighting: !!gpu.deferred,
    directLightTiles: !!rt.lights.tiles,
    shadowRaster: !!rt.lights.pageLayout,
    shadowUnavailable: rt.lights.shadowReason,
    bounceWanted: rt.bounce.wanted,
    imageReadbackDuringRender: false,
    gpuSelection: !!run.gpuSelection,
    temporalAntialiasing: !!gpu.temporal,
    // No vector target is rasterised: the temporal pass derives them from the visibility buffer and
    // the placement's previous pose.
    motionVectors: gpu.temporal ? 'derived' : false,
    unsupported: [...capabilities.unsupported],
  })
}
