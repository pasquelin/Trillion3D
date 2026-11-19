// A get-up by its clip, made again in its blend or given back to the animation, never carries its
// body in a jump (`ragdollGetUp.ts`, `ragdollMade.ts`, `RAGDOLL_GROUNDED`, `ragdollGrounded.cpp`):
// made again in its blend, or given back to the animation, its bodies neither jump nor plunge, nor
// stop. On the committed module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { advanceMixers } from '../../../../sdk-core/src/world/animation/index.ts'
import { once, STEP, type World } from './ragdollBehaviour.fixture.ts'
import {
  bodiesOf,
  capsuleIn,
  FIRST_FALL,
  madeOf,
  mm,
  nameOf,
  SINK,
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

// First of the file: its fall on flat ground is the one the mat's edge is placed by
// (`felledOn`, `hipsOnFloor`); run after `remadeInBlend`, that fall would be run once more for it.
test('given back to the animation on its clip, its bodies are put on its pose at once and still: let go limp at the next frame, its centre of mass comes down no faster than a body falls from rest', async () => {
  const { world, ragdoll, clips } = await felledOn(false)
  assert.equal(ragdoll.mode, 'animated', 'at rest after its fall, it rose by its clip')
  // Its blend done, on its clip, its hands pressed under its own floor where its author put them:
  // its pose stands raised by what the floor asks over that floor, its targets the clip's, which
  // the animation holds on.
  world.run(Math.round(ragdoll.tuning.getUp.blend / STEP) + 2, clips)
  assert.equal(ragdoll.mode, 'animated', 'it rises still')
  ragdoll.mode = 'animated'
  world.run(1, clips)
  // Where the animation holds it: where its bodies were put. Let go of every reflex, nothing but
  // gravity, the ground and its own joints moves it: the joints, which bring a clip's pose back
  // within their limits, move none of its centre of mass; the solver lifts out of the ground what
  // the clip pressed into it — its hands, its shins — a share at a step, and they weigh little of
  // it. Its bodies put on its pose at once, raised by none, is read where no step follows the put —
  // a paused frame — in `ragdollGetUpGroundGivenBack.test.ts`.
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

/** The frames of two steps its get-up's blend has gone on for when its ragdoll is made again:
 *  about a quarter of it, its bodies still far from the clip's pose its make is written at. */
const REMADE_AT = 4

/** The humanoid of `felledOn(true)` — felled across the mat's edge, its hands coming down over the
 *  mat's raised top as its blend goes on, which lifts its whole pose toward that top's height over
 *  its model's floor: a lift of the mat's, not of how deep its body lay sunk — risen by its clip,
 *  run on frames that owe two steps each (`frameOwing`) through its blend and two frames on, made
 *  again (`setAsset`) at `REMADE_AT`:
 *  whether it rose, its bodies were written and it was made again, its mode at the end, its parts'
 *  names; each frame's move of each part — from where its body stood as the frame began to where
 *  the frame's last step left it —; and at each frame, the step that went furthest past its even
 *  share of its frame's move — which part, by how much — and its whole pose's lift as the frame
 *  ends: its root's height over its target, which the module has reached. Made again, a frame
 *  begins where its new bodies are made (`Made.start`): its page reconciles before the frame's
 *  tick is drawn (`sessionFrame.ts`), so they are made where it drew the old ones — where they
 *  stood at the end of the frame before last, not of the last, a frame's move on —, and no step
 *  carries a body back from where the old ones went. */
const remadeInBlend = once(async () => {
  const { world, ragdoll, asset } = await felledOn(true)
  const rose = ragdoll.mode === 'animated'
  const was = madeOf(world)
  const frames = Math.ceil(ragdoll.tuning.getUp.blend / (2 * STEP)) + 2
  let last: Float32Array | null = bodiesOf(world)
  const written = last !== null
  const moves: number[][] = []
  const ends: { over: number; part: string; lift: number }[] = []
  for (let f = 0; written && f < frames; f++) {
    if (f === REMADE_AT) {
      ragdoll.setAsset(asset)
      world.ragdolls.reconcile()
      last = madeOf(world).start
    }
    const stepped = [last!]
    frameOwing(world, 2, () => stepped.push((last = bodiesOf(world) ?? last)!))
    const worst = { over: -Infinity, part: '' }
    moves.push(
      ragdoll.parts.map((part, k) => {
        const [a, b, c] = stepped.map((bodies) => capsuleIn(ragdoll, bodies, k).centre)
        const move = c.distanceTo(a)
        // Its frame's move, shared evenly between its two steps.
        const over = Math.max(b.distanceTo(a), c.distanceTo(b)) - move / 2
        if (over > worst.over) Object.assign(worst, { over, part: nameOf(part) })
        return move
      }),
    )
    const lift = stepped[2][1] - madeOf(world).pose.targets[1]
    ends.push({ over: worst.over, part: worst.part, lift })
  }
  const names = ragdoll.parts.map(nameOf)
  const remade = madeOf(world) !== was
  return { rose, written, remade, mode: ragdoll.mode, names, moves, ends }
})

/** How far its whole pose's lift changes over frame `f` of `lifts` — each frame's as it ends —, m,
 *  from where it stood as the frame began: from none at its first frame, its targets taken where
 *  its bodies lay; at the frame it is made again in, from where its new bodies were made, the old
 *  ones' as its page drew them — the end of the frame before last, or of the last —, whichever
 *  differs the more. */
function liftChange(lifts: readonly number[], f: number) {
  if (f === 0) return Math.abs(lifts[0])
  const from = f === REMADE_AT ? [lifts[f - 1], lifts[f - 2]] : [lifts[f - 1]]
  return maxOf(from.map((lift) => Math.abs(lifts[f] - lift)))
}

test('made again in its blend (setAsset) on frames that owe two steps each, no step carries a body past its even share of its frame’s move but by what its ground raises its whole pose more in that step than in the other — the frame it is made again in as any other', async () => {
  const { rose, written, remade, mode, ends } = await remadeInBlend()
  assert.ok(rose, 'at rest after its fall, it rose by its clip')
  assert.ok(written, 'its bodies are written, set on its ground')
  assert.ok(remade, 'it was made again')
  assert.equal(mode, 'animated', 'made again, it rose on')
  // Its targets reach the frame's pose at an even share a step; its ground raises the whole pose
  // at once, each step by what it asks then — at its first frame out of the slop it lay sunk in,
  // which its model was set as deep under the floor by, then, as its hands come down over the
  // mat's raised top, toward that top's height over its model's floor —: past that share, a step
  // carries a body by half the lift's rise over the frame at most, and the floats its frames come
  // back in and a part's turn over a step (`SINK`). Made again, it goes on at the lift the old one
  // stood at (`goOn`, `takeFromBodies`): its new bodies, made where the old ones were drawn,
  // raised by it, the steps carry no body back down by it while that lift raises them.
  const lifts = ends.map(({ lift }) => lift)
  // That lift carried on is told by half of it against `SINK`: dropped, the steps would carry its
  // new bodies back down by it. Its lift as the frame before its remake ends, too little, would
  // tell nothing — on flat ground it was only the slop its body lay sunk in, a few millimetres:
  // the mat's raised top gives it a height of its own.
  const kept = lifts[REMADE_AT - 1]
  assert.ok(
    kept > 3 * SINK,
    `its lift as the frame before its remake ended was ${mm(kept)} mm: no more than ${mm(3 * SINK)} mm, too little for a remake that drops it to be told`,
  )
  ends.forEach(({ over, part }, f) => {
    const most = liftChange(lifts, f) / 2 + SINK
    assert.ok(
      over <= most,
      `its ${part} moved ${mm(over)} mm past its even share of its frame's move in one step, at frame ${f} (made again at frame ${REMADE_AT}): more than ${mm(most)} mm, its lift ${mm(liftChange(lifts, f))} mm on over the frame`,
    )
  })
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
