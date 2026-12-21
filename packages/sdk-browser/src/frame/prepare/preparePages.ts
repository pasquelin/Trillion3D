import { sideBySide } from './sideBySide.ts'
import { createDeferredLighting } from '../../lighting/deferred/deferred.ts'
import { prepareTemporalAntialiasing } from '../../post/taa/prepare.ts'
import {
  createSceneLightContractBuffer,
  createSunRanksBuffer,
} from '../backend/state/lightBuffer.ts'
import { createGpuPresenter } from '../../gpu/core/presentation.ts'
import { grantCapability } from '../io/drops.ts'
import { throwIfStopped } from '../io/lost.ts'
import { litPrograms } from './contractLight.ts'
import { holdGraphRasters } from './visibility.ts'
import { type WebgpuPagesRuntime } from '../backend/runtime.ts'
import {
  finishPreparation,
  prepareGeometryAndBlend,
  prepareMaterials,
  type PrepareStep,
} from './preparePhases.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import {
  deformationAhead,
  deformsAny,
  followDeformationGate,
} from '../../modules/deformation/engine.ts'
import { askRuntimeFieldsAhead } from '../../lighting/distanceField/runtime/sessionFields.ts'
import { mainCanvasImage } from '../io/displayRead.ts'
import { reflectionsAhead } from '../../modules/reflections/engine.ts'
import { bounceAhead, followBounceCode } from '../../modules/bounce/engine.ts'
import { shadowsAhead } from '../../modules/shadows/engine.ts'
import { skyAhead } from '../../modules/sky/engine.ts'
import { fetchSlotsEarly } from '../slots/run.ts'
import { graphsArriving } from '../../materials/graph/graphCompiler.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { askFramePipelines } from '../loop/framePipelines.ts'
import { bounceAsked } from '../backend/state/bounce.ts'
import { sceneGraphs } from '../../materials/graph/sceneGraphs.ts'
import { waited } from '../../../../sdk-core/src/runtime/sharedRead.ts'
import { dagStagesAhead } from '../../geometry/dag/pipeline.ts'
import { declaredDeforms } from '../../visibility/passes/shadeCensus.ts'

/** Builds every GPU resource an image needs, once; `gpuDevice` is then kept as `gpu.device`. A
 *  backend closed or a device lost starts no further step; the teardown releases what steps built. */
export async function prepareWebgpuPages(rt: WebgpuPagesRuntime, gpuDevice: GPUDevice) {
  const step: PrepareStep = (name, work) => {
    throwIfStopped(rt)
    rt.context.preparationStep?.(name)
    return work()
  }
  // The GPU cut's stages first: made late (`prepareGpuCut`), it finds them past the lighting's queue.
  dagStagesAhead(gpuDevice)
  // The modules' codes fetched first, so their downloads run beside the material graph's
  // compiler's, which they do not wait for (`fetchModulesAhead`).
  fetchModulesAhead(rt, gpuDevice)
  // The material graph's compiler, fetched as the session's preparation started where its scene wears
  // a graph (`../../session/prepare.ts`), is waited for before any program is asked, where any domain
  // of the scene wears one (`sceneGraphs`): every graph's program, its rasters' first, its decals',
  // its fog's and volumes', its post-process materials' and its light patterns', is compiled for the
  // first image (`graphsArriving`). A session closed meanwhile stops at once, never held till the
  // download ends, and makes nothing after it.
  const arriving = graphsArriving(sceneGraphs(rt), rt)
  if (arriving) await waited(arriving, rt.signal)
  throwIfStopped(rt)
  holdGraphRasters(rt, gpuDevice)
  // The deformation stage's pipelines compile from now on, beside the lighting programs and every
  // step below, for roots that deform while its module runs: the step that makes its compute finds
  // them on the device. A mesh the scene declares that deforms, its cut not landed yet, counts
  // (`EngineContext.declared`): the stage it joins with is compiled with the others (#1677).
  deformationAhead(
    rt,
    gpuDevice,
    deformsAny(rt.layout.selectionRoots) || declaredDeforms(rt.context.declared),
  )
  // The lit programs and the temporal pass compile beside the geometry and the transparents' table,
  // which read neither (#1677): one wave, not two in turn. The targets, which the temporal pass
  // funds (`targetFunding.ts`), are made after both, by the material steps.
  await sideBySide([
    () => preparePrograms(rt, gpuDevice, step),
    () => {
      preparePresenter(rt, gpuDevice)
      return prepareGeometryAndBlend(rt, gpuDevice, step)
    },
  ])
  await prepareMaterials(rt, gpuDevice, step)
  await finishPreparation(rt, gpuDevice, step)
  // The deformation module's word as it stands now: one turned while the session was prepared,
  // which read it at its geometry's step, is followed before its first image.
  followDeformationGate(rt)
  // The bounce's code as the preparation leaves it, which no longer waits for it (#1677): absent, the
  // session wakes for it, its images the module off's until it arrived (`followBounceCode`) — where
  // the bounce is asked, the programs
  // those images bind, which the asks above made for the bounce, asked now and waited for as the
  // first image's were, so it is neither held nor swapped on them; a session that asks no bounce
  // made the module off's programs above already, and asks no round more.
  if (followBounceCode(rt) && bounceAsked(rt)) {
    askFramePipelines(rt, true)
    await pipelinesSettled(gpuDevice, true)
  }
}

