import test from 'node:test'
import assert from 'node:assert/strict'
import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import { EVENT_WORDS, POSE_WORDS } from '../../../../sdk-core/src/physics/layout.ts'
import {
  GRAVITY_PRESETS,
  PHYSICS_MATERIALS,
  PHYSICS_STEP,
} from '../../../../sdk-core/src/physics/options.ts'
import { HUMAN_BODY } from '../../../../sdk-core/src/collision/characterSettings.ts'
import type { CharacterInput } from '../../../../sdk-core/src/collision/characterDrive.ts'
import { createCharacterDriver } from './characterDriver.ts'
import { standCharacter, startModule, type Module } from '../module.fixture.ts'
import { body } from '../records.fixture.ts'
import { joinedWords } from '../../../../math/src/sequence/joined.ts'

const STILL: CharacterInput = { wishX: 0, wishZ: 0 }
const EAST: CharacterInput = { wishX: 1, wishZ: 0 }

/** A box body: its slot, motion, centre and half sizes, turned by `quaternion`. */
const block = (
  slot: number,
  motion: number,
  centre: number[],
  half: [number, number, number],
  quaternion = [0, 0, 0, 1],
) => ({ ...body(slot, motion, 0, 0), position: centre, size: half, quaternion })

/** A module with a floor of `friction` under y = 0 and `blocks`, and the character of `settings`,
 *  the human one unless told otherwise, standing at `feet`. */
async function world(
  blocks: ReturnType<typeof block>[],
  feet = [0, 0, 0],
  friction = 0.5,
  settings = HUMAN_BODY,
) {
  const jolt = await startModule()
  const writer = new CommandWriter()
  writer.gravity([0, -9.81, 0])
  writer.add({ ...block(0, 0, [0, -0.5, 0], [50, 0.5, 50]), friction })
  for (const b of blocks) writer.add(b)
  return { jolt, driver: standCharacter(jolt, writer.take(), feet, settings) }
}

/** Steps as the worker does for `seconds`, the character driven by `input`; returns its feet. */
function live(
  { jolt, driver }: { jolt: Module; driver: ReturnType<typeof createCharacterDriver> },
  seconds: number,
  input: CharacterInput,
  each: (jolt: Module, t: number) => Uint32Array | null = () => null,
) {
  driver.press(input, 0)
  let top = -Infinity
  const xs = new Map<number, number>()
  /** Each contact record of the run: `enter` or `leave` and the two engine ids. */
  const events: string[] = []
  for (let t = 0; t < seconds; t += PHYSICS_STEP) {
    const move = driver.command(PHYSICS_STEP, jolt.active() > 0)
    const extra = each(jolt, t)
    const words = [extra, move].filter((w) => w !== null)
    const count = jolt.step(joinedWords(words), PHYSICS_STEP)
    const poses = jolt.poses(count),
      floats = new Float32Array(poses.buffer, poses.byteOffset, poses.length)
    for (let r = 0; r < count; r++)
      xs.set(poses[r * POSE_WORDS] & 0xffffff, floats[r * POSE_WORDS + 1])
    const records = jolt.events()
    for (let at = 0; at < records.length; at += EVENT_WORDS)
      events.push(`${records[at] === 1 ? 'enter' : 'leave'} ${records[at + 1]} ${records[at + 2]}`)
    driver.read(jolt.character(), PHYSICS_STEP)
    top = Math.max(top, jolt.character()[2])
  }
  const state = jolt.character()
  return { x: state[1], y: state[2], z: state[3], top, xs, events }
}

test('the module character climbs a step up to its step height and is stopped by a higher one', async () => {
  const low = await world([block(1, 0, [7, 0.15, 0], [5, 0.15, 5])])
  const onLow = live(low, 1.5, EAST)
  assert.ok(Math.abs(onLow.y - 0.3) < 0.02 && onLow.x > 1.6, `on the 0.3 m step: ${onLow.y}`)
  const high = await world([block(1, 0, [7, 0.4, 0], [5, 0.4, 5])])
  const blocked = live(high, 1.5, EAST)
  assert.ok(blocked.y < 0.05 && blocked.x < 2, `before the 0.8 m wall: ${blocked.x}`)
})

