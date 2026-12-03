// The acts by a wall (`ragdollActs.h` law 13, `ragdollActsWall.cpp`), measured as a person's on the
// test humanoid beside the same body shoved the same way, the act asked at no weight: shoved back
// against a wall behind it, it slides down to sit there, its trunk up, its back on the wall and its
// head kept off it — a calf torn off there, it sits on by the leg it has —; staggering into a wall
// ahead — an arm off, or a step and an arm —, its hands take it before
// its chest, its head and chest meet it slower than the body asked nothing does, and it stays on
// its feet; met faster than its arms take, its forearm meets the wall before its head, its face
// turned away; asked both, a body standing still casts nothing, and a stagger on plain ground looks
// for its wall once or twice. Lengths in metres, speeds in metres a second, a frame one fixed step;
// its front -z, the wall's face across z.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ragdollBehaviour,
  type RagdollNeed,
  type RagdollStimulus,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { angleOf, centreOf, STEP, tipOf } from './ragdollBehaviour.fixture.ts'
import { faceOf, frames, n, rankOf, stepCasts, tuned } from './ragdollBehaviourBody.fixture.ts'
import { prove } from './ragdollBehaviourProof.fixture.ts'
import { WALL_PROOFS } from './ragdollBehaviourProofsFallsWall.fixture.ts'
import { needOf, staged, uprightOf, wallFace } from './ragdollBehaviourStand.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

prove(WALL_PROOFS)

/** Seated on the ground, its pelvis's centre stands under this, m: a third of its standing height. */
const SEATED = 0.35
/** Its back on the wall: its chest's surface no farther off it than this, m. */
const BACK_ON = 0.08
/** The fastest its head may come into the wall, m/s: a head the neck holds, not thrown. */
const HEAD_SOFT = 1
/** Its face turned from the wall at least this far as its forearm takes it, rad. */
const TURNED = 0.4

type Wall = Extract<RagdollNeed, { kind: 'wall' }>
/** Its parts read by the wall: its chest, its head, its right forearm. */
const PARTS = ['chest', 'head', 'lowerArm'] as const
type Read = (typeof PARTS)[number]
/** A frame by the wall: how far each part's surface and its right hand's tip stand off the wall's
 *  face, each part's speed toward it, how far its face is turned from it, rad, and its pelvis's
 *  height. */
interface Frame {
  readonly off: Record<Read, number>
  readonly into: Record<Read, number>
  readonly hand: number
  readonly turned: number
  readonly pelvis: number
}

/** Row `id` staged with its wall `ahead` legs off — its own's with none —, shown with its act at
 *  `weight` (0: as if asked nothing) and by `stimulus` in place of its own when given: frame by
 *  frame by the wall (`Frame`). */
async function byWall(
  id: 'wallSlide' | 'wallPush',
  weight: number,
  ahead?: number,
  stimulus?: RagdollStimulus,
) {
  const row = ragdollBehaviour(id)
  const own = needOf(row, 'wall')
  const wall: Wall = { ...own, ahead: ahead ?? own.ahead }
  const { world, ragdoll } = await staged({ ...row, needs: [{ kind: 'floor' }, wall] })
  const { face, side } = wallFace(world)
  const toWall = new Vector3(0, 0, -side)
  const touch = ragdoll.tuning.body.touchGap * ragdoll.measures.leg
  const ranks = PARTS.map((role) => rankOf(ragdoll, role, 1))
  const hand = rankOf(ragdoll, 'hand', 1)
  const offOf = (z: number) => (z - face) * side
  let was = ranks.map((k) => centreOf(ragdoll, k))
  ragdoll.show(id, { weight }, stimulus)
  const log: Frame[] = []
  for (let f = 0; f < frames(row.within); f++) {
    world.run(1)
    const now = ranks.map((k) => centreOf(ragdoll, k))
    const each = (of: (k: number, at: number) => number) =>
      Object.fromEntries(PARTS.map((role, at) => [role, of(ranks[at], at)])) as Record<Read, number>
    log.push({
      off: each((k, at) => offOf(now[at].z) - ragdoll.asset.parts[k].radius),
      into: each((_, at) => now[at].clone().sub(was[at]).dot(toWall) / STEP),
      hand: offOf(tipOf(ragdoll, hand).z),
      turned: angleOf(faceOf(ragdoll), toWall),
      pelvis: centreOf(ragdoll, 0).y,
    })
    was = now
  }
  return { world, ragdoll, log, touch }
}
/** A run by the wall (`byWall`): its world, body and frames, and its touch gap, m. */
type Run = Awaited<ReturnType<typeof byWall>>

/** The first frame `part` touches the wall; -1 for none. */
const touches = ({ log, touch }: Run, part: Read) => log.findIndex((f) => f.off[part] < touch)
/** The speed `part` comes into the wall at as it first touches it: 0 if it never does. */
function meets(run: Run, part: Read) {
  const at = touches(run, part)
  return at < 0 ? 0 : Math.max(0, run.log[at].into[part])
}

