// Over a wall (`ragdollReflexes.h` law 8, `ragdollWall.cpp`): its balance lost toward a wall
// between its knees and its chest, the body folds over the top and is carried across. Realism: a
// person knocked against a waist-high rail goes over it; a wall above the chest stops them, one
// at the shins trips them, and with the reflex off the body piles against the wall.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import type { XYZLike } from '../../../../sdk-core/src/world/math/likes.ts'
import type { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  block,
  centreOf as partCentre,
  dot,
  FRONT,
  lowestOf,
  made,
  minus,
  personJoints,
  STEP,
  tune,
  watch,
} from './ragdollBehaviour.fixture.ts'
import { n, reader, seconds } from './ragdollBehaviourBody.fixture.ts'
import { evenedMasses } from './ragdollMeasures.ts'
import { centreOf, heard, shove } from './ragdollReflexes.fixture.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

/** The wall's near face and far face (`z`), 0.5 m ahead of the soles, 0.2 m thick; the shove on
 *  the trunk, N·s, that loses the balance forward (`ragdollBalance.test.ts`). */
const NEAR = -0.5
const FAR = -0.7
const PUSH = 180

/** The humanoid shoved into a wall `height` high with `overWall`, run 2.5 s: its status and its
 *  centre of mass's `z` at the end. */
async function intoWall(height: number, overWall: number) {
  const world = await ragdollWorld()
  block(world, [3, height, NEAR - FAR], [0, height / 2, (NEAR + FAR) / 2])
  const { ragdoll, id } = made(world, [0, 0, 0], { asset: personJoints })
  ragdoll.reflexes = { overWall, getUp: 0 }
  ragdoll.mode = 'active'
  const run = watch(world, id)
  run.run(30)
  shove(ragdoll, FRONT, PUSH)
  run.run(150)
  return { run, z: centreOf(ragdoll).z }
}

const at = (frame: number | undefined) =>
  frame === undefined ? 'never' : `${(frame * STEP).toFixed(2)} s`

test('its balance lost against a 0.9 m wall, it goes over: its centre past the far face within 2.5 s', async () => {
  const { run, z } = await intoWall(0.9, 1)
  assert.ok(run.rose.has(S.lost), `its balance went (${at(run.rose.get(S.lost))})`)
  assert.ok(run.rose.has(S.overWall), 'it went over the wall')
  assert.ok(z < FAR, `its centre of mass at z ${z.toFixed(3)} m, past the far face at ${FAR}`)
})

test('the reflex off, it stays on the near side of the same wall', async () => {
  const { run, z } = await intoWall(0.9, 0)
  assert.ok(!run.rose.has(S.overWall), 'no way over')
  assert.ok(z > NEAR, `its centre of mass at z ${z.toFixed(3)} m, before the near face at ${NEAR}`)
})

test('a wall above the chest, or one at the shins, is no wall to go over', async () => {
  for (const height of [1.6, 0.2]) {
    const { run } = await intoWall(height, 1)
    assert.ok(
      !run.rose.has(S.overWall),
      `${height} m: no way over (${at(run.rose.get(S.overWall))})`,
    )
  }
})

/** A wall low enough that the body's centre stands well over its top as it meets it, m. */
const LOW_WALL = 0.6
/** `overWall.spin` raised to its bound, rad/s: what its speed brings, not the tuning's most, is
 *  what bounds the turn. */
const SPIN_MOST = 10
/** How far past the speed it met the wall with it may be carried, m/s: the page reads its parts a
 *  frame apart from the module. */
const SPEED_SLACK = 0.25
/** Seconds the turn about the top takes to come (`ragdollWall.cpp` WALL_RISE): what it is read
 *  over. */
const WALL_RISE = 0.25
/** How far, a share, its angular momentum about the top may pass both what its speed brought and
 *  what the same fall with no turn asked has: the module reads its parts a step before the page,
 *  and what its fall gives it after the turn is topped up comes on top. A turn asking its centre's
 *  rate (speed over height) of the whole body asks some twice what its speed brought. */
const MOMENT_SLACK = 0.25

/**
 * Where `ragdoll`'s parts stood a frame apart (`now`, `before`), each a point at its capsule's
 * centre weighed by `masses`: its centre's speed along `FRONT` and its height over the wall's top
 * `top`, and its angular momentum about the top's line across the way — up across `FRONT`, the
 * world's `−x` — a kilogram, m²/s, as `ragdollWall.cpp` carryOver reads it.
 */
