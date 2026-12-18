// An avatar whose body leaves the world while in hand is let go of, however the controller is made again meanwhile; the world's
// camera changed, the character — in hand or let go — keeps its body and an avatar its input, its look
// and its arm, each placing the new camera; no controller writes the camera before it has advanced;
// the controls disposed, the loop holds nothing of them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { fixtureSurface } from '../../../camera/controls/controls.fixture.ts'
import type { ArmControls, Avatar } from '../../../modules/avatar/engine.ts'
import {
  createCharacterCameraControls,
  createAvatarCameraControls,
} from '../../../modules/avatar/kit.fixture.ts'
import { handWorld, linked, respawning } from './controlsHand.fixture.ts'
import { told } from './avatarTold.fixture.ts'

type HandWorld = ReturnType<typeof handWorld>

/** An avatar whose body stands in a linked scene, possessed and driven for one frame; `heard` lists
 *  what it was told and driven. */
function possessedInScene(controls: HandWorld['controls'], frame: () => void) {
  const heard: string[] = []
  const scene = linked()
  const avatar: Avatar = { ...told(heard, 'P'), drive: () => void heard.push('drive') }
  scene.add(avatar.body)
  controls.possess(avatar)
  frame()
  return { heard, scene, avatar }
}

test('an avatar whose body leaves the world is let go of: told, no more driven, the controls given back', () => {
  const { controls, frame } = handWorld()
  const { heard, scene, avatar } = possessedInScene(controls, frame)
  scene.remove(avatar.body)
  frame()
  frame()
  assert.deepEqual(heard, ['P+', 'drive', 'P-'])
  assert.deepEqual([controls.kind, controls.avatar], ['orbit', null])
  // An avatar never in a world is no body that left it: driven on.
  const page: Avatar = { body: new Object3D(), drive: () => void heard.push('page') }
  controls.possess(page)
  frame()
  frame()
  assert.deepEqual(heard.slice(3), ['page', 'page'])
  controls.dispose()
})

test('an avatar whose body left the world is let go of though a new camera made its controller again', () => {
  const { view, controls, frame } = handWorld()
  const { heard, scene, avatar } = possessedInScene(controls, frame)
  // Its body taken out, then a death camera before the next frame: the avatar's controller is new.
  scene.remove(avatar.body)
  view.camera = new Camera('perspective')
  controls.follow()
  frame()
  frame()
  assert.deepEqual(heard, ['P+', 'drive', 'P-'])
  assert.deepEqual([controls.kind, controls.avatar], ['orbit', null])
  controls.dispose()
})

test('an avatar whose body leaves the world, the vehicle before it gone too, leaves the controls to none', () => {
  const { controls, frame } = handWorld()
  controls.vehicle = { drive() {} }
  controls.kind = 'vehicle'
  const scene = linked(),
    avatar = { body: new Object3D() }
  scene.add(avatar.body)
  controls.possess(avatar)
  frame()
  controls.vehicle = null
  assert.throws(() => controls.unpossess(), { code: 'NO_VEHICLE' }, 'the vehicle cannot come back')
  scene.remove(avatar.body)
  frame()
  assert.deepEqual([controls.kind, controls.avatar], ['none', null])
  // Given back, the kind before is forgotten: with nothing in hand, `unpossess` does nothing.
  controls.unpossess()
  assert.equal(controls.kind, 'none')
  controls.dispose()
})

test('the character let go while an avatar is in hand is disposed once the controls are neither', () => {
  const orbit = handWorld()
  const { controls, frame, surface } = handWorld('character')
  frame()
  controls.possess({ body: new Object3D() })
  frame()
  controls.kind = 'orbit'
  assert.equal(surface.listeners(), orbit.surface.listeners(), 'the orbit’s listeners alone')
  assert.equal(controls.onGround, false, 'no character read')
  controls.dispose()
  orbit.controls.dispose()
})

