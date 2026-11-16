// The character seen from outside: the camera on a arm camera behind its eye (`armLength`…).
import './avatarFamily.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import type { CharacterBody } from '../../../../../sdk-core/src/collision/characterSettings.ts'
import { yawPitchQuaternion } from '../../../../../math/src/quaternion/quaternion.ts'
import { fixtureDrag, fixtureSurface } from '../../../camera/controls/controls.fixture.ts'
import { worldControlsHandle } from './controlsHandle.ts'
import { floorPhysics } from '../characterSource.fixture.ts'

/** The human's eye height over its feet, metres. */
const EYE = 1.52

/** A sweep the arm asked: its two ends, its radius, its channel, and how to answer it. */
type Asked = {
  from: number[]
  to: number[]
  radius: number
  channel: string
  answer(clear: number): void
}

/** A character standing on the floor fixture at the origin, looking down −z, its redraws and its
 *  arm's sweeps counted, and `live(seconds)` at 60 Hz. */
function standing() {
  const camera = new Camera('perspective')
  camera.position.set(0, 3, 0)
  const surface = fixtureSurface(400)
  const asked: Asked[] = []
  const probe: CharacterBody['probe'] = (from, to, radius, channel, answer) =>
    void asked.push({ from: Array.from(from), to: Array.from(to), radius, channel, answer })
  let redraws = 0
  const controls = worldControlsHandle(
    'character',
    () => camera,
    surface.element,
    () => redraws++,
    floorPhysics(true, probe),
  )
  const live = (seconds: number) => {
    for (let t = 0; t < seconds - 1e-9; t += 1 / 60) controls.update(1 / 60)
  }
  live(2)
  return { camera, surface, controls, live, asked, redraws: () => redraws }
}

/** Numbers rounded to the micrometre. */
const round = (values: ArrayLike<number>) =>
  Array.from(values, (v) => Math.round(v * 1e6) / 1e6 + 0)
const at = (camera: Camera) => round(camera.position.toArray())

test('the arm stands the camera `armLength` behind the eye along the view; the head turns it round', () => {
  const { camera, surface, controls, live } = standing()
  controls.armCollision = false
  controls.armLength = 4
  live(1 / 60)
  assert.deepEqual(at(camera), [0, EYE, 4])
  assert.deepEqual(round(camera.quaternion.toArray()), [0, 0, 0, 1])
  assert.deepEqual(round(camera.viewTarget.toArray()), [0, 0, -4], 'it frames the eye')
  assert.deepEqual(round(controls.feet.toArray()), [0, 0, 0])
  // A quarter turn to the left: the arm swings behind, the keys walk where it looks.
  controls.lookSpeed = Math.PI / 200
  fixtureDrag(surface, -100, 0)
  live(1 / 60)
  assert.deepEqual(at(camera), [4, EYE, 0])
  surface.key('keydown', { code: 'KeyW' })
  live(0.5)
  assert.ok(
    controls.feet.x < -2 && Math.abs(controls.feet.z) < 1e-6,
    `walked to ${controls.feet.x}`,
  )
  controls.dispose()
})

test('`armOffset` moves the camera in the arm’s frame; `armPitch` holds the arm, the head kept', () => {
  const { camera, controls, live } = standing()
  controls.armCollision = false
  controls.armLength = 4
  controls.armOffset = [0.5, 0.25, 0]
  live(1 / 60)
  assert.deepEqual(at(camera), [0.5, EYE + 0.25, 4])
  controls.armOffset = [0, 0, 0]
  controls.armPitch = -Math.PI / 3
  live(0.5)
  const down = round(yawPitchQuaternion(new Float64Array(4), 0, -Math.PI / 3))
  assert.deepEqual(round(camera.quaternion.toArray()), down)
  assert.deepEqual(
    at(camera),
    round([0, EYE + 4 * Math.sin(Math.PI / 3), 4 * Math.cos(Math.PI / 3)]),
  )
  // The head was never turned by the arm's pitch: freed, the arm looks level again.
  controls.armPitch = null
  live(1 / 60)
  assert.deepEqual(round(camera.quaternion.toArray()), [0, 0, 0, 1])
  controls.dispose()
})

test('with `armLag` the pivot lags the eye by `armLagSpeed`, at most `armLagMaxDistance`, and comes to rest', () => {
  const { camera, surface, controls, live, redraws } = standing()
  Object.assign(controls, { armCollision: false, armLength: 3, armLag: true, armLagSpeed: 4 })
  live(1 / 60)
  surface.key('keydown', { code: 'KeyW' })
  live(1)
  const behind = () => camera.position.z - controls.feet.z - 3
  assert.ok(behind() > 1, `walking at 6 m/s, the pivot trails ${behind()} m`)
  controls.armLagMaxDistance = 0.2
  live(0.1)
  assert.ok(Math.abs(behind() - 0.2) < 1e-9, `held to 0.2 m: ${behind()}`)
  surface.key('keyup', { code: 'KeyW' })
  live(4)
  assert.equal(behind(), 0, 'caught up')
  const still = redraws()
  live(1)
  assert.equal(redraws(), still, 'at rest, no frame asked')
  // A host's move of the camera teleports the eye there, the arm with it, no lag.
  camera.position.set(10, EYE, 0)
  live(1 / 60)
  assert.deepEqual(at(camera), [10, EYE, 3])
  controls.dispose()
})

