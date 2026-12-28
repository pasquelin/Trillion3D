import { lightProgramsLand } from '../prepare/lightPrograms.ts'
import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { WEBGPU_ENGINE_ID, type EngineFactory } from '../../session/engine/factory.ts'
import { createWebgpuPagesRuntime, type WebgpuPagesRuntime } from './runtime.ts'
import { renderWebgpuPages } from '../render/render.ts'
import {
  refreshFogVolumes,
  refreshLightPictures,
  refreshSceneLights,
  refreshSimpleLights,
} from '../io/hostApi.ts'
import { webgpuAudits } from '../io/audits.ts'
import { dropTaaHistory } from '../../post/taa/landing.ts'
import { followFrameDifference } from '../../diagnostic/see/frameDifference.ts'
import { giveSky, skyCode } from '../../modules/sky/engine.ts'
import { mirrorSight } from '../../modules/planarReflections/engine.ts'
import { releaseParticles } from '../../modules/particles/gpu/engine.ts'
import { releaseEffects } from '../../modules/effects/engine.ts'
import { releaseGuidePass } from '../render/encodeGuides.ts'
import { passSlotEngine } from '../slots/run.ts'
import { followDeformationGate } from '../../modules/deformation/engine.ts'
import { followLightProfiles } from '../../modules/lightProfiles/engine.ts'
import { followLightPatterns } from '../../modules/lightPatterns/engine.ts'
import { followRectLightPictures } from '../../modules/rectLightPictures/engine.ts'
import { followVirtualTextures } from '../../modules/virtualTextures/follow/engine.ts'
import { followBakedLight } from '../../modules/bakedLight/engine.ts'
import { cubeCaptureHosts } from '../render/cubeCaptureState.ts'
import { recaptureReflections } from '../../modules/cubeCaptures/engine.ts'
import { renderPlanarReflections } from '../../modules/planarReflections/engine.ts'
import { renderMarkedDepth } from '../render/encodeMarkedDepth.ts'
import { setWebgpuMeshEdges } from '../../visibility/passes/binning.ts'
import { mainViewGpu, viewGpu } from './state/view.ts'
import { showDiagnostic } from './state/viewOverrides.ts'
import {
  backendHostApi,
  backendSetters,
  backendTiming,
  disposeSession,
  prepareSession,
  type PagesSession,
} from './backendApi.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { stampMainImage } from '../prepare/timing.ts'
import { countMainImage } from './state/renderScale.ts'
import { captureDrawing } from '../io/captureSlot.ts'
import type { ViewCamera } from '../../camera/world.ts'
import type { FilledModule } from '../../session/world/slotModules.ts'
/** A frame's image of `rt` seen by `camera`: the page's, or the one a capture asks at its exact
 *  size. */
function drawFrame(rt: WebgpuPagesRuntime, camera: ViewCamera) {
  // A frame asked while a capture draws aside draws nothing, its views drawn aside before the
  // main one included: owed, drawn by the first frame after the capture (`captureDrawing`). A
  // closed or lost session's is refused as ever, by its image (`render.ts`).
  if (rt.capture.capturing && !rt.run.lost && !rt.signal.aborted)
    return void captureDrawing(rt.capture)
  // The frame's stamp, which the views drawn aside before the main one share (`ImageClock`).
  stampMainImage(rt)
  // The main image counted ahead, its scale controller ticked: the views drawn before it read the scale it chose for it.
  if (rt.views.active === rt.views.main && !rt.capture.capturing) countMainImage(rt, true)
  // The mirrored views of the planar reflections are drawn first: the main image reads the ones of its own camera.
  renderPlanarReflections(rt, camera)
  // The sky meshes the real-time sky capture shows in the place of the atmosphere, drawn aside likewise
  // by the sky's code, none while it is absent: no sky light captures.
  skyCode()?.renderSkyMeshes(rt, camera)
  // The marked depth of the objects that ask for it, drawn aside likewise.
  renderMarkedDepth(rt, camera)
  renderWebgpuPages(rt, camera)
}