test('the world’s camera changed with an avatar in hand: the character let go keeps its body, placing the new camera', () => {
  const { view, controls, frame, made } = handWorld('character')
  for (let i = 0; i < 30; i++) frame()
  const feet = controls.feet.toArray(),
    first = view.camera
  controls.possess({ body: new Object3D() })
  frame()
  view.camera = new Camera('perspective')
  view.camera.position.set(40, 7, -3)
  controls.follow()
  // The avatar in hand places it where it placed the last, on its arm 3 m behind its body; the
  // character let go places nothing.
  assert.deepEqual(view.camera.position.toArray(), [0, 0, 3], 'the avatar in hand places it')
  const kept = first.position.toArray()
  controls.possess('character')
  frame()
  assert.equal(made.bodies, 1, 'no body made again')
  assert.deepEqual(controls.feet.toArray(), feet, 'standing where it stood')
  assert.deepEqual(first.position.toArray(), kept, 'the camera before is left alone')
  const eye = view.camera.position
  assert.deepEqual([eye.x, eye.z], [feet[0], feet[2]], 'the new camera on its eye')
  controls.dispose()
})

test('the world’s camera changed with the character in hand: its body kept, the new camera on its eye', () => {
  const { view, controls, frame, made } = handWorld('character')
  for (let i = 0; i < 30; i++) frame()
  const feet = controls.feet.toArray(),
    first = view.camera
  view.camera = new Camera('perspective')
  view.camera.position.set(40, 7, -3)
  controls.follow()
  const kept = first.position.toArray()
  frame()
  assert.equal(made.bodies, 1, 'no body made again')
  assert.deepEqual(controls.feet.toArray(), feet, 'standing where it stood, not at the new camera')
  assert.deepEqual(first.position.toArray(), kept, 'the camera before is left alone')
  const eye = view.camera.position
  assert.deepEqual([eye.x, eye.z], [feet[0], feet[2]], 'the new camera on its eye')
  controls.dispose()
})

test('the character let go follows a new camera: its `object` is the camera it places', () => {
  const first = new Camera('perspective'),
    second = new Camera('perspective')
  const character = createCharacterCameraControls(first, fixtureSurface(400).element)
  ;(character as unknown as ArmControls).follow?.(second, false)
  assert.equal(character.object, second)
  character.dispose()
  const avatar = createAvatarCameraControls(first, fixtureSurface(400).element)
  avatar.follow?.(second, false)
  assert.equal(avatar.object, second, 'an avatar’s too')
  avatar.dispose()
})

test('the controls disposed with an avatar in hand: the loop streams around nothing of it, and holds nothing', () => {
  const { controls, loop, frame } = handWorld()
  const avatar = { body: new Object3D() }
  avatar.body.position.set(500, 0, 0)
  controls.possess(avatar)
  frame()
  frame()
  const eyes = new Float64Array(3)
  assert.equal(loop.eyes?.(eyes), true)
  assert.deepEqual(Array.from(eyes), [500, 0, 0])
  controls.dispose()
  assert.equal(loop.eyes, undefined, 'the camera, not the avatar let go')
  assert.equal(loop.place, undefined)
  frame()
})

/** The camera's place and turn, to a tenth of a millimetre. */
const poseOf = (camera: Camera) =>
  [...camera.position.toArray(), ...camera.quaternion.toArray()].map(
    (x) => Math.round(x * 1e4) / 1e4 + 0,
  )