test('shoved back against a wall, it slides down it to sit: its back on the wall, its head kept off it', async () => {
  const { ragdoll, log, touch } = await byWall('wallSlide', 1)
  const end = log[log.length - 1]
  const hit = log.reduce((most, f) => (f.off.head < touch ? Math.max(most, f.into.head) : most), 0)
  const told = `its pelvis ends ${n(end.pelvis)} m up, its chest ${n(end.off.chest)} m off the wall, its head into it at ${n(hit)} m/s at most`
  assert.ok(ragdoll.is('fallen') && end.pelvis < SEATED, `it sat down (${told})`)
  assert.ok(end.off.chest < BACK_ON, `its back on the wall (${told})`)
  assert.ok(hit < HEAD_SOFT, `its head never thrown into the wall (${told})`)
  const upright = uprightOf(ragdoll)
  assert.ok(
    upright >= tuned('balance.upright'),
    `its trunk up, its cosine to up ${n(upright)} (${told})`,
  )
})

/** A kick across its right shin, N·s, and the flesh it is asked to stand, MPa: its knee tears
 *  (`ragdollBehaviourActsMediaTear.test.ts`, which measured it). */
const KICK = 90
const FLESH = 0.05

test('sat against the wall, a calf torn off, it sits on by the leg it has, every part where a body can be', async () => {
  const { world, ragdoll } = await byWall('wallSlide', 1)
  const calf = ragdoll.part('calf', 1)
  ragdoll.tuning = { tear: { strength: FLESH } }
  ragdoll.hit(centreOf(ragdoll, calf.index), { x: -KICK, y: 0, z: 0 }, calf)
  for (let f = 0; f < frames(1) && !calf.torn; f++) world.run(1)
  ragdoll.tuning = { tear: { strength: 0 } }
  assert.ok(calf.torn, 'its calf torn off')
  world.run(frames(1))
  const pelvis = centreOf(ragdoll, 0).y
  assert.ok(ragdoll.is('fallen') && pelvis < SEATED, `it sits on, its pelvis ${n(pelvis)} m up`)
  const finite = ragdoll.parts.every(({ position: p }) => [p.x, p.y, p.z].every(Number.isFinite))
  assert.ok(finite, 'every part where a body can be')
})

/** A shove that staggers it into the wall a step and an arm off, legs a second: harder than its
 *  row's, which an arm off asks, and still slower than its arms take (`wallPush.give`: some 1.5 m/s
 *  at the defaults). */
const FARTHER: RagdollStimulus = { kind: 'shove', toward: 'front', speed: 1.5 }

for (const [scene, ahead, stimulus] of [
  ['an arm off', undefined, undefined],
  ['a step and an arm off', 1.2, FARTHER],
] as const)
  test(`staggering into a wall ${scene}, its hands take it before its chest and it stays on its feet: its chest and head meet it slower than the body asked nothing`, async () => {
    const [asked, plain] = [
      await byWall('wallPush', 1, ahead, stimulus),
      await byWall('wallPush', 0, ahead, stimulus),
    ]
    const hand = asked.log.findIndex((f) => f.hand < asked.touch)
    const chest = touches(asked, 'chest')
    const speeds = (s: typeof asked) =>
      `chest ${n(meets(s, 'chest'))}, head ${n(meets(s, 'head'))} m/s`
    const told = `hand on the wall at frame ${hand}, chest at ${chest}; met at ${speeds(asked)} where the body asked nothing meets it at ${speeds(plain)}`
    assert.ok(hand >= 0 && (chest < 0 || hand < chest), `its hands first (${told})`)
    assert.ok(asked.ragdoll.is('standing'), `on its feet (${told})`)
    for (const part of ['chest', 'head'] as const)
      assert.ok(
        meets(asked, part) < meets(plain, part) || meets(plain, part) === 0,
        `its ${part} met it slower (${told})`,
      )
    assert.ok(
      touches(plain, 'chest') >= 0 || touches(plain, 'head') >= 0,
      `the body asked nothing meets the wall with its trunk or face (${told})`,
    )
  })

/** A shove past what its arms stop over their give at an arm off, legs a second. */
const HARD: RagdollStimulus = { kind: 'shove', toward: 'front', speed: 2.6 }

test('thrown into a wall faster than its arms take, its forearm meets the wall before its head, its face turned away', async () => {
  const run = await byWall('wallPush', 1, undefined, HARD)
  const [forearm, head] = [touches(run, 'lowerArm'), touches(run, 'head')]
  const turned = forearm >= 0 ? run.log[forearm].turned : 0
  const told = `forearm on the wall at frame ${forearm}, head at ${head}; its face turned ${n(turned)} rad from the wall then`
  assert.ok(forearm >= 0 && (head < 0 || forearm < head), `its forearm first (${told})`)
  assert.ok(turned > TURNED, `its face turned away (${told})`)
})

test('asked both acts by a wall, a body standing still casts nothing, and a stagger on plain ground looks for its wall once or twice', async () => {
  const ask = (ragdoll: Ragdoll) => {
    for (const act of ['wallSlide', 'wallPush'] as const) ragdoll.act(act)
  }
  const [still, stands] = [await stepCasts(ask, 0), await stepCasts(() => {}, 0)]
  assert.equal(still.casts, stands.casts, 'standing still: no cast of its own')
  const [asked, alone] = [await stepCasts(ask), await stepCasts(() => {})]
  const more = asked.casts - alone.casts
  assert.ok(
    more >= 1 && more <= 2,
    `a stagger looks for its wall once or twice: ${more} casts more`,
  )
})
