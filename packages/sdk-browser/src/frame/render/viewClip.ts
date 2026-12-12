import type { EngineCamera } from '../../camera/engineCamera.ts'
import { readCutSetting as cutSetting } from '../../../../sdk-core/src/contracts/cutOptions.ts'
import { hasClipPlane, NO_CLIP_PLANE } from '../../../../sdk-core/src/contracts/viewOptions.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { copyVector3, copyVector4 } from '../../../../math/src/vector/vector.ts'
import type { Clipping } from '../../gpu/core/clipDistances.ts'
import { CLIP_PLANE_RASTER, CLIP_PLANE_RESTING } from '../../geometry/dag/shader/viewsWgsl.ts'
import { VIEW_ROLE } from '../../diagnostic/why/names.ts'

/**
 * HOW THE DRAWN VIEW CUTS AT ITS PLANE, for every pass that draws geometry beside the cut: as the
 * session's programs do where the project switch is on (`cutClipPlane`, read once when the session
 * opens, `WebgpuPagesSetup.clipping`); without it, a planar mirror's view alone, the device's way
 * (`WebgpuPagesSetup.planeClipping`, as its blends and particles cut), its programs made apart for it; any
 * other view not at all. None for no device.
 */
export function viewClipping(
  rt: Pick<WebgpuPagesRuntime, 'setup' | 'views' | 'gpu'>,
): Clipping | undefined {
  return inMirrorView(rt)
    ? rt.setup.planeClipping
    : rt.setup.clipping
}

/** Whether the drawn view is a planar mirror's. */
const inMirrorView = (rt: Pick<WebgpuPagesRuntime, 'views'>) =>
  rt.views.active.role === VIEW_ROLE.planarReflection

/** Whether the drawn view clips: it cuts at its plane (`viewClipping`) and its camera has one
 *  (`Camera.clipPlane`, `../../../../sdk-core/src/contracts/viewOptions.ts`). A view that does not
 *  clip holds a zero plane, which the programs made to clip keep whole. */
function viewClips(rt: WebgpuPagesRuntime, cam: EngineCamera) {
  return viewHasPlane(cam) && !!viewClipping(rt)
}

/** Whether the view's camera has a plane (`Camera.clipPlane`). */
function viewHasPlane(cam: EngineCamera) {
  // A stand-in camera no frame entry made (a bench's) carries no set, hence no plane.
  const set = cam.viewSet as EngineCamera['viewSet'] | undefined
  return !!set && hasClipPlane(set.clipPlane)
}

/** Whether the drawn view's cut culls by its plane: as the host says (`cutClipPlaneCulling`), but in a planar mirror's
 *  view, which always does — its slab, under its plane, would fill its image (`CLIP_PLANE_RESTING`). */
export const planeCullOn = (rt: Pick<WebgpuPagesRuntime, 'views' | 'context'>) =>
  inMirrorView(rt) || cutSetting(rt, 'cutClipPlaneCulling')

/** Whether the cut culls by the view's plane (`planeCullOn`) while it clips: the cut's cull then
 *  hands a cluster that reaches behind it to the hardware raster
 *  (`../../geometry/dag/shader/clipPlaneWgsl.ts`, `straddlesClipPlane`, `clipRoute`). */
export const viewClipRoutes = (rt: WebgpuPagesRuntime, cam: EngineCamera) =>
  viewClips(rt, cam) && planeCullOn(rt)

/** What the drawn view does with its plane beside the cut's cull (the block's `clipFlags`,
 *  `../../geometry/dag/shader/viewsWgsl.ts`): what straddles it goes to the hardware raster where its raster cuts at it
 *  (`viewClipRoutes`, `CLIP_PLANE_RASTER`); a planar mirror's view culls what rests on it too, within a millimetre
 *  (`CLIP_PLANE_RESTING`) — the slab whose top is its plane —, any other view what lies wholly behind it alone: a
 *  section's face lying on its plane is drawn. */
export const viewClipFlags = (rt: WebgpuPagesRuntime, cam: EngineCamera) =>
  (viewClipRoutes(rt, cam) ? CLIP_PLANE_RASTER : 0) |
  (inMirrorView(rt) ? CLIP_PLANE_RESTING : 0)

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
 *  (`cutViewSet.ts`): a view that does not clip neither cuts nor culls by its plane. Four zeros for a view that
 *  does not clip; returns whether it clips. */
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
