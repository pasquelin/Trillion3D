import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { ResolvedPlanarReflection } from '../../../../sdk-core/src/scene/planarReflection/contracts.ts'
import { readCameraWorld, type ViewCamera } from '../../camera/world.ts'
import { createEngineCamera, type EngineCamera } from '../../camera/engineCamera.ts'
import { createViewScale } from '../../frame/view/viewScale.ts'
import { createViewGpuTiming } from '../../frame/prepare/timing.ts'
import { NO_OVERRIDES, type ViewOverrides } from '../../frame/backend/state/viewOverrides.ts'
import {
  breakHeldFrame,
  breakMainHeld,
  createWebgpuView,
  type WebgpuView,
} from '../../frame/backend/state/view.ts'
import { viewRenderer } from '../../frame/backend/state/viewRenderer.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { screenSpaceFrameInputs } from '../../lighting/screenSpaceTracing/stage.ts'
import { releaseShadowDenoise } from '../../lighting/denoise/shadowDenoiseFrame.ts'
import { releaseSlotViews } from '../../frame/slots/run.ts'
import { createPlanarEnvironmentGroups, encodePlanarEnvironment } from './environment.ts'
import {
  createPlanarGpu,
  destroyPlanarGpu,
  drawnFor,
  encodePlanarComposite,
  encodePlanarPrefilter,
  type PlanarGpu,
} from './held.ts'
import {
  mirroredCameraMatrix,
  planarBoxInFrustum,
  planarSide,
  planarPlane,
  planeDistance,
  widenedField,
  type PlanarPlane,
} from './mirror.ts'
import { createPlanarPipelines, type PlanarPipelines } from './pipelines.ts'
import { CAUSE, VIEW_ROLE } from '../../diagnostic/why/names.ts'
import { layerView } from '../../gpu/core/textureViews.ts'
import { planarReflectionsRun } from './world/gate.ts'
import { clippedRasterReady } from '../../frame/render/clippedRaster.ts'
import { aheadImageSize } from '../../frame/prepare/aheadSize.ts'
import { releaseClipped } from '../../frame/render/clippedRelease.ts'

/**
 * THE PLANAR REFLECTIONS IN THE FRAME (`context.scenePlanarReflection`). Before the main view is drawn, each reflection the viewer faces and whose box meets the view's
 * frustum draws the scene again from the camera reflected across its plane, in a view of its own beside the main one (`persistentView.ts`), clipped to the viewer's
 * side of the plane (`Camera.clipPlane`, in every world) and without the temporal jitter — a reference capture, which lends the main view one, refuses
 * a frame with a mirror in view —, at its percentage of the main view's size,
 * lit by the lights and the sky light, its surfaces reflecting the sky light and the cube captures (`encodePlanarEnvironment`), with no traced reflection, shaft or effect of its own. The lit image it hands over (`ViewOverrides.readLit`) is prefiltered
 * into the reflection image (`encodePlanarPrefilter`). Once the main view has traced its reflections, each reflection's image is laid over them
 * (`encodePlanarReflections`), the one reflection the opaque surfaces read, in the order the reflections were added. The main view alone reads them.
 */

/** A planar reflection the frame keeps: its mirrored view and camera, the planar reflection it draws for and what that holds on the GPU. */
interface Held {
  reflection: ResolvedPlanarReflection
  plane: PlanarPlane
  readonly view: WebgpuView
  readonly camera: Camera
  readonly gpu: PlanarGpu
  /** Whether the mirrored view draws this image: the viewer faces the plane and its box meets the frustum. */
  active: boolean
  /** The size the mirrored view is resized to, none yet. */
  size?: readonly [number, number]
  /** The mirrored view failed to draw: it is not tried again, nor its image composited, until the reflection or the image's size changes. */
  failed: boolean
  /** The last sweep of the store that met its reflection (`PlanarState.sweep`). */
  sweep: number
}

/** What a runtime holds of its planar reflections. */
interface PlanarState {
  readonly pipelines: PlanarPipelines
  readonly held: Map<string, Held>
  /** The main camera as the engine reads it, rewritten before each image. */
  readonly main: EngineCamera
  /** The target's first layer, as a 2D view, for the target it was made on. */
  layer?: { target: GPUTexture; view: GPUTextureView }
  /** The images that swept the store's reflections, counted: a held view no sweep met is given up. */
  sweep: number
}
const states = new WeakMap<WebgpuPagesRuntime, PlanarState>()

