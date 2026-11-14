// The acts with another body (`ragdollActs.h` law 15), measured as a person's on the test humanoid:
// carried, an awake body gathers its legs where a limp one lets them hang, neither fallen while
// borne, and set down on its feet the awake one stands where the limp one lies; two hands joined by
// one joint stand still, a partner going limp is held up a while, held on to by the default hands
// and let go by a loose handhold; a body lifted in the arms of a carrier strong enough, dragged by
// one too weak to lift it, strained on by one too weak to drag it; a body thrown goes a metre or
// two and falls, a weak thrower's less; a crowd body looks for no other body — apart, asked or not,
// the scene is cast through as often —, walking its way alone it keeps its trunk to its front, and
// pressed from one side it is carried along and turns a shoulder into it. Each row's proof first
// (`BODIES_PROOFS`). Lengths in metres, a frame one fixed step; its front -z.
import test from 'node:test'
import assert from 'node:assert/strict'
import { joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import {
  ragdollBehaviour,
  type RagdollNeed,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import type { RagdollTuningPatch } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  block,
  FRONT,
  made,
  STEP,
  turnAbout,
  until,
  UP,
  wayOf,
  withPerson,
  type World,
} from './ragdollBehaviour.fixture.ts'
import { centresOf, otherSeen, othersOf, standActive } from './ragdollBehaviourBodies.fixture.ts'
import { frames, n, rankOf, yawOf } from './ragdollBehaviourBody.fixture.ts'
import { prove } from './ragdollBehaviourProof.fixture.ts'
import { BODIES_PROOFS, GATHER } from './ragdollBehaviourProofsBodies.fixture.ts'
import { flatGap, seen, staged } from './ragdollBehaviourStand.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

prove(BODIES_PROOFS)

/** How far a carried awake body's hips and knees may end from the gather its act asks, rad on the
 *  mean: its legs lying on what bears it, their own weight on them. */
const GATHERED = 0.35

/** The humanoid of row `carried`, borne on its platform for the row's time as awake as `awake` —
 *  its row's own showing at its default, 1 —: how far its hips and knees end from the gather its
 *  act asks, rad on the mean (`GATHER`), and whether it is carried and fallen. */
async function borne(awake: number) {
  const s = await seen('carried', awake === 1 ? {} : { awake })
  return { off: -GATHER.of(s), carried: s.ragdoll.is('carried'), fallen: s.ragdoll.is('fallen') }
}

// Its lying start leaves its knees crumpled under it as it fell: a limp body keeps them so, and its
// legs are read against the gather its act asks, not against the limp one's.
test('carried, an awake body gathers its legs as its act asks — its hips and knees folded so —, a limp one lies as it fell; neither fallen while borne', async () => {
  const [awake, limp] = [await borne(1), await borne(0)]
  const told = `awake: its hips and knees ${n(awake.off)} rad off the gather; limp: ${n(limp.off)} rad`
  assert.ok(awake.carried && limp.carried, `both carried: ${told}`)
  assert.ok(!awake.fallen && !limp.fallen, `neither fallen while borne: ${told}`)
  assert.ok(awake.off <= GATHERED, `its legs gathered: ${told}`)
})

/** How high the humanoid hangs from a strap on its chest, its soles that far over the ground, m. */
const HELD = 0.15

/** The humanoid as awake as `awake`, asked carried, held up by a strap from its chest to a fixed
 *  hook (`HELD`): whether it is carried a second on; the strap let go, whether it stands and
 *  whether it has fallen 3 s later. */
async function setDown(awake: number) {
  const world = await ragdollWorld()
  const { ragdoll } = made(world, [0, HELD, 0], { asset: withPerson })
  const chest = ragdoll.part('chest')
  const strap = joint.fixed(chest, block(world, [0.1, 0.1, 0.1], chest.position.toArray()), {
    collide: false,
  })
  world.wanted.add(strap)
  world.touch()
  world.run(2)
  ragdoll.reflexes = { getUp: 0 }
  ragdoll.mode = 'active'
  ragdoll.act('carried', { value: awake })
  world.run(frames(1))
  const carried = ragdoll.is('carried')
  world.wanted.delete(strap)
  world.touch()
  world.run(frames(3))
  return { carried, standing: ragdoll.is('standing'), fallen: ragdoll.is('fallen') }
}

test('set down on its feet, an awake carried body stands there, a limp one lies', async () => {
  const [awake, limp] = [await setDown(1), await setDown(0)]
  const told = `awake: ${JSON.stringify(awake)}; limp: ${JSON.stringify(limp)}`
  assert.ok(awake.carried && limp.carried, `held by its strap, both carried: ${told}`)
  assert.ok(awake.standing, `the awake one stands where it is set: ${told}`)
  assert.ok(limp.fallen, `the limp one lies: ${told}`)
})

/** The row `holdHands` staged and — `take` — its hand taken, by hands of `grip.load` `load`, else
 *  the default ones: the body and the other. */
async function joined(load?: number, take = true) {
  const { world, ragdoll, about } = await staged(ragdollBehaviour('holdHands'))
  if (load !== undefined) ragdoll.tuning = { grip: { load } }
  if (take) {
    ragdoll.act('holdHands', { object: about, side: 1 })
    assert.ok(
      until(world, () => ragdoll.is('gripping'), 3),
      'it took the hand',
    )
  }
  return { world, ragdoll, other: othersOf(ragdoll)!.bodies[0] }
}

/** The fastest a part of `bodies` moves over `seconds` of `world`, m/s. */
function fastest(world: World, bodies: Ragdoll[], seconds: number) {
  let before = bodies.map(centresOf),
    most = 0
  for (let f = 0; f < frames(seconds); f++) {
    world.run(1)
    const now = bodies.map(centresOf)
    for (let b = 0; b < now.length; b++)
      for (let k = 0; k < now[b].length; k++)
        most = Math.max(most, now[b][k].distanceTo(before[b][k]) / STEP)
    before = now
  }
  return most
}

test('two bodies holding hands stand still: no part of either jitters or gains speed', async () => {
  const { world, ragdoll, other } = await joined()
  world.run(frames(1))
  const most = fastest(world, [ragdoll, other], 2)
  assert.ok(most <= 0.15, `a part moved at ${n(most)} m/s`)
  assert.ok(
    ragdoll.is('gripping') && ragdoll.is('standing') && other.is('standing'),
    'both stand, joined',
  )
})

/** How much of a loose handhold's hold a pull of the body's weight takes (`grip.load`): a hand
 *  held, not clasped, holding some 15 % of its weight — a person's clasp 0.9, a little past it. */
const LOOSE = 6.5

/** The other of row `holdHands` let go limp, its hand held by the body — with its default hands,
 *  which never open by load, or hands of `grip.load` `load` — or by none (`null`): how high its
 *  pelvis stands 0.4 s into its fall, m, and whether the body grips 3 s on. */
async function heldUp(load: number | undefined | null) {
  const { world, ragdoll, other } = await joined(load ?? undefined, load !== null)
  other.fall()
  world.run(frames(0.4))
  const pelvis = other.parts[0].position.y
  world.run(frames(3))
  return { pelvis, gripping: ragdoll.is('gripping') }
}

test('a partner going limp is held up a while by a hand that holds it; a loose handhold lets it go where the default hands hold on', async () => {
  const [free, held, loose] = [await heldUp(null), await heldUp(undefined), await heldUp(LOOSE)]
  const told = `its pelvis 0.4 s into its fall: ${n(free.pelvis)} m free, ${n(held.pelvis)} m held; still gripping: ${held.gripping} by default hands, ${loose.gripping} by a loose hold`
  assert.ok(held.pelvis >= free.pelvis + 0.03, `held up: ${told}`)
  assert.ok(held.gripping, `the default hands hold on: ${told}`)
  assert.ok(!loose.gripping, `a loose handhold gives: ${told}`)
})

/** The row `carryBody` staged, its body tuned `patch`, asked as the row asks — a person come down
 *  to the ground — to carry the other by its part of `role` at 0.3 legs a second for 8 s: how high
 *  the other's pelvis rose over where it lay at most, m, how far it went across the ground, m, and
 *  whether the carrier stands. */
async function hauled(role: 'pelvis' | 'hand', patch: RagdollTuningPatch = {}) {
  const { world, ragdoll } = await staged(ragdollBehaviour('carryBody'))
  ragdoll.tuning = patch
  const other = othersOf(ragdoll)!.bodies[0]
  const from = other.parts[0].position.clone()
  ragdoll.perform('carryBody', {
    object: other.part(role, role === 'hand' ? 1 : undefined),
    speed: 0.3,
  })
  let rise = 0
  for (let f = 0; f < frames(8); f++) {
    world.run(1)
    rise = Math.max(rise, other.parts[0].position.y - from.y)
  }
  return { rise, went: flatGap(from, other.parts[0].position), standing: ragdoll.is('standing') }
}

test('a carrier strong enough lifts a body in its arms; too weak to lift it, it drags it; too weak to drag it, it strains on its feet', async () => {
  const lifted = await hauled('pelvis', { carryBody: { lift: 1.5 } })
  const dragged = await hauled('pelvis')
  const strained = await hauled('hand', { pushPull: { strength: 0.02 } })
  const told = (s: Awaited<ReturnType<typeof hauled>>) =>
    `rose ${n(s.rise)} m, went ${n(s.went)} m, standing ${s.standing}`
  assert.ok(
    lifted.rise >= 0.4 && lifted.standing,
    `lifted, a person's own weight at most: ${told(lifted)}`,
  )
  assert.ok(
    dragged.rise < 0.3 && dragged.went >= 0.2,
    `too heavy to lift, dragged: ${told(dragged)}`,
  )
  assert.ok(
    strained.went <= 0.15 && strained.standing,
    `too heavy to drag, strained on: ${told(strained)}`,
  )
})

/** The row `grabAndThrow` shown, its body as strong as `strength` — its row's own showing at full
 *  strength —: how far across the ground the other's pelvis went from where it stood, m, whether it
 *  has fallen, and whether the thrower stands. */
async function thrown(strength: number) {
  const { ragdoll } = await (strength === 1
    ? seen('grabAndThrow', {})
    : seen('grabAndThrow', {}, (body) => void (body.strength = strength)))
  const { ragdoll: other, frames: ends } = otherSeen(ragdoll)
  const k = rankOf(other, 'pelvis')
  return {
    went: flatGap(ends[0][k], ends[1][k]),
    fallen: other.is('fallen'),
    standing: ragdoll.is('standing'),
  }
}

test('a body thrown goes a metre or two and falls, its thrower on its feet; a weak thrower’s goes less', async () => {
  const [strong, weak] = [await thrown(1), await thrown(0.3)]
  const told = `thrown ${n(strong.went)} m, fallen ${strong.fallen}, its thrower standing ${strong.standing}; weak: ${n(weak.went)} m`
  assert.ok(strong.went >= 0.5 && strong.went <= 2.5 && strong.fallen, `a person's throw: ${told}`)
  assert.ok(strong.standing, `its thrower keeps its feet: ${told}`)
  assert.ok(weak.went < strong.went, `a weak thrower's goes less: ${told}`)
})

/** How long its guard takes to come up, s: its forearms brought before its chest shift its weight
 *  back onto its heels, and the stance proves once the ground under its soles where they now stand
 *  (`provedGround`) — its own footing, none of it a look for another body. */
const GUARDED = 1

/** Five humanoids standing apart, two metres between them, each asked `crowd` — or nothing —: the
 *  scene's casts over 2 s once its guard is up (`jolt_scene_cast_visits`). */
async function castsApart(asked: boolean) {
  const world = await ragdollWorld()
  const bodies = [-4, -2, 0, 2, 4].map((x) => made(world, [x, 0, 0], { asset: withPerson }).ragdoll)
  standActive(world, bodies)
  const casts = world.jolt.raw.exports.jolt_scene_cast_visits as () => number
  if (asked) for (const body of bodies) body.act('crowd')
  world.run(frames(GUARDED))
  const before = casts()
  world.run(frames(2))
  return casts() - before
}

test('a crowd body looks for no other body: apart, asked or not, the scene is cast through as often', async () => {
  const [plain, crowd] = [await castsApart(false), await castsApart(true)]
  assert.equal(crowd, plain, `${crowd} casts asked, ${plain} not`)
})

/** The humanoid's rest front, a way to read turns about up from. */
const AHEAD = { x: FRONT[0], y: FRONT[1], z: FRONT[2] }
/** How far `ragdoll`'s chest is turned about up from its pelvis, rad. */
const chestTurned = (ragdoll: Ragdoll) =>
  Math.abs(turnAbout(AHEAD, wayOf(ragdoll, rankOf(ragdoll, 'chest'), FRONT), UP) - yawOf(ragdoll))

test('a crowd body walking its way alone keeps its trunk to its front: its own walk is no press', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = made(world, [0, 0, 0], { asset: withPerson })
  standActive(world, [ragdoll])
  ragdoll.act('crowd', { toward: AHEAD })
  world.run(frames(3))
  assert.ok(
    chestTurned(ragdoll) <= 0.15,
    `its chest turned ${n(chestTurned(ragdoll))} rad from its pelvis`,
  )
})

