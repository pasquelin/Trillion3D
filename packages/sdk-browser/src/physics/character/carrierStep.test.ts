// A body that walks from a still floor onto a moving carrier, or off one, is moved over that step
// with the floor's velocity read before it (`character.cpp` `moveCharacter`); the module writes
// that velocity apart (`CHARACTER_STATE_AT.carried`), and the driver takes it from what the body
// moved. Taking the velocity of the floor it stands on after the step instead, the body reads
// the carrier's whole speed as its own for one step, the wrong way: a stride, a head bob, a turn.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import { HUMAN_BODY } from '../../../../sdk-core/src/collision/characterSettings.ts'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { CHARACTER_STATE_AT } from '../../../../sdk-core/src/physics/layout.ts'
import type { CharacterInput } from '../../../../sdk-core/src/collision/characterDrive.ts'
import { joinedWords } from '../../../../math/src/sequence/joined.ts'
import { standCharacter, startModule } from '../module.fixture.ts'
import { body } from '../records.fixture.ts'

/** The carrier's speed along z, across the walk, m/s. */
const SPEED = 1.5
/** The carrier: a plate 4 cm thick on the floor, from x = 1 to 7, long along z. */
const PLATE = { centre: [4, 0.02, 0], half: [3, 0.02, 30] } as const
/** The largest own velocity across the walk a body reads, m/s: the float's rounding. */
const ACROSS = 0.05

/** A module with a still floor under y = 0, the plate on it moving along z, and the human
 *  character standing at `x`; it walks `wish` for 1.5 s. Returns the largest own velocity along z
 *  the body reads on its feet, and whether it stood on the plate and on the floor. */
async function walk(x: number, wish: CharacterInput) {
  const jolt = await startModule()
  const writer = new CommandWriter()
  writer.gravity([0, -9.81, 0])
  writer.add({ ...body(0, 0, 0, 0), position: [0, -0.5, 0], size: [50, 0.5, 50] })
  writer.add({ ...body(1, 1, 0, 0), position: PLATE.centre, size: PLATE.half })
  const driver = standCharacter(jolt, writer.take(), [x, 0.1, 0], HUMAN_BODY)
  let worst = 0,
    z = 0
  const stood = new Set<number>()
  for (let t = 0; t < 2; t += PHYSICS_STEP) {
    // Still for its first 0.5 s, the body settles on its feet; then it walks.
    driver.press(t < 0.5 ? { wishX: 0, wishZ: 0 } : wish, 0)
    z += SPEED * PHYSICS_STEP
    writer.moveKinematic(1, [PLATE.centre[0], PLATE.centre[1], z], [0, 0, 0, 1])
    const move = driver.command(PHYSICS_STEP, true)
    jolt.step(joinedWords([writer.take(), move].filter((w) => w !== null)), PHYSICS_STEP)
    const state = jolt.character()
    driver.read(state, PHYSICS_STEP)
    const report = driver.report()
    if (t < 0.5 || !report?.grounded) continue
    worst = Math.max(worst, Math.abs(report.velocity[2]))
    stood.add(state[CHARACTER_STATE_AT.carrier])
  }
  return { worst, stood }
}

test('a body walking from a still floor onto a moving carrier reads its walk alone at every step', async () => {
  const { worst, stood } = await walk(-1, { wishX: 1, wishZ: 0 })
  assert.deepEqual([...stood].sort(), [-1, 1], 'it walks from the floor onto the plate')
  assert.ok(worst < ACROSS, `${worst} m/s of its own across the walk`)
})

test('a body walking off a moving carrier onto a still floor reads its walk alone at every step', async () => {
  const { worst, stood } = await walk(2, { wishX: -1, wishZ: 0 })
  assert.deepEqual([...stood].sort(), [-1, 1], 'it walks from the plate onto the floor')
  assert.ok(worst < ACROSS, `${worst} m/s of its own across the walk`)
})
