// Where the character's camera hangs: a point of its body turned by the look's yaw alone
// (`armPivot`), lowered with a crouch; a node — a bone — read where the frame draws it (`armParent`).
import '../../../camera/pawn/pawnFamily.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { CharacterBody } from '../../../../../sdk-core/src/collision/characterSettings.ts'
import { fixtureDrag, fixtureSurface } from '../../../camera/controls/controls.fixture.ts'
import { controlsLoop, worldControlsHandle } from './controlsHandle.ts'
import { floorPhysics } from '../characterSource.fixture.ts'
import type { Guides } from '../../../guides/guideSet.ts'

/** Numbers rounded to the micrometre. */
const round = (values: ArrayLike<number>) =>
  Array.from(values, (v) => Math.round(v * 1e6) / 1e6 + 0)

/** A character standing at the origin whatever it is asked, crouched as `posture.crouched` says. */
function standing() {
  const camera = new Camera('perspective')
  camera.position.set(0, 1.52, 0)
  const surface = fixtureSurface(400)
  const posture = { crouched: false }
  const body = (): CharacterBody => ({
    feet: new Float64Array(3),
    velocity: new Float64Array(3),
    onGround: true,
    get crouched() {
      return posture.crouched
    },
    place() {},
    pressJump() {},
    advance: () => new Float64Array(3),
  })
  const physics = { body: () => body, watch() {} }
  const controls = worldControlsHandle(
    'character',
    () => camera,
    surface.element,
    () => {},
    physics,
  )
  controls.lookSpeed = Math.PI / 200
  controls.update(0)
  return { camera, surface, controls, posture }
}

test('`armPivot` holds the camera at a point of the body turned by the look’s yaw alone, whatever the pitch', () => {
  const { camera, surface, controls } = standing()
  controls.armPivot = [0, 1.6, -0.2]
  controls.update(1 / 60)
  assert.deepEqual(round(camera.position.toArray()), [0, 1.6, -0.2], 'before the eyes')
  // A quarter turn left and an eighth down: the point turns with the yaw, never with the pitch.
  fixtureDrag(surface, -100, 50)
  controls.update(1 / 60)
  assert.deepEqual(round(camera.position.toArray()), [-0.2, 1.6, 0])
  assert.ok(camera.getWorldDirection().y < -0.5, 'the camera itself looks down')
  controls.dispose()
})

test('a crouch lowers `armPivot` by as much as it lowers the eye', () => {
  const { camera, controls, posture } = standing()
  controls.armPivot = [0, 1.6, 0]
  posture.crouched = true
  controls.update(1 / 60)
  // The crouched eye: 0.8 m tall, its eye at 0.72 m; 1.52 − 0.72 = 0.8 m lower.
  assert.deepEqual(round(camera.position.toArray()), [0, 0.8, 0])
  controls.dispose()
})

test('in first person `armOffset` moves the camera in the look’s frame, as Unreal’s socket offset', () => {
  const { camera, surface, controls } = standing()
  controls.armOffset = [0.5, 0, 0]
  fixtureDrag(surface, -100, 0)
  controls.update(1 / 60)
  assert.deepEqual(round(camera.position.toArray()), [0, 1.52, -0.5])
  controls.dispose()
})

test('`armParent` hangs the camera from a node — a bone — where the frame’s animation left it', () => {
  const { camera, controls } = standing()
  const model = new Object3D()
  const head = new Object3D()
  model.add(head)
  model.position.set(0, 0, 4)
  model.scale.set(2, 2, 2)
  head.position.set(0, 0.8, 0)
  controls.armParent = head
  controls.armPivot = [0, 0.1, -0.05]
  const loop = controlsLoop(controls)
  loop.update(1 / 60)
  head.position.set(0.1, 0.8, 0) // The frame's animation moved the head after the controls' step.
  loop.place?.()
  assert.deepEqual(
    round(camera.position.toArray()),
    [0.2, 1.8, 3.9],
    'the node’s pose of this frame, scaled',
  )
  controls.dispose()
})

test('`armParent` taken out of the world lets the arm fall back to the body, as Unreal reattaches; put back, it hangs again', () => {
  const { camera, controls } = standing()
  const scene = new Object3D(),
    head = new Object3D()
  scene._link = { pose() {}, structure() {}, content() {}, posed() {} } as never
  scene.add(head)
  head.position.set(3, 1, 0)
  controls.armParent = head
  controls.update(1 / 60)
  assert.deepEqual(round(camera.position.toArray()), [3, 1, 0], 'on the head')
  scene.remove(head)
  controls.update(1 / 60)
  assert.deepEqual(round(camera.position.toArray()), [0, 1.52, 0], 'the head gone: the eye')
  scene.add(head)
  controls.update(1 / 60)
  assert.deepEqual(round(camera.position.toArray()), [3, 1, 0], 'back on the head')
  controls.dispose()
})

test('a write of the arm that is not one is refused, nothing changed; its points are kept as copies', () => {
  const { controls } = standing()
  const fields = controls as unknown as Record<string, unknown>
  for (const [name, value] of [
    ['armParent', { name: 'head' }],
    ['armOffset', [0, Number.NaN, 0]],
    ['armTargetOffset', [1, 2]],
    ['armPivot', 'eye'],
  ] as const) {
    const before = fields[name]
    assert.throws(() => Object.assign(controls, { [name]: value }), TypeError, name)
    assert.equal(fields[name], before, name)
  }
  const offset: [number, number, number] = [0.5, 0, 0]
  controls.armOffset = offset
  offset[0] = 9
  assert.deepEqual(controls.armOffset, [0.5, 0, 0], 'the page’s array is its own')
  controls.dispose()
})

test('the lag markers of the character’s arm and of a pawn’s are drawn through the world’s guides', () => {
  let drawn = 0
  const shape = () => {
    drawn++
    const handle = { setPositions: () => handle, setColor: () => handle, remove() {} }
    return handle
  }
  const guides = { points: shape, lines: shape } as unknown as Guides
  const camera = new Camera('perspective')
  const surface = fixtureSurface(400).element
  const controls = worldControlsHandle(
    'character',
    () => camera,
    surface,
    () => {},
    floorPhysics(),
    () => guides,
  )
  const arm = { armLength: 1, armLag: true, armDrawLagMarkers: true, armCollision: false }
  Object.assign(controls, arm)
  for (let i = 0; i < 3; i++) controls.update(1 / 60)
  assert.equal(drawn, 2, 'the character’s: its points and its line')
  controls.possess({ body: new Object3D(), arm })
  for (let i = 0; i < 3; i++) controls.update(1 / 60)
  assert.equal(drawn, 4, 'a pawn’s too')
  controls.dispose()
})
