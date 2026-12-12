import type { EngineCamera } from '../../camera/engineCamera.ts'
import { readCutSetting as cutSetting } from '../../../../sdk-core/src/contracts/cutOptions.ts'
import { hasClipPlane, NO_CLIP_PLANE } from '../../../../sdk-core/src/contracts/viewOptions.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { copyVector3, copyVector4 } from '../../../../math/src/vector/vector.ts'
import { planeProgramsClipping, type Clipping } from '../../gpu/core/clipDistances.ts'
import { CLIP_PLANE_RASTER, CLIP_PLANE_RESTING } from '../../geometry/dag/shader/viewsWgsl.ts'
import { VIEW_ROLE } from '../../diagnostic/why/names.ts'

/**
 * HOW THE DRAWN VIEW CUTS AT ITS PLANE, for every pass that draws geometry beside the cut: as the
 * session's programs do where the project switch is on (`cutClipPlane`, read once when the session
 * opens, `WebgpuPagesSetup.clipping`); without it, a planar mirror's view alone, the device's way
 * (`planeProgramsClipping`, as its blends and particles cut), its programs made apart for it; any
 * other view not at all. None for no device.
 */
export function viewClipping(
  rt: Pick<WebgpuPagesRuntime, 'setup' | 'views' | 'gpu'>,
): Clipping | undefined {
  return rt.views.active.role === VIEW_ROLE.planarReflection
    ? planeProgramsClipping(rt.setup.clipping, rt.gpu.device)
    : rt.setup.clipping
}

/** Whether the drawn view clips: it cuts at its plane (`viewClipping`) and its camera has one
 *  (`Camera.clipPlane`, `../../../../sdk-core/src/contracts/viewOptions.ts`). A view that does not
 *  clip holds a zero plane, which the programs made to clip keep whole. */
function viewClips(rt: WebgpuPagesRuntime, cam: EngineCamera) {
  return viewHasPlane(cam) && !!viewClipping(rt)
}

/** Whether the view's camera has a plane (`Camera.clipPlane`), whatever the project switch: what its cut culls by. */
function viewHasPlane(cam: EngineCamera) {
  // A stand-in camera no frame entry made (a bench's) carries no set, hence no plane.
  const set = cam.viewSet as EngineCamera['viewSet'] | undefined
  return !!set && hasClipPlane(set.clipPlane)
}

/** Whether the cut culls by the view's plane (`cutClipPlaneCulling`) while it clips: the cut's cull then
 *  hands a cluster that reaches behind it to the hardware raster
 *  (`../../geometry/dag/shader/clipPlaneWgsl.ts`, `straddlesClipPlane`, `clipRoute`). */
export const viewClipRoutes = (rt: WebgpuPagesRuntime, cam: EngineCamera) =>
  viewClips(rt, cam) && cutSetting(rt, 'cutClipPlaneCulling')

/** What the drawn view does with its plane beside the cut's cull (the block's `clipFlags`,
 *  `../../geometry/dag/shader/viewsWgsl.ts`): what straddles it goes to the hardware raster where its raster cuts at it
 *  (`viewClipRoutes`, `CLIP_PLANE_RASTER`); a planar mirror's view culls what rests on it too, within a millimetre
 *  (`CLIP_PLANE_RESTING`) — the slab whose top is its plane —, any other view what lies wholly behind it alone: a
 *  section's face lying on its plane is drawn. */
export const viewClipFlags = (rt: WebgpuPagesRuntime, cam: EngineCamera) =>
  (viewClipRoutes(rt, cam) ? CLIP_PLANE_RASTER : 0) |
  (rt.views.active.role === VIEW_ROLE.planarReflection ? CLIP_PLANE_RESTING : 0)

/**
 * The view's plane written as four words at `at` of `out`, in the world, for a shader that keeps
 * what `dot(xyz, p) + w` leaves at least 0: the unit normal, then the offset the other way round
 * (`ClipPlaneValues` keeps `n · p - w`). Four zeros for a view that does not clip (`clips`, by default whether it
 * does): a shader then clips nothing, a distance of zero being kept. Returns whether the view clips.
 */
export function writeViewClipPlane(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  out: { [index: number]: number },
  at: number,
  clips = viewClips(rt, cam),
) {
  const plane = clips ? cam.viewSet.clipPlane : NO_CLIP_PLANE
  copyVector3(out, plane, at)
  out[at + 3] = 0 - plane[3]
  return clips
}

/** The view's plane as `writeViewClipPlane` writes it, in a scratch the caller reads at once: for a
 *  draw that takes its plane whole (`../../modules/particles/gpu/webgpuParticleDraw.ts`). */
const scratch = new Float64Array(4)
export function viewClipPlane(rt: WebgpuPagesRuntime, cam: EngineCamera): ArrayLike<number> {
  writeViewClipPlane(rt, cam, scratch, 0)
  return scratch
}

/** The view's plane at `at` of `out` with the offset taken to the eye (`cam.eye`) — `dot(normal,
 *  eye)` added to the offset `writeViewClipPlane` writes, in double precision, so that a reader
 *  measures from the eye whatever the distance to the world's origin: the fog's
 *  (`../../lighting/fog/viewSlots.ts`) and the cut's, whose frame the eye is the origin of
 *  (`cutViewSet.ts`). Four zeros for a view that does not clip; returns whether it clips. */
export function writeViewClipPlaneAtEye(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  out: { [index: number]: number },
  at: number,
  clips = viewClips(rt, cam),
) {
  // In double precision whatever `out` holds, rounded once on the way out.
  writeViewClipPlane(rt, cam, scratch, 0, clips)
  const { eye } = cam
  scratch[3] += scratch[0] * eye[0] + scratch[1] * eye[1] + scratch[2] * eye[2]
  copyVector4(out, scratch, at)
  return clips
}

/** The plane the view's cut culls by, as `writeViewClipPlaneAtEye` writes it, written wherever the camera has one, the
 *  project switch on or off: a planar mirror's view culls what lies under its plane even where the raster cuts nothing
 *  (`../../geometry/dag/shader/clipPlaneWgsl.ts`). Returns whether the view has a plane. */
export const writeCutPlaneAtEye = (
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  out: { [index: number]: number },
  at: number,
) => writeViewClipPlaneAtEye(rt, cam, out, at, viewHasPlane(cam))
