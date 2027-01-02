import { decomposeMatrix4 } from '../../../math/src/matrix/matrix4Trs.ts'
import { copyMatrix4 } from '../../../math/src/matrix/matrix4.ts'
import {
  length3,
  transformDirectionRow,
  writeNormalizedVector3,
} from '../../../math/src/vector/vector.ts'
import {
  autoOrthoPlanes,
  correctOrthoPlanes,
  drawnView,
  type AutoOrthoSettings,
  type AutoOrthoView,
  type DepthRange,
  type OrthoPlaneCorrection,
} from '../../../math/src/projection/camera.ts'
import { CUT_RULES, type CutOptions } from '../../../sdk-core/src/contracts/cutOptions.ts'
import { readSetting } from '../../../sdk-core/src/contracts/settingRules.ts'
import { CENTIMETRES_PER_METRE } from '../../../sdk-core/src/page/format.ts'
import { cameraForward } from './forward.ts'
import { frameRecord } from '../frame/frameRecord.ts'
import {
  writeEngineCamera,
  type CameraOptics,
  type EngineCamera,
  type OrthographicBox,
} from './engineCamera.ts'
import type { Camera } from '../../../sdk-core/src/world/camera/camera.ts'
import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { NO_VIEW_SET } from '../../../sdk-core/src/world/camera/viewSet.ts'

/**
 * THE CAMERA-POSE CONTRACT. Unique home of a camera's world pose in `sdk-browser`;
 * `tests/integration/engine-structure.test.ts` forbids any other module from resolving it or
 * reading a camera's local pose, and names the consumers allowed to read the resolved pose.
 *
 * THE FACT. The engine does not own the camera: the host hands it over every frame, and it
 * may be the child of a rig that belongs to no prepared scene. The frame's world pass runs only
 * on a scene revision, so nothing has to bring that rig up to date before the frame reads it, and
 * the host is not required to. Reading
 * `position`, `quaternion` or `matrixWorld` without having resolved the ancestor chain then
 * describes a different camera from the one the frame is drawn from.
 *
 * THE RULE, in three steps.
 *  1. RESOLVE. `resolveCameraWorld` is the only way to make the world pose current, ancestors
 *     included. Frame entry reads it ONCE, before anything else. A function callable on its
 *     own — oracle, bench, diagnostic, test host — also reads it first: it cannot know who
 *     calls it. The operation is idempotent and has no side effect outside the host graph: it only
 *     reads local matrices the engine does not write, so calling it again downstream changes
 *     no number. That is what lets the two uses coexist without contradicting each other.
 *  2. COPY. `readCameraWorld` resolves then copies, once per frame, the view camera's world
 *     matrix and declared optics into an `EngineCamera` the engine owns (`engineCamera.ts`) —
 *     allocated once, rewritten every frame. Derived matrices (projection, view,
 *     view-projection, frustum planes, world position) are set there, once for the whole frame.
 *  3. READ. Everything downstream reads the `EngineCamera`. `cameraWorldPosition` and
 *     `cameraPose` remain the pose reads of traces and test hosts. A direct read of
 *     `camera.position` is a defect, never an optimisation — under a rig it names a point
 *     that does not exist in the world.
 *
 * WHAT THE CONTRACT GUARANTEES ABOUT FRAME REVISIONS. Nothing here reads or increments a
 * revision: neither `scene`, nor `resources`, nor `view`. The pose enters the decision to
 * hold or replay a frame by a single path, the view fingerprint (`../frame/view/viewRevision.ts`,
 * which frame entry reads through `viewChanged`, `enterFrame`), which compares the sixteen numbers of the view.
 * ORDER is therefore the guarantee: frame entry copies the pose BEFORE the view fingerprint, and
 * the fingerprint is reread BEFORE the hold decision. A rig the host moves without touching the camera thus moves the
 * fingerprint and replays the frame; without the prior resolve, the fingerprint would see
 * nothing move and the frame would be held wrongly. A resolve done downstream, for its part,
 * neither opens nor closes any gate: it reaches no revision.
 */

/**
 * THE CAMERA A VIEW IS DRAWN FROM: the core's camera, and what a session adds to it.
 *
 * What the engine READS of it: the world pose its graph resolves, and the optics it declares.
 * What the engine WRITES on it: nothing a FRAME writes. The pose setters, `lookAt` and the matrix a
 * restore puts back are the page's own gestures — framing, home, controls, the view a measurement
 * came from — which the explorer performs on the page's behalf at the boundary; a frame never
 * touches them.
 */