test('the module character walks up a slope below its steepest and not up one above', async () => {
  const ramp = (degrees: number) => {
    const half = (degrees * Math.PI) / 360
    // A slab turned about z, rising toward +x, its top surface through the origin's height.
    return block(1, 0, [4, 0, 0], [3, 0.1, 5], [0, 0, Math.sin(half), Math.cos(half)])
  }
  const gentle = live(await world([ramp(30)]), 2.5, EAST)
  // The walk (6 m/s) carries the body over the ramp's top in the time given: the height it reached.
  assert.ok(gentle.top > 0.8, `up the 30° slope: ${gentle.top}`)
  const steep = live(await world([ramp(60)]), 2.5, EAST)
  assert.ok(steep.top < 0.5, `not up the 60° slope: ${steep.top}`)
})

test('the module character rides a moving platform and jumps to the same apex', async () => {
  const deck = block(1, 1, [0, 0.1, 0], [2, 0.1, 2])
  const scene = await world([deck], [0, 0.2, 0])
  live(scene, 0.5, STILL)
  const writer = new CommandWriter()
  /** The deck driven along x at 1 m/s from `from`, a step ahead of each frame. */
  const driven = (from: number) => (_: unknown, t: number) => {
    writer.moveKinematic(1, [from + t + PHYSICS_STEP, 0.1, 0], [0, 0, 0, 1])
    return writer.take()
  }
  const ride = live(scene, 1, STILL, driven(0))
  assert.ok(Math.abs(ride.x - 1) < 0.1, `carried 1 m by the platform: ${ride.x}`)
  const ground = ride.y
  scene.driver.press(STILL, 1)
  const { top } = live(scene, 1, STILL, driven(1))
  const apex = HUMAN_BODY.jumpSpeed ** 2 / (2 * GRAVITY_PRESETS.earth)
  assert.ok(Math.abs(top - ground - apex) < 0.05, `apex ${top - ground} for ${apex}`)
})

test('the module character stops over the movement model whatever the friction of the floor it stands on', async () => {
  const glides: number[] = []
  for (const { friction } of [PHYSICS_MATERIALS.stone, PHYSICS_MATERIALS.ice]) {
    const scene = await world([], [-45, 0, 0], friction)
    const from = live(scene, 3, EAST).x
    glides.push(live(scene, 6, STILL).x - from)
  }
  // About 0.2 m from 6 m/s, one step of the page's input late; the floor's friction does not enter.
  assert.ok(
    glides.every((glide) => glide > 0.1 && glide < 0.45),
    glides.join(', '),
  )
  assert.ok(Math.abs(glides[0] - glides[1]) < 0.02, glides.join(', '))
})

test('the module character stands on a lift setting off, going down, and swinging, at every step', async () => {
  // A deck 0.2 m thick, its top at 5 m, moved each step; the character stands on it, still.
  const scene = await world([block(1, 1, [0, 4.9, 0], [2, 0.1, 2])], [0, 5, 0])
  live(scene, 0.5, STILL)
  const writer = new CommandWriter()
  const ways = {
    down: (t: number) => -1.5 * t,
    swinging: (t: number) => 0.75 * (1 - Math.cos(2 * t)) - 0.75 * Math.sin(2 * t),
  }
  let base = 4.9
  for (const [name, way] of Object.entries(ways)) {
    let worst = 0,
      deck = base
    for (let n = 1; n <= 90; n++) {
      deck = base + way(n * PHYSICS_STEP)
      writer.moveKinematic(1, [0, deck, 0], [0, 0, 0, 1])
      const move = scene.driver.command(PHYSICS_STEP, true)
      scene.jolt.step(joinedWords([writer.take(), move].filter((w) => w !== null)), PHYSICS_STEP)
      scene.driver.read(scene.jolt.character(), PHYSICS_STEP)
      const state = scene.jolt.character()
      worst = Math.max(worst, Math.abs(state[2] - (deck + 0.1)))
      // The deck carries the feet: its slot, and the feet on its top in its frame.
      assert.deepEqual([state[9], Math.round(state[11] * 1e4) / 1e4], [1, 0.1], `${name} ${n}`)
    }
    assert.ok(worst < 1e-4, `${name}: the feet stand ${worst} m off the deck`)
    base = deck
  }
})

