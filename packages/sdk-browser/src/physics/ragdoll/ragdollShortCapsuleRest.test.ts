// A capsule whose cylinder is far shorter than it is wide — a fitted head's ball, 0.28 m in radius
// and 8 mm long — rests on the ground as the sphere it nearly is, a ragdoll's part or a page's body:
// the module makes it that sphere (`capsuleShape`, `shapes.cpp`) — a body given no mass weighs and
// floats as that sphere; a ragdoll's part, its flesh its asset's, is borne in water as that flesh
// over its asset's capsule, never over the smaller sphere (`ragdoll.cpp` capsuleVolume). Jolt
// meets such a capsule on its side's line (`CapsuleShape::GetSupportingFace`) whatever way the
// contact comes — its two ends always lie within `cCapsuleProjectionSlop` of each other along it
// —, a line that stands radius·(1 − sin θ) short of its true contact at θ off its axis; once that
// line lies on the ground, its points bear the capsule alone and are held there, the ball as deep
// under them. Each case is staged so that this line reaches the ground first: a ball laid 15° off
// level, or one let go of 15° off level, its line within a contact's reach of the ground, which it
// topples over. A capsule long enough for its side keeps its length. On the committed module.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_PENETRATION_SLOP,
  PHYSICS_STEP,
  presetMatterOf,
} from '../../../../sdk-core/src/physics/options.ts'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { pushRig } from '../bodyPushes.fixture.ts'
import { hitCoordinate } from '../module.fixture.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { centreOf, lowestOf, type World } from './ragdollBehaviour.fixture.ts'
import { frames, reader } from './ragdollBehaviourBody.fixture.ts'
import { lowOf, mm } from './ragdollGetUpGround.fixture.ts'

/** A capsule's sizes, m: its radius, and half its cylinder's length. */
type Round = { radius: number; halfHeight: number }

/** A fitted head's ball: 0.28 m in radius, its cylinder 8 mm long. */
const BALL: Round = { radius: 0.28, halfHeight: 0.004 }
/** The ball's centre up its head's bone, m: a fitted head's, the neck inside the ball. */
const HEAD_CENTRE = 0.227

/** A ball's capsule turned in its bone's frame by a twenty-fourth of a turn about its right, its
 *  axis leaning to its front: the body laid on its back holds that axis 15° off level. Its side's
 *  line then lies within the distance a contact is found at (about 1 cm over its lowest point), so
 *  the library takes that line for its contact and the ball rests deep under it. What the test
 *  tells apart, the head's lowest point and its centre at rest, read at a 2 cm slop: without the
 *  rule 58 mm in the ground, its centre 224 mm up; with it the slop in the ground, its centre a
 *  radius up less that slop (262 mm then). */
const LEANING = [-Math.sin(Math.PI / 24), 0, 0, Math.cos(Math.PI / 24)] as const
/** A quarter turn about the humanoid's right (`+x`; it faces `-z`): it lies on its back, its head
 *  along `+z`. */
const ON_ITS_BACK = [Math.SQRT1_2, 0, 0, Math.SQRT1_2] as const
/** How high its bones lie, m: its chest's radius (0.13 m) over the ground and 5 mm more. Every
 *  part of the plain humanoid is clear of the ground; a ball of a radius past that height is in it,
 *  its side's line too. */
const LAID = 0.135

/** A capsule body's axis 15° off level (75° off the vertical), turned about `z`: its side's line
 *  lies 1 cm over its lowest point, within the 2 cm a contact is found ahead of a body. */
const SIDEWAYS = [0, 0, -Math.sin((75 * Math.PI) / 360), Math.cos((75 * Math.PI) / 360)] as const
/** How far over the ground the capsule body's lowest point is let go of, m. */
const LET_GO = 0.001
/** The capsule body's mass, kg. */
const MASS = 20

/** How deep a resting part may stand in the ground, m: the penetration slop the position solve
 *  leaves a contact at, and a centimetre — the 4 mm of cylinder the capsule's arithmetic
 *  (`lowestOf`) counts past a sphere's end, and what that solve has left to do. */