export type ViewCamera = Camera & {
  /** Incremented when a discontinuous pose must discard temporal history. */
  temporalRevision?: number
  /** The box an orthographic view is drawn in; absent or null for a perspective one. A session's
   *  camera is perspective and takes the box of the page's camera it copies (`copyWorldCamera`). */
  orthographic?: OrthographicBox | null
  /** The page's camera this one copies (`copyWorldCamera`), none for a posed one: the body it has is
   *  the one the view origin's cast passes through (`modules/shadows/pagedShadow/viewOrigin.ts`). */
  drawnFrom?: Object3D
}

/** Makes the world pose of `node` current, ancestors included: a camera, a rig, a node. */
export function resolveCameraWorld<T extends Object3D>(node: T): T {
  node.updateWorldMatrix(true, false)
  return node
}

/** Optics of the camera being read, rewritten in place: a frame allocates nothing here. Its box is
 *  the session camera's until its close puts it back (`frameRecord`). */
const optics = frameRecord<CameraOptics>({
  fov: 0,
  aspect: 1,
  near: 0,
  far: 0,
  zoom: 1,
  orthographic: null,
})
const forward = new Float64Array(3),
  box = new Float64Array(4),
  /** The range an orthographic view works out, in centimetres (`autoOrthoPlanes`). */
  centimetres: DepthRange = { near: 0, far: 0 },
  automatic: AutoOrthoView = {
    forwardUp: 0,
    width: 0,
    aspect: 1,
    targetDistance: 0,
    viewportWidth: 0,
    viewportHeight: 0,
  },
  automaticSettings: AutoOrthoSettings = {
    halfFloatDepth: true,
    scaleUnits: true,
    depthScale: -1,
    shift: 0,
  },
  correction: OrthoPlaneCorrection = { nearPlane: 0, heightAsViewTarget: false }

/**
 * An orthographic view's planes, in the order of its settings (`cutViewOrtho…`): the camera's
 * `viewTarget` turned into the world's axes as the framed point, kept only while the view works its
 * planes out (`autoOrthoPlanes`, in centimetres, from the camera's box, angle, the point's distance
 * and the picture's size); then the correction (`correctOrthoPlanes`) moving the origin onto the
 * near plane. `into.world`, `into.viewTarget` and `optics` are rewritten; the camera's own
 * declaration of its planes stands where the view works none out.
 */
function orthoPlanes(
  into: EngineCamera,
  camera: ViewCamera,
  aspect: number,
  context: CutOptions,
  viewport: readonly [number, number] | undefined,
) {
  const halfWidth = drawnView(camera.orthographic!, aspect, camera.zoom, box)[2]
  cameraForward(forward, into.world)
  if (readSetting(CUT_RULES, context, 'cutViewOrthoAutoPlanes')) {
    const { x, y, z } = camera.viewTarget
    for (let axis = 0; axis < 3; axis++)
      into.viewTarget[axis] = transformDirectionRow(into.world, axis, x, y, z)
    automatic.forwardUp = forward[1]
    automatic.width = 2 * halfWidth * CENTIMETRES_PER_METRE
    automatic.aspect = aspect
    automatic.targetDistance =
      length3(into.viewTarget[0], into.viewTarget[1], into.viewTarget[2]) * CENTIMETRES_PER_METRE
    automatic.viewportWidth = viewport?.[0] ?? 0
    automatic.viewportHeight = viewport?.[1] ?? 0
    automaticSettings.halfFloatDepth = readSetting(
      CUT_RULES,
      context,
      'cutViewOrthoAutoPlanesHalfFloat',
    )
    automaticSettings.scaleUnits = readSetting(
      CUT_RULES,
      context,
      'cutViewOrthoAutoPlanesScaleUnits',
    )
    automaticSettings.depthScale =
      readSetting(CUT_RULES, context, 'cutViewOrthoAutoPlanesDepthScale') * CENTIMETRES_PER_METRE
    automaticSettings.shift =
      readSetting(CUT_RULES, context, 'cutViewOrthoAutoPlanesShift') * CENTIMETRES_PER_METRE
    autoOrthoPlanes(centimetres, automatic, automaticSettings)
    optics.near = centimetres.near / CENTIMETRES_PER_METRE
    optics.far = centimetres.far / CENTIMETRES_PER_METRE
  }
  if (!readSetting(CUT_RULES, context, 'cutViewOrthoNearPlaneCorrection')) return
  correction.nearPlane = readSetting(CUT_RULES, context, 'cutViewOrthoNearPlane')
  correction.heightAsViewTarget = readSetting(
    CUT_RULES,
    context,
    'cutViewOrthoCameraHeightAsViewTarget',
  )
  correctOrthoPlanes(into.world, forward, into.viewTarget, optics, halfWidth, correction)
}

