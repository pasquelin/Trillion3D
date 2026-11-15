// The handle under the pointer, and within a few pixels of it: Unreal reads its hit proxies over a
// square around the pointer, so a thin shaft is taken a few pixels off, the nearest handle winning.
// The control picks as any caller picks a guide (`../guidePick.ts`), its own guides alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { fixtureDrag } from '../../../camera/controls/controls.fixture.ts'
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

test('the control picks its own guides alone: a guide of the page over a shaft leaves it the press', () => {
  const { surface, camera, guides, gizmo } = rig({ x: 0, y: 0, z: 0 })
  const box = object.mesh(geometry.box(1, 1, 1))
  gizmo.attach(box)
  // A line of the page's, in the foreground, across the x shaft halfway to the eye: nearer.
  guides.lines({ positions: [0.5, -1, 5, 0.5, 1, 5], width: 8, foreground: true })
  fixtureDrag(surface, 40, 0, { clientX: 243, clientY: 200 })
  assert.ok(near(box.position.x, 40 * unit), `${box.position.x}: the shaft dragged`)
  assert.equal(camera.position.x, 0, 'the orbit never heard the press')
})

test('a page clearing its guides leaves the control its handles: drawn, and pressed', () => {
  const { surface, camera, guides, gizmo } = rig({ x: 0, y: 0, z: 0 })
  const box = object.mesh(geometry.box(1, 1, 1))
  gizmo.attach(box)
  const handles = guides.vertexCount
  guides.lines({ positions: [0, 0, 0, 1, 1, 1] })
  guides.clear()
  assert.equal(guides.vertexCount, handles, 'the page’s line gone, the handles held')
  fixtureDrag(surface, 40, 0, { clientX: 243, clientY: 200 })
  assert.ok(near(box.position.x, 40 * unit), `${box.position.x}: the shaft dragged`)
  assert.equal(camera.position.x, 0, 'the orbit never heard the press')
})
