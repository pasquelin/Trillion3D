// The slide down a wall (`ragdollActs.h` law 13, `ragdollActsWall.cpp`) of a body whose head
// reaches further behind it than its back: the test humanoid given the site's hero's head — its
// back as far behind its pelvis's, for its leg, as the hero's: 0.16 m on a 0.782 m leg — thrown
// back against the wall as hard as the hero was seen thrown, 3 m/s on that leg, its wall staged
// clear of its head (`ragdollScenery.ts`, `Scenery.reach`). Its head meets the wall before its
// back and its trunk is thrown forward over its hips; still its legs give from where they stand,
// its hips coming down with its knees: it ends sat against the wall, its seat on it and its trunk
// up — never off it on its belly, as the hero was seen. Lengths in metres, speeds in metres a
// second, a frame one fixed step; its front -z, the wall's face across z.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  ragdollBehaviour,
  type RagdollStimulus,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { centreOf, HUMANOID, withPerson } from './ragdollBehaviour.fixture.ts'
import { frames, n, rankOf, tuned } from './ragdollBehaviourBody.fixture.ts'
import { staged, uprightOf, wallFace } from './ragdollBehaviourStand.fixture.ts'

/** Nearer the wall's face than this, a part's surface touches it, m. */
const TOUCH = 0.03
/** Its seat on the wall: its pelvis's surface no farther off it than this, m. */
const SEAT_ON = 0.08
/** The hero's leg and how far behind its pelvis's back its head reaches, m: its head's radius and
 *  its pelvis's, 0.281 and 0.121, its head's centre over its pelvis's. */
const HERO = { leg: 0.782, behind: 0.281 - 0.121 }
/** Thrown back as the hero was: 3 m/s, in its legs a second. */
const THROWN: RagdollStimulus = { kind: 'shove', toward: 'back', speed: 3 / HERO.leg }

/** `asset` with a person's joints and a head reaching as far behind its pelvis's back, for its
 *  leg, as the hero's: a ball of that reach about its head's centre. */
function heroHead(asset: RagdollAsset): RagdollAsset {
  const pelvis = asset.parts.find((part) => part.role === 'pelvis')
  const reach = (pelvis?.radius ?? 0) + (HERO.behind / HERO.leg) * HUMANOID.leg
  const parts = asset.parts.map((part) =>
    part.role === 'head' ? { ...part, radius: reach, halfHeight: 0 } : part,
  )
  return withPerson({ ...asset, parts })
}

test('thrown back head first against a wall, it sits there, its trunk up', async () => {
  const row = ragdollBehaviour('wallSlide')
  const { world, ragdoll } = await staged(row, heroHead)
  const { face, side } = wallFace(world)
  const off = (k: number) => (centreOf(ragdoll, k).z - face) * side - ragdoll.asset.parts[k].radius
  const ranks = (['head', 'pelvis', 'chest'] as const).map((role) => rankOf(ragdoll, role))
  const first = ranks.map(() => -1)
  ragdoll.show('wallSlide', { weight: 1 }, THROWN)
  for (let f = 0; f < frames(row.within); f++) {
    world.run(1)
    ranks.forEach((k, i) => {
      if (first[i] < 0 && off(k) < TOUCH) first[i] = f
    })
  }
  const [head, seat, back] = first
  const met = `its head on the wall at frame ${head}, its pelvis at ${seat}, its chest at ${back}`
  const before = (other: number) => other < 0 || head <= other
  assert.ok(head >= 0 && before(seat) && before(back), `its head meets the wall first (${met})`)
  const [pelvis, upright] = [off(ranks[1]), uprightOf(ragdoll)]
  const told = `its pelvis ends ${n(pelvis)} m off the wall, its trunk's cosine to up ${n(upright)}`
  assert.ok(pelvis < SEAT_ON, `its seat on the wall (${told})`)
  assert.ok(upright >= tuned('balance.upright'), `its trunk up, not on its belly (${told})`)
})
