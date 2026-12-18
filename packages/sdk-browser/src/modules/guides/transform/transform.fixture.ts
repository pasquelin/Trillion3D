// The rig the transform control's tests share: a canvas, a camera ten units in front of the
// handles, an orbit, and the world's guides they are drawn as.
import { DEG2RAD } from '../../../../../math/src/constants.ts'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { Group } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import { createOrbitCameraControls } from '../../../camera/controls/orbitControls.ts'
import { fixtureSurface } from '../../../camera/controls/controls.fixture.ts'
import { createGuideSet } from '../guideSet.ts'
import { createTransformControls, type TransformControlsOptions } from './transform.ts'
import type { TransformMode } from './transformMath.ts'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { families } from '../../../session/host/families.ts'

// The control's body is a family fetched by the first control (`transformCode.ts`): fetched before
// any test, every control the rig makes has its body at once, as on a page that made one before.
await families.transformControls.load()

/**
 * A 400 px square canvas seen by a 50° camera ten units in front of `at`, an orbit on it, and the
 * world's guides the handles are drawn as. The scene holds the objects the test moves: the
 * handles are never in it.
 */
export function rig(at: { x: number; y: number; z: number }, options?: TransformControlsOptions) {
  const surface = fixtureSurface(400)
  const camera = new Camera('perspective', { fov: 50 })
  camera.position.set(at.x, at.y, at.z + 10)
  const orbit = createOrbitCameraControls(camera, surface.element)
  orbit.target.set(at.x, at.y, at.z)
  const scene = new Group()
  const canvas = surface.element as HTMLCanvasElement
  /** The frames the guides asked for (`world.invalidate`). */
  const asked = { frames: 0 }
  const guides = createGuideSet(() => asked.frames++)
  /** The hook run after each frame the world draws (`host.onFrame`). */
  let drawn = () => {}
  const onFrame = (hook: () => void) => ((drawn = hook), () => {})
  const gizmo = createTransformControls({ canvas, camera, guides, onFrame }, options)
  /** The x arrow's shaft: the translate group's first part (`transformHandles.ts`). */
  const xArrow = () => gizmo.handles.children[0].children[0] as Mesh
  const frame = () => drawn()
  return { surface, camera, orbit, scene, gizmo, guides, xArrow, frame, asked }
}

/** The rig at the origin (`rig`, `options`) holding a unit box there, attached in `mode` (the
 *  control's own unless given). */
export function riggedBox(options?: TransformControlsOptions, mode?: TransformMode) {
  const rigged = rig({ x: 0, y: 0, z: 0 }, options)
  const box = object.mesh(geometry.box(1, 1, 1))
  if (mode) rigged.gizmo.setMode(mode)
  rigged.gizmo.attach(box)
  return { ...rigged, box }
}

/** The colour the x arrow wears now. */
export const colourOf = (mesh: Mesh) => (mesh.material as Material).color.getHex()

/** The pointer moved over `(x, y)`. */
export const hover = (surface: ReturnType<typeof rig>['surface'], x: number, y: number) =>
  surface.fire('pointermove', { pointerId: 1, button: 0, clientX: x, clientY: y })
/** World units per canvas pixel on the plane ten units ahead. */
export const unit = (2 * 10 * Math.tan(25 * DEG2RAD)) / 400

/** How far `mesh` reaches along `axis` of its own frame. */
export const extent = (mesh: Mesh, axis: 'x' | 'y' | 'z') => {
  const { min, max } = mesh.geometry.computeBoundingBox()
  return max[axis] - min[axis]
}

/** The widest `mesh` reaches from the axis it is built along (`y`). */
export const radius = (mesh: Mesh) => {
  const p = mesh.geometry.attributes.position!
  let widest = 0
  for (let i = 0; i < p.count; i++)
    widest = Math.max(widest, Math.hypot(p.getComponent(i, 0), p.getComponent(i, 2)))
  return widest
}

/** `a` and `b` equal but for rounding. */
export const near = (a: number, b: number) => Math.abs(a - b) < 1e-6
