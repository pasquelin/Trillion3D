// `world.controls.possess`: a avatar taken in hand, its input routed, its camera on its own arm camera;
// one at a time; `unpossess` giving the controls back, a character let go standing where it was.
import './avatarFamily.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { VehicleInput } from '../../../../../sdk-core/src/physics/index.ts'
import { fixtureDrag, fixtureSurface } from '../../../camera/controls/controls.fixture.ts'
import { floorPhysics } from '../characterSource.fixture.ts'
import { controlsLoop, worldControlsHandle } from './controlsHandle.ts'
import type { Avatar, AvatarInput } from '../../../modules/avatar/index.ts'

/** Numbers rounded to the micrometre. */
const round = (values: ArrayLike<number>) =>
  Array.from(values, (v) => Math.round(v * 1e6) / 1e6 + 0)

/** `world.controls` of `kind` over a camera, its redraws counted, and a body at `(0, 0, -10)`. */
function world(kind: 'orbit' | 'character' = 'orbit') {
  const camera = new Camera('perspective')
  camera.position.set(0, 2, 5)
  const surface = fixtureSurface(400)
  let redraws = 0
  const physics = floorPhysics()
  const controls = worldControlsHandle(
    kind,
    () => camera,
    surface.element,
    () => redraws++,
    physics,
  )
  const body = new Object3D()
  body.position.set(0, 0, -10)
  const live = (seconds: number) => {
    for (let t = 0; t < seconds - 1e-9; t += 1 / 60) controls.update(1 / 60)
  }
  return { camera, surface, controls, body, live, redraws: () => redraws }
}

test('a possessed avatar’s camera stands on its own arm, Unreal’s by default, and follows its body', () => {
  const { camera, controls, body, live, redraws } = world()
  const before = redraws()
  const avatar: Avatar = { body, arm: { armLength: 6, armTargetOffset: [0, 1, 0] } }
  controls.possess(avatar)
  assert.equal(redraws(), before + 1, 'taken, its first frame is asked')
  assert.equal(controls.kind, 'avatar')
  assert.equal(controls.avatar, avatar)
  live(1 / 60)
  assert.deepEqual(round(camera.position.toArray()), [0, 1, -4])
  assert.deepEqual(round(camera.viewTarget.toArray()), [0, 0, -6], 'it frames the origin')
  // The body turns a quarter left and moves: the arm turns as its parent (no control rotation).
  body.position.set(3, 0, -10)
  body.rotation.set(0, Math.PI / 2, 0)
  live(1 / 60)
  assert.deepEqual(round(camera.position.toArray()), [9, 1, -10])
  // The arm's settings reach the avatar's own arm while it is in hand, and wake a still world.
  const asked = redraws()
  controls.armLength = 2
  assert.equal(redraws(), asked + 1)
  assert.equal(avatar.arm?.armLength, 6, 'the page’s object is read, never written')
  live(1 / 60)
  assert.deepEqual(round(camera.position.toArray()), [5, 1, -10])
  controls.dispose()
})

test('the keys drive a possessed vehicle’s pedals, the game’s input in their place; let go, all released', () => {
  const { surface, controls, body, live } = world()
  const heard: VehicleInput[] = []
  const vehicle = { drive: (input: Readonly<VehicleInput>) => void heard.push({ ...input }) }
  controls.possess({ body, vehicle })
  live(1 / 60)
  surface.key('keydown', { code: 'KeyW' })
  surface.key('keydown', { code: 'KeyD' })
  assert.deepEqual(heard.at(-1), { throttle: 1, brake: 0, steer: 1, handbrake: false })
  controls.input = { forward: -0.5, right: -1, jump: true }
  live(1 / 60)
  assert.deepEqual(heard.at(-1), { throttle: 0, brake: 0.5, steer: -1, handbrake: true })
  const sent = heard.length
  live(1 / 60)
  assert.equal(heard.length, sent, 'the same pedals are not sent again')
  controls.unpossess()
  assert.deepEqual(heard.at(-1), { throttle: 0, brake: 0, steer: 0, handbrake: false })
  assert.equal(controls.kind, 'orbit', 'the controls are given back')
  controls.dispose()
})

