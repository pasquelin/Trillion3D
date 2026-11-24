// A trained swimmer in the world's water (`ragdollActs.h` law 16), the `buoyancy` row's water
// staged for it, measured on the test humanoid: its stroke kept in the water as it treads it, and
// its arms brought back relaxed — slower than they pull, however far its muscles are from
// following its stroke. Lengths in metres, a frame one fixed step; its front -z.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { centreOf, lowestOf } from './ragdollBehaviour.fixture.ts'
import { frames, n, rankOf } from './ragdollBehaviourBody.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** How long it swims before it is read, and how long it is read, s. */
const SETTLED = 3
const READ = 6

/**
 * The body in `buoyancy`'s scene — its water a little denser than it, its surface 1.2 heights
 * over its soles: it floats, its head at the surface —, asked to swim trained along `toward`; with
 * none, it treads water.
 */
async function swimming(toward?: { x: number; y: number; z: number }) {
  const { world, ragdoll } = await staged(ragdollBehaviour('buoyancy'))
  ragdoll.tuning = { swim: { skill: 1 } }
  ragdoll.act('swim', toward ? { toward } : {})
  return { world, ragdoll, surface: world.water.surface(0, 0)! }
}

/** The parts of `ragdoll`'s hands, its left first. */
const handsOf = (ragdoll: Ragdoll) =>
  ([-1, 1] as const).map((side) => rankOf(ragdoll, 'hand', side))
/** A side's name, its left first. */
const sideOf = (i: number) => (i ? 'right' : 'left')

/** The share of its steps a trained swimmer's hand may stand wholly over the surface: none but a
 *  splash. */
const OUT = 0.05

test('treading water trained, in water denser than it, its hands stay in the water: its stroke let down under the surface as far as its reach would bring a hand out of it', async (t) => {
  const { world, ragdoll, surface } = await swimming()
  const hands = handsOf(ragdoll)
  world.run(frames(SETTLED))
  const out = hands.map(() => 0)
  world.run(frames(READ), () =>
    hands.forEach((k, i) => void (out[i] += lowestOf(ragdoll, k) > surface ? 1 : 0)),
  )
  const shares = out.map((count) => count / frames(READ))
  t.diagnostic(`its hands out of the water ${shares.map((s) => n(s)).join(', ')} of its steps`)
  for (const [i, share] of shares.entries())
    assert.ok(
      share < OUT,
      `its ${sideOf(i)} hand stood wholly out of the water ${n(share)} of its steps`,
    )
})

/** Its front, the way it is asked to swim. */
const AHEAD = { x: 0, y: 0, z: -1 }
/** The most of the speed it pulls back at a trained swimmer's hand may come forth at: asked 0.3 /
 *  0.7 of it at `swim.power` 0.3, its muscles lagging its stroke. */
const RELAXED = 0.6

test('swimming ahead trained, its hands come forth slower than they pull back: a swimmer’s recovery relaxed, however far its arms are from following its stroke', async (t) => {
  const { world, ragdoll } = await swimming(AHEAD)
  const chest = rankOf(ragdoll, 'chest')
  const hands = handsOf(ragdoll)
  // How far ahead of its chest a hand stands.
  const ahead = (k: number) => -(centreOf(ragdoll, k).z - centreOf(ragdoll, chest).z)
  world.run(frames(SETTLED))
  const was = hands.map(ahead)
  const moves = hands.map(() => ({ forth: 0, forths: 0, back: 0, backs: 0 }))
  world.run(frames(READ), () =>
    hands.forEach((k, i) => {
      const now = ahead(k)
      const moved = now - was[i]
      const m = moves[i]
      if (moved > 0) {
        m.forth += moved
        m.forths++
      } else {
        m.back -= moved
        m.backs++
      }
      was[i] = now
    }),
  )
  const ratios = moves.map(
    ({ forth, forths, back, backs }) =>
      forth / Math.max(forths, 1) / Math.max(back / Math.max(backs, 1), 1e-9),
  )
  t.diagnostic(`its hands come forth at ${ratios.map((r) => n(r)).join(', ')} of their pull`)
  for (const [i, ratio] of ratios.entries())
    assert.ok(
      ratio < RELAXED,
      `its ${sideOf(i)} hand came forth at ${n(ratio)} of the speed it pulled back at`,
    )
})