test('the module character pushes a crate lighter than its strength', async () => {
  // A 0.6 m cardboard box, too high to step onto: 32 kg, 160 N of friction under a 250 N push.
  const crate = { ...block(1, 2, [1.5, 0.3, 0], [0.3, 0.3, 0.3]), density: 150 }
  const { xs } = live(await world([crate]), 2, EAST)
  const x = xs.get(1) ?? 1.5
  assert.ok(x > 2.5, `the crate was pushed to ${x}`)
})

/** The human character, its crouch allowed, crouched on the floor under a static slab whose
 *  underside stands `room` metres over its standing height over the floor (`capsuleHeight`; under
 *  it where negative), then let up: whether it is still crouched. */
async function crouchedUnder(room: number) {
  const underside = HUMAN_BODY.capsuleHeight + room
  const slab = block(1, 0, [0, underside + 0.5, 0], [5, 0.5, 5])
  const scene = await world([slab], [0, 0, 0], 0.5, { ...HUMAN_BODY, canCrouch: true })
  const crouched = () => scene.driver.report()!.crouched
  // The crouch keeps the centre: the feet rise, then fall back onto the floor.
  live(scene, 1, { ...STILL, crouch: true })
  assert.ok(crouched(), `crouched under the slab ${room} m over its standing height`)
  live(scene, 0.5, { ...STILL, crouch: false })
  return crouched()
}

test('a crouched character stands up where its standing shape would sink into the ceiling within one and a half slops, not past them', async () => {
  // Its feet stand on the floor; Jolt holds its shape its padding (2 cm, `mCharacterPadding`) over
  // that ground, so the standing shape's top stands 2 cm over its standing height and sinks into a
  // slab `room` over that height by 2 cm − room. The swap is refused past 1.5 slops of it (7.5 mm,
  // `character.cpp` reshape). 15 mm of room: it sinks 5 mm, within, and stands up. 9 mm: it sinks
  // 11 mm, past — it stays crouched, where a rule that let a shape sink 11 mm would stand it up.
  // 1 cm under that height: it sinks 30 mm.
  assert.equal(await crouchedUnder(0.015), false, 'stands up, sinking 5 mm into the slab')
  assert.equal(await crouchedUnder(0.009), true, 'stays crouched, its standing shape 11 mm into it')
  assert.equal(await crouchedUnder(-0.01), true, 'stays crouched under a slab 1 cm lower')
})

test('a still character in a world at rest asks for no step: nothing is awake', async () => {
  const scene = await world([])
  live(scene, 1, STILL)
  assert.equal(scene.jolt.active(), 0, 'its inner capsule does not count as awake')
  assert.equal(scene.driver.moving(), false)
})

test('a body thrown at the character twice hears enter and leave each time, named by it', async () => {
  // A weightless crate listening for contacts, bouncing off the capsule it is thrown at.
  const crate = { ...block(1, 2, [2, 0.9, 0], [0.2, 0.2, 0.2]), flags: 4 }
  const scene = await world([{ ...crate, restitution: 1, gravityScale: 0 }])
  const writer = new CommandWriter()
  const thrown = (_: Module, t: number) =>
    t > 0 ? null : (writer.velocity(1, [-4, 0, 0]), writer.take())
  const seen = [
    ...live(scene, 1.5, STILL, thrown).events,
    ...live(scene, 1.5, STILL, thrown).events,
  ]
  assert.deepEqual(
    seen.map((e) => e.split(' ')[0]),
    ['enter', 'leave', 'enter', 'leave'],
    seen.join(', '),
  )
  // 64 page bodies: the character's inner capsule is engine id 64, the crate 1.
  assert.ok(
    seen.every((e) => e.endsWith(' 1 64') || e.endsWith(' 64 1')),
    seen.join(', '),
  )
})
