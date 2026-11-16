import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { skyLightCubeWidth, skyLightSource } from '../../../../../sdk-core/src/modules/sky/skyLight.ts'
import { createViewScale } from '../../../frame/view/viewScale.ts'
import { createViewGpuTiming } from '../../../frame/prepare/timing.ts'
import { NO_OVERRIDES } from '../../../frame/backend/state/viewOverrides.ts'
import { createWebgpuView, type WebgpuView } from '../../../frame/backend/state/view.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { createSkyShown, skyMoved, skyTilesLanded, type SkyShown } from '../../../frame/render/skyShown.ts'
import type { ViewCamera } from '../../../camera/world.ts'
import { CUBE_FACES } from '../skyLight/layout.ts'
import { faceViewCamera } from '../skyLight/captureScene.ts'
import { createSkyMeshes, type SkyMeshes } from '../skyLight/skyMeshes.ts'
import { SKY_MESH_NEAR } from '../skyLight/skyMeshWgsl.ts'
import { skyLightStateOf } from '../../../frame/render/skyLightState.ts'
import { skyNodes, skyOpen, sceneHasSkyMaterial } from '../../../frame/render/skyRoots.ts'
import { CAUSE, VIEW_ROLE } from '../../../diagnostic/why/names.ts'

/**
 * THE SKY MESHES IN THE REAL-TIME SKY CAPTURE: while the sky light captures in real time and the scene has a
 * sky material for the main view (`sceneHasSkyMaterial`: a sky surface it draws), the faces of the capture show the scene's sky meshes in the place of the atmosphere. Before the main
 * view is drawn, each face is a light draw of the sky surfaces alone from the light's place, through the 90 degree camera of the face
 * (`Camera.showOnly` of `skyNodes`, none where a sky surface has no node, `skyOpen`): the blend pass's own plan, expansion and sky runs, called for the face's camera and targets, with no
 * lighting, shadow, fog, sky, cloud nor effect (`ViewOverrides.skyMeshCapture`, `encodeSkyMeshFace.ts`). The face's state, its cut and its
 * targets, is a view of its own (`persistentView.ts`), which only holds them. With the depth buffer (`skyLightDepthBuffer`, on) the draw
 * writes the depth of the meshes, which the cube keeps beside their image (`SkyMeshes.copyIn`) and the fog over the faces is laid at.
 * The image is taken into the layer of the meshes' cube, which the capture reads (`SkyLightInputs.skyMeshes`). As the capture does, it draws
 * `skyLightFacesPerFrame` faces an image where the quality settings slice it (`skyLightTimeSlicing`), all six else; the first images draw
 * all six, so that the cube is whole when it is first read. Where the scene has no sky material, or no real-time sky light, the views and
 * the cube are given up; an image that cannot draw (a capture in progress, a device lost, no cache) draws no face and gives up nothing.
 * A face that hands in a sky that moved owes the capture (`oweCubes`), which the main view draws on for (`skyCaptureOwed`).
 */

/** What the caller that owns the persistent views lends to draw and give up the faces' views (this module cannot import it: the frame it belongs to reaches this one). */
export interface PersistentViews {
  readonly render: (rt: WebgpuPagesRuntime, view: WebgpuView, camera: Camera, index: number) => void
  readonly resize: (view: WebgpuView, width: number, height: number) => void
  readonly remove: (rt: WebgpuPagesRuntime, view: WebgpuView) => Promise<void>
}

/** A face the meshes are drawn for: its camera and its view. */
interface Face {
  readonly camera: Camera
  readonly view: WebgpuView
  /** What the camera was last given: the place it stands at (scene metres) and the sky nodes it shows, none for every object. */
  placed?: string
  nodes?: readonly unknown[] | null
}

/** Where the faces of an image look from and what they show (`renderSkyMeshes`): the light's
 *  place and its key, the sky nodes (none for every object) and the cube's width; rewritten each
 *  image, never made again. */
type FaceAim = {
  place: readonly [number, number, number]
  placed: string
  nodes: ReturnType<typeof skyNodes> | null
  width: number
}