test('a page’s avatar hears the move of the keys at each step, its arm turning as the look', () => {
  const { camera, surface, controls, body, live } = world()
  const moves: [AvatarInput, number][] = []
  // A quarter turn left: the look starts as the body is turned (`SetControlRotation`).
  body.rotation.set(0, Math.PI / 2, 0)
  controls.possess({
    body,
    drive: (input, delta) => void moves.push([{ ...input }, delta]),
    arm: { armLength: 4, armFollowsLook: true, armCollision: false },
  })
  surface.key('keydown', { code: 'KeyS' })
  surface.key('keydown', { code: 'Space' })
  live(1 / 60)
  assert.deepEqual(moves.at(-1), [
    { forward: -1, right: 0, up: 1, jump: true, crouch: false },
    1 / 60,
  ])
  // Behind the body as it faces, level: 4 m along its +x.
  assert.deepEqual(round(camera.position.toArray()), [4, 0, -10])
  controls.dispose()
})

test('one avatar in hand at a time: the one before is let go, then told so, and the new one told', () => {
  const { controls, body, live } = world()
  const told: string[] = []
  const avatar = (name: string): Avatar => ({
    body,
    onPossessed: () => void told.push(`${name} taken`),
    onUnpossessed: () => void told.push(`${name} let go`),
  })
  const [a, b] = [avatar('a'), avatar('b')]
  controls.possess(a)
  controls.possess(a)
  controls.possess(b)
  live(1 / 60)
  controls.kind = 'fly'
  assert.deepEqual(told, ['a taken', 'a let go', 'b taken', 'b let go'])
  assert.equal(controls.avatar, null)
  controls.unpossess()
  assert.equal(controls.kind, 'fly', 'a kind set by hand is not undone')
  controls.dispose()
})

test('a character let go keeps standing where it was, and is taken again there', () => {
  const { camera, surface, controls, body, live } = world('character')
  live(1)
  surface.key('keydown', { code: 'KeyW' })
  live(0.5)
  surface.key('keyup', { code: 'KeyW' })
  live(0.5)
  const stood = round(controls.feet.toArray())
  assert.ok(stood[2] < 3, `walked from z = 5 to ${stood}`)
  controls.possess({ body, arm: { armLength: 3 } })
  surface.key('keydown', { code: 'KeyW' }) // Heard by the avatar alone.
  live(1)
  assert.deepEqual(round(controls.feet.toArray()), stood, 'let go, it stands')
  assert.deepEqual(round(camera.position.toArray()), [0, 0, -7], 'the camera on the avatar')
  surface.key('keyup', { code: 'KeyW' })
  controls.unpossess()
  assert.equal(controls.kind, 'character')
  live(1 / 60)
  assert.deepEqual(round(controls.feet.toArray()), stood, 'taken again where it stood, no teleport')
  assert.deepEqual(round(camera.position.toArray()), round([stood[0], 1.52, stood[2]]))
  controls.dispose()
})

test('the world’s loop advances a avatar ahead of the frame and places its camera after the body moved', () => {
  const { camera, controls, body } = world()
  controls.possess({ body, arm: { armLength: 1 } })
  const loop = controlsLoop(controls)
  loop.update(1 / 60)
  body.position.set(0, 0, -20) // The frame's physics drew the body here.
  loop.place?.()
  assert.deepEqual(round(camera.position.toArray()), [0, 0, -19], 'never a frame late')
  controls.dispose()
})

test('a controller with no arm is stepped whole by the world’s loop, and nothing places it', () => {
  const { controls, body } = world()
  const loop = controlsLoop(controls)
  assert.equal(loop.place, undefined, 'the orbit: one step, as ever')
  controls.possess({ body })
  assert.equal(typeof loop.place, 'function', 'a avatar: advanced, then placed')
  controls.unpossess()
  assert.equal(loop.place, undefined)
  controls.dispose()
})

test('the physics streams around the avatar in hand — Unreal’s view target’s eyes —, else the camera', () => {
  const { surface, controls, body, live } = world('character')
  const loop = controlsLoop(controls),
    eyes = new Float64Array(3)
  surface.key('keydown', { code: 'KeyW' })
  live(0.5)
  // The character's eye over the feet the frame drew, never bobbing.
  assert.equal(loop.eyes?.(eyes), true)
  assert.deepEqual(round(eyes), round([controls.feet.x, controls.feet.y + 1.52, controls.feet.z]))
  const character = Array.from(eyes)
  // A avatar taken: the character's eyes held until its first advance, then its body's.
  controls.possess({ body })
  assert.equal(loop.eyes?.(eyes), true)
  assert.deepEqual(Array.from(eyes), character, 'held, as the camera stands until its first step')
  live(1 / 60)
  body.position.set(4, 0, -10)
  live(1 / 60)
  assert.equal(loop.eyes?.(eyes), true)
  assert.deepEqual(Array.from(eyes), [4, 0, -10], 'a avatar’s body where the frame placed it')
  controls.kind = 'orbit'
  assert.equal(loop.eyes, undefined, 'the orbit’s camera is the view target')
  controls.dispose()
})