test('the character taken back in a frame writes no camera before its first advance: a car left from its `drive`, a death respawned', () => {
  // Leaving a car from its `drive`: the exit frame keeps the car's camera, place and turn.
  const { view, controls, frame } = handWorld('character')
  frame()
  let leave = false
  const car = {
    body: new Object3D(),
    drive() {
      if (leave) controls.possess('character')
    },
  }
  car.body.position.set(20, 0, 0)
  car.body.rotation.set(0, Math.PI / 2, 0)
  controls.possess(car)
  frame()
  frame()
  const driving = poseOf(view.camera)
  leave = true
  frame()
  assert.deepEqual(poseOf(view.camera), driving, 'the exit frame: where the car placed it')
  leave = false
  frame()
  assert.notDeepEqual(poseOf(view.camera), driving, 'the next: the character’s own')
  controls.dispose()
  // A death in a character world, respawned from `onUnpossessed`: the character given back and
  // taken again in the death's frame writes nothing; the respawned avatar steps from the next.
  const death = handWorld('character')
  death.frame()
  const heard: string[] = [],
    scene = linked()
  const { spawn, made } = respawning(scene, (avatar) => death.controls.possess(avatar), heard)
  const first = spawn()
  first.body.rotation.set(0, Math.PI / 2, 0)
  death.controls.possess(first)
  death.frame()
  death.frame()
  const stood = poseOf(death.view.camera)
  scene.remove(first.body)
  death.frame()
  assert.deepEqual(
    poseOf(death.view.camera),
    stood,
    'the death’s frame: where the dead one placed it',
  )
  assert.deepEqual([death.controls.avatar, heard], [made[1], ['P1+', 'P1-', 'P2+']])
  death.controls.dispose()
})

test('a new world camera while a vehicle is driven, W held: the avatar keeps its pedals, its look and its arm', () => {
  const { view, controls, frame, surface } = handWorld()
  const driven: number[] = []
  controls.possess({
    body: new Object3D(),
    vehicle: { drive: (input) => void driven.push(input.throttle) },
  })
  frame()
  surface.key('keydown', { code: 'KeyW', key: 'w' })
  frame()
  const placed = poseOf(view.camera)
  const next = new Camera('perspective')
  next.position.set(40, 7, -3)
  view.camera = next
  controls.follow()
  assert.deepEqual(poseOf(next), placed, 'the new camera where the avatar placed the last')
  frame()
  frame()
  assert.deepEqual(driven, [1], 'the throttle held: never released, never sent again')
  assert.deepEqual(poseOf(next), placed, 'the look kept, the arm on the new camera')
  controls.dispose()
  assert.deepEqual(driven, [1, 0], 'released once, when let go of')
})

test('a new world camera before the controller in hand has placed one: nothing writes it', () => {
  const { view, controls, frame } = handWorld('character')
  frame()
  const fresh = () => {
    const next = new Camera('perspective')
    next.position.set(40, 7, -3)
    view.camera = next
    controls.follow()
    return next.position.toArray()
  }
  // An avatar taken, not placed yet; the character let go.
  controls.possess({ body: new Object3D() })
  assert.deepEqual(fresh(), [40, 7, -3], 'an avatar taken')
  frame()
  // The character taken back, not advanced yet.
  controls.possess('character')
  assert.deepEqual(fresh(), [40, 7, -3], 'the character taken back')
  controls.dispose()
})

test('the character taken back takes the camera once: a host’s move after it is the host’s', () => {
  const { view, controls, frame } = handWorld('character')
  for (let i = 0; i < 30; i++) frame()
  controls.possess({ body: new Object3D() })
  frame()
  controls.possess('character')
  frame()
  frame()
  view.camera.position.set(10, 5, 0)
  frame()
  assert.equal(Math.round(controls.feet.x), 10, 'the body goes where the host put the camera')
  controls.dispose()
})

test('an avatar lost whose `onUnpossessed` takes the vehicle before it away: reported, the controls none', () => {
  const { controls, frame, reported } = handWorld()
  controls.vehicle = { drive() {} }
  controls.kind = 'vehicle'
  const scene = linked(),
    avatar = told([], 'P', () => (controls.vehicle = null))
  scene.add(avatar.body)
  controls.possess(avatar)
  frame()
  scene.remove(avatar.body)
  frame()
  const codes = reported.map((error) => (error as { code: string }).code)
  assert.deepEqual([controls.kind, controls.avatar, codes], ['none', null, ['NO_VEHICLE']])
  controls.vehicle = null
  controls.dispose()
})