/** The overrides of a mirrored view: lit by the lights and the sky light, its reflections those of its `environment`, no traced one nor light shaft, no effect,
 *  exposure nor finishing. */
const mirroredOverrides = (
  environment: ViewOverrides['environment'],
  readLit: ViewOverrides['readLit'],
): ViewOverrides => ({
  ...NO_OVERRIDES,
  reflections: false,
  environment,
  lightShafts: false,
  post: false,
  readLit,
})

function createHeld(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  state: PlanarState,
  reflection: ResolvedPlanarReflection,
): Held {
  const { id } = reflection
  const gpu = createPlanarGpu(device)
  const camera = new Camera('perspective', { far: Infinity })
  camera.matrixAutoUpdate = false
  const plane = planarPlane(reflection)
  setViewSet(camera, plane, reflection.hidden)
  const environmentGroups = createPlanarEnvironmentGroups()
  const environment = (encoder: GPUCommandEncoder) =>
    encodePlanarEnvironment(rt, device, encoder, state.pipelines, environmentGroups)
  const view = createWebgpuView(1, 1, {
    role: VIEW_ROLE.planarReflection,
    scale: createViewScale(1, rt.views.main.scale),
    own: true,
    overrides: mirroredOverrides(environment, (encoder, lit, drawn, allocated, depth) => {
      const held = state.held.get(id)
      if (!held) return
      encodePlanarPrefilter(
        device,
        encoder,
        state.pipelines,
        held.gpu,
        held.reflection,
        held.plane,
        // Drawn steady: the projection the composite reads it through is its camera's own.
        rt.run.gate.cam,
        lit,
        depth,
        drawn,
        allocated,
        // The layers it composed over its image: their light reaches the reflection where its sky lies behind them.
        rt.gpu.translucency,
      )
    }),
  })
  view.timing.gpuTiming = createViewGpuTiming(rt, device, view)
  // Among the persistent views from the start, parked until it is seen.
  view.parked = true
  rt.views.persistent.push(view)
  return {
    reflection,
    plane,
    view,
    camera,
    gpu,
    active: false,
    failed: false,
    sweep: 0,
  }
}

/** Gives the mirrored view of `held` up: its view leaves the persistent ones, and its GPU resources are freed once the device has answered what the view asked. */
function release(rt: WebgpuPagesRuntime, held: Held) {
  viewRenderer()
    .remove(rt, held.view)
    .catch((error) => rt.diag.diagnosticFailure('planar-reflection-failed', error))
    .finally(() => destroyPlanarGpu(held.gpu, !states.has(rt)))
}

function releaseAll(rt: WebgpuPagesRuntime, state: PlanarState) {
  for (const held of state.held.values()) release(rt, held)
  state.held.clear()
  // No mirror left: its raster cut at the plane goes too, and no change of the graph makes it again.
  releaseClipped(rt.vis)
}

/** The clip plane and the hidden objects of a mirrored `camera`: the plane keeps the viewer's side, and `hidden` are the objects the reflection leaves out. */
function setViewSet(camera: Camera, plane: PlanarPlane, hidden: readonly Object3D[]) {
  camera.clipPlane = { base: plane.origin, normal: plane.normal }
  camera.hidden = hidden
}

/** Draws the mirrored view of `held`, from the main camera `main`, at `percentage` of the main view's size `drawn`, once its raster cut at its
 *  plane landed — nothing drawn nor laid before; a failure is said once. */
function drawMirrored(
  rt: WebgpuPagesRuntime,
  held: Held,
  main: EngineCamera,
  drawn: readonly number[],
  index: number,
) {
  const { reflection, plane, camera, view } = held
  const width = planarSide(drawn[0], reflection.screenPercentage),
    height = planarSide(drawn[1], reflection.screenPercentage)
  if (held.size?.[0] !== width || held.size[1] !== height) {
    viewRenderer().resize(view, width, height)
    held.size = [width, height]
    held.failed = false
  }
  if (held.failed) return
  // Nothing rather than wrong: drawn only with the raster cut at its plane, none laid meanwhile — its landing draws
  // the views again (`clippedRasterReady`).
  if (!clippedRasterReady(rt, rt.setup.planeClipping)) return void (held.gpu.drawn = false)
  mirroredCameraMatrix(camera.matrix.elements as Float64Array, main.world, plane)
  const fov = widenedField(main.projection, main.aspect, reflection.extraFov)
  if (camera.fov !== fov) camera.fov = fov
  if (camera.near !== main.near) camera.near = main.near
  // The frame counts as held when every view's is: this view's own answer is read alone, then joined back.
  const { run } = rt
  const outer = run.frameHeld
  run.frameHeld = true
  try {
    const drawn = viewRenderer().render(rt, view, camera, index)
    // An image the mirrored view drew for a reason of its own is not the one the main view composited: the main view is
    // drawn again. One drawn only because the draws are forced (a reference's stand) is the image its hold holds: the
    // main view's hold, which a capture waits for, hears the mirror's own.
    breakMainHeld(rt, CAUSE.reflectionDrawn, drawn.drawnBecause)
  } catch (error) {
    rt.diag.diagnosticFailure('planar-reflection-failed', error)
    held.failed = true
    // The image of a view that failed is not composited.
    held.gpu.drawn = false
  } finally {
    run.frameHeld &&= outer
  }
}

