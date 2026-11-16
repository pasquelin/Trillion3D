// The pivot controllers' table of gestures (`gestures.ts`): a press takes the gesture of the most constrained chord it matches, dolly,
// fly, rotate, pan among chords as constrained; a table binds the orbit's turn, its pan, a dolly by drag and a held flight to any
// button and modifiers, the trackball's and the pan-zoom's drags too; the controllers' own tables keep their gestures.
import test from 'node:test'
import assert from 'node:assert/strict'
import { at, fixtureCamera, fixtureDrag, fixtureOrbit, fixtureSurface } from './controls.fixture.ts'
import { chordMatches, gestureOf, type PivotGestures } from './gestures.ts'
import { createTrackballCameraControls } from './trackballControls.ts'
import { createPanZoomCameraControls } from './panZoomControls.ts'

const press = (
  button: number,
  keys: Partial<Record<'altKey' | 'shiftKey' | 'ctrlKey' | 'metaKey', boolean>> = {},
) => ({
  button,
  altKey: false,
  shiftKey: false,
  ctrlKey: false,
  metaKey: false,
  ...keys,
})

/** The reference editor's scheme: Alt + left turns, the middle button pans, Alt + right dollies, the right button flies. */
const ALT_CHORD_SCHEME: PivotGestures = {
  rotate: [{ button: 0, alt: true }],
  pan: [{ button: 1 }],
  dolly: [{ button: 2, alt: true }],
  fly: [{ button: 2 }],
}

test('a chord names its button and the modifiers held or not, the others free; a press takes the first gesture it matches', () => {
  assert.equal(chordMatches({ button: 0 }, press(0, { shiftKey: true })), true)
  assert.equal(chordMatches({ button: 0, shift: false }, press(0, { shiftKey: true })), false)
  assert.equal(chordMatches({ alt: true }, press(2, { altKey: true })), true, 'any button')
  assert.equal(chordMatches({ button: 1, ctrl: true }, press(1)), false)
  assert.equal(chordMatches({ meta: true }, press(0, { metaKey: true })), true)
  assert.equal(gestureOf(ALT_CHORD_SCHEME, press(2, { altKey: true })), 'dolly', 'dolly before fly')
  assert.equal(gestureOf(ALT_CHORD_SCHEME, press(2)), 'fly')
  assert.equal(gestureOf(ALT_CHORD_SCHEME, press(0, { altKey: true })), 'rotate')
  assert.equal(gestureOf(ALT_CHORD_SCHEME, press(1, { altKey: true })), 'pan')
  assert.equal(gestureOf(ALT_CHORD_SCHEME, press(0)), null, 'a press no chord names does nothing')
})

test('a press takes the gesture of the most constrained chord it matches, as an Unreal chord masks the one it adds a modifier to', () => {
  // Blender's scheme: the middle button turns, Shift with it pans, Ctrl with it dollies.
  const blender: PivotGestures = {
    rotate: [{ button: 1 }],
    pan: [{ button: 1, shift: true }],
    dolly: [{ button: 1, ctrl: true }],
  }
  assert.equal(gestureOf(blender, press(1)), 'rotate')
  assert.equal(gestureOf(blender, press(1, { shiftKey: true })), 'pan', 'Shift + middle pans')
  assert.equal(gestureOf(blender, press(1, { ctrlKey: true })), 'dolly')
  assert.equal(
    gestureOf(blender, press(1, { shiftKey: true, ctrlKey: true })),
    'dolly',
    'as constrained: the order dolly, fly, rotate, pan',
  )
  for (const key of ['alt', 'shift', 'ctrl', 'meta'] as const)
    assert.equal(
      gestureOf({ rotate: [{}], pan: [{ [key]: false }] }, press(0)),
      'pan',
      `${key} not held is a constraint`,
    )
  assert.equal(gestureOf({ rotate: [{}], pan: [{ button: 0 }] }, press(0)), 'pan', 'a button too')
})

test('an orbit follows the table it is given: each gesture on its own press, a plain press free for the page', () => {
  const { camera, surface, controls } = fixtureOrbit(10)
  controls.gestures = ALT_CHORD_SCHEME
  fixtureDrag(surface, 40, 0)
  assert.deepEqual(at(camera), [0, 0, 10], 'a plain left drag is not the orbit’s')
  fixtureDrag(surface, 40, 0, { altKey: true })
  assert.ok(camera.position.x < 0, 'Alt + left turns')
  const turned = at(camera)
  fixtureDrag(surface, 0, -100, { button: 2, altKey: true })
  const distance = Math.hypot(camera.position.x, camera.position.y, camera.position.z)
  assert.ok(
    distance < 10 && Math.abs(distance - 10 * 0.95 ** 5) < 1e-6,
    `${distance}: a drag up dollies nearer`,
  )
  fixtureDrag(surface, 0, 100, { button: 2, altKey: true })
  assert.ok(Math.abs(Math.hypot(...at(camera)) - 10) < 1e-6, 'and down as far back')
  fixtureDrag(surface, 30, 0, { button: 1 })
  assert.ok(Math.abs(controls.target.x) > 0, 'the middle button pans')
  assert.notDeepEqual(at(camera), turned)
  controls.gestures = null
  const before = at(camera)
  fixtureDrag(surface, 40, 0)
  assert.notDeepEqual(at(camera), before, 'its own table again: the left button turns')
})

test('the trackball and the pan-zoom drag by the table too, their own tables kept', () => {
  const surface = fixtureSurface(400)
  const ball = createTrackballCameraControls(fixtureCamera(0, 0, 10), surface.element)
  ball.gestures = { pan: [{ button: 0 }] }
  fixtureDrag(surface, 40, 0)
  assert.ok(ball.target.x !== 0, 'the left button pans the trackball')
  const flat = fixtureSurface(400)
  const plan = createPanZoomCameraControls(fixtureCamera(0, 0, 10), flat.element)
  fixtureDrag(flat, 40, 0, { button: 2 })
  assert.ok(plan.target.x !== 0, 'any button pans by default')
  plan.gestures = { dolly: [{ button: 0 }] }
  fixtureDrag(flat, 0, -400)
  const { position } = plan.object,
    { target } = plan
  const away = Math.hypot(position.x - target.x, position.y - target.y, position.z - target.z)
  assert.ok(
    Math.abs(away - 10 * 0.95 ** 20) < 1e-6,
    `${away}: a drag of its height is twenty notches nearer`,
  )
})
