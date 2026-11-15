// The transform control's body is a family fetched by the first control (`transformCode.ts`): the
// control is made at once, its options checked; what the page sets before the body arrives is kept
// and drawn once it has. This file imports no fixture that fetches the family first.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { createOrbitCameraControls } from '../../../camera/controls/orbitControls.ts'
import { fixtureDrag, fixtureSurface } from '../../../camera/controls/controls.fixture.ts'
import { families } from '../../../session/host/families.ts'
import { createGuideSet } from '../guideSet.ts'
import { createTransformControls, type TransformControlsOptions } from './transform.ts'

// The guides' own code — the pass and the packing the test reads what is drawn by — is another
// family, loaded as a frame that shows a guide loads it; the control's is not.
await families.guides.load()

/** A 400 px canvas seen by a 50° camera ten units in front of the origin, an orbit on it, and a
 *  control made there before its family arrived. */
function earlyRig(options?: TransformControlsOptions) {
  const surface = fixtureSurface(400)
  const camera = new Camera('perspective', { fov: 50 })
  camera.position.set(0, 0, 10)
  createOrbitCameraControls(camera, surface.element)
  const guides = createGuideSet()
  let drawn = () => {}
  const onFrame = (hook: () => void) => ((drawn = hook), () => {})
  const canvas = surface.element as HTMLCanvasElement
  const gizmo = createTransformControls({ canvas, camera, guides, onFrame }, options)
  return { surface, camera, guides, gizmo, frame: () => drawn() }
}

/** The family arrived, and every control waiting for it given its body. */
const arrived = async () => {
  await families.transformControls.load()
  await setImmediate()
}

test('a control is made at once, its options refused at once; what is set before its body is drawn once it arrives', async () => {
  assert.equal(families.transformControls.arrived, false, 'no fixture fetched the family')
  assert.throws(() => earlyRig({ planeOpacity: 2 }), { code: 'INVALID_TRANSFORM_HANDLES' })
  const { surface, camera, guides, gizmo } = earlyRig()
  // Another, disposed before the body arrived: given none, nothing drawn, no press taken.
  const gone = earlyRig()
  const still = object.mesh(geometry.box(1, 1, 1))
  gone.gizmo.attach(still).dispose()
  const box = object.mesh(geometry.box(1, 1, 1))
  gizmo.attach(box).setMode('scale').setSpace('local').setSize(0.15)
  assert.throws(() => gizmo.setSize(0), { code: 'INVALID_TRANSFORM_HANDLES' })
  assert.deepEqual(
    [gizmo.object, gizmo.mode, gizmo.space, gizmo.size, gizmo.dragging],
    [box, 'scale', 'local', 0.15, false],
    'the state reads as set',
  )
  assert.equal(gizmo.handles.children.length, 0, 'no handles before the body')
  assert.equal(guides.pack(true, camera).corners, 0, 'none drawn')
  await arrived()
  assert.ok(gizmo.handles.children.length > 0, 'the handles built on the group the page holds')
  assert.ok(guides.pack(true, camera).corners > 0, 'drawn on the object they were put on')
  assert.ok(gizmo.handles.children[2]!.children.length > 0, 'in scale mode')
  // The x scale shaft crosses the canvas right of the centre: dragged, the box grows along x.
  const events: string[] = []
  gizmo.addEventListener('dragEnd', () => events.push('dragEnd'))
  fixtureDrag(surface, 30, 0, { clientX: 220, clientY: 200 })
  assert.ok(box.scale.x > 1 && box.scale.y === 1, `${box.scale.toArray()}`)
  assert.deepEqual(events, ['dragEnd'])
  gizmo.dispose()
  assert.equal(guides.vertexCount, 0, 'the handles are drawn no more')
  assert.equal(gone.gizmo.handles.children.length, 0, 'the disposed control was given no body')
  assert.equal(gone.guides.pack(true, gone.camera).corners, 0)
  fixtureDrag(gone.surface, 40, 0, { clientX: 243, clientY: 200 })
  assert.equal(still.position.x, 0, 'no handle took the press')
})

test('a control made once the family has arrived has its body at once', async () => {
  await arrived()
  const { camera, guides, gizmo } = earlyRig()
  gizmo.attach(object.mesh(geometry.box(1, 1, 1)))
  assert.ok(gizmo.handles.children.length > 0)
  assert.ok(guides.pack(true, camera).corners > 0)
})