/** The mirrored view of `reflection`, made the first time it is seen. The store holds a new object
 *  when one changed: the view takes its plane and lists again, and the image it held, drawn under
 *  the settings before, is not held. */
function heldFor(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  state: PlanarState,
  reflection: ResolvedPlanarReflection,
) {
  const held = state.held.get(reflection.id)
  if (!held) {
    const made = createHeld(rt, device, state, reflection)
    state.held.set(reflection.id, made)
    return made
  }
  if (held.reflection !== reflection) {
    held.reflection = reflection
    held.plane = planarPlane(reflection)
    setViewSet(held.camera, held.plane, reflection.hidden)
    held.failed = false
    breakHeldFrame(rt, held.view, CAUSE.reflectionChanged)
  }
  return held
}

/** Parks the mirrored view `view` or brings it back. The cut it adopted before, and the readback
 *  still pending beside it, are of the residency before the park: it draws from a readback asked
 *  after the park, never from those. A view that stops drawing runs no image to trim its shadow
 *  state: it lets go of the denoiser's and every pass slot row's share of it (`releaseSlotViews`) —
 *  the density volumes' memory and its place among the scene's holders, the path tracer's
 *  accumulation, the hair strands' view, the sampled lighting's and the subsurface scattering's
 *  histories, the shadows' traced lights, self shadow, field cascade and per-object shadows — when
 *  it parks: a mirror
 *  coming back makes them again and reconverges, as its denoiser already does. */
function park(view: WebgpuView, parked: boolean) {
  if (view.parked && !parked) {
    if (view.cut) view.cut.adopted = undefined
    view.run.asideCut?.dispose()
    view.run.asideCut = undefined
  }
  if (parked && !view.parked) {
    releaseSlotViews(view.gpu)
    releaseShadowDenoise(view.gpu)
  }
  view.parked = parked
}

/** The size the main image about to be drawn takes, written in place by each image (`renderPlanarReflections`). */
const mainSize = [0, 0]

/**
 * The mirrored views drawn before the main view of this image (`camera` is what the main view is drawn from): the reflections added since are made,
 * the ones removed given up, and each that is seen draws its image. Nothing for a camera that is not a perspective one, nor while a capture holds the engine.
 * While the planar reflections module is off (`planarReflectionsRun`) the scene's reflections are read as none: those held are given up, none drawn.
 */
