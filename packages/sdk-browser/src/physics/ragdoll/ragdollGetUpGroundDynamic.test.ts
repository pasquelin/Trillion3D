// A get-up by its clip over a moving body that does not give way — a car's bonnet, a heavy crate;
// here a slab some 29 times the body's mass, lying where the mat lies
// (`ragdollGetUpGroundRise.fixture.ts`) — raises its pose until its capsules stand clear of it
// (`ragdollGrounded.cpp` FirmMoving, movingAbout): a kinematic capsule its clip holds under its own
// floor, held as deep inside that body, would push it out from an infinite mass — the car pressed on
// its springs, the crate shoved or trembling. Felled across the slab's edge, its hands planted over
// it, its pose is raised by the slab's top over its model's floor and by how deep under that floor
// its clip holds its deepest capsule over the slab — no more —: no hand stands in it past the slop
// a body at rest sinks into what it lies on and the 2 mm a frame comes back in, none over its blend
// deeper than it lay, and the slab, pushed by none, is not moved. The same slab static is the mat,
// which a kinematic capsule harms none by standing in: its hands are held in it by their clip's
// depth under its floor, the pose raised by the mat's height alone. On the committed module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ASLEEP_BIT, BODY_INDEX, POSE_WORDS } from '../../../../sdk-core/src/physics/layout.ts'
import { DEFAULT_PENETRATION_SLOP } from '../../../../sdk-core/src/physics/options.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { cross, STEP, type World } from './ragdollBehaviour.fixture.ts'
import { placed, type BodyPose } from './ragdollBehaviourBody.fixture.ts'
import {
  capsuleIn,
  deepestIn,
  lowOf,
  madeOf,
  mm,
  nameOf,
  SINK,
  surfaceOf,
  type Surface,
} from './ragdollGetUpGround.fixture.ts'
import { felledOn, LONGEST, MAT, MAT_HEIGHT, offRaised } from './ragdollGetUpGroundRise.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** The slab's mass, kg: some 29 times the humanoid's 68.4 — what does not give way to it. */
const SLAB = 2000
/** How deep a hand may stand in the slab, m: the slop a body at rest sinks into what it lies on,
 *  and `SINK`. Held whole, a hand stands on it within the cast's tolerance; held by its clip's depth
 *  under its floor, 3 cm into it and more. */
const DEEPEST = DEFAULT_PENETRATION_SLOP + SINK
/** How far, m, any point of the slab may move from where it lay as its get-up began, and how fast,
 *  m/s: `SINK` — the floats a frame comes back in and the cast's tolerance —, and as far in a step.
 *  A heavy body nothing pushes keeps its place: pushed out of a capsule held centimetres inside it,
 *  each step would shove it by a share of that depth. */
const MOVED = SINK
const FASTEST = SINK / STEP
/** How far off the slab, m, a capsule set on its top may be read and touch it (`deepestIn`): a
 *  micrometre — what the thirds its depth is found by leave of a touch is far finer. */
const TOUCH = 1e-6

/** The slab's eight corners in its own frame, m. */
const HALF = MAT.size.map((side) => side / 2)
const CORNERS = [-1, 1].flatMap((x) =>
  [-1, 1].flatMap((y) => [-1, 1].map((z) => new Vector3(x * HALF[0], y * HALF[1], z * HALF[2]))),
)

/** The slab as a step told it (`POSE_WORDS`): its centre and turn (`BodyPose`), its speed and
 *  spin. */
interface SlabPose extends BodyPose {
  speed: Vector3
  spin: Vector3
}

/** The slab's record among the `count` a step of `world` wrote, its engine index `index`; null for
 *  none — asleep, a body writes none, and moves none. */
function slabOf(world: World, count: number, index: number): SlabPose | null {
  const words = world.jolt.poses(count)
  const floats = new Float32Array(words.buffer, words.byteOffset, words.length)
  for (let r = 0; r < count; r++) {
    const o = r * POSE_WORDS
    if ((words[o] & ~ASLEEP_BIT & BODY_INDEX) !== index) continue
    return {
      position: new Vector3(floats[o + 1], floats[o + 2], floats[o + 3]),
      quaternion: new Quaternion(floats[o + 4], floats[o + 5], floats[o + 6], floats[o + 7]),
      speed: new Vector3(floats[o + 8], floats[o + 9], floats[o + 10]),
      spin: new Vector3(floats[o + 11], floats[o + 12], floats[o + 13]),
    }
  }
  return null
}

