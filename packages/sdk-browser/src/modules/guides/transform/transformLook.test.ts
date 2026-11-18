// The optional parts of the handles, when asked: translucent squares and centre, shafts drawn as
// lines, the octahedron that moves on the view's plane, the rings of the screen and the half axis
// rings turned toward the camera.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Quaternion } from '../../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../../sdk-core/src/world/math/vector3.ts'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import { fixtureDrag } from '../../../camera/controls/controls.fixture.ts'
import { buildTransformHandles } from './transformHandles.ts'
import type { TransformStyle } from './transformStyle.ts'
import { hover, near, rig, unit } from './transform.fixture.ts'
import { families } from '../../../session/host/families.ts'
import { GUIDE_INSTANCE_FLOATS } from '../guidePack.ts'
// The packing a pass uploads is the guides' code, a family on demand (`packGroup`): loaded as a
// frame that shows a guide loads it.
await families.guides.load()

test('the plane squares and the centre at the opacity asked: blended, opaque again while lit', () => {
  const { surface, camera, gizmo, guides } = rig(
    { x: 0, y: 0, z: 0 },
    { planeOpacity: 0.5, centerOpacity: 0.25 },
  )
  gizmo.attach(object.mesh(geometry.box(1, 1, 1)))
  const packed = guides.pack(true, camera)
  assert.ok(packed.opaque < packed.corners, 'the squares drawn translucent, after the rest')
  // The square facing z, 25 px right of and above the centre (`transformHandles.test.ts`).
  const square = gizmo.handles.children[0]!.children[8] as Mesh
  const glass = square.material as Material
  assert.deepEqual([glass.opacity, glass.transparent], [0.5, true])
  hover(surface, 225, 175)
  assert.deepEqual([glass.opacity, glass.transparent], [1, false], 'lit: opaque')
  hover(surface, 10, 10)
  assert.deepEqual([glass.opacity, glass.transparent], [0.5, true], 'its own again')
  const parts = buildTransformHandles({ centerOpacity: 0.25 })
  assert.equal(parts.materials.xyz.opacity, 0.25, 'the centre')
  assert.equal(parts.materials.x.opacity, 1, 'an axis stays opaque')
  for (const style of [{ planeOpacity: 0 }, { centerOpacity: 1.5 }, { planeOpacity: Number.NaN }])
    assert.throws(() => buildTransformHandles(style), { code: 'INVALID_TRANSFORM_HANDLES' })
})

test('shafts drawn as lines as wide as asked, taken as wide as they are drawn', () => {
  const { surface, camera, gizmo, guides, xArrow } = rig({ x: 0, y: 0, z: 0 }, { stemWidth: 1.5 })
  const box = object.mesh(geometry.box(1, 1, 1))
  gizmo.attach(box)
  assert.equal(xArrow().primitive, 'lineSegments', 'a line, not a cylinder')
  const packed = guides.pack(true, camera)
  assert.equal(packed.count, 3, 'one segment a shaft')
  assert.equal(packed.data[GUIDE_INSTANCE_FLOATS - 1], 1.5, 'its width in CSS pixels')
  // On the x shaft, 2 px above its line: taken.
  fixtureDrag(surface, 40, 0, { clientX: 243, clientY: 198 })
  assert.ok(near(box.position.x, 40 * unit), `${box.position.x}`)
  assert.throws(() => buildTransformHandles({ stemWidth: 0 }), {
    code: 'INVALID_TRANSFORM_HANDLES',
  })
})

test('the octahedron at the centre moves the object on the plane facing the view', () => {
  const { surface, camera, gizmo } = rig({ x: 0, y: 0, z: 0 }, { centerMove: true })
  // Seen from a corner: the arrows leave the centre to the octahedron.
  camera.position.set(6, 6, 6)
  camera.lookAt(0, 0, 0)
  const box = object.mesh(geometry.box(1, 1, 1))
  gizmo.attach(box)
  fixtureDrag(surface, 40, 0, { clientX: 200, clientY: 200 })
  const moved = box.position.clone()
  const ahead = camera.getWorldDirection(new Vector3())
  assert.ok(moved.length() > 0.5, `moved ${moved.length()}`)
  assert.ok(Math.abs(moved.dot(ahead)) < 1e-9, 'on the plane facing the view')
  const none = rig({ x: 0, y: 0, z: 0 })
  none.camera.position.set(6, 6, 6)
  none.camera.lookAt(0, 0, 0)
  const still = object.mesh(geometry.box(1, 1, 1))
  none.gizmo.attach(still)
  fixtureDrag(none.surface, 40, 0, { clientX: 200, clientY: 200 })
  const along = still.position.toArray().filter((at) => at !== 0)
  assert.equal(along.length, 1, 'none by default: an arrow there, along its axis alone')
})