function aboutTop(now: Vector3[], before: Vector3[], masses: number[], top: XYZLike) {
  let mass = 0,
    speed = 0,
    height = 0,
    turning = 0
  now.forEach((p, k) => {
    const m = masses[k],
      v = minus(p, before[k]).multiplyScalar(1 / STEP)
    const [ay, az] = [p.y - top.y, p.z - top.z]
    mass += m
    speed += m * dot(v, { x: FRONT[0], y: FRONT[1], z: FRONT[2] })
    height += m * p.y
    turning += m * (az * v.y - ay * v.z)
  })
  return { speed: speed / mass, height: height / mass - top.y, moment: turning / mass }
}

/** The humanoid shoved over the low wall, `overWall.spin` at `spin`: frame by frame from the
 *  shove, its motion about the top (`aboutTop`) and whether it goes over the wall. */
async function overLowWall(spin: number) {
  const world = await ragdollWorld()
  block(world, [3, LOW_WALL, NEAR - FAR], [0, LOW_WALL / 2, (NEAR + FAR) / 2])
  const { ragdoll, id } = made(world, [0, 0, 0], { asset: personJoints })
  tune(world, id, { overWall: { spin } })
  ragdoll.reflexes = { getUp: 0 }
  ragdoll.mode = 'active'
  const run = reader(world, id)
  run.run(30)
  const masses = evenedMasses(ragdoll.asset)
  const top = { x: 0, y: LOW_WALL, z: NEAR }
  const places = () => ragdoll.parts.map((_, k) => partCentre(ragdoll, k))
  let before = places()
  const frames: (ReturnType<typeof aboutTop> & { over: boolean })[] = []
  shove(ragdoll, FRONT, PUSH)
  run.run(150, () => {
    const now = places()
    frames.push({ ...aboutTop(now, before, masses, top), over: run.has(S.overWall) })
    before = now
  })
  return { frames, met: frames.findIndex((frame) => frame.over), rose: run.rose.get(S.overWall) }
}

test('going over a low wall, it is carried no faster than it met the wall, and turned with no more angular momentum about the top than it came with', async () => {
  // Its turn tuned to 0, the same fall shows what the wall and the ground give it by themselves.
  const [carried, unturned] = [await overLowWall(SPIN_MOST), await overLowWall(0)]
  const { frames, met } = carried
  assert.ok(met >= 0, `it met the wall (${at(carried.rose)})`)
  // What it met the wall with: its motion over the frame before — met in the step the shove
  // lost its balance in, that step's own.
  const { speed, height } = frames[Math.max(met - 1, 0)]
  const brought = speed * height
  let end = met
  while (end < frames.length && frames[end].over) end++
  const fastest = maxOf(frames.slice(met, end).map((frame) => frame.speed))
  const rising = frames.slice(met, met + Math.round(WALL_RISE / STEP))
  const past = maxOf(
    rising.map((frame, k) => frame.moment / Math.max(brought, unturned.frames[met + k].moment)),
  )
  const told = `met at ${n(speed)} m/s, its centre ${n(height)} m over the top: ${n(brought)} m²/s a kilogram brought; over it ${n(seconds(end - met))} s at ${n(fastest)} m/s, its momentum about the top ${n(past)} times what it brought or its fall gave it at most`
  assert.ok(
    speed / height < SPIN_MOST,
    `what its speed brought, not the tuning's most, bounds its turn: ${told}`,
  )
  assert.ok(
    fastest <= speed + SPEED_SLACK,
    `carried no faster than it came, ${SPEED_SLACK} m/s spared: ${told}`,
  )
  assert.ok(
    past <= 1 + MOMENT_SLACK,
    `turned with no more angular momentum than it came with, ${MOMENT_SLACK} of it spared: ${told}`,
  )
})

/** A wall whose top stands just under the body's centre, some 1.16 m high as it meets it — one
 *  over it is no wall to go over —: met, with no turn nor push to carry it over (`overWall.spin`
 *  and `push` 0), it slumps against it and lies there. */
const HIGH_WALL = 1.05
/** Seconds it is given to come to rest against it. */
const REST_RUN = 7

