import { controlSettingAccessors } from './controlsAccessors.ts'
import { CONTROL_SETTINGS, type ControlSetting } from './controlsSettings.ts'
import '../../../camera/pawn/pawnFamily.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { fixtureDrag, fixtureSurface } from '../../../camera/controls/controls.fixture.ts'
import { facing } from '../../../camera/controls/steering.fixture.ts'
import { worldControlsHandle } from './controlsHandle.ts'
import { floorPhysics } from '../characterSource.fixture.ts'

test('`world.controls` hands its limits to the orbit it drives, and keeps them for the next', () => {
  const camera = new Camera('perspective')
  camera.position.set(0, 5, 10)
  const surface = fixtureSurface(400)
  let redraws = 0
  const controls = worldControlsHandle(
    'fly',
    () => camera,
    surface.element,
    () => redraws++,
  )
  // Set while flying: harmless, and kept for the orbit that comes next.
  controls.maxPolarAngle = Math.PI / 2
  controls.kind = 'orbit'
  assert.equal(controls.maxPolarAngle, Math.PI / 2)
  // A long drag up would take the camera under the ground; the limit reached the orbit.
  fixtureDrag(surface, 0, -1000)
  assert.ok(redraws > 0)
  assert.equal(Number(camera.position.y.toFixed(6)) + 0, 0)
  controls.dispose()
})

test('`world.controls` leaves the camera framing none when the pivot controller goes: to a vehicle, to none, to flight', () => {
  const camera = new Camera('perspective')
  camera.position.set(0, 0, 10)
  const surface = fixtureSurface(400)
  const controls = worldControlsHandle(
    'orbit',
    () => camera,
    surface.element,
    () => {},
  )
  const framed = () => camera.viewTarget.toArray().some((value) => value !== 0)
  assert.ok(framed(), 'the orbit frames its pivot')
  controls.kind = 'none'
  assert.ok(!framed(), 'none: nothing steers, nothing is framed')
  controls.kind = 'orbit'
  assert.ok(framed())
  controls.kind = 'fly'
  assert.ok(!framed())
  controls.dispose()
})

test('`world.controls` keeps its speeds across `kind`: first person walks at `movementSpeed`, flight turns at `lookSpeed`', () => {
  const camera = new Camera('perspective')
  const surface = fixtureSurface(400)
  const controls = worldControlsHandle(
    'orbit',
    () => camera,
    surface.element,
    () => {},
  )
  // Set on a controller that has no walk: harmless, and kept for the one that comes next.
  assert.equal(controls.lookSpeed, null) // Each controller's own until set.
  controls.movementSpeed = 5
  controls.lookSpeed = Math.PI / 200
  controls.kind = 'firstPerson'
  controls.kind = 'fly'
  controls.kind = 'firstPerson'
  assert.equal(controls.movementSpeed, 5)
  controls.update(0)
  surface.key('keydown', { code: 'KeyW' })
  controls.update(1)
  assert.equal(Number(camera.position.length().toFixed(6)), 5)
  controls.kind = 'fly'
  controls.update(0)
  fixtureDrag(surface, 100, 0) // A quarter turn at π/200 per pixel: the look faces +X.
  controls.update(0)
  assert.deepEqual(
    [...facing(camera)].map((v) => Math.round(v) + 0),
    [1, 0, 0],
  )
  controls.dispose()
})

test('`world.controls.autoForward` cruises flight alone, kept across kinds, and asks for a frame', () => {
  const camera = new Camera('perspective')
  const surface = fixtureSurface(400)
  let redraws = 0
  const controls = worldControlsHandle(
    'orbit',
    () => camera,
    surface.element,
    () => redraws++,
  )
  // Set on the orbit: harmless, no frame asked, and kept for the flight that comes next.
  controls.autoForward = true
  assert.equal(redraws, 0)
  controls.movementSpeed = 3
  controls.kind = 'fly'
  assert.equal(controls.autoForward, true)
  assert.ok(redraws > 0)
  controls.update(0)
  controls.update(1)
  assert.equal(Number(camera.position.length().toFixed(6)), 3)
  // A disabled controller does not cruise: the scene is still again.
  controls.enabled = false
  const settled = redraws
  controls.update(1)
  assert.equal(redraws, settled)
  assert.equal(Number(camera.position.length().toFixed(6)), 3)
  controls.dispose()
})