/** The follow of each module the renderer's own frame fills for (`Engine.followModule`), by name. */
const FOLLOWS = {
  lightProfiles: followLightProfiles,
  lightPatterns: followLightPatterns,
  rectLightPictures: followRectLightPictures,
  virtualTextures: followVirtualTextures,
  bakedLight: followBakedLight,
} satisfies Record<FilledModule, (rt: WebgpuPagesRuntime) => boolean>

/** The session's following of the modules' words it is told of: the deformation's
 *  (`Engine.followDeformation`) and those of the modules the renderer's own frame fills for — the
 *  light profiles, the light patterns, the rect light pictures, the virtual textures' streaming,
 *  the baked light (`Engine.followModule`). */
const moduleFollows = (rt: WebgpuPagesRuntime) => ({
  followDeformation: () => followDeformationGate(rt),
  followModule: (name: FilledModule) => FOLLOWS[name](rt),
})

/** WebGPU raster of cluster pages, cut on the GPU — frustum and per-cluster error band —, its one
 *  cut (#1483). The state lives in the runtime; each method hands it to the module that owns that
 *  responsibility. A caller that keeps the runtime it made hands it as the second argument. */
export const webgpuPagesEngine = ((context, rt = createWebgpuPagesRuntime(context)) => {
  const { run } = rt
  const session: PagesSession = {}
  /** A frame's image: the page's, or the one a capture asks at its exact size (`drawFrame`). */
  const draw = (camera: ViewCamera) => drawFrame(rt, camera)
  const backend: ReturnType<EngineFactory> = joined({
    id: WEBGPU_ENGINE_ID,
    capabilities: rt.capabilities,
    signal: rt.signal,
    get presentedSurface() {
      // The host canvas needs no composition: the engine already presented into it. A lost or
      // disposed device has no presenter left: nothing stale is published (`markWebgpuLost`).
      return context.gpuCanvas ? undefined : rt.gpu.presenter?.canvas
    },
    get overBudget() {
      return run.overBudget
    },
    setDiagnostic(mode) {
      // The view it shows already: its history and its held image stand. The world's, never a
      // capture's drawn meanwhile (`showDiagnostic`).
      if (!showDiagnostic(run, rt.views.active.overrides, mode)) return
      // The history accumulated another view: none of it is an image of this one. The main view's,
      // named, wherever a capture is drawn meanwhile.
      dropTaaHistory(mainViewGpu(rt).temporal?.frame)
      followFrameDifference(rt)
      // The diagnostic view changes the table rows and the shading: the scene must be rebuilt.
      run.gate.sceneChanged(CAUSE.diagnosticView)
    },
    setMeshEdges: (edges) => setWebgpuMeshEdges(rt, edges),
    lightProgramsLand: (light, ended) => lightProgramsLand(rt, light, ended),
    refreshSceneLights: () => refreshSceneLights(rt),
    refreshSimpleLights: () => refreshSimpleLights(rt),
    refreshLightPictures: () => refreshLightPictures(rt),
    refreshFogVolumes: () => refreshFogVolumes(rt),
    recaptureReflections: () => recaptureReflections(rt),
    // The engine draws the scene aside for a captured sky light (`captureHdrViews`); the word kept
    // for the sky's code, which takes it once it arrived (`giveSky`).
    applySky: (sky) => giveSky(rt, sky, backend),
    mirrorSight: (at, main) => mirrorSight(rt, at, main),
    lightSlot: (id) => rt.lights.store.slotOf(id),
    releaseParticles: () => releaseParticles(rt.gpu),
    releaseEffects: (off) => releaseEffects(rt, off, viewGpu),
    releaseGuides: () => releaseGuidePass(rt.gpu),
    ...passSlotEngine(rt),
    ...moduleFollows(rt),
    captureDrawing: () => captureDrawing(rt.capture),
    /** The only engine that carries the contract's shadow atlas: everything else is read in its methods. */
    lighting: { shadows: true },
    ...backendSetters(rt),
    prepare: () => prepareSession(rt, context, session),
    render: draw,
    ...backendHostApi(rt, draw),
    ...backendTiming(rt),
    ...webgpuAudits(rt),
    dispose: () => disposeSession(rt, session),
  })
  // The engine draws the scene aside for the cube captures too (`captureHdrViews`).
  cubeCaptureHosts.set(rt, backend)
  return backend
}) satisfies EngineFactory
