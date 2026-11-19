// A get-up by its clip, made again in its blend or given back to the animation, never takes its
// body through the ground nor carries it in a jump (`ragdollGetUp.ts`, `ragdollMade.ts`,
// `RAGDOLL_GROUNDED`, `ragdollGrounded.cpp`): made again in its blend, or given back to the
// animation, its bodies neither jump nor plunge, nor stop. On the committed module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_PENETRATION_SLOP } from '../../../../sdk-core/src/physics/options.ts'
import { advanceMixers } from '../../../../sdk-core/src/world/animation/index.ts'
import { once, STEP, type World } from './ragdollBehaviour.fixture.ts'
import {
  bodiesOf,
  capsuleIn,
  FIRST_FALL,
  madeOf,
  mm,
  nameOf,
} from './ragdollGetUpGround.fixture.ts'
import { felledOn } from './ragdollGetUpGroundRise.fixture.ts'
import { massCentre, NO_REFLEXES } from './ragdollReflexes.fixture.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

/** A frame of `world` that owes `steps` fixed steps — a page drawn at 30 frames a second on the
 *  physics' 60, or a frame catching up —: its clips advanced over them, its page's frame
 *  (`frame`: what changed reconciled, its ragdolls framed), then its steps, `each` told after each
 *  one, and the tick of the last. */
function frameOwing(world: World, steps: number, each: () => void) {
  advanceMixers(world.scene, steps * STEP)
  world.frame(steps * STEP, steps)
  for (let s = 0; s < steps; s++) {
    world.step()
    each()
  }
  world.receive(steps)
}

/** The frames of two steps its get-up's blend has gone on for when its ragdoll is made again:
 *  about a quarter of it, its bodies still far from the clip's pose its make is written at. */
const REMADE_AT = 4

/** The humanoid of `felledOn(false)` risen by its clip, run on frames that owe two steps each
 *  (`frameOwing`) through its blend and two frames on, made again (`setAsset`) at `REMADE_AT`:
 *  whether it rose, its bodies were written and it was made again, its mode at the end, its parts'
 *  names; each frame's move of each part — from where its body stood as the frame
 *  began to where the frame's last step left it —, and the step that went furthest past its even
 *  share of its frame's move: which part, at which frame, by how much. Made again, a frame begins
 *  where its new bodies are made (`Made.start`): its page reconciles before the frame's tick is
 *  drawn (`sessionFrame.ts`), so they are made where it drew the old ones — where they stood at the
 *  end of the frame before last, not of the last, a frame's move on —, and no step carries a body
 *  back from where the old ones went. */
const remadeInBlend = once(async () => {
  const { world, ragdoll, asset } = await felledOn(false)
  const rose = ragdoll.mode === 'animated'
  const was = madeOf(world)
  const frames = Math.ceil(ragdoll.tuning.getUp.blend / (2 * STEP)) + 2
  let last: Float32Array | null = bodiesOf(world)
  const written = last !== null
  const worst = { over: -Infinity, part: '', frame: 0 }
  const moves: number[][] = []
  for (let f = 0; written && f < frames; f++) {
    if (f === REMADE_AT) {
      ragdoll.setAsset(asset)
      world.ragdolls.reconcile()
      last = madeOf(world).start
    }
    const stepped = [last!]
    frameOwing(world, 2, () => stepped.push((last = bodiesOf(world) ?? last)!))
    moves.push(
      ragdoll.parts.map((part, k) => {
        const [a, b, c] = stepped.map((bodies) => capsuleIn(ragdoll, bodies, k).centre)
        const move = c.distanceTo(a)
        // Its frame's move, shared evenly between its two steps.
        const over = Math.max(b.distanceTo(a), c.distanceTo(b)) - move / 2
        if (over > worst.over) Object.assign(worst, { over, part: nameOf(part), frame: f })
        return move
      }),
    )
  }
  const names = ragdoll.parts.map(nameOf)
  const remade = madeOf(world) !== was
  return { rose, written, remade, mode: ragdoll.mode, names, moves, worst }
})

test('made again in its blend (setAsset) on frames that owe two steps each, no step carries a body past its even share of its frame’s move', async () => {
  const { rose, written, remade, mode, worst } = await remadeInBlend()
  assert.ok(rose, 'at rest after its fall, it rose by its clip')
  assert.ok(written, 'its bodies are written, set on its ground')
  assert.ok(remade, 'it was made again')
  assert.equal(mode, 'animated', 'made again, it rose on')
  // Past its even share, a step may carry it by what its whole pose rises at once out of the
  // ground it is set on: the slop a body at rest lies sunk in.
  const { over, part, frame } = worst
  assert.ok(
    over <= DEFAULT_PENETRATION_SLOP,
    `its ${part} moved ${mm(over)} mm past its even share of its frame's move in one step, at frame ${frame} (made again at frame ${REMADE_AT})`,
  )
})

/** The least share of its move over the frame before its remake a body keeps over the frame it is
 *  made again in: half. Its blend's eased pace changes by a fifth over a frame there; begun again
 *  from rest, the ease moves it a quarter as far. */
const PACE_KEPT = 0.5

test('made again in its blend, its bodies go on at its pace: over the frame it is made again in, the body that moved most the frame before keeps at least half its move', async () => {
  const { rose, written, names, moves } = await remadeInBlend()
  assert.ok(rose && written, 'it rose by its clip, its bodies written')
  const [before, after] = [moves[REMADE_AT - 1], moves[REMADE_AT]]
  const k = before.indexOf(maxOf(before))
  assert.ok(
    after[k] >= PACE_KEPT * before[k],
    `its ${names[k]} moved ${mm(before[k])} mm over the frame before it was made again, ${mm(after[k])} mm over the frame it was: its pace fell to ${(after[k] / before[k]).toFixed(2)} of it`,
  )
})

test('given back to the animation on its clip, its bodies are put on its pose at once and still: let go limp at the next frame, its centre of mass comes down no faster than a body falls from rest', async () => {
  const { world, ragdoll, clips } = await felledOn(false)
  assert.equal(ragdoll.mode, 'animated', 'at rest after its fall, it rose by its clip')
  // Its blend done, on its clip, its hands pressed under its own floor: its pose stands raised on
  // the ground, its targets the clip's, which the animation holds on.
  world.run(Math.round(ragdoll.tuning.getUp.blend / STEP) + 2, clips)
  assert.equal(ragdoll.mode, 'animated', 'it rises still')
  ragdoll.mode = 'animated'
  world.run(1, clips)
  // Where the animation holds it: where its bodies were put. Let go of every reflex, nothing but
  // gravity, the ground and its own joints moves it: the joints, which bring a clip's pose back
  // within their limits, move none of its centre of mass.
  const held = massCentre(ragdoll).y
  ragdoll.reflexes = NO_REFLEXES
  ragdoll.mode = 'limp'
  world.run(1, clips)
  const drop = held - massCentre(ragdoll).y
  assert.ok(
    drop <= FIRST_FALL,
    `its centre of mass came down ${mm(drop)} mm in its first step let go: more than the ${mm(FIRST_FALL)} mm a body let go falls from rest in one`,
  )
})
