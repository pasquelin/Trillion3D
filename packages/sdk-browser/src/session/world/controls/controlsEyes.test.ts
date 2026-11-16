// Where the physics streams while the controls change hands inside a frame: around the eyes of the
// avatar in hand once it has advanced — the character's included —, until then around the eyes last
// streamed, or the camera where there were none; never around a character not yet set up, at the
// origin. As the camera is placed only by a controller that advanced (`controlsLoop.ts`), and as
// Unreal streams around its view target's eyes.
import './avatarFamily.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { animation } from '../../../../../sdk-core/src/world/animation/engine.ts'
import { Mixer } from '../../../../../sdk-core/src/world/animation/index.ts'
import { installRich } from '../../../../../sdk-core/src/world/animation/kit.fixture.ts'
import { fixtureSurface } from '../../../camera/controls/controls.fixture.ts'
import { floorPhysics } from '../characterSource.fixture.ts'
import { createWorldFrames } from '../frames/frames.ts'
import { controlsLoop, worldControlsHandle } from './controlsHandle.ts'

/** Where a frame streamed: the eyes the controls gave, or the camera. */
type Streamed = number[] | 'camera'

/** Whether `eyes` are within `within` of `to`, axis by axis. */
const near = (eyes: Streamed, to: number[], within: number[]) =>
  Array.isArray(eyes) && eyes.every((v, k) => Math.abs(v - to[k]) <= within[k])

test('the streaming keeps the eyes it had through the frame a mixer’s event changes hands in, then has the new avatar’s', (t) => {
  t.mock.method(performance, 'now', () => 0)
  installRich()
  const camera = new Camera('perspective')
  camera.position.set(50, 2, 80)
  const surface = fixtureSurface(400).element
  const controls = worldControlsHandle(
    'orbit',
    () => camera,
    surface,
    () => {},
    floorPhysics(),
  )
  const loop = controlsLoop(controls)
  const frames = createWorldFrames(undefined, 1000 / 60),
    scene = new Object3D()
  // The physics' frame records where it streams.
  const streamed: Streamed[] = [],
    out = new Float64Array(3)
  const physics = {
    time() {},
    frame: (eyes?: (out: Float64Array) => boolean) => (
      streamed.push(eyes?.(out) ? [...out] : 'camera'),
      false
    ),
  }
  const clip = animation.clip('cue', 1, [], { events: [{ time: 0, name: 'cue' }] })
  /** `count` frames, the first taking what `take` takes in a mixer's event; what they streamed. */
  const run = (count: number, take?: () => void) => {
    const from = streamed.length
    if (take) {
      const root = new Object3D()
      scene.add(root)
      const action = new Mixer(root).clipAction(clip)
      action.onEvent = take
      action.play()
    }
    for (let i = 0; i < count; i++) frames.step(loop, scene, physics)
    return streamed.slice(from)
  }
  assert.deepEqual(run(2), ['camera', 'camera'], 'the orbit: around the camera')
  // The character taken: around the camera that frame, then its eyes where the camera stood.
  const [taken, ...walking] = run(3, () => controls.possess('character'))
  assert.equal(controls.avatar, 'character')
  assert.equal(taken, 'camera', 'no eyes before: the camera, never its feet at the origin')
  for (const eyes of walking) assert.ok(near(eyes, [50, 2, 80], [1e-9, 0.05, 1e-9]), `${eyes}`)
  // A avatar taken while the character falls: the eyes last streamed are held through that frame.
  const avatar = { body: new Object3D() }
  avatar.body.position.set(-30, 0, 0)
  const last = streamed.at(-1)
  const [held, ...driven] = run(2, () => controls.possess(avatar))
  assert.equal(controls.avatar, avatar)
  assert.deepEqual(held, last, 'the character’s, as they were streamed')
  for (const eyes of driven) assert.ok(near(eyes, [-30, 0, 0], [1e-9, 1e-9, 1e-9]), `${eyes}`)
  // Given back to the orbit, nothing is held: the next character taken streams the camera first.
  controls.unpossess()
  assert.deepEqual(run(1), ['camera'])
  const [again, ...after] = run(2, () => controls.possess('character'))
  assert.equal(again, 'camera')
  assert.ok(Array.isArray(after[0]))
  controls.dispose()
})