/** The world direction a ring built around `+z` faces, as `mesh` stands now. */
const facingOf = (mesh: Mesh) => {
  mesh.updateWorldMatrix(true, false)
  return new Vector3(0, 0, 1).applyQuaternion(mesh.getWorldQuaternion(new Quaternion()))
}

test('the rings of the screen face the camera, the outer one turning the object about the view', () => {
  const { surface, camera, gizmo, guides, frame } = rig({ x: 0, y: 0, z: 0 }, { screenRings: true })
  const box = object.mesh(geometry.box(1, 1, 1))
  gizmo.setMode('rotate').attach(box)
  const rings = gizmo.handles.children.slice(3) as Mesh[]
  assert.equal(rings.length, 2, 'the free ring and the outer one, beside the mode groups')
  /** The farthest a corner of the outer ring's guide — past the axis rings — stands off z = 0. */
  const drawnDepth = () => {
    const { faces, corners } = guides.pack(true, camera)
    const reach = gizmo.handles.scale.x
    let deepest = 0
    for (let k = 0; k < corners; k++) {
      const [x, y, z] = [0, 1, 2].map((c) => faces[k * 4 + c]!)
      if (Math.hypot(x!, y!, z!) > 1.3 * reach) deepest = Math.max(deepest, Math.abs(z!))
    }
    return deepest
  }
  camera.position.set(0, 6, 8)
  camera.lookAt(0, 0, 0)
  frame()
  const back = new Vector3(0, 0, 1).applyQuaternion(camera.quaternion)
  for (const ring of rings) assert.ok(facingOf(ring).distanceTo(back) < 1e-9, 'facing the camera')
  assert.ok(drawnDepth() > 1, `their guides drawn where they turned: ${drawnDepth()}`)
  // Seen down -z again: the outer ring 150 px right of the centre, dragged to 150 px above it.
  camera.position.set(0, 0, 10)
  camera.lookAt(0, 0, 0)
  frame()
  const press = { pointerId: 1, button: 0, clientX: 350, clientY: 200 }
  surface.fire('pointerdown', press)
  surface.fire('pointermove', { ...press, clientX: 200, clientY: 50 })
  surface.fire('pointerup', { ...press, clientX: 200, clientY: 50 })
  const x = new Vector3(1, 0, 0).applyQuaternion(box.quaternion)
  assert.ok(x.distanceTo(new Vector3(0, 1, 0)) < 1e-6, `its x turned to the top: ${x.toArray()}`)
})

test('each axis ring drawn as its half facing the eye, whole while the view looks down its axis', () => {
  const style: TransformStyle = { halfRings: true }
  const { camera, gizmo, frame } = rig({ x: 0, y: 0, z: 0 }, style)
  gizmo.setMode('rotate').attach(object.mesh(geometry.box(1, 1, 1)))
  const [half, whole] = gizmo.handles.children.slice(3, 5) as Mesh[]
  /** The farthest the x half ring reaches away from the camera, along the view. */
  const reach = () => {
    half!.updateWorldMatrix(true, false)
    const p = half!.geometry.attributes.position!
    const ahead = camera.getWorldDirection(new Vector3())
    let far = -Infinity
    for (let i = 0; i < p.count; i++)
      far = Math.max(
        far,
        new Vector3(p.getComponent(i, 0), p.getComponent(i, 1), p.getComponent(i, 2))
          .applyMatrix4(half!.matrixWorld)
          .dot(ahead),
      )
    return far
  }
  assert.ok(reach() < 0.2, `the half nearer the camera: ${reach()}`)
  assert.deepEqual([half!.visible, whole!.visible], [true, false])
  camera.position.set(10, 0, 0)
  camera.lookAt(0, 0, 0)
  frame()
  assert.deepEqual([half!.visible, whole!.visible], [false, true], 'down the x axis: whole')
  camera.position.set(0, 3, 10)
  camera.lookAt(0, 0, 0)
  frame()
  assert.ok(reach() < 0.2 && half!.visible, 'turned toward the camera as it moves')
  assert.equal(buildTransformHandles({}).turning.length, 0, 'whole rings by default')
})

test('the handles’ new flags are refused when they are no boolean, the tolerance when no distance', () => {
  for (const style of [
    { screenRings: 1 },
    { halfRings: 'yes' },
    { centerMove: 0 },
    { pickTolerance: -1 },
  ])
    assert.throws(() => buildTransformHandles(style as unknown as TransformStyle), {
      code: 'INVALID_TRANSFORM_HANDLES',
    })
})
