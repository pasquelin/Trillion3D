// A trained swimmer in the world's water (`ragdollActs.h` law 16), the `buoyancy` row's water
// staged for it, measured on the test humanoid: its stroke kept in the water as it treads it, and
// its arms brought back relaxed — slower than they pull, however far its muscles are from
// following its stroke. Lengths in metres, a frame one fixed step; its front -z.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mean } from '../../../../math/src/scalar/quantile.ts'
import { centreOf, lowestOf } from './ragdollBehaviour.fixture.ts'
import { AHEAD, READ, SETTLED, swimming } from './ragdollBehaviourActsMediaSwim.fixture.ts'
import { frames, n, rankOf } from './ragdollBehaviourBody.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** The parts of `ragdoll`'s hands, its left first. */
const handsOf = (ragdoll: Ragdoll) =>
  ([-1, 1] as const).map((side) => rankOf(ragdoll, 'hand', side))
/** A side's name, its left first. */
const sideOf = (i: number) => (i ? 'right' : 'left')

/** The share of its steps a trained swimmer's hand may stand wholly over the surface: none but a
 *  splash. */
const OUT = 0.05
/** How far under the surface its head's centre may stand on the mean, m: its mouth out to breathe,
 *  as a swimmer keeps it treading water heavier than it (`ragdollBehaviourActsMedia.test.ts`). */
const BREATHES = 0.1

test('treading water trained, in water denser than it, its hands stay in the water: its stroke let down under the surface as far as its reach would bring a hand out of it', async (t) => {
  const { world, ragdoll, surface } = await swimming()
  const hands = handsOf(ragdoll),
    head = rankOf(ragdoll, 'head')
  world.run(frames(SETTLED))
  const out = hands.map(() => 0),
    over: number[] = []
  world.run(frames(READ), () => {
    over.push(centreOf(ragdoll, head).y - surface)
    hands.forEach((k, i) => void (out[i] += lowestOf(ragdoll, k) > surface ? 1 : 0))
  })
  const shares = out.map((count) => count / frames(READ)),
    up = mean(over)
  t.diagnostic(`its hands out of the water ${shares.map((s) => n(s)).join(', ')} of its steps`)
  // Its hands kept in the water by its stroke, not by a body sunk under it.
  assert.ok(up > -BREATHES, `its head kept up: its centre ${n(up)} m over the water on the mean`)
  for (const [i, share] of shares.entries())
    assert.ok(
      share < OUT,
      `its ${sideOf(i)} hand stood wholly out of the water ${n(share)} of its steps`,
    )
})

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
