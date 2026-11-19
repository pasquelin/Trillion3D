// A body at rest stands on what bears it (`DEFAULT_PENETRATION_SLOP`, `options.ts`). A body moved
// by a cast — every ragdoll's part, a `ccd` body once a step carries it past three quarters of its
// inner radius (Jolt's `mLinearCastThreshold`) — lands `min(slop, ¼ inner radius)` in what it meets
// (`mLinearCastMaxPenetration`) and rests there, its contacts pushing it out only past the slop: the
// slop is how deep it rests, 5 mm, never the 2 cm Jolt is made with, at which a hand or a calf
// lies seen sunk in the ground. The module as made holds that same slop — its twin in `world.cpp` —:
// a world whose slop is never written rests the body as deep as one the page wrote it in at start.
// On the committed module.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { BODY_INDEX, FLAG, POSE_WORDS, SHAPE } from '../../../../sdk-core/src/physics/layout.ts'
import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import {
  DEFAULT_PENETRATION_SLOP,
  GRAVITY_PRESETS,
  PHYSICS_STEP,
} from '../../../../sdk-core/src/physics/options.ts'
import { startModule, type Module } from '../module.fixture.ts'
import { body, id } from '../records.fixture.ts'

/** The deepest a body at rest may stand in what bears it, m: the rule's 5 mm (why, at
 *  `DEFAULT_PENETRATION_SLOP`), written as a number — a default set deeper again turns this red
 *  instead of carrying the bound down with it. */
const RESTS_WITHIN = 0.005
/** How far from where it truly meets the ground a cast reports the hit, m: its collision tolerance
 *  (Jolt's `cDefaultCollisionTolerance`) — what a landing depth may stand off the slop. */
const TOLERANCE = 1e-4

/** The ball's radius, m: its inner radius, a quarter of which, 25 mm, lies past both slops — at
 *  2 cm it would land the whole 2 cm in. */
const RADIUS = 0.1
/** How high over the ground its lowest point starts, m, and how fast it is thrown down, m/s: its
 *  first step, 0.2 m long, carries it past three quarters of its radius (cast) and past the gap,
 *  which lies beyond the 2 cm a contact is found ahead of a body (`mSpeculativeContactDistance`) —
 *  no contact stops it at the surface: its cast alone lands it. */
const GAP = 0.1
const SPEED = 12
/** The steps it is left to rest after its landing: a second. */
const REST = 60

/** How deep, m, `jolt`'s `ccd` ball comes to rest in a static floor whose top is y = 0, put `GAP`
 *  over it and thrown down at `SPEED`, `REST` steps run. */
function restDepth(jolt: Module) {
  const writer = new CommandWriter()
  writer.gravity([0, -GRAVITY_PRESETS.earth, 0])
  writer.add({ ...body(id(0), 0, -0.5, 0.5), size: [20, 0.5, 20] })
  const ball = body(id(1), 2, RADIUS + GAP, RADIUS, FLAG.ccd)
  writer.add({ ...ball, shape: SHAPE.sphere, size: [RADIUS, 0, 0] })
  jolt.step(writer.take(), 0)
  writer.velocity(1, [0, -SPEED, 0])
  let height = NaN
  for (let s = 0; s < REST; s++) {
    const count = jolt.step(s === 0 ? writer.take() : null, PHYSICS_STEP)
    const words = jolt.poses(count),
      floats = new Float32Array(words.buffer, words.byteOffset, words.length)
    for (let at = 0; at < count * POSE_WORDS; at += POSE_WORDS)
      if ((words[at] & BODY_INDEX) === 1) height = floats[at + 2]
  }
  assert.ok(Number.isFinite(height), 'the ball is posed')
  return RADIUS - height
}

/** A committed module whose page never writes its slop — its `jolt_penetration_slop` answered as
 *  done, unrun —: the module as made (`jolt_init`). */
async function asMade(t: TestContext) {
  const instantiate = WebAssembly.instantiate
  t.mock.method(
    WebAssembly,
    'instantiate',
    async (module: WebAssembly.Module, imports: WebAssembly.Imports) => {
      const { exports } = (await instantiate(module, imports)) as WebAssembly.Instance
      return { exports: { ...exports, jolt_penetration_slop: () => 0 } }
    },
  )
  try {
    return await startModule()
  } finally {
    t.mock.restoreAll()
  }
}

/** Millimetres of `metres` to the hundredth, as a failure tells them — a depth read against the
 *  slop's 5 mm. */
const mm = (metres: number) => (metres * 1000).toFixed(2)

test('a ball cast onto the ground by its speed rests no deeper in it than 5 mm, the world’s slop — the module’s own as made, its slop written or not', async (t) => {
  const written = restDepth(await startModule())
  // Landed by its cast — moved step by step, it would stop at the surface, at any slop —, it rests
  // at the slop.
  assert.ok(
    Math.abs(written - DEFAULT_PENETRATION_SLOP) <= TOLERANCE,
    `it rests ${mm(written)} mm in the ground: not the ${mm(DEFAULT_PENETRATION_SLOP)} mm slop its cast lands it at`,
  )
  // Resting at the slop, it rests within the rule as long as the slop does.
  assert.ok(
    DEFAULT_PENETRATION_SLOP <= RESTS_WITHIN,
    `the slop it rests at, ${mm(DEFAULT_PENETRATION_SLOP)} mm, is past the ${mm(RESTS_WITHIN)} mm a body at rest may`,
  )
  const made = restDepth(await asMade(t))
  assert.equal(
    made,
    written,
    `its slop never written, it rests ${mm(made)} mm in: the module's own slop is not the page's`,
  )
})
