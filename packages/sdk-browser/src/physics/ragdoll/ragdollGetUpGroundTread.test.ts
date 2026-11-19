// What an arm alone, laid along the ground as a hand lies, sent set on its ground
// (`RAGDOLL_GROUNDED`, `ragdollGrounded.cpp`) and its targets written raw, is set on when carried
// into the side of a step of two bodies — a kerb, its riser, and a mat laid on it, its tread —,
// whatever the mat's thickness: on the mat, at every frame, never in the kerb's side. On the
// committed module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { writeRagdollPose } from '../../../../sdk-core/src/physics/ragdoll/ragdollCommands.ts'
import { PART_POSE_WORDS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import {
  alongArm,
  boxAt,
  KERB,
  laidArm,
  setOnGround,
  watchArm,
} from './ragdollGetUpGroundArm.fixture.ts'
import { bearingDepth, bodiesOf, capsulesOf, mm, SINK } from './ragdollGetUpGround.fixture.ts'
import { minOf } from '../../../../math/src/sequence/lists.ts'

/** The kerb's sides along the ground, m: 40 cm square. */
const SIDE = 0.4

/** How far the arm's first step carries its hand's end into the step's side, from where it lay
 *  against it, m: 3.8 cm — 2.3 m/s at the physics' 60 steps a second, as fast as a get-up's hands
 *  move. The forearm lies 1.5 cm to 9.5 cm up: its sweep starts a centimetre over its top, in the
 *  kerb's rounded edge from beside it, and the sweep onto the kerb's top a forearm's height (8 cm)
 *  higher, its lowest point 18.5 cm up — over the kerb's top, under the top of a mat on it more
 *  than 3.5 cm thick. So far in, that sweep starts in the mat's rounded edge more from over it than
 *  from beside it, its way out looking up; the hand's end short of 4.5 cm in, where the way out of
 *  the kerb's edge at the first sweep's start would look up too. */
const INTO = 0.038
/** How far it is carried on at each step after, m — a centimetre, as an arm carried into a kerb —,
 *  and over how many steps: its upper arm stays short of the kerb. */
const ON = 0.01
const STEPS = 15

/** The mats' thicknesses, m: from 2 cm to 6 cm by 5 mm — their tops under where the sweep onto the
 *  kerb's top starts up to 3.5 cm, over it past that. */
const THICK = Array.from({ length: 9 }, (_, k) => 0.02 + 0.005 * k)

/** The arm of `laidArm`, its hand's end against the side of a kerb `KERB` tall a mat `thick` m
 *  thick lies on — each a static body of its own —, set on its ground and carried along its length
 *  `INTO` in its first step, then `ON` a step: how deep, at most, any part of it went into the kerb
 *  or the mat, which part, into which and at which frame (`watchArm`); how far, at most, the part
 *  that bears on them stood over them at a frame (`bearingDepth`), and at how many frames it was read. */
async function intoTread(thick: number) {
  const { world, ragdoll, arm, pose } = await laidArm()
  const { hand, way } = alongArm(ragdoll)
  const middle = hand.centre.clone().addScaledVector(way, hand.halfHeight + hand.radius + SIDE / 2)
  const box = (height: number, under: number, name: string) =>
    boxAt(world, [SIDE, height, SIDE], [middle.x, under + height / 2, middle.z], name).surface
  const laid = [box(KERB, 0, 'kerb'), box(thick, KERB, 'mat on it')]
  setOnGround(world, arm)
  const targets = pose.slice()
  const stood: number[] = []
  // The bodies the last step wrote, as the next frame begins.
  const read = () => {
    const bodies = bodiesOf(world)
    if (bodies) stood.push(bearingDepth(capsulesOf(ragdoll, bodies), laid))
  }
  const watched = watchArm(world, ragdoll, targets, laid, STEPS + 1, (f) => {
    if (f > 1) read()
    const along = INTO + ON * (f - 1)
    for (let o = 0; o < targets.length; o += PART_POSE_WORDS) {
      targets[o] = pose[o] + way.x * along
      targets[o + 2] = pose[o + 2] + way.z * along
    }
    writeRagdollPose(world.writer, arm.id, 1, targets)
  })
  read()
  return { ...watched, over: -minOf(stood), frames: stood.length }
}

test('carried at a hand’s speed into the side of a kerb a mat lies on — its top under or over where the sweep onto the kerb’s top starts —, the arm is set on the mat at every frame: no part of it in the kerb nor in the mat, the part that bears on them on them', async () => {
  for (const thick of THICK) {
    const { deepest, into, part, frame, over, frames } = await intoTread(thick)
    const mat = `a mat ${mm(thick)} mm thick on the kerb`
    assert.equal(frames, STEPS + 1, `${mat}: its bodies are written at every frame`)
    assert.ok(
      deepest < SINK,
      `${mat}: its ${part} went ${mm(deepest)} mm into the ${into} at frame ${frame}`,
    )
    assert.ok(over < SINK, `${mat}: the part that bears on them stood ${mm(over)} mm over them`)
  }
})
