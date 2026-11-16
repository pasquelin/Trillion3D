// `possess` inside a frame — from a avatar's drive, from the character's landing, from a mixer's event
// —, `unpossess` with the character in hand, and what a avatar let go or the character taken again is
// told, as Unreal's and `UnPossess` do.
import './avatarFamily.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { CharacterSettings } from '../../../../../sdk-core/src/collision/characterSettings.ts'
import { animation } from '../../../../../sdk-core/src/world/animation/engine.ts'
import { Mixer } from '../../../../../sdk-core/src/world/animation/index.ts'
import { installRich } from '../../../../../sdk-core/src/world/animation/kit.fixture.ts'
import { fixtureDrag, fixtureSurface } from '../../../camera/controls/controls.fixture.ts'
import { floorPhysics } from '../characterSource.fixture.ts'
import { createWorldFrames } from '../frames/frames.ts'
import { controlsLoop, worldControlsHandle } from './controlsHandle.ts'
import type { Avatar } from '../../../modules/avatar/engine.ts'

/** The floor fixture's body, told `onLand` as it comes down on the floor; each body made counted. */
function landingPhysics() {
  const floor = floorPhysics(),
    made = { bodies: 0 }
  const physics = {
    ...floor,
    body() {
      const make = floor.body()
      return (
        make &&
        ((settings: CharacterSettings) => {
          made.bodies++
          const body = make(settings),
            { advance } = body
          let grounded = false
          body.advance = (delta, input, events) => {
            const feet = advance(delta, input, events)
            if (body.onGround && !grounded) events?.onLand?.(1)
            grounded = body.onGround
            return feet
          }
          return body
        })
      )
    },
  }
  return { physics, made }
}

/** `world.controls` of `kind` over a camera at `(0, 2, 5)`; `frame()` runs one of the world's
 *  frames at 60 Hz, the controls advanced, then placed. */
function world(kind: 'orbit' | 'character' = 'orbit') {
  const camera = new Camera('perspective')
  camera.position.set(0, 2, 5)
  const surface = fixtureSurface(400)
  const { physics, made } = landingPhysics()
  const controls = worldControlsHandle(
    kind,
    () => camera,
    surface.element,
    () => {},
    physics,
  )
  const loop = controlsLoop(controls)
  const frame = () => {
    loop.update(1 / 60)
    loop.place?.()
  }
  return { camera, surface, controls, loop, frame, made }
}

/** The camera's place and turn, as numbers. */
const poseOf = (camera: Camera) => [...camera.position.toArray(), ...camera.quaternion.toArray()]

/** A avatar of a body turned a quarter left at `(0, 0, −10)`, its arm following the look. */
function turnedAvatar(): Avatar {
  const body = new Object3D()
  body.position.set(0, 0, -10)
  body.rotation.set(0, Math.PI / 2, 0)
  return { body, arm: { armLength: 4, armFollowsLook: true, armCollision: false } }
}

/** Whether `q` is a turn: a quaternion of unit length, never the zeros of a camera written unturned. */
const unit = (q: number[]) => Math.abs(Math.hypot(...q) - 1) < 1e-12

test('a avatar taken in another’s drive is set up by its own first advance, at the next frame, as one taken between frames', () => {
  const inFrame = world()
  let taken = false
  inFrame.controls.possess({
    body: new Object3D(),
    drive() {
      if (!taken) inFrame.controls.possess(turnedAvatar())
      taken = true
    },
  })
  inFrame.frame()
  assert.ok(unit(poseOf(inFrame.camera).slice(3)), 'the camera is never written unturned')
  inFrame.frame()
  const between = world()
  between.controls.possess({ body: new Object3D() })
  between.frame()
  between.controls.possess(turnedAvatar())
  between.frame()
  assert.deepEqual(poseOf(inFrame.camera), poseOf(between.camera))
})

test('the character taken in a avatar’s drive is made at the next frame where the camera stood, as one taken between frames', () => {
  const inFrame = world()
  let taken = false
  inFrame.controls.possess({
    body: new Object3D(),
    drive() {
      if (!taken) inFrame.controls.possess('character')
      taken = true
    },
  })
  inFrame.frame()
  assert.deepEqual(inFrame.camera.position.toArray(), [0, 2, 5], 'nothing placed in that frame')
  assert.ok(unit(poseOf(inFrame.camera).slice(3)))
  inFrame.frame()
  const between = world()
  between.controls.possess('character')
  between.frame()
  assert.deepEqual(inFrame.controls.feet.toArray(), between.controls.feet.toArray())
  assert.deepEqual(inFrame.camera.position.toArray(), between.camera.position.toArray())
})