/** The modules' codes fetched from now on, so their downloads run beside the material graph's
 *  compiler's, which they do not wait for: each only asks its family (`prepareWebgpuPages`). */
function fetchModulesAhead(rt: WebgpuPagesRuntime, gpuDevice: GPUDevice) {
  // The traced reflections' code fetched from now on, while their module runs: its row asks their
  // kernels once the programs the first image binds landed (`startSlotsAhead`); no image waits for
  // them, the first one included (#1677).
  reflectionsAhead(rt)
  // The bounce's code fetched from now on, where the image would run it: no image waits for it, the
  // first one included; its row rigs the probes once the programs the first image binds landed
  // (`startSlotsAhead`), or at the first frame entry after its arrival (#1677).
  bounceAhead(rt)
  // The shadows' code fetched from now on, where a light takes a shadow: the step that makes the
  // maps' pipelines waits for it (`shadowsArriving`) and finds it there.
  shadowsAhead(rt)
  // The sky's code fetched from now on, where the world's sky module runs: the preparation's asks
  // track it (`askPassSlots`), and its end waits for it, so the word the session is given after it
  // (`Engine.applySky`) is drawn by the first image, as before it moved.
  skyAhead(rt)
  // The ambient occlusion's code fetched from now on, where the image would draw it: the
  // preparation's end waits for it (`askPassSlots`) and finds it there (#1677). The rows fetched
  // early are the pass slots' table's to name (`PassSlot.early`).
  fetchSlotsEarly(rt)
  // The distance fields of the meshes cut at run time it opens on build from now on, beside every
  // step below and the graph compiler's download, which they do not wait for: the first image waits
  // for those its view's traces reach.
  askRuntimeFieldsAhead(rt, gpuDevice)
}

/** The scene's light buffer, then the lit and antialiasing programs, each kept as built. */
async function preparePrograms(rt: WebgpuPagesRuntime, gpuDevice: GPUDevice, step: PrepareStep) {
  const { gpu, run, diag } = rt
  const lightBuffer = createSceneLightContractBuffer((gpu.device = gpuDevice), rt.lights.store)
  rt.lights.buffer = lightBuffer
  rt.lights.sunRanks = createSunRanksBuffer(gpuDevice, rt.lights.store)
  // No more light written into the scene: opaques and transparents read the same declared-light buffer.
  diag.engineDiagnostic('scene-lighting', 'Scene lights active', {
    version: 1,
    contractLights: rt.lights.store.count,
    sceneGraphLights: false,
    implicitAmbient: false,
    shadows: false,
    globalIllumination: false,
  })
  // The lit program starts now, beside every other program, and prepare ends once it landed: the
  // first image is lit, never the unlit stand-in (#1362). Its later arrival (a light turned on) is a
  // new resource, or a held image would stay as it was. Both are awaited, each kept as built.
  const programs = await step('lighting and antialiasing programs', () =>
    Promise.allSettled([
      createDeferredLighting(
        gpuDevice,
        () => run.gate.resourcesChanged(CAUSE.litProgram),
        litPrograms(rt),
      ),
      prepareTemporalAntialiasing(rt, gpuDevice),
    ]),
  )
  const [deferred] = programs
  if (deferred.status === 'fulfilled') gpu.deferred = deferred.value
  for (const program of programs) if (program.status === 'rejected') throw program.reason
}

/** The host canvas, or else one of the engine's own, published as `presentedSurface`. Each image
 *  put on it is told with the clock of images of the session's world (`timing.clock`), which every
 *  session of that world shares (`followCanvasImages`). */
function preparePresenter(rt: WebgpuPagesRuntime, gpuDevice: GPUDevice) {
  const { gpu, context, diag, capabilities } = rt
  const surface = context.gpuCanvas ?? globalThis.document?.createElement('canvas')
  gpu.presenter = surface && createGpuPresenter(gpuDevice, surface, rt.timing.clock)
  // A view placed on this canvas that takes its texture first in a task puts this image back first.
  gpu.presenter?.keepWith((into) => mainCanvasImage(rt, into))
  if (gpu.presenter) grantCapability(capabilities, 'direct WebGPU present')
  diag.engineDiagnostic('gpu-presentation', 'GPU presentation initialised', {
    mode: context.gpuCanvas ? 'direct-canvas' : gpu.presenter ? 'offscreen-canvas' : 'texture-only',
    imageReadbackDuringRender: false,
  })
}
