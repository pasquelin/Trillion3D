// The hits, bullets and blows a page chooses (`ragdollReflexes.h` laws 6, 11 and 14), measured on
// the test humanoid: a body set to ignore what a thrown crate is lets it through, a part of it set
// to block it stops it; a burst of bullets adds up where single hits stay apart; a bullet on bone
// jerks it harder than on flesh, and a startled body flinches; a moving body's blow counts by the
// kinds of body the page names, and by the share it brought where a page asks it — none of a crate
// the body walks into; a blow across the shin it stands on fells it where the same on its trunk, or
// on ground that holds its sole, does not. Each row's proof first (`HITS_PROOFS`). Lengths in
// metres, a frame one fixed step; its front -z.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ragdollBehaviour,
  type RagdollBehaviourId,
  type RagdollNeed,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import type { RagdollTuningPatch } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import type { CollisionChannel } from '../../../../sdk-core/src/physics/collisionChannels.ts'
import { centreOf, HUMANOID, until } from './ragdollBehaviour.fixture.ts'
import { frames, n, rankOf, reader } from './ragdollBehaviourBody.fixture.ts'
import { BODY_MASS } from './ragdollBehaviourObjects.fixture.ts'
import { prove, travels } from './ragdollBehaviourProof.fixture.ts'
import { HITS_PROOFS } from './ragdollBehaviourProofsHits.fixture.ts'
import { seen, staged } from './ragdollBehaviourStand.fixture.ts'
import type { Ragdoll, RagdollPerformParams } from './ragdollTypes.ts'

prove(HITS_PROOFS)

/** Row `id` staged, `first` done to the body, shown with `params` and run for its time: the body,
 *  where its crate ends, and the farthest back its crate's centre came while above its pelvis — as
 *  it flew at the body, before it fell past its hips (-Infinity: it never flew there). */
async function crateEnds(
  id: RagdollBehaviourId,
  params: RagdollPerformParams,
  first?: (ragdoll: Ragdoll) => void,
) {
  const row = ragdollBehaviour(id)
  const { world, ragdoll, object, id: engine } = await staged(row)
  assert.ok(object, `${id}: its scene holds its crate`)
  const run = reader(world, engine, [object])
  first?.(ragdoll)
  ragdoll.show(id, { ...params, object })
  let reach = -Infinity
  run.run(frames(row.within), () => {
    const { y, z } = run.poses[0].position
    if (y > ragdoll.parts[0].position.y) reach = Math.max(reach, z)
  })
  return { ragdoll, at: run.poses[0].position, reach }
}

test('collisions: set to ignore what a thrown crate is, the crate goes through the body and lands behind it; set to stop it, it is stopped before it', async () => {
  // Its place at z 0, its front -z: the crate comes from 1.5 m before it, at its chest.
  const through = await crateEnds('collisions', {})
  const stopped = await crateEnds('collisions', { response: 'stop' })
  assert.ok(through.at.z > 0.2, `ignored, the crate ends ${n(through.at.z)} m behind its place`)
  assert.ok(stopped.at.z < 0, `stopped, the crate ends ${n(stopped.at.z)} m before its place`)
  assert.ok(through.ragdoll.is('standing') && stopped.ragdoll.is('standing'), 'on its feet')
})

test('collisions: a channel and a response named as before their rename are read as their new names', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const before = await crateEnds('collisions', { channel: 'physicsBody', response: 'block' })
  assert.ok(before.at.z < 0, `stopped, the crate ends ${n(before.at.z)} m before its place`)
})