/** What a runtime holds of the sky meshes' capture. */
interface Held {
  readonly meshes: SkyMeshes
  readonly faces: Face[]
  readonly aim: FaceAim
  /** The face the next image starts at. */
  next: number
  /** The list of the plan's sky surfaces (`BlendState.skyItems`) the faces threw on: they are not tried again until it is made again. */
  failedFor?: readonly unknown[]
  /** What the faces show, as last read (`skyMoved`). */
  readonly shown: SkyShown
  /** The faces, a bit each, that have not handed an image in since what they show moved. */
  stale: number
}

/** Every face's bit. */
const ALL_FACES = (1 << CUBE_FACES) - 1
const states = new WeakMap<WebgpuPagesRuntime, Held>()

/** The sky meshes' cube of `rt`, once it holds an image of every face; none while it does not, or where the scene draws none. */
export const skyMeshesOf = (rt: WebgpuPagesRuntime) => {
  const held = states.get(rt)
  return held?.meshes.ready ? held.meshes : undefined
}

function createFace(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  meshes: SkyMeshes,
  face: number,
  eye: readonly [number, number, number],
): Face {
  const camera = faceViewCamera(face, eye, SKY_MESH_NEAR) as Camera
  const view = createWebgpuView(meshes.width, meshes.width, {
    role: VIEW_ROLE.skyFace,
    scale: createViewScale(1, rt.views.main.scale),
    own: true,
    overrides: {
      ...NO_OVERRIDES,
      // No exposure: the layer holds the radiance, which the capture multiplies by its pre-exposure (`SkyMeshes.drawFace`).
      post: false,
      // Nothing is traced for a face, which never holds a lit image for its reflection to read.
      reflections: false,
      skyMeshCapture: { depthBuffer: meshes.depthBuffer, empty: () => meshes.drop(face) },
      readLit: (encoder, lit, drawn, allocated, depth) => {
        // The cube's programs still compiling, nothing taken: the face is drawn again at the next
        // image, as one that waits for its own (`encodeSkyMeshFace.ts`).
        if (meshes.copyIn(encoder, face, lit, drawn, allocated, depth))
          rt.run.gate.breakView(CAUSE.skyFaceWaiting)
      },
    },
  })
  view.timing.gpuTiming = createViewGpuTiming(rt, device, view)
  rt.views.persistent.push(view)
  return { camera, view }
}

/** Gives the views and the cube of `held` up, the views' resources freed once the device has answered what they asked. */
function release(rt: WebgpuPagesRuntime, held: Held, views: PersistentViews) {
  for (const { view } of held.faces)
    views.remove(rt, view).catch((error) => rt.diag.diagnosticFailure('sky-meshes-failed', error))
  held.meshes.dispose()
}

/** Draws face `face` of `at` as its aim says, its view counted held alone; whether it changed
 *  what the main view reads of the cube once it is whole (an image handed in, a face given up). */
function drawFace(rt: WebgpuPagesRuntime, views: PersistentViews, at: Held, face: number) {
  const held = at.faces[face],
    { meshes, aim } = at
  const { camera, view } = held
  if (held.placed !== aim.placed) {
    camera.matrix.elements.set(faceViewCamera(face, aim.place, SKY_MESH_NEAR).matrix.elements)
    held.placed = aim.placed
  }
  if (held.nodes !== aim.nodes) {
    camera.showOnly = aim.nodes
    held.nodes = aim.nodes
  }
  views.resize(view, aim.width, aim.width)
  rt.run.frameHeld = true
  const wasReady = meshes.ready,
    revision = meshes.revision
  views.render(rt, view, camera, face)
  return (wasReady || meshes.ready) && meshes.revision !== revision
}

/** The width of the cube this image draws, 0 none: the sky light `source` captures in real time
 *  and the main view draws a sky material, at the width and with the depth its quality asks. A
 *  cube of another width or depth, or one no longer wanted, is given up with its views. */
