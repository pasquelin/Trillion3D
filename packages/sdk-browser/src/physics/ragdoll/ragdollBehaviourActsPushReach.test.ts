// A push's step in to a crate its hands fall short of (`ragdollActs.h` law 12;
// `ragdollActsObjects.cpp` askPush, walkTo, walkOn): come as near as its walk brings it — its
// centre `carry.walk` of its arm, shoulder to wrist, from the crate's near face — and down to its
// hands' place on that face — its shoulders `carry.reach` over it, from a crouch, its trunk
// upright, for a crate past `carry.heavy` of its mass (`comeDown`) —, a hand whose place still
// stands out of its reach (`grab.reach`, `Targets::far`) steps it on in, as far as `carry.near` of
// where its walk stopped. Realism: a person who cannot reach a crate from where it stopped steps
// in to it.
// Its shoulders about over its centre, its hands `grab.apart` apart, that place stands from them
//   hypot(walk, aside, carry.reach)   where its walk stops, walk = carry.walk × its arm,
//   hypot(carry.near × walk, aside, carry.reach)   where its step in stops,
// aside its shoulders' half span less half of `grab.apart`, each tuning read as the module scales
// it (`tuned`, the body's measures): past `grab.reach` from the first, within it from the second —
// on the test humanoid some 0.79 and 0.64 m against 0.71 m. With no step in, it stands where its
// walk stopped, its arms stretched short of the crate, and neither hand closes on it. The crate is
// the test's: the push row's share of its mass, a cube as high as its hands' place and a hand's
// radius, that place `DOWN` under where its shoulders reach down to, its near face as far from its
// centre as its walk stops it. Lengths in metres, a frame one fixed step; its front -z.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mean } from '../../../../math/src/scalar/quantile.ts'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { block } from './ragdollBehaviour.fixture.ts'
import { frames, jointOf, n, rankOf, reader, tuned } from './ragdollBehaviourBody.fixture.ts'
import { massCentre } from './ragdollReflexes.fixture.ts'
import { flatGap, needOf, staged } from './ragdollBehaviourStand.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { massOf } from './ragdollBehaviourObjects.fixture.ts'

/** How far under where its shoulders reach down to (`carry.reach` under them) its hands' place on
 *  the crate stands, a share of `carry.squat`: a quarter — its knees bent a little, its trunk
 *  upright —, a crate somewhat under its hips. */
const DOWN = 0.25
/** The push's speed, legs a second, and how far its crate goes at the least over the row's time:
 *  the push test's own for a crate walked along (`ragdollBehaviourActsObjects.test.ts` pushed). */
const SPEED = 0.3
const WENT = 0.3

const row = ragdollBehaviour('pushPull')

/**
 * The push's geometry on `ragdoll` as staged (the file's head): its centre; its centre to the
 * crate's near face where its walk stops it (`walks`) and where its step in does (`steps`); the
 * height of its hands' place, `DOWN` under where it reaches down to; its reach; how near it comes
 * before that place stands within it (`reaches`); and that place from its shoulders, its centre
 * `along` from the face (`from`).
 */
function geometryOf(ragdoll: Ragdoll) {
  const { arm, leg } = ragdoll.measures
  const centre = massCentre(ragdoll)
  const sides = ([-1, 1] as const).map((side) => {
    const [shoulder, elbow, wrist] = (['upperArm', 'lowerArm', 'hand'] as const).map((role) =>
      jointOf(ragdoll, rankOf(ragdoll, role, side)),
    )
    return { shoulder, long: shoulder.distanceTo(elbow) + elbow.distanceTo(wrist) }
  })
  const walks = tuned('carry.walk') * mean(sides.map((s) => s.long))
  const [reach, over] = [tuned('grab.reach') * arm, tuned('carry.reach') * arm]
  const span = mean(sides.map((s) => Math.abs(s.shoulder.x - centre.x)))
  const aside = span - (tuned('grab.apart') * arm) / 2
  const high = mean(sides.map((s) => s.shoulder.y)) - over - DOWN * tuned('carry.squat') * leg
  const from = (along: number) => Math.hypot(along, aside, over)
  const reaches = Math.sqrt(reach ** 2 - aside ** 2 - over ** 2)
  return { centre, walks, steps: tuned('carry.near') * walks, high, reach, reaches, from }
}

/**
 * The humanoid staged as the push row stands it, its crate laid by the test (the file's head),
 * pushed at `SPEED` over the row's time and read after each frame: the frame both hands first
 * closed on it (-1: never), the nearest its centre came to the crate's near face till then, how far
 * the crate went, and whether it stands at the end; the crate's share of its mass, and the push's
 * geometry (`geometryOf`).
 */
async function pushedShort() {
  const { world, ragdoll, id } = await staged({ ...row, needs: [{ kind: 'floor' }] })
  const geometry = geometryOf(ragdoll)
  const { centre, walks, high } = geometry
  const edge = high + ragdoll.asset.parts[rankOf(ragdoll, 'hand', 1)].radius
  const share = needOf(row, 'crate').mass
  const at = [centre.x, edge / 2, centre.z - walks - edge / 2]
  const crate = block(world, [edge, edge, edge], at, share * massOf(ragdoll))
  world.touch()
  const run = reader(world, id, [crate])
  run.run(1)
  const start = run.poses[0].position.clone()
  ragdoll.act('pushPull', { object: crate, value: SPEED })
  let [closed, nearest] = [-1, Infinity]
  run.run(frames(row.within), (f) => {
    if (closed >= 0) return
    nearest = Math.min(nearest, flatGap(massCentre(ragdoll), run.poses[0].position) - edge / 2)
    if (ragdoll.is('gripLeft') && ragdoll.is('gripRight')) closed = f
  })
  const went = run.poses[0].position.distanceTo(start)
  return { ...geometry, share, closed, nearest, went, standing: ragdoll.is('standing') }
}

test('stopped short of a low crate, it steps in, takes it in both hands, pushes it', async () => {
  const s = await pushedShort()
  const told =
    `its hands' place ${n(s.from(s.walks))} m from its shoulders where its walk stops ` +
    `(${n(s.walks)} m off), ${n(s.from(s.steps))} m where its step in does, its reach ` +
    `${n(s.reach)} m; its centre came ${n(s.nearest)} m from the crate, both hands closed at ` +
    `frame ${s.closed}, the crate went ${n(s.went)} m`
  // The scene it failed with no step in: its hands' place out of its reach where its walk stops
  // it, within it where its step in does, the crate heavy enough to be come down to from a crouch.
  assert.ok(s.from(s.walks) > s.reach, `out of reach where its walk stops: ${told}`)
  assert.ok(s.from(s.steps) < s.reach, `within reach where its step in stops: ${told}`)
  assert.ok(s.share >= tuned('carry.heavy'), `a crate it crouches for: ${told}`)
  assert.ok(s.closed >= 0, `both hands closed on it within the row's ${row.within} s: ${told}`)
  // Halfway in at least, from where its walk stops to where its hands' place comes in reach.
  const halfway = (s.walks + s.reaches) / 2
  assert.ok(s.nearest <= halfway, `it stepped in nearer than ${n(halfway)} m: ${told}`)
  assert.ok(s.standing, `it stands: ${told}`)
  assert.ok(s.went >= WENT, `it walked the crate along ${WENT} m at least: ${told}`)
})