export function renderPlanarReflections(rt: WebgpuPagesRuntime, camera: ViewCamera) {
  const store = rt.context.scenePlanarReflection
  const device = rt.gpu.device
  let state = states.get(rt)
  if (!store || !device) return
  if (store.count === 0 || !planarReflectionsRun(rt.context)) {
    // Only where one is held: a scene that keeps its mirrors while the module is off walks no map at each frame.
    if (state?.held.size) releaseAll(rt, state)
    return
  }
  if (rt.capture.capturing || rt.run.lost || !rt.gpu.cache) return
  state ??= (() => {
    const made = {
      // Started after the first image, no frame held: their landing draws the views again.
      pipelines: createPlanarPipelines(
        device,
        (error) => rt.diag.diagnosticFailure('planar-reflection-failed', error),
        () => rt.run.gate.resourcesChanged(CAUSE.reflectionPrograms),
      ),
      held: new Map<string, Held>(),
      main: createEngineCamera(),
      sweep: 0,
    }
    states.set(rt, made)
    return made
  })()
  const { viewport } = rt.setup
  const main = readCameraWorld(state.main, camera, viewport[0] / viewport[1], rt.context, viewport)
  // The size the main image is about to take, not the image before's (`aheadImageSize`): a mirror drawn at the size
  // of the image it is laid on from the first image after the render scale moved.
  aheadImageSize(rt, mainSize)
  const sweep = ++state.sweep
  let index = 0
  for (const reflection of store.values) {
    const held = heldFor(rt, device, state, reflection)
    held.sweep = sweep
    // The viewer faces the plane and the reflection's box meets the view's frustum; a perspective camera only.
    held.active =
      main.perspective !== 0 &&
      planeDistance(held.plane, main.eye[0], main.eye[1], main.eye[2]) > 0 &&
      planarBoxInFrustum(held.plane, main.planes)
    // Parked while it draws nothing or has failed: its cut and targets are kept, its per-view passes
    // given back (`park`); every sweep over the persistent views still reaches it.
    park(held.view, !held.active || held.failed)
    if (held.active) drawMirrored(rt, held, main, mainSize[0]! > 0 ? mainSize : viewport, index++)
  }
  // A reflection the store no longer holds was not swept by this image: its view is given up.
  for (const held of state.held.values())
    if (held.sweep !== sweep) {
      release(rt, held)
      state.held.delete(held.reflection.id)
    }
}

/** The id of a planar reflection whose mirrored view the main view's last image drew — the viewer faces its plane and its
 *  box meets the frustum (`Held.active`) —, none while no mirror is in view: a reference is refused while one is
 *  (`REFERENCE_PLANAR_MIRROR`, `../../frame/reference/referenceStand.ts`). */
export function planarMirrorInView(rt: WebgpuPagesRuntime) {
  const state = states.get(rt)
  if (state) for (const held of state.held.values()) if (held.active) return held.reflection.id
  return undefined
}

/** The session's planar reflections given up with it: their mirrored views are counted again, and the session releases the persistent ones whole, and their images are destroyed. */
export function disposePlanarReflections(rt: WebgpuPagesRuntime) {
  const state = states.get(rt)
  if (!state) return
  for (const held of state.held.values()) {
    held.view.parked = false
    destroyPlanarGpu(held.gpu, true)
  }
  states.delete(rt)
}

/** The planar reflections module's stop (`PassSlotCode.release`): every mirrored view given up as
 *  when the scene holds none (`releaseAll`) — it leaves the persistent views at once, and what it
 *  holds on the GPU is retired once the device answered what it asked —, the pipelines kept on the
 *  session's handle of the device, found made by the next mirror. Whether it held any. */
export function releasePlanarReflections(rt: WebgpuPagesRuntime) {
  const state = states.get(rt)
  if (!state?.held.size) return false
  releaseAll(rt, state)
  return true
}

/** Whether the mirrored view of `held` draws this image and drew it from this image's mirrored camera (`drawnFor`): nothing rather than an
 *  image of another camera's. */
const isSeen = ({ active, gpu, camera }: Held) => active && drawnFor(gpu, camera.matrix.elements)

/** The first layer of the reflection target `target` as a 2D view, kept for the target it was made on. */
function firstLayer(state: PlanarState, target: GPUTexture) {
  if (state.layer?.target !== target)
    state.layer = {
      target,
      view: layerView(target, 0),
    }
  return state.layer.view
}

/**
 * The planar reflections laid over the reflection target of the main view, once its reflections are made (`ran`: `'scene'` where the rays' share and the environment
 * are in the target, `'screen'` where the screen's reflection already holds the environment; none where the image made none): each reflection that is seen,
 * in the order they were added, reads its image for every opaque pixel and puts it over what the target holds, planar reflections winning over the rest.
 */
export function encodePlanarReflections(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  ran: 'scene' | 'screen' | undefined,
) {
  const state = states.get(rt)
  const reflection = rt.gpu.reflection
  if (!state || !ran || !reflection || rt.views.active !== rt.views.main) return
  let seen = false
  for (const held of state.held.values()) seen ||= isSeen(held)
  if (!seen) return
  const inputs = screenSpaceFrameInputs(rt, device, cam)
  if (!inputs) return
  const layer = firstLayer(state, reflection.target)
  for (const held of state.held.values())
    if (isSeen(held))
      encodePlanarComposite(
        device,
        encoder,
        state.pipelines,
        held.gpu,
        held.reflection,
        held.plane,
        inputs,
        layer,
        ran,
      )
}
