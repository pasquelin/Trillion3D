import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { ResolvedPlanarReflection } from '../../../../sdk-core/src/scene/planarReflection/contracts.ts'
import { FAR_PLANE_SLOT } from '../../../../math/src/geometry/frustum/frustum.ts'
import {
  createEngineCamera,
  writeEngineCamera,
  type EngineCamera,
} from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  mirroredCameraMatrix,
  planarBoxInFrustum,
  planarPlane,
  planeDistance,
  widenedField,
  type PlanarPlane,
} from './mirror.ts'

/** What a mirrored view shows: the six planes of its frustum, the near one the mirror's own plane —
 *  what lies behind it is not drawn —, and the objects the reflection leaves out. */
export interface MirrorSight {
  planes: Float64Array
  hidden: readonly Object3D[]
}

/** The plane of the near side, after the far one (`writeEngineCamera`). */
const NEAR_AT = 4 * (FAR_PLANE_SLOT + 1)

const NOTHING_HIDDEN: readonly Object3D[] = []

/** What each session reads its mirrors with, rewritten by each read. */
const sights = new WeakMap<WebgpuPagesRuntime, ReturnType<typeof createSight>>()

function createSight() {
  const eye = createEngineCamera()
  return {
    eye,
    optics: { fov: 0, aspect: 1, near: 0, far: Infinity, zoom: 1, orthographic: null },
    /** The plane of each reflection: the store holds a new object when one changed. */
    planeOf: new WeakMap<ResolvedPlanarReflection, PlanarPlane>(),
    seen: { planes: eye.planes, hidden: NOTHING_HIDDEN } as MirrorSight,
  }
}

/** Whether the viewer `main` faces `plane` and the reflection's box meets its frustum: a mirrored
 *  view is drawn there alone, and from a perspective camera only. */
export const mirrorInView = (plane: PlanarPlane, main: EngineCamera) =>
  main.perspective !== 0 &&
  planeDistance(plane, main.eye[0], main.eye[1], main.eye[2]) > 0 &&
  planarBoxInFrustum(plane, main.planes)

/**
 * What the scene's mirror number `at` shows of it from the main view `main`: null for a mirror that
 * view does not see, undefined past the last one. Read from the store as it stands, no image needed,
 * and into what the session holds: valid until the next read, nothing made by one but a mirror's
 * plane, once.
 */
export function mirrorSight(rt: WebgpuPagesRuntime, at: number, main: EngineCamera) {
  const reflection = rt.context.scenePlanarReflection?.values[at]
  if (!reflection) return undefined
  let sight = sights.get(rt)
  if (!sight) sights.set(rt, (sight = createSight()))
  const { eye, optics, planeOf, seen } = sight
  let plane = planeOf.get(reflection)
  if (!plane) planeOf.set(reflection, (plane = planarPlane(reflection)))
  if (!mirrorInView(plane, main)) return null
  mirroredCameraMatrix(eye.world, main.world, plane)
  optics.fov = widenedField(main.projection, main.aspect, reflection.extraFov)
  optics.aspect = main.aspect
  optics.near = main.near
  const { planes } = writeEngineCamera(eye, optics)
  for (let axis = 0; axis < 3; axis++) planes[NEAR_AT + axis] = plane.normal[axis]
  planes[NEAR_AT + 3] = -plane.w
  seen.planes = planes
  seen.hidden = reflection.hidden
  return seen
}
