// The get-up's cost to the world it lies in (`ragdollGetUp.ts`, `ragdollLying.cpp` lie, law 14 of
// `ragdollActs.h`): a body knocked down, its get-up asked as a ragdoll is made — no clip, a
// `reflexes.getUp` of 1 —, stands again; or, lain back from a rise it is too weak or kept from
// rising through, it lies at rest till its get-up asks again — after `getUp.wait`, longer for each
// more try lain back —, asleep meanwhile: a rise it lay back from is never tried again at once, and
// a body asleep costs its world next to nothing. Its rests are read off the status its module tells
// (`RAGDOLL_STATUS`), as its get-up reads them. A frame one fixed step.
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

test('shoved down onto its back, its get-up as made: it stands again, or it lies at rest between its tries for its get-up’s wait at least, asleep', async () => {
  const row = ragdollBehaviour('balance')
  const { world, ragdoll } = await staged(row, shod)
  ragdoll.show('balance', {}, { kind: 'shove', toward: 'back', speed: 3 })
  const status = () => (ragdoll as RagdollHandle)._status
  // Each rest its module told: the frame it began at, the frame it ended at (-1: on at the end).
  const rests: [number, number][] = []
  let [fell, asleep] = [-1, 0]
  for (let f = 0; f < frames(WATCHED); f++) {
    world.run(1)
    if (fell < 0 && ragdoll.is('fallen')) fell = f
    const resting = (status() & RAGDOLL_STATUS.rested) !== 0,
      last = rests.at(-1)
    if (resting && (!last || last[1] >= 0)) rests.push([f, -1])
    else if (!resting && last && last[1] < 0) last[1] = f
    if (fell >= 0 && (status() & RAGDOLL_STATUS.asleep) !== 0) asleep++
  }
  const wait = tuned('getUp.wait'),
    standing = ragdoll.is('standing')
  // Its first rest ends at once — asked to rise at a get-up of 1 —; each one after a try lain back
  // lasts its get-up's wait at least, but the last, still on.
  const after = rests
    .slice(1)
    .filter(([, end]) => end >= 0)
    .map(([from, end]) => seconds(end - from))
  const lasted = after.map((s) => n(s)).join(', ') || 'none'
  const told =
    `fallen at ${n(seconds(fell))} s; ${rests.length} rests, those after a try ${lasted} s ` +
    `for ${n(wait)}; asleep ${n(seconds(asleep))} s; ${standing ? '' : 'not '}standing at the end`
  assert.ok(fell >= 0, `it fell (${told})`)
  if (standing) return
  assert.ok(rests.length >= 2, `lain back, it came to rest again (${told})`)
  assert.ok(after.length >= 1, `a rest after a try ended (${told})`)
  assert.ok(
    after.every((s) => s >= wait - 2 * STEP),
    `never asked to rise again before its get-up’s wait (${told})`,
  )
  assert.ok(seconds(asleep) >= wait, `asleep between its tries (${told})`)
})