/** How fast `corner` of the slab goes as `now` tells it, m/s: its speed and its spin about its
 *  centre. */
const paceOf = (corner: Vector3, now: SlabPose) =>
  cross(now.spin, corner.clone().applyQuaternion(now.quaternion)).add(now.speed).length()

/** What the dynamic slab `on` asks of the pose `targets` holds (`PART_POSE_WORDS` a part), its clip
 *  made on a floor at `plane`, m (`ragdollGrounded.cpp` groundNeed): its top's height over that
 *  floor — what a part held under that floor and over the slab asks, read on it (`ownDepth`) —, and
 *  how deep under that floor its clip holds the deepest of its capsules over the slab's top — read
 *  whole, that capsule rises by as much again to stand clear of it. A capsule stands over that top
 *  when, raised until its lowest point lies at its height, it touches it (`deepestIn`): that point
 *  over its flat, where a sweep down meets the slab first. One over its rounded edge, met on its
 *  side, the module reads by its own sweep (`sunk`): none here — its hands planted a quarter metre
 *  over the slab, its knees by its hips 0.3 m short of it (`MAT`). */
function slabAsks(ragdoll: Ragdoll, targets: Float32Array, plane: number, on: Surface) {
  const top = on.centre[1] + on.half[1]
  let deepest = 0
  for (let k = 0; k < ragdoll.parts.length; k++) {
    const capsule = capsuleIn(ragdoll, targets, k),
      low = lowOf(capsule)
    if (low >= plane) continue
    const set = { ...capsule, centre: capsule.centre.clone().add(new Vector3(0, top - low, 0)) }
    if (deepestIn(set, [on]).depth >= -TOUCH) deepest = Math.max(deepest, plane - low)
  }
  return top - plane + deepest
}

/** The most a hand stood in the slab, m, which and when, seconds into its get-up. */
interface Mark {
  by: number
  hand: string
  at: number
}
const unmarked = (): Mark => ({ by: -Infinity, hand: '', at: 0 })
function keep(mark: Mark, by: number, hand: string, at: number) {
  if (by > mark.by) Object.assign(mark, { by, hand, at })
}

/** What a get-up over the slab held: over its clip — its steps counted —, the farthest a body stood
 *  off where its target held it raised by what the slab asks (`slabAsks`; the mat's height over its
 *  model's floor, static), and the deepest a hand stood in the slab; over its blend, how much
 *  deeper a hand stood in it than it lay as its get-up began, or than `SINK` if that is more; over
 *  its whole get-up, the farthest a point of the slab moved, m, and the fastest one went, m/s. */
interface Held {
  clip: number
  far: number
  deepest: Mark
  sank: Mark
  moved: number
  fastest: number
}

/** The humanoid of `felledOn(true, {}, mass)` — felled across the slab's edge, the slab static, or
 *  dynamic of `mass` kg — from its first step set on its ground — the frame after it rose — to its
 *  last, each step read after it ran, as `ragdollGetUpGround.test.ts` reads its own: whether it
 *  rose and got up, what it told, what its steps held. Its hands: its forearms, which its clip
 *  plants under its shoulders over the slab. */