const DEEPEST = DEFAULT_PENETRATION_SLOP + 0.01

/** The frames it is left to rest, four seconds, and the last of them it is watched over, one. */
const REST = 240
const WATCHED = 60

/** What it is watched for: how deep it stood in the ground at the most over the watched frames, m
 *  (under 0: over it), and the lowest and highest its centre stood. */
type Watched = { deepest: number; low: number; high: number }
const unwatched = (): Watched => ({ deepest: -Infinity, low: Infinity, high: -Infinity })
function see(watched: Watched, lowest: number, centre: number) {
  watched.deepest = Math.max(watched.deepest, -lowest)
  watched.low = Math.min(watched.low, centre)
  watched.high = Math.max(watched.high, centre)
}

/** It stood no deeper in the ground than `DEEPEST`, and, a ball of `radius`, its centre a radius
 *  over it within as much, over the watched frames. */
function assertRested(what: string, watched: Watched, radius?: number) {
  const { deepest, low, high } = watched
  assert.ok(deepest <= DEEPEST, `${what} stood ${mm(deepest)} mm in the ground`)
  if (radius === undefined) return
  assert.ok(
    low >= radius - DEEPEST && high <= radius + DEEPEST,
    `${what}'s centre stood from ${mm(low)} mm to ${mm(high)} mm over the ground, for a radius of ${mm(radius)} mm`,
  )
}

/** `asset` with its head the ball `BALL`, its capsule `LEANING`, its centre `HEAD_CENTRE` up its
 *  bone. */
function withBall(asset: RagdollAsset) {
  const parts = asset.parts.map((part) =>
    part.role !== 'head'
      ? part
      : { ...part, ...BALL, rotation: [...LEANING], center: [0, HEAD_CENTRE, 0] },
  )
  return { ...asset, parts }
}

/** The humanoid laid on its back `LAID` over the ground, its head a ball (`withBall`), limp, left
 *  to rest `REST` frames: each part watched over the last `WATCHED`. */
async function laidLimp() {
  const world = await ragdollWorld()
  const { model, ragdoll } = world.place()
  model.quaternion.set(...ON_ITS_BACK)
  model.position.y = LAID
  ragdoll.setAsset(withBall(ragdoll.asset))
  ragdoll.mode = 'limp'
  world.run(REST - WATCHED)
  const watched = ragdoll.parts.map(unwatched)
  for (let f = 0; f < WATCHED; f++) {
    world.run(1)
    watched.forEach((w, k) => see(w, lowestOf(ragdoll, k), centreOf(ragdoll, k).y))
  }
  return ragdoll.asset.parts.map((part, k) => ({ part, watched: watched[k] }))
}

test(`a limp body laid on its back, its head a ball ${mm(BALL.radius)} mm in radius whose cylinder is ${mm(2 * BALL.halfHeight)} mm long, its axis 15° off level: at rest no part stands deeper in the ground than its slop and a centimetre, the ball's centre a radius over it within as much`, async () => {
  const parts = await laidLimp()
  for (const { part, watched } of parts) {
    const side = part.side < 0 ? ' left' : part.side > 0 ? ' right' : ''
    assertRested(`its ${part.role}${side}`, watched, part.role === 'head' ? part.radius : undefined)
  }
})

/** A capsule body of `round` in `world`'s scene, centred at `at`, turned `turn`: dynamic of `mass`
 *  kg, else static. */
function capsuleBody(
  world: World,
  round: Round,
  at: readonly number[],
  turn: readonly number[],
  mass = 0,
) {
  const mesh = new Mesh(box(1, 1, 1), new Material('meshStandard'))
  mesh.position.set(at[0], at[1], at[2])
  mesh.quaternion.set(turn[0], turn[1], turn[2], turn[3])
  const shape = { type: 'capsule' as const, ...round }
  mesh.physics = mass > 0 ? { type: 'dynamic', mass, shape } : { type: 'static', shape }
  world.scene.add(mesh)
  return mesh
}

