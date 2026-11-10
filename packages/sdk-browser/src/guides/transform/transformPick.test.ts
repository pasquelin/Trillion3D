// The handle under the pointer, and within a few pixels of it: Unreal reads its hit proxies over a
// square around the pointer, so a thin shaft is taken a few pixels off, the nearest handle winning.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { fixtureDrag } from '../../camera/controls/controls.fixture.ts'
import { createHandlePick, type PickView } from './transformPick.ts'
import type { TransformPart } from './transformHandles.ts'
import { near, rig, unit } from './transform.fixture.ts'

/** The x shaft dragged 40 px right from `y`, CSS pixels down the 400 px canvas: whether it moved
 *  the box, the orbit resting. */
function pressedBeside(y: number, pickTolerance?: number) {
  const { surface, camera, gizmo } = rig({ x: 0, y: 0, z: 0 }, { pickTolerance })
  const box = object.mesh(geometry.box(1, 1, 1))
  gizmo.attach(box)
  fixtureDrag(surface, 40, 0, { clientX: 243, clientY: y })
  return near(box.position.x, 40 * unit) && camera.position.x === 0
}

test('a press a few pixels beside a shaft takes it, as Unreal reads five pixels around the pointer', () => {
  // The x shaft is about 4 px thick each side of its axis, at y = 200.
  assert.equal(pressedBeside(193), true, '3 px off its side: taken')
  assert.equal(pressedBeside(188), false, '8 px off: the orbit turns')
  assert.equal(pressedBeside(193, 0), false, 'no tolerance: under the pointer alone')
  assert.equal(pressedBeside(186, 10), true, 'a tolerance of 10 px reaches 10 px off')
})

/** A camera ten units in front of the origin, a 400 px square view of it, parts in `root`. */
function scene() {
  const camera = new Camera('perspective', { fov: 50 })
  camera.position.set(0, 0, 10)
  const root = new Group()
  const view: PickView = { camera, aspect: 1, width: 400, height: 400, x: 0, y: 0 }
  /** The ray through `(x, y)` of the view, and the view read there. */
  const at = (x: number, y: number) => {
    Object.assign(view, { x, y })
    return camera.rayThrough((x / 400) * 2 - 1, 1 - (y / 400) * 2, 1, new Ray())
  }
  return { camera, root, view, at }
}

test('of two handles within reach the nearest is taken, never the first met', () => {
  const { root, view, at } = scene()
  // Two cubes a fifth of a unit wide, about 8.6 px: one at the centre, one 13 px right of it.
  const centre = object.mesh(geometry.box(0.2, 0.2, 0.2)),
    right = object.mesh(geometry.box(0.2, 0.2, 0.2))
  right.position.set(0.3, 0, 0)
  root.add(right, centre)
  const parts: TransformPart[] = [
    { mesh: right, handle: 'x', mode: 'translate' },
    { mesh: centre, handle: 'y', mode: 'translate' },
  ]
  const pick = createHandlePick(parts, root, 5, 1)
  assert.equal(pick(at(206, 200), 'translate', view), 'y', 'nearer the centre one')
  assert.equal(pick(at(207.6, 200), 'translate', view), 'x', 'nearer the right one')
  assert.equal(pick(at(240, 200), 'translate', view), null, 'neither within reach')
  assert.equal(pick(at(206, 200), 'translate'), null, 'with no view, under the pointer alone')
})

test('an orthographic view reads its pixels in its own box, off its eye', () => {
  const camera = new Camera('orthographic', { left: 0, right: 4, top: 2, bottom: -2 })
  camera.position.set(0, 0, 10)
  const root = new Group()
  // A cube a fifth of a unit wide at the box's centre: 20 px wide at the view's centre.
  const cube = object.mesh(geometry.box(0.2, 0.2, 0.2))
  cube.position.set(2, 0, 0)
  root.add(cube)
  const pick = createHandlePick([{ mesh: cube, handle: 'x', mode: 'translate' }], root, 5, 1)
  const view: PickView = { camera, aspect: 1, width: 400, height: 400, x: 213, y: 200 }
  const ray = camera.rayThrough(13 / 200, 0, 1, new Ray())
  assert.equal(pick(ray, 'translate', view), 'x', '3 px off its side: taken')
  Object.assign(view, { x: 220 })
  assert.equal(pick(camera.rayThrough(0.1, 0, 1, new Ray()), 'translate', view), null, '10 px off')
})

test('a line is taken as wide as it is drawn, before a face behind it', () => {
  const { root, view, at } = scene()
  const ends = Float32Array.of(-1, 0, 1, 1, 0, 1)
  const shape = new Geometry().setAttribute('position', new BufferAttribute(ends, 3))
  const line = new Mesh(shape, new Material('line'), 'lineSegments')
  const wall = object.mesh(geometry.box(2, 2, 0.1))
  root.add(line, wall)
  const parts: TransformPart[] = [
    { mesh: wall, handle: 'y', mode: 'translate' },
    { mesh: line, handle: 'x', mode: 'translate' },
  ]
  const pick = createHandlePick(parts, root, 0, 4)
  assert.equal(pick(at(230, 201), 'translate', view), 'x', 'within half its width, in front')
  assert.equal(pick(at(230, 204), 'translate', view), 'y', 'past it: the wall behind')
})

test('an overscanned view reads its pixels in the picture it draws: a press beside an off-centre handle takes it', () => {
  const { camera, root, view, at } = scene()
  camera.overscan = 0.3
  // A cube a fifth of a unit wide two units right: its right side drawn at about 270 px.
  const cube = object.mesh(geometry.box(0.2, 0.2, 0.2))
  cube.position.set(2, 0, 0)
  root.add(cube)
  const pick = createHandlePick([{ mesh: cube, handle: 'x', mode: 'translate' }], root, 5, 1)
  assert.equal(pick(at(273, 200), 'translate', view), 'x', '3 px off its side: taken')
  assert.equal(pick(at(282, 200), 'translate', view), null, '12 px off: not')
})
