// The get-up's cost to the world it lies in (`ragdollGetUp.ts`, `ragdollLying.cpp` lie, law 14 of
// `ragdollActs.h`): a body knocked down, its get-up asked as a ragdoll is made — no clip, a
// `reflexes.getUp` of 1 —, stands again; or, lain back from a rise it is too weak or kept from
// rising through, it lies at rest till its get-up asks again — after `getUp.wait`, longer for each
// more try lain back —, asleep meanwhile: a rise it lay back from is never tried again at once, and
// a body asleep costs its world next to nothing. Its rests are read off the status its module tells
// (`RAGDOLL_STATUS`), as its get-up reads them; and read on a body with no health left, too weak to
// lift itself (`health.floor` of its muscle), which never stands, whatever a whole body's rise
// does. A frame one fixed step.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { RAGDOLL_STATUS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import type { RagdollHandle } from './ragdoll.ts'
import { STEP } from './ragdollBehaviour.fixture.ts'
import { frames, n, seconds, tuned } from './ragdollBehaviourBody.fixture.ts'
import { shod } from './ragdollBehaviourShot.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'

/** How long it is watched from its shove, s: its fall, its first try, a rest of its get-up's wait,
 *  a second try and the longer rest after it. */
const WATCHED = 25

/** The humanoid of row `balance` shoved down onto its back, its get-up as made — with no health
 *  left if `weak` —, watched `WATCHED` s: the frame it fell at; each rest its module told, the
 *  frame it began at and the frame it ended at (-1: on at the end); the frames it slept from its
 *  fall; whether it stood once fallen, and whether it stands at the end. */
async function shovedBack(weak: boolean) {
  const row = ragdollBehaviour('balance')
  const { world, ragdoll } = await staged(row, shod)
  if (weak) ragdoll.act('health', { value: 0 })
  ragdoll.show('balance', {}, { kind: 'shove', toward: 'back', speed: 3 })
  const status = () => (ragdoll as RagdollHandle)._status
  const rests: [number, number][] = []
  let [fell, asleep, stood] = [-1, 0, false]
  for (let f = 0; f < frames(WATCHED); f++) {
    world.run(1)
    if (fell < 0 && ragdoll.is('fallen')) fell = f
    if (fell >= 0) stood ||= ragdoll.is('standing')
    const resting = (status() & RAGDOLL_STATUS.rested) !== 0,
      last = rests.at(-1)
    if (resting && (!last || last[1] >= 0)) rests.push([f, -1])
    else if (!resting && last && last[1] < 0) last[1] = f
    if (fell >= 0 && (status() & RAGDOLL_STATUS.asleep) !== 0) asleep++
  }
  return { fell, rests, asleep, stood, standing: ragdoll.is('standing') }
}

type Watched = Awaited<ReturnType<typeof shovedBack>>

/** What `seen` tells: each rest after a try that ended, s — its first rest ends at once, asked to
 *  rise at a get-up of 1, and the last may be on still —, and its story. */
function toldOf({ fell, rests, asleep, standing }: Watched) {
  const after = rests
    .slice(1)
    .filter(([, end]) => end >= 0)
    .map(([from, end]) => seconds(end - from))
  const lasted = after.map((s) => n(s)).join(', ') || 'none'
  const told =
    `fallen at ${n(seconds(fell))} s; ${rests.length} rests, those after a try ${lasted} s ` +
    `for ${n(tuned('getUp.wait'))}; asleep ${n(seconds(asleep))} s; ` +
    `${standing ? '' : 'not '}standing at the end`
  return { after, told }
}

/** Lain back, `seen` came to rest again, a rest after a try ended, each lasted its get-up's wait at
 *  least, and it slept as long. */
function restedBetween(seen: Watched) {
  const { after, told } = toldOf(seen)
  const wait = tuned('getUp.wait')
  assert.ok(seen.rests.length >= 2, `lain back, it came to rest again (${told})`)
  assert.ok(after.length >= 1, `a rest after a try ended (${told})`)
  assert.ok(
    after.every((s) => s >= wait - 2 * STEP),
    `never asked to rise again before its get-up’s wait (${told})`,
  )
  assert.ok(seconds(seen.asleep) >= wait, `asleep between its tries (${told})`)
}

test('shoved down onto its back, its get-up as made: it stands again, or it lies at rest between its tries for its get-up’s wait at least, asleep', async () => {
  const seen = await shovedBack(false)
  assert.ok(seen.fell >= 0, `it fell (${toldOf(seen).told})`)
  if (seen.standing) return
  restedBetween(seen)
})

test('shoved down onto its back with no health left, too weak to lift itself: it never stands, and lies at rest between its tries for its get-up’s wait at least, asleep', async () => {
  const seen = await shovedBack(true)
  const { told } = toldOf(seen)
  assert.ok(seen.fell >= 0, `it fell (${told})`)
  assert.ok(!seen.stood, `too weak, it never stood (${told})`)
  restedBetween(seen)
})