test(`a capsule body ${mm(BALL.radius)} mm in radius whose cylinder is ${mm(2 * BALL.halfHeight)} mm long, let go of on its side 15° off level just over the ground: at rest it stands no deeper in it than its slop and a centimetre, its centre a radius over it within as much`, async () => {
  const world = await ragdollWorld()
  const { radius, halfHeight } = BALL
  // How far up its axis stands, turned `turn`: its cylinder's share of its height.
  const upOf = (turn: Quaternion) => Math.abs(new Vector3(0, 1, 0).applyQuaternion(turn).y)
  const centre = LET_GO + radius + upOf(new Quaternion(...SIDEWAYS)) * halfHeight
  const mesh = capsuleBody(world, BALL, [0, centre, 0], SIDEWAYS, MASS)
  const run = reader(world, -1, [mesh])
  run.run(REST - WATCHED)
  const watched = unwatched()
  run.run(WATCHED, () => {
    const { position, quaternion } = run.poses[0]
    const line = new Vector3(0, 1, 0).applyQuaternion(quaternion)
    see(watched, lowOf({ centre: position, line, halfHeight, radius }), position.y)
  })
  assertRested('the capsule', watched, radius)
})

/** The capsules the rule keeps, of the humanoid's upper arm's sizes and of a ball's radius with a
 *  10 cm cylinder: Jolt's contacts on their side lie at the most 0.3 mm and 5.7 mm off them, well
 *  short of their cylinder's half (`capsuleShape`). */
const KEPT: readonly Round[] = [
  { radius: 0.05, halfHeight: 0.09 },
  { radius: 0.28, halfHeight: 0.05 },
]
/** A ball's radius each side of the rule's line, which falls between cylinders of 48 and 50 mm for
 *  it: 54 mm, its contacts at most 19.9 mm off it, short of its 27 mm half — kept —, and 44 mm,
 *  30.6 mm off, past its 22 mm — the sphere of its radius (`capsuleShape`). The slop the rule is
 *  drawn at a quarter more, the first is a sphere (31.8 mm past 27); a fifth less, the second is
 *  kept (19.2 mm short of 22). */
const LINE_KEPT: Round = { radius: 0.28, halfHeight: 0.027 }
const LINE_SPHERE: Round = { radius: 0.28, halfHeight: 0.022 }

/** How far a ray's hit may stand off the surface it meets, m: a float's rounding over its 10 m. */
const HIT = 1e-4

test('a capsule body long enough for its side keeps its length: a ray down its axis meets it its cylinder’s half and its radius over its centre; one too short for it — on the rule’s line, or the short ball —, the sphere it is made, a radius over it', async () => {
  const world = await ragdollWorld()
  const kept = [...KEPT, LINE_KEPT],
    all = [...kept, LINE_SPHERE, BALL]
  all.forEach((round, i) => capsuleBody(world, round, [2 + i, 1, 0], [0, 0, 0, 1]))
  world.run(1)
  all.forEach(({ radius, halfHeight }, i) => {
    const top = hitCoordinate(world.jolt, [2 + i, 5, 0], [0, -10, 0])
    const keeps = i < kept.length
    const reach = radius + (keeps ? halfHeight : 0)
    assert.ok(
      Math.abs(top - 1 - reach) <= HIT,
      `${keeps ? 'kept' : 'made a sphere'} (${mm(radius)} mm, cylinder ${mm(2 * halfHeight)} mm): met ${mm(top - 1)} mm over its centre, not ${mm(reach)} mm`,
    )
  })
})

/** The volume of a capsule of `round`, m³: its sphere's, and its cylinder's — none for the sphere a
 *  short one is made (`sphere`). */
const volumeOf = ({ radius, halfHeight }: Round, sphere = false) =>
  Math.PI * radius ** 2 * ((4 / 3) * radius + (sphere ? 0 : 2 * halfHeight))

