// The look's reach up (`ragdollLook.cpp` turnLooked, `tuning.look.pitch`): a head raises toward a
// point above it no further than its actor's tuning lets it. Realism: a stiff-necked actor — an old
// man, a soldier in a high collar — lifts his head less than a supple one to the same call from
// above.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  centreOf,
  dot,
  made,
  personJoints,
  STEP,
  tune,
  watch,
  wayOf,
} from './ragdollBehaviour.fixture.ts'
import { faceOf, n, rankOf, tuned } from './ragdollBehaviourBody.fixture.ts'

/** Frames it stands first; seconds it looks; how far above its eyes the point is, rad; the share
 *  of `look.most` its head may rise to. */
const SETTLE = 30
const LOOK = 2
const ABOVE = Math.PI / 3
const PITCH = 0.25

test(`a point 60° above its eyes, look.pitch ${PITCH}: its face rises from its chest's level to ${PITCH} of look.most, no further`, async () => {
  const world = await ragdollWorld()
  const { ragdoll, id } = made(world, [0, 0, 0], { asset: personJoints })
  ragdoll.reflexes = { getUp: 0 }
  ragdoll.mode = 'active'
  const run = watch(world, id)
  run.run(SETTLE)
  tune(world, id, { look: { pitch: PITCH } })
  const head = rankOf(ragdoll, 'head'),
    chest = rankOf(ragdoll, 'chest')
  const way = new Vector3(0, Math.sin(ABOVE), -Math.cos(ABOVE))
  ragdoll.lookAt(centreOf(ragdoll, head).add(way.multiplyScalar(3)))
  let highest = -Infinity
  run.run(Math.round(LOOK / STEP), () => {
    const rise = dot(faceOf(ragdoll), wayOf(ragdoll, chest, [0, 1, 0]))
    highest = Math.max(highest, Math.asin(Math.min(1, Math.max(-1, rise))))
  })
  // At the default 0.7 it rises to 0.84 rad, its neck's own reach.
  const most = PITCH * tuned('look.most')
  assert.ok(highest <= most + 0.09, `its face rose ${n(highest)} rad, ${n(most)} at most`)
  assert.ok(highest >= most - 0.15, `its face rose ${n(highest)} rad: it looked up`)
})
