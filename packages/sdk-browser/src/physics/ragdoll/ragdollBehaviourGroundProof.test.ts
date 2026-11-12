// The ground under a standing body's soles, proved once and read with no cast (`ragdollStep.cpp`
// standsOn, provedGround; `World::staticEpoch`): a planted sole over one static piece stands on it
// with no cast a step; over the seam of two it is cast each step; the static floor taken away, or
// a moving plank pulled from under a foot, leaves the foot on nothing at once. Realism: a person
// stands on the floor they stood on until it gives way, and feels a plank go from under a foot.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { block, made, pointOf, type World } from './ragdollBehaviour.fixture.ts'
import { armsForward, at, n, rankOf, reader } from './ragdollBehaviourBody.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** Frames it stands before anything is counted or taken away; frames counted; frames run after
 *  its ground is taken away. */
const SETTLE = 60
const COUNTED = 240
const AFTER = 60
/** The arms' sway, radians either way of straight out, and its period, frames: the animation
 *  moves every step, so the stance is driven and never sleeps. */
const SWAY = 0.3
const PERIOD = 90
/** A raised floor's height, m: its top past what a sole's casts reach under it (four of its radii,
 *  0.2 m) from the ground below, and past what it lands from on its feet (`fall.land`, 0.45 m); a
 *  plank's, as high as the floor beside it, and its mass, kg. */
const FLOOR = 0.8
const PLANK = 0.3
const PLANK_MASS = 20
/** Where the right calf's ankle stands across, m: 0.1 right of the body's middle
 *  (`ragdoll.fixture.ts` BONES); and how near a seam laid under it it stays: within the square
 *  its ground is proved over (`GROUND_SPAN`), a corner of which then stands on each side. */
const RIGHT_ANKLE = 0.1
const NEAR_SEAM = 0.01

type Model = Parameters<typeof armsForward>[0]

/** Its arms swinging forward and back about straight out, one frame further each call. */
function swaying(model: Model) {
  let frame = 0
  return () => {
    const a = SWAY * Math.sin((2 * Math.PI * frame++) / PERIOD)
    const way = [Math.cos(a), 0, -Math.sin(a)]
    armsForward(model, way, way)()
  }
}

/** Where the lower end of part `k`'s capsule's axis stands now. */
function lowEnd(ragdoll: Ragdoll, k: number) {
  const part = ragdoll.asset.parts[k]
  const axis = new Vector3(0, 1, 0).applyQuaternion(new Quaternion(...part.rotation))
  const ends = [1, -1].map((s) =>
    pointOf(ragdoll, k, [
      part.center[0] + s * axis.x * part.halfHeight,
      part.center[1] + s * axis.y * part.halfHeight,
      part.center[2] + s * axis.z * part.halfHeight,
    ]),
  )
  return ends[0].y < ends[1].y ? ends[0] : ends[1]
}

/** The humanoid made at `height` over the ground, on what `scene` adds, active, its arms swaying,
 *  `SETTLE` frames in; the module's casts through the scene and its reflexes' steps so far. */
async function standing(height: number, scene: (world: World) => void) {
  const world = await ragdollWorld()
  const { ragdoll, model, id } = made(world, [0, height, 0])
  scene(world)
  world.touch()
  ragdoll.reflexes = { getUp: 0 }
  ragdoll.mode = 'active'
  const run = reader(world, id)
  const sway = swaying(model)
  run.run(SETTLE, undefined, sway)
  const exports = world.jolt.raw.exports
  const casts = exports.jolt_scene_cast_visits as () => number
  const visits = exports.jolt_reflex_visits as () => number
  return { world, ragdoll, run, sway, casts, visits }
}

/** What `standing` gives, then `frames` frames: the casts and the reflexes' steps they took. */
function counted(stood: Awaited<ReturnType<typeof standing>>, frames: number) {
  const [casts, visits] = [stood.casts(), stood.visits()]
  stood.run.run(frames, undefined, stood.sway)
  return { casts: stood.casts() - casts, visits: stood.visits() - visits }
}

test('standing on one static floor, its arms swaying, its soles are cast next to never', async () => {
  const stood = await standing(0, () => {})
  const { casts, visits } = counted(stood, COUNTED)
  const told = `${casts} casts and ${visits} reflex steps over ${COUNTED} frames; lost ${at(stood.run.rose.get(S.lost))}`
  assert.ok(!stood.run.rose.has(S.lost), `it stood: ${told}`)
  assert.ok(visits >= COUNTED - 1, `its stance was driven every step: ${told}`)
  assert.ok(
    casts < 0.5 * COUNTED,
    `the ground under its planted soles is read with no cast: ${told}`,
  )
})

test('a sole over the seam of two static slabs is cast every step: no one piece is under it', async () => {
  const seam = RIGHT_ANKLE
  const stood = await standing(FLOOR, (world) => {
    block(world, [1.5 + seam, FLOOR, 3], [(seam - 1.5) / 2, FLOOR / 2, 0])
    block(world, [1.5 - seam, FLOOR, 3], [(seam + 1.5) / 2, FLOOR / 2, 0])
  })
  const { casts, visits } = counted(stood, COUNTED)
  const end = lowEnd(stood.ragdoll, rankOf(stood.ragdoll, 'calf', 1))
  const told = `${casts} casts and ${visits} reflex steps over ${COUNTED} frames; its right ankle ${n(end.x - seam, 4)} m from the seam`
  assert.ok(!stood.run.rose.has(S.lost), `it stood: ${told}`)
  assert.ok(Math.abs(end.x - seam) < NEAR_SEAM, `its right ankle stood over the seam: ${told}`)
  assert.ok(casts >= 0.9 * visits, `the end over the seam is cast each step: ${told}`)
})

test('the static floor it stands on taken away, it stands on nothing: its balance goes', async () => {
  let floor: Mesh | undefined
  const stood = await standing(FLOOR, (world) => {
    floor = block(world, [3, FLOOR, 3], [0, FLOOR / 2, 0])
  })
  const before = stood.run.rose.has(S.lost)
  stood.world.scene.remove(floor!)
  stood.world.touch()
  stood.run.run(AFTER, undefined, stood.sway)
  const told = `lost at ${at(stood.run.rose.get(S.lost))}, the floor taken away at ${at(SETTLE)}`
  assert.ok(!before, `it stood on the floor: ${told}`)
  assert.ok(stood.run.rose.has(S.lost), `its floor gone, its balance went: ${told}`)
})

test('a moving plank under a foot is its ground until pulled away: then that foot stands on nothing', async () => {
  let plank: Mesh | undefined
  const stood = await standing(PLANK, (world) => {
    block(world, [0.6, PLANK, 1], [-0.3, PLANK / 2, 0])
    plank = block(world, [0.6, PLANK, 1], [0.3, PLANK / 2, 0], PLANK_MASS)
  })
  const moved = [S.stumbling, S.teetering, S.lost]
  const before = moved.filter((bit) => stood.run.rose.has(bit))
  stood.world.scene.remove(plank!)
  stood.world.touch()
  stood.run.run(AFTER, undefined, stood.sway)
  const after = moved.filter((bit) => stood.run.rose.has(bit))
  const told = `stumbling ${at(stood.run.rose.get(S.stumbling))}, teetering ${at(stood.run.rose.get(S.teetering))}, lost ${at(stood.run.rose.get(S.lost))}; the plank pulled at ${at(SETTLE)}`
  assert.equal(before.length, 0, `it stood still on the floor and the plank: ${told}`)
  assert.ok(after.length > 0, `the plank gone, the foot on it stood on nothing: ${told}`)
})