/**
 * Copies the view camera into the engine camera, ancestors resolved. The POSE comes from
 * the host, the PROJECTION does not: the engine composes it from the declared optics
 * (field, aspect, near plane, zoom) in its own depth convention — reversed, infinite far
 * plane — because the host matrix carries its library's and a finite far plane. `camera.far`
 * is still read as-is for what still depends on it (shadow range); it enters no depth and no
 * frustum plane. An orthographic camera read with the `context` of its settings has its planes
 * worked out and its origin moved onto its near plane (`orthoPlanes`) before the engine camera is
 * written, so every pass sees the moved origin, the range and the framed point, the pose a trace
 * publishes among them; read with none, it keeps the planes it declares. `viewport` is the
 * picture's size in pixels, which the planes scale to. `writeEngineCamera` then rebuilds the view
 * by inverting the world matrix, the view-projection and the six frustum planes, once for the
 * whole frame.
 */
export function readCameraWorld(
  into: EngineCamera,
  camera: ViewCamera,
  /** Aspect ratio the view is drawn at, when it is not the one the camera declares: a capture
   *  renders the SAME camera aside, at the shape of the surface it writes into. */
  aspect = camera.aspect,
  context?: CutOptions,
  viewport?: readonly [number, number],
): EngineCamera {
  resolveCameraWorld(camera)
  copyMatrix4(into.world, camera.matrixWorld.elements)
  optics.fov = camera.fov
  optics.aspect = aspect
  optics.near = camera.near
  optics.far = camera.far
  optics.zoom = camera.zoom
  optics.orthographic = camera.orthographic
  into.viewSet = camera._viewSet ?? NO_VIEW_SET
  into.viewTarget.fill(0)
  if (context && camera.orthographic) orthoPlanes(into, camera, aspect, context, viewport)
  return writeEngineCamera(into, optics)
}

const poseTranslation = new Float64Array(3),
  poseRotation = new Float64Array(4),
  poseScale = new Float64Array(3)

/**
 * World pose that traces and diagnostics publish, read from the engine camera: the eye is
 * the translation of `world`, and the core decomposition yields the bits of `Matrix4.decompose`,
 * of which `getWorldQuaternion` is only the call. No view camera enters here: the published
 * pose is that of the drawn frame, ancestors included, because `readCameraWorld` resolved it first.
 */
export function enginePose(cam: EngineCamera) {
  decomposeMatrix4(cam.world, poseTranslation, poseRotation, poseScale)
  return {
    position: [cam.eye[0], cam.eye[1], cam.eye[2]],
    quaternion: [poseRotation[0], poseRotation[1], poseRotation[2], poseRotation[3]],
  }
}
/** The view a camera is, written into `view` — the partitions' streaming source (`../scene/drive/partitionFrame.ts`), the page workers' load order (`../geometry/work/host.ts`): where its eye stands in the world — the
 *  source's location the grids' ranges are read from — and where it looks, unit, its `-z`: the
 *  source's axis the cells are sorted by, weighed by their distance and their angle to it; and its
 *  up, unit, its `y`: where a view looking straight down heads. */
export function cameraView(
  camera: ViewCamera,
  view = { eye: new Float64Array(3), axis: new Float64Array(3), up: new Float64Array(3) },
) {
  const elements = resolveCameraWorld(camera).matrixWorld.elements
  view.eye[0] = elements[12]
  view.eye[1] = elements[13]
  view.eye[2] = elements[14]
  writeNormalizedVector3(view.axis, 0, -elements[8], -elements[9], -elements[10])
  writeNormalizedVector3(view.up, 0, elements[4], elements[5], elements[6])
  return view
}
