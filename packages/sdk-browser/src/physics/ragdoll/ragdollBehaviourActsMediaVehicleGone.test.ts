// The act in a vehicle (`ragdollActs.h` law 17) once the body it is about leaves the world: the
// test humanoid on its feet, asked a seat out of its reach, lets itself down toward it, its parts
// met as they move in that seat (`castInSeat`); the seat taken out of the world while it still
// does, it is thrown out at once, as one seated is — a body gone from the world never comes back
// to it: no longer hanging toward it, its fall begun anew —; then every part of it flung at a thin
// wall at once: no part passes through the wall — thrown out, its parts are cast along their
// motion as made. How a part's motion is cast no page reads: what it does is read. Four bodies
// flung so, each a quarter of a step's travel farther from the wall than the last: one of them
// meets it mid-step, where a part met only where it stands passes through. Lengths in metres, a
// frame one fixed step; its front -z, its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  block,
  centreOf,
  CONTACTS,
  lineOf,
  made,
  STEP,
  withPerson,
} from './ragdollBehaviour.fixture.ts'
import { at, frames, n, seconds } from './ragdollBehaviourBody.fixture.ts'
import { above } from './ragdollBehaviourVehicle.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** How fast every part is flung at the wall, m/s: a step carries it a third of a metre, some seven
 *  of a limb's radii — far past what Jolt casts a part from (`mLinearCastThreshold`). */
const FLUNG = 20
/** The wall: how thin it is, how far beyond the nearest body's pelvis it stands — past its hands,
 *  its arms held out as made some 0.9 m from it —, and how high, m. */
const THIN = 0.01
const OFF = 1.4
const HIGH = 2.5
/** How many bodies are flung, and how far apart they stand along the wall, m. */
const BODIES = 4
const APART = 2.5
/** The seat's side, m, and how many legs over the ground it stands: out of every body's reach. */
const SEAT = 0.3
const OVER = 4
/** How long the bodies are watched once flung, s: at their speed, the wall met within its first
 *  steps. */
const WATCH = 0.25
/** How soon after its seat leaves the world it is out of its ride at the latest, s: the step that
 *  takes that seat's body away and a few after — a twentieth of the 2 s `ride.sit` waits for a
 *  seat not taken. */
const THROWN = 0.1

/** How far past the wall's far face part `k` of `ragdoll` stands now, m (under 0: before it). */
const pastWall = (ragdoll: Ragdoll, k: number) => centreOf(ragdoll, k).x - (OFF + THIN / 2)
/** How far past the wall's near face the near side of part `k` of `ragdoll` comes now, m (0 or
 *  more: touching it, or through it; under 0: before it) — its capsule's end along the way to the
 *  wall counted. */
const atWall = (ragdoll: Ragdoll, k: number) =>
  centreOf(ragdoll, k).x +
  Math.abs(lineOf(ragdoll, k).x) * ragdoll.asset.parts[k].halfHeight +
  ragdoll.asset.parts[k].radius -
  (OFF - THIN / 2)
/** Whether `ragdoll` is out of its ride as a page reads it: neither hanging — as it does while it
 *  lets itself down toward its seat (`RAGDOLL_STATUS_HANGING`) — nor seated. */
const outOfRide = (ragdoll: Ragdoll) => !ragdoll.is('hanging') && !ragdoll.is('seated')

test('ride: its seat taken out of the world while it lets itself down toward it, it is thrown out at once — flung at a thin wall, no part of it passes through the wall, cast along its motion as no seat carries it', async (t) => {
  const world = await ragdollWorld()
  // A step's travel, a quarter of it between one body's distance to the wall and the next's.
  const travel = FLUNG * STEP
  const bodies = Array.from(
    { length: BODIES },
    (_, k) => made(world, [(-k * travel) / BODIES, 0, k * APART], { asset: withPerson }).ragdoll,
  )
  for (const ragdoll of bodies) ragdoll.mode = 'active'
  world.run(30)
  bodies.forEach((ragdoll, k) => assert.ok(ragdoll.is('standing'), `${k}: on its feet first`))
  const middle = ((BODIES - 1) * APART) / 2
  block(world, [THIN, HIGH, (BODIES + 1) * APART], [OFF, HIGH / 2, middle])
  const place = above({ x: 0, y: 0, z: middle }, OVER)
  const seat = block(world, [SEAT, SEAT, SEAT], [place.x, place.y, place.z])
  world.touch()
  world.run(1)
  for (const ragdoll of bodies) ragdoll.act('ride', { object: seat })
  // Taken at the first frame, every part met in that seat as it moves there: still, uncast.
  world.run(1)
  bodies.forEach((ragdoll, k) =>
    assert.ok(ragdoll.is('hanging'), `${k}: it lets itself down toward its seat`),
  )
  world.scene.remove(seat)
  world.touch()
  // The frame each body is first out of its ride at, counted from its seat's going: none yet.
  const thrown: (number | undefined)[] = bodies.map(() => undefined)
  let frame = 0
  const step = () => {
    world.run(1)
    frame++
    bodies.forEach((ragdoll, b) => {
      if (thrown[b] === undefined && outOfRide(ragdoll)) thrown[b] = frame
    })
  }
  step()
  // Every part at once, as fast: its joints carry none of the fling.
  for (const ragdoll of bodies)
    ragdoll.parts.forEach((_, k) => {
      const push = ragdoll.asset.parts[k].mass * FLUNG
      ragdoll.hit(centreOf(ragdoll, k), { x: push, y: 0, z: 0 }, k)
    })
  // Whether a part of each body reached the wall: its near side within `CONTACTS.ahead` of the
  // near face — as far ahead as a part's contacts are found —, or past it.
  const met = bodies.map(() => false)
  const past = bodies.map(() => ({ by: -Infinity, at: 'none' }))
  for (let f = 0; f < frames(WATCH); f++) {
    step()
    bodies.forEach((ragdoll, b) =>
      ragdoll.parts.forEach((_, k) => {
        met[b] ||= atWall(ragdoll, k) >= -CONTACTS.ahead
        const by = pastWall(ragdoll, k)
        if (by <= past[b].by) return
        const { role, side } = ragdoll.asset.parts[k]
        past[b] = { by, at: side ? `${role} ${side}` : role }
      }),
    )
  }
  const told = past.map((p, b) => `${b}: its ${p.at} ${n(p.by)} m past the wall`).join('; ')
  t.diagnostic(told)
  thrown.forEach((when, b) => {
    assert.ok(met[b], `${b}: flung, it never reached the wall`)
    // Its seat never coming back, it waits no `ride.sit` for it.
    assert.ok(
      when !== undefined && seconds(when) <= THROWN,
      `${b}: out of its ride after its seat left the world: ${at(when)}, ${n(THROWN)} s at most`,
    )
  })
  assert.ok(
    past.every((p) => p.by < 0),
    `a part passed through the wall: ${told}`,
  )
})