test('`world.controls` as a character falls onto the physics, walks, jumps, and rests still', () => {
  const camera = new Camera('perspective')
  camera.position.set(0, 3, 0)
  const surface = fixtureSurface(400)
  let redraws = 0
  const controls = worldControlsHandle(
    'character',
    () => camera,
    surface.element,
    () => redraws++,
    floorPhysics(),
  )
  const live = (seconds: number) => {
    for (let t = 0; t < seconds - 1e-9; t += 1 / 60) controls.update(1 / 60)
  }
  live(2)
  assert.equal(controls.onGround, true)
  assert.ok(Math.abs(camera.position.y - controls.eyeHeight) < 1e-6)
  surface.key('keydown', { code: 'KeyW' })
  live(1)
  // The body walks at the wished speed.
  assert.ok(camera.position.z < -2.5 && controls.velocity.z < -3, `walked to ${camera.position.z}`)
  surface.key('keyup', { code: 'KeyW' })
  live(2)
  const before = redraws
  live(1)
  assert.equal(redraws, before, 'a character at rest asks for no frame')
  let jumps = 0
  controls.onJump = () => jumps++
  surface.key('keydown', { code: 'Space' })
  live(0.1)
  assert.equal(jumps, 1)
  assert.ok(controls.velocity.y > 0 && !controls.onGround)
  controls.dispose()
})

test('`world.controls` asks for a frame when a stick input is set on a still flight', () => {
  const camera = new Camera('perspective')
  const surface = fixtureSurface(400)
  let redraws = 0
  const controls = worldControlsHandle(
    'fly',
    () => camera,
    surface.element,
    () => redraws++,
  )
  controls.update(0)
  const settled = redraws
  controls.movementSpeed = 2 // Nothing moves on its own: no frame.
  assert.equal(redraws, settled)
  controls.yawInput = 0.5
  assert.equal(redraws, settled + 1)
  controls.dispose()
})

test('`world.controls` as a character stands where it was put until the physics runs', () => {
  const camera = new Camera('perspective')
  camera.position.set(0, 3, 0)
  const surface = fixtureSurface(400)
  const physics = floorPhysics(false)
  const controls = worldControlsHandle(
    'character',
    () => camera,
    surface.element,
    () => {},
    physics,
  )
  surface.key('keydown', { code: 'KeyW' })
  for (let i = 0; i < 60; i++) controls.update(1 / 60)
  assert.deepEqual([camera.position.y, camera.position.z], [3, 0], 'no body, no walk, no fall')
  assert.equal(controls.onGround, false)
  physics.start()
  for (let i = 0; i < 120; i++) controls.update(1 / 60)
  assert.equal(controls.onGround, true)
  assert.ok(camera.position.z < 0, `walked to ${camera.position.z}`)
  controls.dispose()
})

test('`world.controls.enableZoom` turned off under a flight stays off for the orbit that follows', () => {
  // The gesture switches are kept settings of the handle, not of one controller: set while
  // flying, where nothing reads them, they reach the orbit made after.
  const camera = new Camera('perspective')
  camera.position.set(0, 0, 10)
  const surface = fixtureSurface(400)
  const controls = worldControlsHandle(
    'fly',
    () => camera,
    surface.element,
    () => {},
  )
  assert.deepEqual([controls.enableZoom, controls.enablePan], [true, true])
  controls.enableZoom = false
  controls.kind = 'orbit'
  assert.equal(controls.enableZoom, false)
  const before = camera.position.length()
  surface.fire('wheel', { deltaY: 100, deltaMode: 0 })
  assert.equal(camera.position.length(), before, 'the wheel does not zoom')
  controls.enableZoom = true
  surface.fire('wheel', { deltaY: 100, deltaMode: 0 })
  assert.ok(camera.position.length() > before, 'turned on again, it does')
  controls.dispose()
})

test('every kept control setting has its documented accessor, and every accessor its setting', () => {
  type Documented = keyof ReturnType<typeof controlSettingAccessors>
  const same: [ControlSetting] extends [Documented]
    ? [Documented] extends [ControlSetting]
      ? true
      : false
    : false = true
  const kept: Record<string, unknown> = { ...CONTROL_SETTINGS }
  const handle = controlSettingAccessors(
    (name) => kept[name],
    () => {},
  )
  assert.deepEqual(Object.keys(handle), Object.keys(CONTROL_SETTINGS))
  assert.equal(same, true)
})
