// The slide down a wall (`ragdollActs.h` law 13, `ragdollActsWall.cpp`), its back read as it goes,
// on the test humanoid: shoved back against the wall behind it, it keeps its back along the wall
// as its legs give — its chest on it as long as its seat is —, never folding its trunk forward off
// it. Lengths in metres, a frame one fixed step; its front -z, the wall's face across z.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { centreOf } from './ragdollBehaviour.fixture.ts'
import { frames, n, rankOf } from './ragdollBehaviourBody.fixture.ts'
import { staged, wallFace } from './ragdollBehaviourStand.fixture.ts'

/** Its back on the wall: its chest's surface no farther off it than this, m. */
const BACK_ON = 0.08

test('sliding down a wall, its chest stays on it as long as its seat does', async () => {
  const row = ragdollBehaviour('wallSlide')
  const { world, ragdoll } = await staged(row)
  const { face, side } = wallFace(world)
  const touch = ragdoll.tuning.body.touchGap * ragdoll.measures.leg
  const [pelvis, chest] = [rankOf(ragdoll, 'pelvis'), rankOf(ragdoll, 'chest')]
  const off = (k: number) => (centreOf(ragdoll, k).z - face) * side - ragdoll.asset.parts[k].radius
  ragdoll.show('wallSlide', { weight: 1 })
  let seatOnWall = 0
  let farthest = 0
  let at = -1
  for (let f = 0; f < frames(row.within); f++) {
    world.run(1)
    if (off(pelvis) >= touch) continue
    seatOnWall++
    if (off(chest) > farthest) {
      farthest = off(chest)
      at = f
    }
  }
  assert.ok(seatOnWall > 0, 'its seat met the wall')
  assert.ok(
    farthest < BACK_ON,
    `its back on the wall: its chest ${n(farthest)} m off it at frame ${at}, its seat on it`,
  )
})
