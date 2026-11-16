// A transform control on one view of several: its handles drawn for its camera alone, the pointer
// read in its view's rectangle of the canvas and left alone outside it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { fixtureDrag, fixtureSurface } from '../../../camera/controls/controls.fixture.ts'
import { createGuideSet } from '../guideSet.ts'
import { createTransformControls, type TransformHost } from './transform.ts'
import { colourOf, hover, unit } from './transform.fixture.ts'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import { families } from '../../../session/host/families.ts'
// The packing a pass uploads is the guides' code, a family on demand (`packGroup`): loaded as a
// frame that shows a guide loads it.
await families.guides.load()

/** A 400 px canvas, a 50° camera ten units in front of the origin, and a control whose host's
 *  camera and viewport the test reads through `looking` and `viewport`. */
function viewRig(viewport?: TransformHost['viewport']) {
  const surface = fixtureSurface(400)
  const first = new Camera('perspective', { fov: 50 })
  first.position.set(0, 0, 10)
  const guides = createGuideSet()
  let drawn = () => {}
  const view = { looking: first }
  const host: TransformHost = {
    canvas: surface.element as HTMLCanvasElement,
    get camera() {
      return view.looking
    },
    guides,
    onFrame: (hook) => ((drawn = hook), () => {}),
    viewport,
  }
  const gizmo = createTransformControls(host)
  const xArrow = () => gizmo.handles.children[0].children[0] as Mesh
  return { surface, first, guides, view, gizmo, xArrow, frame: () => drawn() }
}

test('a control over a view’s rectangle hears the pointer there alone, and casts its rays through it', () => {
  // The left half of the canvas: a view of 200 × 400 pixels, its x arrow crossing into the right.
  const { surface, gizmo, xArrow } = viewRig({ x: 0, y: 0, width: 200, height: 400 })
  const box = object.mesh(geometry.box(1, 1, 1))
  box.position.set(1, 0, 0)
  gizmo.attach(box)
  // The shaft at x = 2, inside the view: 186 px across a view 2.33 units wide on each side.
  hover(surface, 186, 200)
  assert.equal(colourOf(xArrow()), 0xffff00, 'in the view: lit')
  // The x shaft at x = 2.6, past the view's right edge at 2.33: drawn into the right half's pixels.
  hover(surface, 212, 200)
  assert.equal(colourOf(xArrow()), 0xff0000, 'past the view: nothing lit')
  surface.fire('pointerdown', { pointerId: 1, button: 0, clientX: 212, clientY: 200 })
  assert.equal(gizmo.dragging, false, 'a press on the next view is that view’s')
  surface.fire('pointerup', { pointerId: 1, button: 0, clientX: 212, clientY: 200 })
  fixtureDrag(surface, 40, 0, { clientX: 186, clientY: 200 })
  assert.ok(Math.abs(box.position.x - 1 - 40 * unit) < 1e-9, `${box.position.x}: moved as shown`)
})

test('the handles are drawn for the host’s camera alone, and follow another camera set on it', () => {
  const { first, guides, view, gizmo, frame } = viewRig()
  const second = new Camera('perspective', { fov: 50 })
  second.position.set(0, 10, 0)
  second.lookAt(0, 0, 0)
  gizmo.attach(object.mesh(geometry.box(1, 1, 1)))
  assert.ok(guides.pack(true, first).corners > 0, 'drawn for the views of its camera')
  assert.equal(guides.pack(true, second).corners, 0, 'never in another view')
  assert.equal(guides.visibleInstances(), 0, 'nor in every view')
  view.looking = second
  frame()
  assert.ok(guides.pack(true, second).corners > 0, 'the host looks through another: drawn there')
  assert.equal(guides.pack(true, first).corners, 0, 'and no more through the first')
})

test('a camera that keeps its own shape is picked in its picture, and a pointer on its bars is left alone', () => {
  // A 2 : 1 picture inside the 400 px square: 400 × 200 pixels from y = 100, 21.45 pixels a unit.
  const wide = viewRig()
  wide.first.aspect = 2
  wide.first.constrainAspectRatio = true
  const lifted = object.mesh(geometry.box(1, 1, 1))
  lifted.position.set(0, 1.5, 0)
  wide.gizmo.attach(lifted)
  hover(wide.surface, 232, 168)
  assert.equal(colourOf(wide.xArrow()), 0xffff00, 'its shaft at (1.5, 1.5), read in the picture')
  hover(wide.surface, 20, 120)
  assert.equal(colourOf(wide.xArrow()), 0xff0000)
  // Four pixels above the shaft, two off its side in a picture half the canvas high: taken within
  // the five pixels the pick reads around the pointer, measured in the picture.
  hover(wide.surface, 232, 164)
  assert.equal(colourOf(wide.xArrow()), 0xffff00, 'a few pixels off: taken')
  // A 1 : 2 picture: 200 × 400 pixels from x = 100, the x shaft at x = 2.6 under the right bar.
  const narrow = viewRig()
  narrow.first.aspect = 0.5
  narrow.first.constrainAspectRatio = true
  const box = object.mesh(geometry.box(1, 1, 1))
  box.position.set(1, 0, 0)
  narrow.gizmo.attach(box)
  hover(narrow.surface, 286, 200)
  assert.equal(colourOf(narrow.xArrow()), 0xffff00, 'in the picture: lit')
  hover(narrow.surface, 312, 200)
  assert.equal(colourOf(narrow.xArrow()), 0xff0000, 'on the bar: nothing lit')
})