test("a part's own collision stands over its ragdoll's: the body set to ignore the crate, its chest set to stop it, the crate is stopped", async () => {
  // Its chest's front as it stands before the crate comes: its capsule's centre less its radius
  // toward its front, -z.
  let front = NaN
  const { reach } = await crateEnds('collisions', {}, (body) => {
    const chest = body.part('chest')
    chest.collision = { profile: 'ragdoll' }
    front = centreOf(body, chest.index).z - body.asset.parts[chest.index].radius
  })
  // Read as it flies at the body, above its hips. Measured: its chest alone stops it on the whole
  // body's path — z −0.217 as it strikes, −0.208 as it falls past its hips, the chest pushed back
  // 1.1 cm —; on the ground it rolls between legs set to ignore it, to rest at +0.071 (−0.131 the
  // whole body stopping it, its legs sending it back): where it ends is its roll, not its stop.
  // Stopped, its centre stays before the chest's front, half its width before it; let through, it
  // passes the body's place.
  assert.ok(reach > -Infinity, 'the crate flew at it above its hips')
  assert.ok(
    reach < front,
    `above its hips the crate came to ${n(reach)} m, its chest's front ${n(front)}`,
  )
})

/** A bullet's push as the `bullets` row gives it — its shot's speed on the body's mass —, N·s. */
function bulletPush() {
  const { stimulus } = ragdollBehaviour('bullets')
  assert.ok(stimulus.kind === 'shot', 'its row shoots it')
  return stimulus.speed * HUMANOID.leg * BODY_MASS
}
/** The seconds between a burst's bullets, and how long it is watched after the last. */
const EVERY = 0.25
const AFTER = 1

/** The lowest its pelvis comes, metres, the humanoid staged as `bullets` shows it, shot `count`
 *  times in the chest from its front `EVERY` seconds apart, its hits adding up by `adds`. */
async function burst(adds: number, count: number) {
  const { world, ragdoll } = await staged(ragdollBehaviour('bullets'))
  // Its tuning as the row sets it, but how its hits add up.
  ragdoll.perform('bullets', { adds })
  const chest = ragdoll.part('chest')
  let low = ragdoll.parts[0].position.y
  const watch = (seconds: number) => {
    for (let f = 0; f < frames(seconds); f++) {
      world.run(1)
      low = Math.min(low, ragdoll.parts[0].position.y)
    }
  }
  const standing = ragdoll.parts[0].position.y,
    push = bulletPush()
  for (let k = 0; k < count; k++) {
    ragdoll.shot(centreOf(ragdoll, chest.index), { x: 0, y: 0, z: push }, undefined, chest)
    watch(EVERY)
  }
  watch(AFTER)
  return standing - low
}

test('bullets: a burst adds up — each hit landing on a body already yielding, worn down, it sinks lower than as many hits that do not add', async () => {
  const adding = await burst(1, 4),
    apart = await burst(0, 4)
  assert.ok(adding - apart >= 0.03, `its pelvis sinks ${n(adding)} m adding, ${n(apart)} m apart`)
})

test('bump: a moving body of a kind it does not answer (struckBy) is no hit: its blow pushes it, its reflexes feel none', async () => {
  // Struck by any kind (`struckBy` null, as made): the row's own showing.
  const felt = travels('head').of(await seen('bump', {}))
  const vehicles: readonly CollisionChannel[] = ['vehicle']
  const unheard = travels('head').of(
    await seen('bump', {}, (ragdoll) => {
      ragdoll.struckBy = vehicles
    }),
  )
  assert.ok(felt - unheard >= 0.03, `its head travels ${n(felt)} m struck, ${n(unheard)} m not`)
})

/** Whether the humanoid staged as `legSweep` shows it — in `needs` in place of its row's —, struck
 *  as `params` say, has fallen within the row's time. */
async function felled(params: RagdollPerformParams, needs?: readonly RagdollNeed[]) {
  const row = ragdollBehaviour('legSweep')
  const { world, ragdoll } = await staged(needs ? { ...row, needs } : row)
  ragdoll.show('legSweep', params)
  return until(world, () => ragdoll.is('fallen'), row.within)
}

test('legSweep: a blow across its right shin, toward its other leg, fells it; the same blow with its sole not swept does not, nor on its chest, nor on ground that holds its sole past it', async () => {
  assert.ok(await felled({}), 'its shin swept, its sole slides from under it and it falls')
  assert.ok(
    !(await felled({ sweep: 0 })),
    'the same blow, its sole not swept: it stumbles and stands',
  )
  assert.ok(!(await felled({ role: 'chest' })), 'the same blow on its chest: it steps and stands')
  // Its soles' grip some twenty times a floor's: the blow's push along the ground is held.
  const holding: readonly RagdollNeed[] = [{ kind: 'ice', friction: 20 }]
  assert.ok(!(await felled({}, holding)), 'on ground that holds its sole, it stumbles and stands')
})

