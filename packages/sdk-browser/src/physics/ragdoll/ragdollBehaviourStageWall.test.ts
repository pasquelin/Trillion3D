// A row's wall staged about a body (`ragdollScenery.ts` thingOf, `Scenery.reach`): its near face
// `ahead` legs from the body's place, but never nearer that place than the body itself reaches
// that way, past its touch gap (`tuning.body.touchGap`). The test humanoid given a head as big for
// its leg as the site's hero's — 0.281 m about a centre over its place on a 0.782 m leg, deeper
// behind it than the slide's wall, 0.35 legs — stands staged clear of that wall, no part of it on
// it; the plain test humanoid's walls stand where their rows put them. Lengths in metres; its
// front -z, its back +z.
import test from 'node:test'
import assert from 'node:assert/strict'
import { minOf } from '../../../../math/src/sequence/lists.ts'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  RAGDOLL_BEHAVIOURS,
  ragdollBehaviour,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { centreOf, HUMANOID, lineOf, withPerson } from './ragdollBehaviour.fixture.ts'
import { n } from './ragdollBehaviourBody.fixture.ts'
import { needOf, staged, stagingOf, wallFace } from './ragdollBehaviourStand.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** The hero's leg and its head's radius, m: its head's centre over its place, its head reaches
 *  that far behind it. */
const HERO = { leg: 0.782, head: 0.281 }
/** The test humanoid's head given the hero's, for its leg: a ball of this radius, m. */
const HEAD = (HERO.head / HERO.leg) * HUMANOID.leg
/** Within this, a wall stands where its row puts it, m: a nanometre. */
const SAME = 1e-9
/** The catalogue's rows whose scene holds a wall. */
const WALLED = RAGDOLL_BEHAVIOURS.filter((row) => row.needs.some((need) => need.kind === 'wall'))

/** `asset` with a person's joints and a head as big for its leg as the hero's (`HEAD`). */
function heroHead(asset: RagdollAsset): RagdollAsset {
  const parts = asset.parts.map((part) =>
    part.role === 'head' ? { ...part, radius: HEAD, halfHeight: 0 } : part,
  )
  return withPerson({ ...asset, parts })
}

/** How far part `k`'s capsule stands off a wall's face at `face` along z, on `side` of the body
 *  (`wallFace`): from the face to its nearest point. */
function offOf(ragdoll: Ragdoll, k: number, face: number, side: number) {
  const { radius, halfHeight } = ragdoll.asset.parts[k]
  const reach = Math.abs(lineOf(ragdoll, k).z) * halfHeight + radius
  return (centreOf(ragdoll, k).z - face) * side - reach
}

test("a body whose head reaches past its row's wall is staged clear of it: no part of it on the wall", async () => {
  const row = ragdollBehaviour('wallSlide')
  const behind = -needOf(row, 'wall').ahead * HUMANOID.leg
  assert.ok(HEAD > behind, `its head ${n(HEAD)} m behind its place, its row's wall ${n(behind)} m`)
  const { world, ragdoll } = await staged(row, heroHead)
  const { face, side } = wallFace(world)
  const offs = ragdoll.asset.parts.map((_, k) => offOf(ragdoll, k, face, side))
  const nearest = minOf(offs)
  const told = `its ${ragdoll.asset.parts[offs.indexOf(nearest)].role} ${n(nearest)} m off it`
  assert.ok(nearest > 0, `staged, no part of it on its wall: ${told}`)
})

for (const row of WALLED)
  test(`the plain test humanoid's wall of the row '${row.id}' stands where its row puts it`, async () => {
    const { world } = await staged(row)
    const s = stagingOf(world)!.scenery
    const put = s.at.z - needOf(row, 'wall').ahead * s.body.leg
    const { face } = wallFace(world)
    assert.ok(Math.abs(face - put) < SAME, `its face at ${face} m, its row's at ${put} m`)
  })