test('a avatar’s arm that holds its parent’s roll reads the body’s turn: the camera behind it, upright', () => {
  const { camera, controls, body, live } = world()
  controls.possess({ body, arm: { armLength: 2, armCollision: false, armInheritRoll: false } })
  live(1 / 60)
  // The body turns a quarter left, rolled a quarter: inherited, the camera would lie on its side.
  body.rotation.set(0, Math.PI / 2, Math.PI / 2, 'YXZ')
  live(1 / 60)
  assert.deepEqual(round(camera.position.toArray()), [2, 0, -10], 'behind the body as it faces')
  assert.deepEqual(round(camera.up.clone().applyQuaternion(camera.quaternion).toArray()), [0, 1, 0])
  controls.dispose()
})

test('a avatar’s arm that follows the look and holds its pitch reads the look’s turn: level, behind it', () => {
  const { camera, surface, controls, body, live } = world()
  body.rotation.set(0, Math.PI / 2, 0)
  controls.lookSpeed = Math.PI / 400
  const arm = { armLength: 2, armCollision: false, armFollowsLook: true, armInheritPitch: false }
  controls.possess({ body, arm })
  live(1 / 60)
  fixtureDrag(surface, 0, 100) // A quarter turn down: the arm holds level.
  live(1 / 60)
  assert.deepEqual(round(camera.position.toArray()), [2, 0, -10], 'behind the look, level')
  controls.dispose()
})

test('an arm setting written while a avatar is in hand is its arm’s at once: a rotation lag turned on lags', () => {
  const { camera, controls, body, live } = world()
  const avatar = { body, arm: { armLength: 2, armCollision: false } }
  controls.possess(avatar)
  live(1 / 60)
  controls.armRotationLag = true
  controls.armRotationLagSpeed = 6
  body.rotation.set(0, Math.PI / 2, 0)
  live(1 / 60)
  // A tenth of the quarter turn: 9° round from behind (+z) towards +x.
  const turned = (9 * Math.PI) / 180
  assert.deepEqual(
    round(camera.position.toArray()),
    round([2 * Math.sin(turned), 0, -10 + 2 * Math.cos(turned)]),
  )
  controls.dispose()
})

test('`possess` refuses what is not a avatar, and `kind = "avatar"` with none in hand', () => {
  const { controls } = world()
  assert.throws(() => controls.possess({} as Avatar), { code: 'INVALID_AVATAR' })
  assert.throws(() => controls.possess(null as unknown as Avatar), { code: 'INVALID_AVATAR' })
  const astray = { body: new Object3D(), arm: { armProbeChannel: 'nowhere' } }
  assert.throws(() => controls.possess(astray as unknown as Avatar), { code: 'COLLISION_CHANNEL' })
  assert.throws(() => (controls.armProbeChannel = 'nowhere' as never), {
    code: 'COLLISION_CHANNEL',
  })
  assert.equal(controls.armProbeChannel, 'camera', 'refused, nothing changed')
  assert.throws(() => (controls.kind = 'avatar'), { code: 'NO_AVATAR' })
  assert.equal(controls.kind, 'orbit')
  controls.dispose()
})

test('a avatar’s body is walked once a frame — its eyes read where the arm’s mount left it —, and by the eyes where the arm hangs elsewhere', (t) => {
  const { controls, body } = world()
  const loop = controlsLoop(controls),
    eyes = new Float64Array(3)
  const walks = t.mock.method(body, 'updateWorldMatrix')
  controls.possess({ body })
  for (let i = 0; i < 4; i++) {
    loop.update(1 / 60)
    loop.eyes?.(eyes)
    loop.place?.()
  }
  // The first frame walks it twice: its look taken at its first advance, then its placing.
  assert.equal(walks.mock.callCount(), 5)
  // An arm hung from another node: the eyes walk the body themselves.
  const post = new Object3D()
  post.position.set(0, 5, 0)
  controls.armParent = post
  body.position.set(7, 0, -10)
  loop.update(1 / 60)
  loop.eyes?.(eyes)
  loop.place?.()
  loop.update(1 / 60)
  assert.equal(loop.eyes?.(eyes), true)
  assert.deepEqual(Array.from(eyes), [7, 0, -10], 'the body where it is, the arm on the post')
  controls.dispose()
})