/** The humanoid staged as `bullets` shows it, its bullets tuned `bullet`, shot once in the chest from
 *  its front: over `flinch.time`, how far its head travels about its pelvis, m — its snap's jerk —,
 *  and how far its pelvis sinks, m — a startle's dip. */
async function chestShot(bullet: RagdollTuningPatch['bullet']) {
  const { world, ragdoll } = await staged(ragdollBehaviour('bullets'))
  ragdoll.tuning = { bullet }
  const chest = ragdoll.part('chest'),
    head = rankOf(ragdoll, 'head')
  const about = () => centreOf(ragdoll, head).sub(ragdoll.parts[0].position)
  const standing = ragdoll.parts[0].position.y
  let low = standing,
    travel = 0,
    was = about()
  ragdoll.shot(centreOf(ragdoll, chest.index), { x: 0, y: 0, z: bulletPush() }, undefined, chest)
  for (let f = 0; f < frames(ragdoll.tuning.flinch.time); f++) {
    world.run(1)
    const now = about()
    travel += now.distanceTo(was)
    was = now
    low = Math.min(low, ragdoll.parts[0].position.y)
  }
  return { travel, sink: standing - low }
}

test('bullets: on bone its muscles jerk harder than on flesh — the bullet the same —, and startled it flinches, its pelvis dipping', async () => {
  const [flesh, bone, startled] = [
    await chestShot({}),
    await chestShot({ bone: 2 }),
    await chestShot({ flinch: 1 }),
  ]
  const told = `its head travels ${n(flesh.travel)} m as flesh, ${n(bone.travel)} m as bone; its pelvis sinks ${n(flesh.sink)} m, ${n(startled.sink)} m startled`
  assert.ok(bone.travel >= flesh.travel + 0.01, `a harder jerk on bone: ${told}`)
  assert.ok(startled.sink >= flesh.sink + 0.02, `a startle's dip: ${told}`)
})

/** The crate it walks into, resting on a stand before its hips (`bump`'s stand, not thrown): half
 *  a metre a side, twice the body's mass — a crate of books. What its blow is by the module's law
 *  (`contacts.cpp` subtreeBlow, `noteRagdollHit`): a part and all that hangs from it, `M` — at its
 *  hips the whole body —, closing at a walk's `v`, some 1.1 m/s, on a crate of `m` at rest take
 *  `v · m / (m + M)` over their mass; a hit past `stagger.struck` of `stagger.speed`, 0.48 m/s,
 *  which a crate of the body's mass gives a walk of 1.1 m/s (0.55) and twice it one of 0.75 m/s.
 *  The row's own, a seventh of its weight thrown at it, gives a walk into it 0.14: no hit. */
const BOOKS: readonly RagdollNeed[] = [
  { kind: 'floor' },
  { kind: 'crate', mass: 2, size: 0.3, ahead: 1.5, high: 0.4 },
]

/** How far the humanoid's head travels about its pelvis as it walks into a crate resting on a
 *  stand before it (`BOOKS`), feeling the striker's share of the blow (`bump.share`) or the whole
 *  of it, m. */
async function walkedInto(share: number) {
  const s = await seen(
    'bump',
    null,
    (ragdoll) => {
      ragdoll.tuning = { bump: { share } }
      ragdoll.act('staggerWalk', { toward: { x: 0, y: 0, z: -1 } })
    },
    { needs: BOOKS },
  )
  return travels('head').of(s)
}

test('bump: a crate it walks into is a hit with the whole blow felt, none with the share the striker brings — its own walk brings it all', async () => {
  const [whole, own] = [await walkedInto(0), await walkedInto(1)]
  assert.ok(
    whole >= own + 0.02,
    `its head travels ${n(whole)} m feeling the whole blow, ${n(own)} m its striker's share`,
  )
})