function wantedCube(
  rt: WebgpuPagesRuntime,
  main: ViewCamera,
  views: PersistentViews,
  source: ReturnType<typeof skyLightStateOf>['source'],
  device: GPUDevice | undefined,
) {
  const held = states.get(rt)
  const wanted =
    !!source &&
    !!device &&
    skyLightSource(source.part) === 'realTime' &&
    sceneHasSkyMaterial(rt, main._viewSet, true)
  const width = wanted ? skyLightCubeWidth(source.part, device.limits.maxTextureDimension2D) : 0
  const depthBuffer = wanted && source.part.quality.skyLightDepthBuffer
  if (held && (!wanted || held.meshes.width !== width || held.meshes.depthBuffer !== depthBuffer)) {
    release(rt, held, views)
    states.delete(rt)
  }
  return width
}

/** Draws the sky meshes' faces of this image, before the main view's; a failure is said once and the faces are not drawn again until the scene's sky meshes change. */
export function renderSkyMeshes(rt: WebgpuPagesRuntime, main: ViewCamera, views: PersistentViews) {
  const state = skyLightStateOf(rt),
    { source } = state
  const { device } = rt.gpu
  const width = wantedCube(rt, main, views, source, device)
  // An image in the middle of a capture, on a lost device or without the cache draws no face: the views and the cube stay as they are.
  if (!width || !source || !device || rt.capture.capturing || rt.run.lost || !rt.gpu.cache) return
  const { quality } = source.part
  const items = rt.blendState.skyItems
  // The views are cut to the sky nodes while each sky surface has one; a sky surface an HLOD actor wears has none, and nothing is cut.
  const nodes = skyOpen(rt) ? null : skyNodes(rt)
  let at = states.get(rt)
  if (!at) {
    const meshes = createSkyMeshes(device, width, quality.skyLightDepthBuffer)
    at = {
      meshes,
      faces: [],
      aim: { place: source.position, placed: '', nodes, width },
      next: 0,
      shown: createSkyShown(),
      stale: 0,
    }
    states.set(rt, at)
  }
  if (at.failedFor === items) return
  // The plan's sky surfaces were made again since the faces failed: they are given another chance.
  at.failedFor = undefined
  const { aim } = at
  aim.place = source.position
  aim.placed = aim.place.join()
  aim.nodes = nodes
  aim.width = width
  // A sky that moved owes the capture each face that hands it in (`oweCubes`); a face drawn again for
  // anything else hands in the same sky, and owes nothing.
  if (skyMoved(at.shown, items, aim.placed, skyTilesLanded(rt, at.shown, items)))
    at.stale = ALL_FACES
  if (at.faces.length === 0)
    for (let face = 0; face < CUBE_FACES; face++)
      at.faces.push(createFace(rt, device, at.meshes, face, aim.place))
  const count =
    at.meshes.ready && quality.skyLightTimeSlicing ? quality.skyLightFacesPerFrame : CUBE_FACES
  if (drawFaces(rt, views, at, count, items)) state.capture?.owe()
  at.next = (at.next + count) % CUBE_FACES
}

/**
 * Draws `count` faces of `at` from its next one; whether one handed in a sky that moved since it last
 * did (`stale`), once the cube is whole: the capture owes it, and the main view, which reads the cube
 * through the capture alone, draws on for it (`skyCaptureOwed`). A face's own answer on being held is
 * read alone, and says nothing of the frame's. A failure is said once, and the faces are not drawn
 * again until the plan's sky surfaces `items` are made again.
 */
function drawFaces(
  rt: WebgpuPagesRuntime,
  views: PersistentViews,
  at: Held,
  count: number,
  items: readonly unknown[],
) {
  const { run } = rt
  const outer = run.frameHeld
  let owes = false
  try {
    for (let k = 0; k < count; k++) {
      const face = (at.next + k) % CUBE_FACES,
        bit = 1 << face,
        revision = at.meshes.revision
      const changed = drawFace(rt, views, at, face)
      if (at.meshes.revision === revision || !(at.stale & bit)) continue
      at.stale &= ~bit
      owes ||= changed
    }
  } catch (error) {
    rt.diag.diagnosticFailure('sky-meshes-failed', error)
    at.failedFor = items
  } finally {
    run.frameHeld = outer
  }
  return owes
}

/** The session's sky meshes given up with it: the persistent views are released whole by the session, the cube is destroyed. */
export function disposeSkyMeshes(rt: WebgpuPagesRuntime) {
  const held = states.get(rt)
  if (!held) return
  held.meshes.dispose()
  states.delete(rt)
}