test('a avatar taken on the character’s landing waits for its first advance; the camera stands still that frame', () => {
  const landing = world('character')
  const avatar = turnedAvatar()
  landing.controls.onLand = () => landing.controls.possess(avatar)
  let frames = 0,
    before: number[] = []
  while (landing.controls.avatar !== avatar && frames < 120) {
    before = poseOf(landing.camera)
    landing.frame()
    frames++
  }
  assert.ok(frames > 1 && frames < 120, `landed at frame ${frames}`)
  assert.deepEqual(poseOf(landing.camera), before, 'the frame it lands in places nothing')
  landing.frame()
  const between = world('character')
  for (let i = 0; i < frames; i++) between.frame()
  between.controls.possess(turnedAvatar())
  between.frame()
  assert.deepEqual(poseOf(landing.camera), poseOf(between.camera))
})

test('a avatar taken in a mixer’s event, between the controls’ step and the camera’s, waits for its first advance', (t) => {
  t.mock.method(performance, 'now', () => 0)
  installRich()
  const run = (inEvent: boolean) => {
    const { camera, controls, loop } = world()
    const frames = createWorldFrames(undefined, 1000 / 60),
      scene = new Object3D(),
      root = new Object3D()
    scene.add(root)
    controls.possess({ body: new Object3D() })
    for (let i = 0; i < 3; i++) frames.step(loop, scene)
    const before = poseOf(camera)
    const clip = animation.clip('cue', 1, [], { events: [{ time: 0, name: 'cue' }] })
    const action = new Mixer(root).clipAction(clip)
    if (inEvent) action.onEvent = () => controls.possess(turnedAvatar())
    action.play()
    frames.step(loop, scene)
    const after = poseOf(camera)
    if (!inEvent) controls.possess(turnedAvatar())
    frames.step(loop, scene)
    return { before, after, placed: poseOf(camera), avatar: controls.avatar }
  }
  const inEvent = run(true),
    between = run(false)
  assert.notEqual(inEvent.avatar, null, 'the event took the avatar')
  assert.deepEqual(inEvent.after, inEvent.before, 'the frame of the event places nothing')
  assert.deepEqual(inEvent.placed, between.placed)
})

test('`unpossess` with the character in hand keeps it: no body made, the feet where they stood', () => {
  const { controls, frame, made } = world('character')
  Object.assign(controls, { armLength: 3, armCollision: false })
  for (let i = 0; i < 60; i++) frame()
  controls.possess({ body: new Object3D() })
  frame()
  controls.possess('character')
  for (let i = 0; i < 30; i++) frame()
  const bodies = made.bodies,
    feet = controls.feet.toArray()
  controls.unpossess()
  frame()
  assert.equal(made.bodies, bodies, 'the character in hand is kept')
  assert.deepEqual(controls.feet.toArray(), feet)
  assert.equal(controls.kind, 'character')
  controls.dispose()
})

test('a avatar let go has its input released before it is told, as `AAvatar::UnPossessed`', () => {
  const { surface, controls, frame } = world()
  const heard: string[] = []
  controls.possess({
    body: new Object3D(),
    vehicle: { drive: (input) => void heard.push(input.throttle ? 'pressed' : 'released') },
    onUnpossessed: () => void heard.push('told'),
  })
  frame()
  surface.key('keydown', { code: 'KeyW' })
  frame()
  controls.unpossess()
  assert.deepEqual(heard, ['pressed', 'released', 'told'])
  // A page's avatar hears its move released once, however it is let go.
  const moves: number[] = []
  controls.possess({ body: new Object3D(), drive: (input) => void moves.push(input.forward) })
  surface.key('keydown', { code: 'KeyW' })
  frame()
  controls.unpossess()
  controls.dispose()
  assert.deepEqual(moves, [1, 0])
})

test('the character taken again looks level at its body’s turn, as `Possess` sets the control rotation', () => {
  const { camera, surface, controls, frame } = world('character')
  controls.lookSpeed = Math.PI / 400
  frame()
  fixtureDrag(surface, -100, 60)
  frame()
  const looked = camera.getWorldDirection()
  assert.ok(looked.y < -0.3, `looking down: ${looked.y}`)
  controls.possess({ body: new Object3D() })
  frame()
  controls.possess('character')
  frame()
  const level = camera.getWorldDirection()
  assert.ok(Math.abs(level.y) < 1e-12, `level: ${level.y}`)
  const flat = Math.hypot(looked.x, looked.z)
  assert.ok(
    Math.abs(level.x - looked.x / flat) < 1e-12 && Math.abs(level.z - looked.z / flat) < 1e-12,
  )
  controls.dispose()
})