/** The row `crowd` staged with `count` bodies pressing on it, the first before it — one alone, or
 *  four round it —, shown (or left alone, `asked` false): how far its pelvis went across the ground
 *  over the row's time, m, how far its chest ends turned about up from its pelvis, rad, and whether
 *  it stands. */
async function pressed(count: number, asked = true) {
  const row = ragdollBehaviour('crowd')
  const needs = row.needs.map((need): RagdollNeed =>
    need.kind === 'character' ? { ...need, count } : need,
  )
  const { world, ragdoll } = await staged({ ...row, needs })
  const from = ragdoll.parts[0].position.clone()
  if (asked) ragdoll.show('crowd')
  world.run(frames(row.within))
  return {
    went: flatGap(from, ragdoll.parts[0].position),
    turned: chestTurned(ragdoll),
    standing: ragdoll.is('standing'),
  }
}

test('pressed from one side it is carried along with its shoulder turned into the press; from all round it stands its ground', async () => {
  const [one, plain, all] = [await pressed(1), await pressed(1, false), await pressed(4)]
  const told = `one pressing: went ${n(one.went)} m, turned ${n(one.turned)} rad (left alone ${n(plain.turned)}); four: went ${n(all.went)} m, standing ${all.standing}`
  assert.ok(one.went >= all.went + 0.2, `carried along by an unbalanced press: ${told}`)
  assert.ok(one.turned >= plain.turned + 0.15, `a shoulder turned into it: ${told}`)
  assert.ok(all.standing, `upright while the pushes balance: ${told}`)
})
