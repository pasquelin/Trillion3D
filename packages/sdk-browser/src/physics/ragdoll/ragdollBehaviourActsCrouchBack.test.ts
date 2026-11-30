// A crouch an act gives back (`ragdollReflexes.h` law 1, `ragdollRoll.cpp` paceCrouch), measured
// on the test humanoid: it rises at its legs' pace, whatever their strength, as a person stands up
// — never thrown off its soles, back at its standing height, a small one as soon, slowed by its
// weight on the Moon. Lengths in metres, a frame one fixed step.
import test from 'node:test'
import assert from 'node:assert/strict'
import { GRAVITY_PRESETS } from '../../../../sdk-core/src/physics/options.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { G, made, STEP, withPerson, type World } from './ragdollBehaviour.fixture.ts'
import { frames, n, seconds } from './ragdollBehaviourBody.fixture.ts'
import { solesHeight } from './ragdollBehaviourStand.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** How long its crouch is held before it is let go of, s: come down to its full depth and at rest
 *  there; how long it is watched after, s: stood up again and still; how long a state asked of it
 *  first settles, s; and how long a slower rise is watched after — a body hurt, or on the Moon. */
const HELD = 1
const AFTER = 2
const SETTLE = 1.5
const SLOW_AFTER = 3

/** The speed `ragdoll`'s legs follow a rise of its stance at with its soles on the ground, m/s
 *  (`paceCrouch`): their joints' lag, 2·damping / ω, stands its soles its touch gap over it. */
function legsFollow(ragdoll: Ragdoll) {
  const { body, muscle } = ragdoll.tuning
  return (body.touchGap * ragdoll.measures.leg * Math.PI * muscle.frequency) / muscle.damping
}

/** `ragdoll` in `world` watched `time` s as it rises, its soles standing at `ground` and its
 *  pelvis at `stand`: its pelvis's highest, last and fastest rise, m/s; how far its lower sole rose
 *  over `ground` at most; the second its pelvis came back within its touch gap of `stand` to stay,
 *  and the second it came up to `stand` at least, less that gap, to stay (-1: never). */
function risen(world: World, ragdoll: Ragdoll, stand: number, ground: number, time: number) {
  const touch = ragdoll.tuning.body.touchGap * ragdoll.measures.leg
  let [top, off, fastest, back, up] = [-Infinity, -Infinity, 0, -1, -1]
  let end = ragdoll.parts[0].position.y
  for (let f = 0; f < frames(time); f++) {
    world.run(1)
    const y = ragdoll.parts[0].position.y
    fastest = Math.max(fastest, (y - end) / STEP)
    end = y
    top = Math.max(top, y)
    off = Math.max(off, solesHeight(ragdoll) - ground)
    if (Math.abs(stand - y) > touch) back = -1
    else if (back < 0) back = seconds(f + 1)
    if (y < stand - touch) up = -1
    else if (up < 0) up = seconds(f + 1)
  }
  return { top, end, fastest, off, back, up, touch }
}

/** The humanoid on its feet — `setup` asked of it `SETTLE` s before —, crouched `HELD` s and let go
 *  of, watched `time` s (`risen`), its pelvis's standing and crouched heights. */
async function crouchLetGo(setup?: (ragdoll: Ragdoll, world: World) => void, time = AFTER) {
  const world = await ragdollWorld()
  const { ragdoll } = made(world, [0, 0, 0], { asset: withPerson })
  ragdoll.mode = 'active'
  world.run(30)
  // Its soles' ground: the height they stand at, as far over it as its animation holds them.
  const ground = solesHeight(ragdoll)
  if (setup) {
    setup(ragdoll, world)
    world.run(frames(SETTLE))
  }
  const stand = ragdoll.parts[0].position.y
  ragdoll.act('crouch')
  world.run(frames(HELD))
  const deep = ragdoll.parts[0].position.y
  ragdoll.act('crouch', null)
  return { ragdoll, stand, deep, ...risen(world, ragdoll, stand, ground, time) }
}

// Nothing pushes it up: the crouch its act gives back rises no faster than its legs follow it on
// the ground, and its weight stops it at its standing height (`paceCrouch`). Let up as fast as its
// act eases out, its holds threw it off its soles, its pelvis over its standing height.
test('crouched at its full depth and let go of, it stands back up as a person does: back at its standing height, never past it, a sole on the ground at every frame, on its feet at the end', async () => {
  const { ragdoll, stand, deep, top, end, off, back, touch } = await crouchLetGo()
  const told =
    `its pelvis ${n(stand)} m standing, ${n(deep)} crouched, ${n(top)} at most, ` +
    `${n(end)} at the end`
  const depth = ragdoll.tuning.crouch.depth * ragdoll.measures.leg
  assert.ok(stand - deep >= depth - touch, `crouched its whole depth, ${n(depth)} m: ${told}`)
  assert.ok(back >= 0, `back within ${n(touch)} m of its standing height: ${told}`)
  assert.ok(top <= stand + touch, `never past its standing height: ${told}`)
  assert.ok(off <= touch, `a sole on the ground at every frame: the lower ${n(off)} m up at most`)
  assert.ok(ragdoll.is('standing'), `on its feet at the end: ${told}`)
})