/** How hard each side of the rule's line is pushed, N, over one step from rest, no gravity — the
 *  sphere it makes (`LINE_SPHERE`), whose cylinder would add 11.8 % to that sphere's volume, and the
 *  capsule it keeps (`LINE_KEPT`), each side the ray test above proves —; how near the speed it
 *  takes may come to that of its mass, as a share of it: a float's rounding. */
const PUSH = 600
const ROUNDING = 1e-4

test('a capsule body given no mass weighs its matter’s density times the volume of what it is made: the sphere of its radius, that sphere’s — its cylinder none of it, as none of it displaces water —; kept, its capsule’s. Pushed one step from rest, it takes the speed of that mass', async () => {
  const rig = await pushRig()
  const rounds = [LINE_SPHERE, LINE_KEPT]
  const bodies = rounds.map((round, i) =>
    rig.cube(3 * i, 0, 0, { mass: undefined, shape: { type: 'capsule', ...round } }),
  )
  rig.frame(PHYSICS_STEP)
  for (const body of bodies) body.physics!.applyForce({ x: PUSH, y: 0, z: 0 })
  rig.frame(PHYSICS_STEP)
  rounds.forEach((round, i) => {
    const { radius, halfHeight } = round,
      sphere = round === LINE_SPHERE
    const mass = presetMatterOf(undefined).density * volumeOf(round, sphere)
    const speed = bodies[i].physics!.velocity.x
    assert.ok(
      Math.abs(speed * mass - PUSH * PHYSICS_STEP) <= ROUNDING * PUSH * PHYSICS_STEP,
      `${mm(radius)} mm, cylinder ${mm(2 * halfHeight)} mm: pushed ${PUSH * PHYSICS_STEP} N·s, it took ${speed.toFixed(5)} m/s — ${((PUSH * PHYSICS_STEP) / speed).toFixed(2)} kg, not its ${sphere ? 'sphere' : 'capsule'}'s ${mass.toFixed(2)} kg`,
    )
  })
})

/** A ragdoll's one part a ball too short for its side — 5 cm in radius, its cylinder 16 mm long —,
 *  made the sphere of its radius: its asset's capsule 24 % more than that sphere. Its flesh nine
 *  tenths as dense as the water over that capsule, 584 g: over the sphere alone, a tenth denser
 *  than the water. */
const SHORT: Round = { radius: 0.05, halfHeight: 0.008 }
const WATER = 1000
const FLESH = 0.9 * WATER * volumeOf(SHORT)
/** How long it is left in the water, s, and the last of it it is watched over: a second, its bob
 *  about where it floats some 1.6 times over. */
const BORNE = 4
const BOBS = 1

test(`a ragdoll’s part whose capsule is too short for its side — a ball ${mm(SHORT.radius)} mm in radius, its cylinder ${mm(2 * SHORT.halfHeight)} mm long — is borne in water as its flesh over its asset’s capsule, never over the smaller sphere it is made: its flesh nine tenths as dense as the water over that capsule, it floats, its centre within its radius of the surface`, async () => {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  ragdoll.setAsset({ parts: [{ ...ragdoll.asset.parts[0], ...SHORT, mass: FLESH }] })
  world.run(1)
  // The surface through its centre, a metre over the floor: let go limp, it sinks a share in.
  const surface = centreOf(ragdoll, 0).y
  world.water.set({ waves: [], level: surface, density: WATER }, 0)
  ragdoll.mode = 'limp'
  world.run(frames(BORNE - BOBS))
  let sum = 0
  for (let f = 0; f < frames(BOBS); f++) {
    world.run(1)
    sum += surface - centreOf(ragdoll, 0).y
  }
  const under = sum / frames(BOBS)
  assert.ok(
    Math.abs(under) <= SHORT.radius,
    `its centre stood ${mm(under)} mm under the surface over its last ${BOBS} s, for a radius of ${mm(SHORT.radius)} mm: borne as its flesh over the sphere alone, it sinks`,
  )
})
