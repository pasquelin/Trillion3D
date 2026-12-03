// The look's reach up (`ragdollLook.cpp` turnLooked, `tuning.look.pitch`): a head raises toward a
// point above it no further than its actor's tuning lets it. Realism: a stiff-necked actor — an old
// man, a soldier in a high collar — lifts his head less than a supple one to the same call from
// above.
import test from 'node:test'
import assert from 'node:assert/strict'
import { centreOf, dot, tune, wayOf } from './ragdollBehaviour.fixture.ts'
import { faceOf, frames, n, rankOf, tuned, wayTo } from './ragdollBehaviourBody.fixture.ts'
import { standingBody } from './ragdollBehaviourShot.fixture.ts'

/** Seconds it looks; how far above its eyes the point is, rad; the share of `look.most` its head
 *  may rise to. */
const LOOK = 2
const ABOVE = Math.PI / 3
const PITCH = 0.25

test(`a point 60° above its eyes, look.pitch ${PITCH}: its face rises from its chest's level to ${PITCH} of look.most, no further`, async () => {
  const { world, ragdoll, id, run } = await standingBody()
  tune(world, id, { look: { pitch: PITCH } })
  const head = rankOf(ragdoll, 'head'),
    chest = rankOf(ragdoll, 'chest')
  ragdoll.lookAt(centreOf(ragdoll, head).add(wayTo(0, ABOVE).multiplyScalar(3)))
  let highest = -Infinity
  run.run(frames(LOOK), () => {
    const rise = dot(faceOf(ragdoll), wayOf(ragdoll, chest, [0, 1, 0]))
    highest = Math.max(highest, Math.asin(Math.min(1, Math.max(-1, rise))))
  })
  // At the default 0.7 it rises to 0.84 rad, its neck's own reach.
  const most = PITCH * tuned('look.most')
  assert.ok(highest <= most + 0.09, `its face rose ${n(highest)} rad, ${n(most)} at most`)
  assert.ok(highest >= most - 0.15, `its face rose ${n(highest)} rad: it looked up`)
})
