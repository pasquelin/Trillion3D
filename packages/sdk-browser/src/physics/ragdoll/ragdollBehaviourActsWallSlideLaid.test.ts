// The slide down a wall (`ragdollActs.h` law 13, `ragdollActsWall.cpp` poseSlide), laid down off
// it: the test humanoid shoved back against the wall behind it, then shoved over across its chest
// a second after its back met the wall — the slide still asked, its trunk tilted past
// `balance.upright`, no chain closes on the wall —: its knees folded to `wallSlide.knees`, within
// what it lies under, its legs lie still there. Angles in radians, impulses in newton seconds, a
// frame one fixed step; its front -z, the wall's face across z, its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { centreOf, STEP } from './ragdollBehaviour.fixture.ts'
import { frames, n, rankOf, tuned } from './ragdollBehaviourBody.fixture.ts'
import { legBends, staged, uprightOf, wallFace } from './ragdollBehaviourStand.fixture.ts'

/** The shove across its chest that lays it over, N·s: near 2 m/s on what stands over its hips. */
const OVER = 60
/** How long after its back met the wall it is shoved over, s. */
const AFTER = 1
/** Its last stretch, s: laid down through it, its hips and knees bending slower than `STILL`. */
const LAST = 0.25
/** Lying still: no hip nor knee bending faster than this, rad/s. */
const STILL = 0.5
/** How far from `wallSlide.knees` a knee may stand, either way, for the weight it lies on, rad. */
const PRESSED = 0.1

test("laid down off its wall, the slide still asked, its legs lie still, its knees folded to its seat's, within what it lies under", async () => {
  const row = ragdollBehaviour('wallSlide')
  const { world, ragdoll } = await staged(row)
  const { face, side } = wallFace(world)
  const off = (k: number) => (centreOf(ragdoll, k).z - face) * side - ragdoll.asset.parts[k].radius
  const touch = ragdoll.tuning.body.touchGap * ragdoll.measures.leg
  const [pelvis, chest] = [rankOf(ragdoll, 'pelvis'), rankOf(ragdoll, 'chest')]
  const upright = tuned('balance.upright')
  ragdoll.show('wallSlide', { weight: 1 })
  const bends: number[][] = []
  let [met, laid] = [-1, 0]
  for (let f = 0; f < frames(row.within); f++) {
    world.run(1)
    if (met < 0 && Math.min(off(pelvis), off(chest)) < touch) met = f
    if (met >= 0 && f === met + frames(AFTER)) {
      ragdoll.hit(centreOf(ragdoll, chest), { x: OVER, y: 0, z: 0 }, chest)
    }
    laid = uprightOf(ragdoll) < upright ? laid + 1 : 0
    bends.push(legBends(ragdoll))
  }
  // Its last frames, each hip's and knee's fold (`legBends`: left hip, left knee, right hip, right
  // knee): its knees' most, and the fastest any of them turns from one frame to the next.
  const last = bends.slice(-frames(LAST))
  const knees = last.reduce((most, b) => Math.max(most, b[1], b[3]), 0)
  const turn = (b: number[], f: number) =>
    b.reduce((most, bend, k) => Math.max(most, Math.abs(bend - last[f][k]) / STEP), 0)
  const fastest = last.slice(1).reduce((most, b, f) => Math.max(most, turn(b, f)), 0)
  assert.ok(met >= 0, 'its back met the wall')
  assert.ok(laid >= last.length, `laid down through its last ${LAST} s, its trunk tilted past up`)
  const bent = `its knees bent ${n(knees)} rad at most`
  const told = `${bent}, its hips and knees turning ${n(fastest)} rad/s at most`
  const seat = tuned('wallSlide.knees')
  const folded = Math.min(last[last.length - 1][1], last[last.length - 1][3])
  assert.ok(knees < seat + PRESSED, `its knees folded no further than its seat's (${told})`)
  const least = `its knees folded ${n(folded)} rad at least, its seat's ${n(seat)} rad`
  const reads = `${least}; ${told}`
  assert.ok(folded > seat - PRESSED, `its knees folded as far as its seat's (${reads})`)
  assert.ok(fastest < STILL, `its legs lie still (${told})`)
})