/** What hurts it so its legs push next to nothing past its weight (`legsPush`), and the strength
 *  its holds keep: a leg injured at the share past which they push no more (`roll.brake` 3.5,
 *  `injured.weak` 0.85: 0.84), the body's own strength whole; or no health and worn out, its whole
 *  strength `health.floor` by what `fatigue.weak` leaves. */
const HURT = [
  {
    what: 'a leg injured at 0.84',
    hurt: (ragdoll: Ragdoll) => ragdoll.act('injuredLeg', { weight: 0.84, side: 1 }),
    strength: () => 1,
  },
  {
    what: 'no health and worn out',
    hurt: (ragdoll: Ragdoll) => {
      ragdoll.act('health', { value: 0 })
      ragdoll.act('fatigue', { value: 0.5 })
    },
    strength: ({ tuning }: Ragdoll) => tuning.health.floor * (1 - tuning.fatigue.weak),
  },
]

// However weak its legs, nothing in the rise of a crouch it gives back waits on their push past its
// weight (`paceCrouch`): up at its legs' pace, d / v, stopped by its weight, v / 2g, its holds
// lagging their aim by 2 / ω of `muscle.hold` at the strength left them. Held to that push, it
// stayed crouched on its feet for as long as it was hurt. A body this weak stands where its weak
// holds leave it — sunk under its stance's height before it crouched, as high as it came up after
// —: it comes back up to its standing height at least.
test('its legs pushing next to nothing past its weight — a leg injured at 0.84, or no health and worn out —, a crouch let go of still rises: back up to its standing height within the time its legs, its weight and its holds give, a sole on the ground at every frame', async () => {
  for (const { what, hurt, strength } of HURT) {
    const { ragdoll, stand, deep, top, end, off, up, touch } = await crouchLetGo(hurt, SLOW_AFTER)
    const follow = legsFollow(ragdoll)
    const lag = 1 / (Math.PI * ragdoll.tuning.muscle.hold * strength(ragdoll))
    const most = (stand - deep) / follow + follow / (2 * G) + lag
    const told =
      `${what}: its pelvis ${n(stand)} m standing, ${n(deep)} crouched, ${n(top)} at most, ` +
      `${n(end)} at the end, up again at ${n(up)} s`
    assert.ok(up >= 0 && up <= most, `back up to its standing height within ${n(most)} s: ${told}`)
    assert.ok(off <= touch, `a sole on the ground at every frame: ${n(off)} m up at most (${what})`)
  }
})

// A small crouch comes back as soon, in proportion: at its legs' pace, as a large one does
// (`paceCrouch`). Held to a time drawn from its depth, a flinch's duck came back three times as
// slowly as its act let go of it.
test("a flinch's duck comes back up at its legs' pace, as a person straightens: its pelvis rising as fast as its legs follow, back at its standing height, never past it, a sole on the ground at every frame", async () => {
  const world = await ragdollWorld()
  const { ragdoll } = made(world, [0, 0, 0], { asset: withPerson })
  ragdoll.mode = 'active'
  world.run(30)
  const [ground, stand] = [solesHeight(ragdoll), ragdoll.parts[0].position.y]
  ragdoll.act('flinch', { toward: { x: 0, y: 0, z: -1 } })
  // Ducked for its whole time: it eases out of it from there.
  world.run(frames(ragdoll.tuning.flinch.time))
  const deep = ragdoll.parts[0].position.y
  const { top, end, fastest, off, back, touch } = risen(world, ragdoll, stand, ground, AFTER)
  const follow = legsFollow(ragdoll)
  const told =
    `its pelvis ${n(stand)} m standing, ${n(deep)} ducked, ${n(top)} at most, ${n(end)} at ` +
    `the end; rising at ${n(fastest)} m/s at most, its legs following at ${n(follow)}`
  assert.ok(fastest >= 0.9 * follow, `as fast as its legs follow: ${told}`)
  assert.ok(back >= 0, `back within ${n(touch)} m of its standing height: ${told}`)
  assert.ok(top <= stand + touch, `never past its standing height: ${told}`)
  assert.ok(off <= touch, `a sole on the ground at every frame: the lower ${n(off)} m up at most`)
})

// Its weight stops its rise where it is asked: on the Moon, a sixth as hard, it slows that much
// sooner (`paceCrouch`). Stopped there at once as on Earth, it would rise on off its soles.
test('on the Moon, a crouch let go of slows to its standing height under its weight there: back at it, never past it, a sole on the ground at every frame', async () => {
  const moon = (ragdoll: Ragdoll, world: World) => {
    world.writer.gravity([0, -GRAVITY_PRESETS.moon, 0])
  }
  const { stand, deep, top, end, off, back, touch } = await crouchLetGo(moon, SLOW_AFTER)
  const told =
    `its pelvis ${n(stand)} m standing, ${n(deep)} crouched, ${n(top)} at most, ` +
    `${n(end)} at the end`
  assert.ok(back >= 0, `back within ${n(touch)} m of its standing height: ${told}`)
  assert.ok(top <= stand + touch, `never past its standing height: ${told}`)
  assert.ok(off <= touch, `a sole on the ground at every frame: the lower ${n(off)} m up at most`)
})
