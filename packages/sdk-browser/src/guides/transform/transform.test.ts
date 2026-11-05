import { DEG2RAD, HALF_PI } from '../../../../math/src/constants.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { Group, Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { createOrbitCameraControls } from '../../camera/controls/orbitControls.ts'
import { fixtureDrag, fixtureSurface } from '../../camera/controls/controls.fixture.ts'
import { createGuideSet } from '../guideSet.ts'
import { createTransformControls, type TransformControlsOptions } from './transform.ts'

/**
 * A 400 px square canvas seen by a 50° camera ten units in front of `at`, an orbit on it, and the
 * world's guides the handles are drawn as. The scene holds the objects the test moves: the
 * handles are never in it.
 */
function rig(at: { x: number; y: number; z: number }, options?: TransformControlsOptions) {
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

/** The colour the x arrow wears now. */
const colourOf = (mesh: Mesh) => (mesh.material as Material).color.getHex()

/** The pointer moved over `(x, y)`. */
const hover = (surface: ReturnType<typeof rig>['surface'], x: number, y: number) =>
  surface.fire('pointermove', { pointerId: 1, button: 0, clientX: x, clientY: y })
/** World units per canvas pixel on the plane ten units ahead. */
const unit = (2 * 10 * Math.tan(25 * DEG2RAD)) / 400

test('dragging an arrow moves the object and keeps the orbit still; beside it, the orbit turns', () => {
  const { surface, camera, scene, gizmo, guides } = rig({ x: 0, y: 0, z: 0 })
  const box = object.mesh(geometry.box(1, 1, 1))
  scene.add(box)
  const events: string[] = []
  for (const type of ['dragStart', 'change', 'dragEnd'] as const)
    gizmo.addEventListener(type, () => events.push(type))
  gizmo.attach(box)
  assert.equal(gizmo.handles.parent, null, 'the handles are never in the scene')
  assert.ok(guides.pack(true).corners > 0, 'drawn as faces of the foreground')
  assert.equal(guides.pack().corners + guides.pack().count, 0, 'none in the scene’s layer')
  // The x arrow's shaft crosses the canvas at 243 px: one world unit right of the centre.
  fixtureDrag(surface, 40, 0, { clientX: 243, clientY: 200 })
  assert.ok(Math.abs(box.position.x - 40 * unit) < 1e-9, 'the box followed the pointer')
  assert.deepEqual(camera.position.toArray(), [0, 0, 10], 'the orbit never heard the press')
  assert.deepEqual(events, ['dragStart', 'change', 'dragEnd'])
  gizmo.snap.translate = 0.5
  fixtureDrag(surface, 30, 0, { clientX: 243 + 40, clientY: 200 })
  assert.ok(Math.abs(box.position.x - 40 * unit - 0.5) < 1e-9, 'snapped to half a unit')
  fixtureDrag(surface, 40, 0, { clientX: 100, clientY: 100 })
  assert.notDeepEqual(camera.position.toArray(), [0, 0, 10], 'a press beside turns the camera')
  gizmo.dispose()
  assert.equal(guides.vertexCount, 0, 'the handles are drawn no more')
})

test('a handle inside or behind an object is still taken: the handles win before the world', () => {
  const { surface, camera, scene, gizmo } = rig({ x: 0, y: 0, z: 0 })
  const box = object.mesh(geometry.box(1, 1, 1)),
    wall = object.mesh(geometry.box(4, 4, 0.1))
  wall.position.set(0, 0, 3)
  scene.add(box, wall)
  gizmo.attach(box)
  fixtureDrag(surface, 40, 0, { clientX: 243, clientY: 200 })
  assert.ok(Math.abs(box.position.x - 40 * unit) < 1e-9, 'the arrow behind the wall was dragged')
  assert.deepEqual(camera.position.toArray(), [0, 0, 10], 'the orbit never heard the press')
})

test('a child under a moved, turned and scaled parent moves in the world as the handle shows', () => {
  const { surface, scene, gizmo } = rig({ x: 5, y: 0, z: 0 })
  const parent = new Object3D(),
    child = object.mesh(geometry.box(1, 1, 1))
  parent.position.set(5, 0, 0)
  parent.rotation.y = HALF_PI
  parent.scale.set(2, 2, 2)
  parent.add(child)
  scene.add(parent)
  gizmo.attach(child)
  fixtureDrag(surface, 40, 0, { clientX: 264, clientY: 200 })
  const at = child.getWorldPosition(new Vector3())
  assert.ok(Math.abs(at.x - 5 - 40 * unit) < 1e-9 && Math.abs(at.y) < 1e-9 && Math.abs(at.z) < 1e-9)
})

test('attaching another object during a drag ends the drag: dragEnd, and the old object rests', () => {
  const { surface, scene, gizmo } = rig({ x: 0, y: 0, z: 0 })
  const first = object.mesh(geometry.box(1, 1, 1)),
    second = object.mesh(geometry.box(1, 1, 1))
  scene.add(first, second)
  const events: string[] = []
  gizmo.addEventListener('dragEnd', () => events.push('dragEnd'))
  gizmo.attach(first)
  const press = { pointerId: 1, button: 0, clientX: 243, clientY: 200 }
  surface.fire('pointerdown', press)
  assert.equal(gizmo.dragging, true)
  gizmo.attach(second)
  assert.deepEqual(events, ['dragEnd'])
  assert.equal(gizmo.dragging, false)
  surface.fire('pointermove', { ...press, clientX: 283 })
  assert.deepEqual([first.position.x, second.position.x], [0, 0], 'no drag carried over')
})

test('the handle under the pointer is lit, picked again when the view moves beneath it', () => {
  const { surface, camera, scene, gizmo, guides, xArrow, frame } = rig({ x: 0, y: 0, z: 0 })
  const box = object.mesh(geometry.box(1, 1, 1))
  scene.add(box)
  gizmo.attach(box)
  const shown = guides.pack(true)
  hover(surface, 243, 200)
  assert.equal(colourOf(xArrow()), 0xffff00, 'lit')
  assert.notEqual(guides.pack(true), shown, 'drawn again in its new colour')
  // The orbit's damping, or the page, turns the view: the arrow leaves the pointer.
  camera.position.set(3, 0, 10)
  frame()
  assert.equal(colourOf(xArrow()), 0xff0000, 'its own colour back')
  fixtureDrag(surface, 40, 0, { clientX: 243, clientY: 200 })
  assert.equal(box.position.x, 0, 'the arrow no longer under the pointer is not grabbed')
})

test('in an orthographic view, the axis pointing at the camera and the rings seen edge on are not drawn', () => {
  const { gizmo, guides, frame } = rig({ x: 0, y: 0, z: 0 })
  const ortho = new Camera('orthographic', { top: 5, bottom: -5, left: -5, right: 5 })
  ortho.position.set(0, 0, 10)
  const surface = fixtureSurface(400)
  const seen = createTransformControls({
    canvas: surface.element as HTMLCanvasElement,
    camera: ortho,
    guides,
    onFrame: () => () => {},
  })
  gizmo.dispose()
  frame()
  seen.attach(object.mesh(geometry.box(1, 1, 1)))
  const shown = (mode: number) =>
    (seen.handles.children[mode].children as Mesh[]).map((m) => m.visible)
  // Translate: x shaft, x tip, square facing x, y shaft, y tip, square facing y, z shaft, z tip,
  // square facing z (`transformHandles.ts`).
  assert.deepEqual(shown(0), [true, true, false, true, true, false, false, false, true])
  seen.setMode('rotate')
  assert.deepEqual(shown(1), [false, false, true], 'only the ring around the view axis')
  // The ring around x, seen edge on, would cross the pointer 50 px above the centre: no handle.
  const events: string[] = []
  seen.addEventListener('dragStart', () => events.push('dragStart'))
  fixtureDrag(surface, 0, 40, { clientX: 200, clientY: 150 })
  assert.deepEqual(events, [])
  // The ring around the view axis is taken, 100 px above the centre.
  fixtureDrag(surface, 40, 0, { clientX: 200, clientY: 100 })
  assert.deepEqual(events, ['dragStart'])
})

test('the handles wear the colours and the thickness asked', () => {
  const { gizmo, xArrow } = rig(
    { x: 0, y: 0, z: 0 },
    { thickness: 2, colors: { x: '#336699', active: '#ffffff' } },
  )
  gizmo.attach(object.mesh(geometry.box(1, 1, 1)))
  assert.equal(colourOf(xArrow()), 0x336699)
  // The shaft, built along y: its corners' distance to its axis.
  const p = xArrow().geometry.attributes.position!
  let radius = 0
  for (let i = 0; i < p.count; i++)
    radius = Math.max(radius, Math.hypot(p.getComponent(i, 0), p.getComponent(i, 2)))
  assert.ok(Math.abs(radius - 0.08) < 1e-6, 'twice the default shaft')
})

test('handles the view moves after a frame ask for the next one: drawn where they stand, not a pose behind', () => {
  const { camera, gizmo, guides, frame, asked } = rig({ x: 0, y: 0, z: 0 })
  gizmo.attach(object.mesh(geometry.box(1, 1, 1)))
  frame()
  const before = asked.frames,
    anchor = [...guides.pack(true).anchor]
  frame()
  assert.equal(asked.frames, before, 'a still view asks nothing')
  // Farther: the handles grow to keep their screen size.
  camera.position.set(0, 0, 20)
  frame()
  assert.equal(asked.frames, before + 1, 'their new size asks a frame')
  assert.deepEqual([...guides.pack(true).anchor], anchor, 'drawn at the object')
  assert.notEqual(guides.pack(true).faces[0], 0)
})

test('the handle lit goes out once the handles leave their object', () => {
  const { surface, gizmo, xArrow } = rig({ x: 0, y: 0, z: 0 })
  gizmo.attach(object.mesh(geometry.box(1, 1, 1)))
  hover(surface, 243, 200)
  assert.equal(colourOf(xArrow()), 0xffff00)
  gizmo.detach()
  assert.equal(colourOf(xArrow()), 0xff0000)
})
