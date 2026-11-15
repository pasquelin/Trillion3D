// A first-person camera is the spring arm at length 0, which stands the camera at the arm's origin,
// the look turning it alone and no probe swept: Unreal's first-person template's camera, a
// `UCameraComponent` on the `head` socket turning as the look (`bUsePawnControlRotation`,
// `TP_FirstPersonCharacter.cpp`). Hung before the eyes in the body's frame turned by the yaw alone
// (`armPivot`), it never enters the head however far the look goes down; hung from a bone
// (`armParent`), it stands where the frame's clip left the bone.
import '../../../camera/pawn/pawnFamily.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { Vector3 } from '../../../../../sdk-core/src/world/math/vector3.ts'
import { animation } from '../../../../../sdk-core/src/world/animation/engine.ts'
import { Mixer } from '../../../../../sdk-core/src/world/animation/index.ts'
import { fixtureDrag } from '../../../camera/controls/controls.fixture.ts'
import { createWorldFrames } from '../frames/frames.ts'
import { controlsLoop } from './controlsHandle.ts'
import { round, standing } from './controlsStanding.fixture.ts'

/** The head of the body standing at the origin: a ball round its axis, its centre 3 cm under the
 *  eye (1.52 m), the face 11 cm before the axis. */
const HEAD = { centre: new Vector3(0, 1.49, 0), radius: 0.11 }

/** How near the head's centre the camera comes at each of nine yaws and every pitch from straight
 *  up to straight down; how far a pitch moves it at one yaw; how low the look goes. */
function sweep(
  arm: Partial<Pick<ReturnType<typeof standing>['controls'], 'armPivot' | 'armOffset'>>,
) {
  const { camera, surface, controls } = standing()
  Object.assign(controls, arm)
  let nearest = Infinity,
    swing = 0,
    lowest = Infinity
  for (let yaw = 0; yaw < 9; yaw++) {
    fixtureDrag(surface, 44, -120) // A ninth of a turn, then the look straight up.
    controls.update(1 / 60)
    const up = camera.position.clone()
    for (let pitch = 0; pitch <= 24; pitch++) {
      nearest = Math.min(nearest, camera.position.distanceTo(HEAD.centre))
      swing = Math.max(swing, camera.position.distanceTo(up))
      lowest = Math.min(lowest, camera.getWorldDirection().y)
      fixtureDrag(surface, 0, 10) // Nine degrees down.
      controls.update(1 / 60)
    }
  }
  controls.dispose()
  return { nearest, swing, lowest }
}

test('a camera hung before the eyes by `armPivot` never enters the head, however far the look goes down', () => {
  const before = sweep({ armPivot: [0, 1.52, -0.12] })
  assert.ok(before.lowest < -0.999, 'the look went straight down')
  assert.ok(before.nearest > HEAD.radius, `${before.nearest} m from the head's centre`)
  assert.ok(before.swing < 1e-9, `a pitch moved it ${before.swing} m`)
  // The witness: the same point before the eyes as an offset in the look's frame swings with the
  // pitch, under the eye, into the jaw.
  const swung = sweep({ armOffset: [0, 0, -0.12] })
  assert.ok(swung.nearest < HEAD.radius, `${swung.nearest} m: in the head`)
})

test('a first-person camera on a bone stands where this frame’s clip left the bone, the look turning it alone', (t) => {
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  const { camera, surface, controls } = standing()
  const scene = new Object3D(),
    model = new Object3D(),
    neck = new Object3D(),
    head = new Object3D()
  ;[neck.name, head.name] = ['neck', 'head']
  model.position.set(0, 0, 4)
  neck.position.set(0, 1.4, 0)
  head.position.set(0, 0.1, 0)
  scene.add(model.add(neck.add(head)))
  // A nod and a sway: the head turns down a twelfth of a half turn, the neck slides aside and down.
  const s = Math.sin(-Math.PI / 24),
    c = Math.cos(-Math.PI / 24)
  const nod = animation.clip('nod', 1, [
    animation.quaternionTrack('head.quaternion', [0, 0.5, 1], [0, 0, 0, 1, s, 0, 0, c, 0, 0, 0, 1]),
    animation.vectorTrack('neck.position', [0, 0.5, 1], [0, 1.4, 0, 0.05, 1.36, 0, 0, 1.4, 0]),
  ])
  new Mixer(model).clipAction(nod).play()
  Object.assign(controls, { armParent: head, armPivot: [0, 0.05, -0.12] })
  const loop = controlsLoop(controls),
    frames = createWorldFrames()
  frames.step(loop, scene, null) // The first frame spans nothing.
  const placed = new Set<string>()
  for (let frame = 1; frame <= 40; frame++) {
    now += 16
    // Every fifth frame the look goes down: the camera turns, its place stays the bone's.
    if (frame % 5 === 0) fixtureDrag(surface, 0, 20)
    frames.step(loop, scene, null)
    head.updateWorldMatrix(true, false)
    const eye = new Vector3(0, 0.05, -0.12).applyMatrix4(head.matrixWorld)
    assert.deepEqual(round(camera.position.toArray()), round(eye.toArray()), `frame ${frame}`)
    placed.add(round(eye.toArray()).join())
  }
  assert.ok(placed.size > 30, 'the clip moved the bone frame after frame')
  assert.ok(camera.getWorldDirection().y < -0.9, 'the look went down')
  controls.dispose()
})