async function overSlab(mass: number) {
  const { world, ragdoll, told, clips, mat, lay } = await felledOn(true, {}, mass)
  const rose = ragdoll.mode === 'animated',
    slab = mat!,
    index = slab.physics!._index
  const hands = ragdoll.parts.flatMap((part, k) => (part.role === 'lowerArm' ? [k] : []))
  const held: Held = {
    clip: 0,
    far: -Infinity,
    deepest: unmarked(),
    sank: unmarked(),
    moved: 0,
    fastest: 0,
  }
  // The slab as `felledOn` returns, before its first grounded step: where it was laid — the page
  // reads none of its steps' poses (`receive`) —, a shove from that step counted as any other. How
  // deep each hand lay in it as its get-up began (`lay`), or `SINK` if that is more.
  const lain = CORNERS.map((corner) => placed(slab, corner)),
    laid = [surfaceOf('slab', MAT.size, slab.position.toArray())]
  const bed = hands.map((k) => Math.max(deepestIn(capsuleIn(ragdoll, lay, k), laid).depth, SINK))
  // Where a step last told the slab stood.
  let now: SlabPose | null = null
  for (let s = 1; rose && s <= LONGEST; s++) {
    clips()
    world.frame()
    const pose = slabOf(world, world.step(), index)
    world.receive()
    const made = madeOf(world)
    if (!made.grounded) break
    if (pose) {
      now = pose
      CORNERS.forEach((corner, c) => {
        held.moved = Math.max(held.moved, placed(pose, corner).distanceTo(lain[c]))
        held.fastest = Math.max(held.fastest, paceOf(corner, pose))
      })
    }
    // The slab where a step last told it stood — it moves too little to be read turned —, else
    // where it was laid; each hand in it: over its blend, how much deeper than it lay, over its
    // clip, how deep.
    const on = surfaceOf('slab', MAT.size, (now?.position ?? slab.position).toArray())
    const blends = made.recovery.left > 0
    hands.forEach((k, h) => {
      const { depth } = deepestIn(capsuleIn(ragdoll, made.to, k), [on]),
        hand = nameOf(ragdoll.parts[k])
      if (blends) keep(held.sank, depth - bed[h], hand, s * STEP)
      else keep(held.deepest, depth, hand, s * STEP)
    })
    if (blends) continue
    held.clip++
    const plane = ragdoll.model.position.y
    const asks = mass > 0 ? slabAsks(ragdoll, made.pose.targets, plane, on) : MAT_HEIGHT - plane
    held.far = Math.max(held.far, offRaised(world, ragdoll, asks).far.by)
  }
  return { rose, up: told.includes('gotUp'), told, held }
}

/** `overSlab(mass)`, asserted to have risen by its clip, got up, and read steps of its clip. */
async function risenOver(mass: number) {
  const got = await overSlab(mass)
  assert.ok(got.rose, `at rest after its fall, it rose by its clip (${got.told})`)
  assert.ok(got.up, `it got up (${got.told})`)
  assert.ok(got.held.clip > 0, 'set on its ground, none of its steps read in its clip')
  return got.held
}

test(`rising by its clip felled across the edge of a slab of ${SLAB} kg lying where the mat lies, its hands planted over it: over its clip each body stands within ${mm(SINK)} mm of its target raised by the slab’s top over its model’s floor and how deep under that floor its clip holds its deepest capsule over the slab — clear of it, no higher —, no hand stands in it past the slop and ${mm(SINK)} mm, over its blend none deeper than it lay or ${mm(SINK)} mm — never held in it by their clip’s depth under its floor —, and no point of the slab moves ${mm(MOVED)} mm from where it lay, nor as fast as that in a step`, async () => {
  const { far, deepest, sank, moved, fastest } = await risenOver(SLAB)
  // Raised more than it asks — read whole lowered by that depth, or that depth counted twice —, the
  // pose stands centimetres over its target so raised, though clear of the slab.
  assert.ok(
    far <= SINK,
    `over its clip, a body stood ${mm(far)} mm off where its target held it raised by what the slab asks of it`,
  )
  assert.ok(
    deepest.by <= DEEPEST,
    `its ${deepest.hand} stood ${mm(deepest.by)} mm in the slab, ${deepest.at.toFixed(2)} s into its get-up: more than ${mm(DEEPEST)} mm`,
  )
  assert.ok(Number.isFinite(sank.by), 'set on its ground, none of its steps read in its blend')
  assert.ok(
    sank.by <= 0,
    `over its blend, its ${sank.hand} stood ${mm(sank.by)} mm deeper in the slab than it lay as its get-up began or ${mm(SINK)} mm, ${sank.at.toFixed(2)} s into its get-up`,
  )
  assert.ok(moved <= MOVED, `a point of the slab moved ${mm(moved)} mm from where it lay`)
  assert.ok(
    fastest <= FASTEST,
    `a point of the slab went ${fastest.toFixed(3)} m/s: more than ${FASTEST.toFixed(3)} m/s, ${mm(SINK)} mm a step`,
  )
})

test('the same slab static is the mat: over its clip each body stands where its target holds it raised by the mat’s height over its model’s floor, and its hands are held in it by their clip’s depth under that floor, deeper than the slop and 2 mm', async () => {
  const { far, deepest } = await risenOver(0)
  assert.ok(
    far <= SINK,
    `over its clip, a body stood ${mm(far)} mm off where its target held it raised by the mat's height over its model's floor`,
  )
  assert.ok(
    deepest.by > DEEPEST,
    `its hands stood ${mm(deepest.by)} mm in the static slab at the deepest (its ${deepest.hand}, ${deepest.at.toFixed(2)} s into its get-up): read whole, as against a moving body`,
  )
})
