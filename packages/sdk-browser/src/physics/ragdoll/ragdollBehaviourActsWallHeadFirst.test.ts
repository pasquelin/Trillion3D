// The slide down a wall (`ragdollActs.h` law 13, `ragdollActsWall.cpp`) of a body whose head
// reaches further behind it than its back: the test humanoid given the site's hero's head — its
// back as far behind its pelvis's, for its leg, as the hero's: 0.16 m on a 0.782 m leg — thrown
// back against the wall as hard as the hero was seen thrown, 3 m/s on that leg, its wall staged
// clear of its head (`thrownBack`, `ragdollScenery.ts` `Scenery.reach`). Its head meets the wall
// before its back and its trunk is thrown forward over its hips; still its legs give from where
// they stand, its hips coming down with its knees: it ends on the wall, its seat on it and its
// trunk up — never off it on its belly, as the hero was seen. Lengths in metres, a frame one fixed
// step; its front -z, the wall's face across z.
import test from 'node:test'
import assert from 'node:assert/strict'
import { frames, n, rankOf, tuned } from './ragdollBehaviourBody.fixture.ts'
import { thrownBack } from './ragdollBehaviourHeroHead.fixture.ts'
import { uprightOf } from './ragdollBehaviourStand.fixture.ts'

/** Its seat on the wall: its pelvis's surface no farther off it than this, m. */
const SEAT_ON = 0.08

test('thrown back head first against a wall, it stays on it, its trunk up', async () => {
  const { row, world, ragdoll, off, touch } = await thrownBack()
  const ranks = (['head', 'pelvis', 'chest'] as const).map((role) => rankOf(ragdoll, role))
  const first = ranks.map(() => -1)
  for (let f = 0; f < frames(row.within); f++) {
    world.run(1)
    ranks.forEach((k, i) => {
      if (first[i] < 0 && off(k) < touch) first[i] = f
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
