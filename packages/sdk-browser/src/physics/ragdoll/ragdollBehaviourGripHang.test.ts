// Hanging by one hand (`ragdollBrace.cpp` fall, `ragdollGrab.cpp` holdGrip): the ground taken
// away, the gripping arm hangs straight from the bar at pull 0, and the free arm neither braces
// nor circles — what hangs has not landed and is not falling. Realism: a person hanging by one
// hand hangs at arm's length, the other arm loose at the side.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { block, HUMANOID, made, personJoints, STEP, tipOf } from './ragdollBehaviour.fixture.ts'
import {
  at,
  circleAngle,
  jointOf,
  n,
  rankOf,
  reader,
  swept,
} from './ragdollBehaviourBody.fixture.ts'
import { offBar, TOUCH } from './ragdollGrip.fixture.ts'

/** The bar: across the body, 0.35 m above its shoulders and 0.25 m ahead of them — 0.43 m from
 *  each, within its 0.53 m arm —, 3 cm thick. */
const BAR = new Vector3(0, 1.9, -0.25)
const THICK = 0.03
/** Frames it stands first, then reaches; seconds it hangs. */
const SETTLE = 30
const REACH = 60
const HANG = 2
/** How far its end may stand off the bar's line beyond its radius, metres: hanging from its grip
 *  on the bar's face — half the bar's diagonal at most, the touch it closed across —, and the
 *  grip's 2 cm give as the body drops onto it; the least share of its arm's length its tip stands
 *  from its shoulder, straight; the most its free arm may circle about its shoulders, rad — a
 *  windmill's slowest turns it 6.3 rad/s. */
const ON_BAR = (THICK / 2) * Math.SQRT2 + TOUCH + 0.02
const STRAIGHT = 0.9
const CIRCLED = 1
/** Seconds the hang takes to straighten the arm: standing, it gripped the bar 0.43 m from its
 *  shoulder with its 0.53 m arm; the ground gone, its shoulder falls the 0.1 m between, 0.14 s
 *  free, and the jerk that straightens the arm rebounds once. */
const STRAIGHTENS = 0.3

test('hanging by its right hand at pull 0, brace and windmill 1: that arm straight from the bar, its end on it; its free arm neither braced nor circling', async () => {
  const world = await ragdollWorld()
  const { ragdoll, id } = made(world, [0, 0, 0], { asset: personJoints })
  ragdoll.reflexes = { getUp: 0, brace: 1, windmill: 1 }
  ragdoll.mode = 'active'
  const run = reader(world, id)
  run.run(SETTLE)
  block(world, [1.2, THICK, THICK], BAR.toArray())
  ragdoll.grab(BAR, { hands: 1 })
  run.run(REACH)
  assert.ok(run.has(S.gripping), 'it never gripped the bar')
  const ground = world.scene.children.find((c) => c instanceof Mesh && c.position.y === -0.5)!
  world.scene.remove(ground)
  world.touch()
  const [upper, lower] = [rankOf(ragdoll, 'upperArm', 1), rankOf(ragdoll, 'lowerArm', 1)]
  const [freeUpper, freeLower] = [rankOf(ragdoll, 'upperArm', -1), rankOf(ragdoll, 'lowerArm', -1)]
  const circle: number[] = []
  let [off, shortest] = [0, Infinity]
  const straight = run.frame + Math.round(STRAIGHTENS / STEP)
  run.run(Math.round(HANG / STEP), (frame) => {
    const tip = tipOf(ragdoll, lower)
    off = Math.max(off, offBar(ragdoll, lower, BAR))
    if (frame > straight) shortest = Math.min(shortest, tip.distanceTo(jointOf(ragdoll, upper)))
    circle.push(circleAngle(ragdoll, jointOf(ragdoll, freeUpper), tipOf(ragdoll, freeLower)))
  })
  assert.ok(!run.fell.has(S.gripping), `it let go at ${at(run.fell.get(S.gripping))}`)
  assert.ok(off <= ON_BAR, `its end ${n(off)} m off the bar's line at most`)
  assert.ok(
    shortest >= STRAIGHT * HUMANOID.arm,
    `its tip ${n(shortest)} m from its shoulder at the least: a bent arm`,
  )
  const turned = Math.abs(swept(circle))
  assert.ok(turned <= CIRCLED, `its free arm circled ${n(turned)} rad about its shoulders`)
})
