// The sweep a character's camera arm asks of the physics (`CharacterBody.probe`), on the committed
// module: in the camera channel, through the character's own capsule, the clear share answered.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { HUMAN_BODY } from '../../../../sdk-core/src/collision/characterSettings.ts'
import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import {
  bodyCollision,
  type CollisionChannel,
  type CollisionResponse,
} from '../../../../sdk-core/src/physics/collisionChannels.ts'
import { standCharacter, startModule } from '../module.fixture.ts'
import { body } from '../records.fixture.ts'
import { createPhysicsCharacter, type CharacterPort } from './physicsCharacter.ts'
import { createArmProbe } from './armSweep.ts'

/** The engine id of the character's capsule in `startModule`'s module of 64 bodies. */
const CAPSULE = 64

/** The share of a 10 m sweep of a 0.2 m sphere, back along +z from the standing character's eye,
 *  that is clear: a wall 4 m behind when `walled`, answering the camera channel by `camera`, the
 *  capsule passed through as `self` says. */
async function clearShare(
  walled: boolean,
  self = CAPSULE,
  camera: CollisionResponse = 'block',
  channel: CollisionChannel = 'camera',
) {
  const jolt = await startModule()
  const writer = new CommandWriter()
  const collision = { responses: { camera, visibility: 'ignore' as const } }
  const filter = writer.filter(bodyCollision({ type: 'static', collision }), true)
  if (walled) writer.add({ ...body(1, 0, 1, 0.5), position: [0, 1.5, 4], filter })
  standCharacter(jolt, writer.take(), [0, 0, 0])
  const port: CharacterPort = {
    send() {},
    hear: null,
    at: () => 1,
    gravity: () => -9.8,
    cast: (query, answer) => answer(jolt.cast(query)),
    self,
  }
  const character = createPhysicsCharacter(port, { ...HUMAN_BODY })
  let share = NaN
  character.probe!([0, 1.52, 0], [0, 1.52, 10], 0.2, channel, (clear) => (share = clear))
  return share
}

test('the arm’s sweep stops short of a wall by its radius and passes through the character', async () => {
  // The wall's face is 3.5 m behind: the sphere's centre stops 0.2 m short of it, at 3.3 of 10 m.
  const share = await clearShare(true)
  assert.ok(Math.abs(share - 0.33) < 0.002, `clear share ${share}`)
  assert.equal(await clearShare(false), 1, 'nothing behind: all of it')
  const own = await clearShare(true, NO_INDEX)
  assert.ok(own < 0.05, `its own capsule stops a sweep that does not pass it: ${own}`)
  // The camera channel's: a wall that lets the camera through, or only overlaps it, holds no arm.
  assert.equal(await clearShare(true, CAPSULE, 'ignore'), 1)
  assert.equal(await clearShare(true, CAPSULE, 'overlap'), 1)
  // Swept in another channel (`armProbeChannel`): a wall the visibility channel passes holds none.
  assert.equal(await clearShare(true, CAPSULE, 'block', 'visibility'), 1)
})

test('a sweep of no length is clear, and asks nothing of the physics', async () => {
  let asked = 0
  const port: CharacterPort = {
    send() {},
    hear: null,
    at: () => 1,
    gravity: () => -9.8,
    cast: () => void asked++,
    self: CAPSULE,
  }
  const character = createPhysicsCharacter(port, { ...HUMAN_BODY })
  let share = NaN
  character.probe!([1, 2, 3], [1, 2, 3], 0.2, 'camera', (clear) => (share = clear))
  assert.deepEqual([share, asked], [1, 0])
})

test('a possessed pawn’s probe passes through the body it names, not through others', async () => {
  const jolt = await startModule()
  const writer = new CommandWriter()
  const filter = writer.filter(bodyCollision({ type: 'static' }), true)
  // The pawn's own body around the origin, a wall 4 m behind.
  writer.add({ ...body(1, 0, 1.5, 0.5), filter })
  writer.add({ ...body(2, 0, 1, 0.5), position: [0, 1.5, 4], filter })
  standCharacter(jolt, writer.take(), [20, 0, 0])
  const sweep = (self: number) => {
    let share = NaN
    const probe = createArmProbe(
      (query, answer) => answer(jolt.cast(query)),
      () => self,
    )
    probe([0, 1.5, 0], [0, 1.5, 10], 0.2, 'camera', (clear) => (share = clear))
    return share
  }
  assert.ok(Math.abs(sweep(1) - 0.33) < 0.002, `through its own body, to the wall: ${sweep(1)}`)
  assert.ok(sweep(NO_INDEX) < 0.05, 'its body stops a sweep that does not pass it')
})
