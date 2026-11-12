// A body in the air moves its limbs by its own muscles alone (`ragdollDrive.cpp` applyDrive,
// `ragdollReflexes.h` law 1): balancing with no sole down, what its holds give its parts together —
// their momentum and their angular momentum about their centre — is taken back from them all, so
// its whole turning stays what it was let go with, however far its pose moves. Lengths in metres,
// a frame one fixed step.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { centreOf, made, withPerson } from './ragdollBehaviour.fixture.ts'
import { frames, n, rankOf } from './ragdollBehaviourBody.fixture.ts'
import { evenedMasses } from './ragdollReflexes.fixture.ts'
import { thenOf, turningOf } from './ragdollTurning.fixture.ts'

/** How high over the ground its soles are let go, m — its landing tuned as high, legs
 *  (`fall.land`), so it balances in the air all the way down —; under `AIR` over the ground a part's
 *  centre is near it. */
const LET_GO = 2.5
const LANDS = 3
const AIR = 0.3
/** Its chest's pose asked, radians: its trunk bent on its hips while it flies, its holds driving it
 *  there. */
const BENT = 0.8
/** The most its whole turning may stray from what it was let go with, N·m·s, its damping off: what
 *  the page's reading of its parts leaves — a capsule read as a rod, a turn read from two frames —,
 *  where holds that turned the body whole as they bent it would leave it the chest's own turning,
 *  some 1 to 3. */
const KEPT = 0.5

test('let go in the air, its trunk asked bent: its pose moves, and its whole turning stays what it was let go with', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = made(world, [0, LET_GO, 0], { asset: withPerson })
  ragdoll.damping = { linear: 0, angular: 0 }
  ragdoll.reflexes = { getUp: 0 }
  ragdoll.tuning = { fall: { land: LANDS } }
  ragdoll.mode = 'active'
  ragdoll.part('chest').pose = { plane: BENT }
  const masses = evenedMasses(ragdoll.asset)
  const [pelvis, chest] = (['pelvis', 'chest'] as const).map(
    (role) => ragdoll.parts[rankOf(ragdoll, role)],
  )
  // Its chest's turn on its pelvis: what its pose bends, whatever turns it whole.
  const trunk = () => pelvis.quaternion.clone().invert().multiply(chest.quaternion)
  world.run(1)
  const from = trunk()
  let then = thenOf(ragdoll)
  let [first, strayed, bent, flew] = [null as Vector3 | null, 0, 0, 0]
  // While it balances in the air — its holds at work —, before its balance gives up for a fall.
  const aloft = () => ragdoll.asset.parts.every((_, k) => centreOf(ragdoll, k).y > AIR)
  while (flew < frames(1) && aloft() && !ragdoll.is('lostBalance')) {
    world.run(1)
    const turning = turningOf(ragdoll, masses, then)
    first ??= turning
    strayed = Math.max(strayed, turning.distanceTo(first))
    bent = Math.max(bent, trunk().angleTo(from))
    then = thenOf(ragdoll)
    flew++
  }
  const told = `${flew} frames balancing in the air: its trunk bent ${n(bent)} rad; its turning strayed ${n(strayed)} N·m·s`
  assert.ok(flew >= 20, `it balanced in the air a while (${told})`)
  assert.ok(bent > BENT / 2, `its pose moved: its trunk bent (${told})`)
  assert.ok(strayed < KEPT, `nothing turned it whole (${told})`)
})