test('at the eye a lagging arm lags as Unreal’s at no length; stretched, it goes on from where the lag held the origin', () => {
  const { camera, surface, controls, live } = standing()
  Object.assign(controls, { armCollision: false, armLag: true, armLagSpeed: 4 })
  live(1 / 60)
  surface.key('keydown', { code: 'KeyW' })
  live(1)
  // Walking down −z at 6 m/s, the camera trails the eye, as Unreal lags a `TargetArmLength` of 0.
  const trail = camera.position.z - controls.feet.z
  assert.ok(trail > 1, `the camera trails the eye by ${trail} m`)
  const held = camera.position.z
  controls.armLength = 3
  live(1 / 60)
  // One `VInterpTo` of the frame from where the lag held the origin, then 3 m behind it: no snap.
  const lagged = held + (controls.feet.z - held) * (4 / 60)
  const behind = camera.position.z - lagged - 3
  assert.ok(Math.abs(behind) < 1e-9, `the arm's first frame is ${behind} m off the lag`)
  controls.dispose()
})

test('the arm’s settings kept while another controller steers are the next character’s from its first frame', () => {
  const { camera, controls, live } = standing()
  controls.kind = 'fly'
  Object.assign(controls, { armLength: 3, armCollision: false })
  controls.kind = 'character'
  live(1 / 60)
  const behind = camera.position.z - controls.feet.z - 3
  assert.ok(Math.abs(behind) < 1e-9, `${behind} m off the arm`)
  controls.dispose()
})

test('a lag turned on at the eye starts from where the eye stood the frame before', () => {
  const { camera, surface, controls, live } = standing()
  controls.armCollision = false
  surface.key('keydown', { code: 'KeyW' })
  live(1)
  const eye = camera.position.z
  Object.assign(controls, { armLag: true, armLagSpeed: 4 })
  live(1 / 60)
  const lagged = eye + (controls.feet.z - eye) * (4 / 60)
  assert.ok(Math.abs(camera.position.z - lagged) < 1e-9, `${camera.position.z} for ${lagged}`)
  controls.dispose()
})

test('with physics the arm sweeps from the eye to the camera and stops where the sweep is blocked', () => {
  const { camera, controls, live, asked, redraws } = standing()
  controls.armLength = 4
  controls.armProbeRadius = 0.3
  live(0.1)
  assert.equal(asked.length, 1, 'one sweep at a time')
  assert.deepEqual(
    [round(asked[0].from), round(asked[0].to), asked[0].radius, asked[0].channel],
    [[0, EYE, 0], [0, EYE, 4], 0.3, 'camera'],
  )
  assert.deepEqual(at(camera), [0, EYE, 4], 'no answer yet: the arm at its length')
  const before = redraws()
  asked[0].answer(0.25)
  assert.equal(redraws(), before + 1, 'an answer that moves the camera asks for a frame')
  live(1 / 60)
  assert.deepEqual(at(camera), [0, EYE, 1])
  assert.equal(asked.length, 2, 'answered, the next is asked')
  controls.armCollision = false
  live(1 / 60)
  assert.deepEqual(at(camera), [0, EYE, 4])
  assert.equal(asked.length, 2)
  // The sweep asked before the collision went off answers late: no sweep is asked, nothing moves.
  const still = redraws()
  asked[1].answer(0.5)
  assert.equal(redraws(), still, 'an answer to a sweep no more asked moves nothing')
  controls.armCollision = true
  live(1 / 60)
  assert.equal(asked.length, 3, 'on again, a sweep asked at once')
  assert.deepEqual(at(camera), [0, EYE, 4], 'its answer not come yet: the arm at its length')
  controls.dispose()
})

test('in a still world, a setting that moves the camera asks the frame that shows it', () => {
  const { camera, controls, live, redraws } = standing()
  const asks = (write: () => void) => {
    const before = redraws()
    write()
    return redraws() - before
  }
  assert.equal(
    asks(() => live(1)),
    0,
    'at rest, still',
  )
  assert.equal(
    asks(() => (controls.armCollision = false)),
    1,
  )
  assert.equal(
    asks(() => (controls.armLength = 4)),
    1,
    'the arm stretched',
  )
  live(1 / 60)
  assert.deepEqual(at(camera), [0, EYE, 4], 'drawn at the frame it asked')
  assert.equal(
    asks(() => (controls.armLength = 4)),
    0,
    'the same length again asks nothing',
  )
  assert.equal(
    asks(() => (controls.armOffset = [0.5, 0, 0])),
    1,
  )
  assert.equal(
    asks(() => (controls.armPitch = -0.5)),
    1,
  )
  assert.equal(
    asks(() => (controls.armLagSpeed = 4)),
    1,
  )
  assert.equal(
    asks(() => (controls.armFollowsLook = false)),
    1,
    'a new arm field too',
  )
  assert.equal(
    asks(() => (controls.eyeHeight = 1.2)),
    1,
    'the body too',
  )
  // Its hooks and an input asking no move place nothing; a paused character moves nothing.
  assert.equal(
    asks(() => (controls.onLand = () => {})),
    0,
  )
  assert.equal(
    asks(() => (controls.input = {})),
    0,
  )
  controls.enabled = false
  assert.equal(
    asks(() => (controls.armLength = 2)),
    0,
  )
  controls.dispose()
})
