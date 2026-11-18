// A camera's sweep, as an arm camera casts it each frame: `world.raycast(at, { shape })` stops at
// the first body that stops its channel, as wide as its shape, and passes the character it follows.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../math/src/constants.ts'
import { HUMAN_BODY } from '../../../sdk-core/src/collision/characterSettings.ts'
import { channelWords, resolveCollision } from '../../../sdk-core/src/physics/collisionChannels.ts'
import { CommandWriter } from '../../../sdk-core/src/physics/commands.ts'
import { CAST_AT, CAST_WORDS, HIT_AT } from '../../../sdk-core/src/physics/layout.ts'
import { Camera } from '../../../sdk-core/src/world/camera/camera.ts'
import { Vector3 } from '../../../sdk-core/src/world/math/vector3.ts'
import { Ray } from '../../../sdk-core/src/world/math/volumes.ts'
import { Group } from '../../../sdk-core/src/world/object/object3d.ts'
import { jointRig } from './joints/joints.fixture.ts'
import { standCharacter, startModule } from './module.fixture.ts'
import { writeCast } from './raycast.ts'
import { body } from './records.fixture.ts'
import { fakeWorkers, loaded } from './worker.fixture.ts'
import { worldPhysicsAlone } from './worldPhysics.fixture.ts'

const CAMERA = { channel: 'camera' } as const
const SPHERE = { type: 'sphere', radius: 0.2 } as const
const BACK = new Vector3(0, 0, -1)
/** The engine id of the character's capsule in `startModule`'s module of 64 bodies: the slot past
 *  them. */
const CAPSULE = 64

test('a swept sphere stops at the first body that stops it, as wide as its radius', async () => {
  const rig = await jointRig()
  // Along −z: a trigger that senses the camera channel, a wall, a farther wall.
  const trigger = rig.cube(0, 1, -2, 'static')
  trigger.physics = { type: 'static', collision: { responses: { camera: 'sense' } } }
  const wall = rig.cube(0, 1, -4, 'static')
  rig.cube(0, 1, -6, 'static')
  rig.run(1)
  const sweep = { shape: SPHERE, collision: CAMERA, maxDistance: 10 }
  const hit = await rig.raycast(new Ray(new Vector3(0, 1, 0), BACK), sweep)
  assert.equal(hit?.object, wall, 'the trigger is passed through, the farther wall never reached')
  assert.ok(Math.abs(hit!.distance - 3.3) < 0.01, `the sphere stops 0.2 m short: ${hit!.distance}`)
  // Beside the wall a ray passes by; the sphere, 0.2 m wide, meets its edge.
  const beside = new Ray(new Vector3(0.6, 1, 0), BACK)
  assert.equal(await rig.raycast(beside, { exact: true, collision: CAMERA, maxDistance: 10 }), null)
  assert.equal((await rig.raycast(beside, sweep))?.object, wall)
  // Short of the wall, what it senses is no hit.
  const short = await rig.raycast(new Ray(new Vector3(0, 1, 0), BACK), { ...sweep, maxDistance: 3 })
  assert.equal(short, null)
})

/** A camera's sphere swept back 10 m from inside a standing character, through the body `ignored`,
 *  a wall 4 m behind: the engine id of what it meets first. */
async function sweepFromInside(ignored: number) {
  const jolt = await startModule()
  const writer = new CommandWriter()
  writer.add({ ...body(1, 0, 1, 0.5), position: [0, 1, -4] })
  standCharacter(jolt, writer.take(), [0, 0, 0])
  const query = new Uint32Array(CAST_WORDS)
  writeCast(query, [0, 1, 0], [0, 0, -1], 10, ignored, SPHERE)
  query.set(channelWords(resolveCollision(CAMERA, 'solid')), CAST_AT.channel)
  return jolt.cast(query)[HIT_AT.body]
}

test('the character’s camera names its capsule: a sweep passes through it', async () => {
  // The page's side: the camera the frames draw through names the capsule once a body exists.
  const { workers, restore } = fakeWorkers()
  try {
    const camera = new Camera('perspective')
    const runtime = { invalidate() {}, explorer: null }
    const physics = worldPhysicsAlone(runtime, new Group(), () => camera, true)
    await loaded()
    workers[0].onmessage({ data: { type: 'ready' } })
    physics.frame()
    const session = physics.session()!
    assert.equal(session.engineIdOf(camera), -1, 'no character: the camera is no body')
    physics.character.body()!({ ...HUMAN_BODY })
    const capsule = physics.budget.bodies
    assert.equal(session.engineIdOf(camera), capsule, 'the slot past the page’s bodies')
    assert.equal(session.objectOf(capsule), camera, 'a hit on the capsule names the camera')
  } finally {
    restore()
  }
  // The module's side: the capsule answers to that id; a camera's sweep through it meets the wall.
  assert.equal(await sweepFromInside(NO_INDEX), CAPSULE, 'from inside the capsule, the capsule')
  assert.equal(await sweepFromInside(CAPSULE), 1, 'passed through, the wall behind it')
})