test('lying against a wall it could not get over, it goes over it no more: never over a wall and at rest at once', async () => {
  const world = await ragdollWorld()
  block(world, [3, HIGH_WALL, NEAR - FAR], [0, HIGH_WALL / 2, (NEAR + FAR) / 2])
  const { ragdoll, id } = made(world, [0, 0, 0], { asset: personJoints })
  // Its way over kept as long as the tuning allows (`overWall.time` at its most, 5 s): what ends it
  // here is its lying.
  tune(world, id, { overWall: { spin: 0, push: 0, time: 5 } })
  ragdoll.reflexes = { getUp: 0, writhe: 0 }
  ragdoll.mode = 'active'
  const run = reader(world, id)
  run.run(30)
  shove(ragdoll, FRONT, PUSH)
  let both = 0
  run.run(Math.round(REST_RUN / STEP), () => {
    if (run.has(S.overWall) && run.has(S.rested)) both++
  })
  const [met, ended, rested] = [
    run.rose.get(S.overWall),
    run.fell.get(S.overWall),
    run.rose.get(S.rested),
  ]
  const told = `over a wall ${at(met)} to ${at(ended)}, at rest ${at(rested)}, both for ${both} frames`
  assert.ok(met !== undefined, `it met the wall: ${told}`)
  assert.ok(rested !== undefined, `it came to rest: ${told}`)
  assert.ok(
    ended !== undefined && ended <= rested,
    `its way over ended as it lay, before it rested: ${told}`,
  )
  assert.equal(both, 0, `never over a wall and at rest at once: ${told}`)
})

/** A wall as high as the humanoid's hips, m; how high over its top the body's length is laid, m:
 *  its pelvis's capsule, 0.12 m thick, 1 cm over it; the least height of its pelvis lying across
 *  the wall, not slid off onto the ground, m. */
const HIP_WALL = 0.9
const LAID_OVER = 0.13
const ON_WALL = 0.6
/** The seconds after which any fall lands however it lies (`ragdollBrace.cpp` FALL_LONGEST): told
 *  fallen before them, it landed still off its feet. */
const FALL_LONGEST = 3
/** The seconds it may take to come to rest once landed: its arms, the brace let go of, hang from
 *  its shoulders and swing, a relaxed arm's swing damped within two of its periods — 2π·√(2L / 3g)
 *  for a 0.6 m arm, 1.3 s — then still for the module's rest time, 0.5 s. */
const SWING_DIES = 2 * 2 * Math.PI * Math.sqrt((2 * 0.6) / (3 * 9.81)) + 0.5

// Realism: a body come to rest across a wall, a rail or a car's bonnet — its pelvis as high as it
// stood — has fallen as surely as one on the ground: it lies there at rest, able to get up.
test('laid limp across a 0.9 m wall, it comes to rest draped over it: it has fallen and is at rest, its pelvis on the wall', async () => {
  const world = await ragdollWorld()
  const { ragdoll, model } = world.place()
  ragdoll.reflexes = { getUp: 0, writhe: 0 }
  const told = heard(ragdoll)
  world.run(2)
  // Standing, its centre of mass's height: how far from its soles along its length it lies.
  const along = centreOf(ragdoll).y
  block(world, [3, HIP_WALL, NEAR - FAR], [0, HIP_WALL / 2, -along])
  // Face down along `FRONT`, its soles at z 0, its centre over the wall's middle, its belly on it.
  model.quaternion.set(-Math.SQRT1_2, 0, 0, Math.SQRT1_2)
  model.position.y = HIP_WALL + LAID_OVER
  world.run(2)
  ragdoll.fall()
  const frames = Math.round((FALL_LONGEST + SWING_DIES) / STEP)
  let landed: number | undefined, rested: number | undefined
  for (let f = 0; f < frames && rested === undefined; f++) {
    world.run(1)
    if (landed === undefined && told.includes('fallen')) landed = f
    else if (landed !== undefined && ragdoll.settled) rested = f
  }
  const pelvis = lowestOf(ragdoll, 0)
  const when = `fallen at ${at(landed)}, at rest at ${at(rested)} (told ${told})`
  assert.ok(
    landed !== undefined && seconds(landed) < FALL_LONGEST,
    `still off its feet, it landed: ${when}`,
  )
  assert.ok(
    landed !== undefined && rested !== undefined && seconds(rested - landed) <= SWING_DIES,
    `draped, it came to rest: ${when}`,
  )
  assert.ok(pelvis > ON_WALL, `it lies across the wall, its pelvis ${n(pelvis)} m up: ${when}`)
})
