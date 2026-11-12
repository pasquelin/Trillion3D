// The windmill in the air and at an edge (`ragdollReflexes.h` law 9, `ragdollWindmill.cpp`),
// measured as a person's on the test humanoid: let go on its side high up, it twists about its
// length as a falling cat does, then turns its trunk toward upright, while its whole turning stays
// what it was let go with: its own limbs turn it, nothing outside; held back at an edge to its
// side, its arms circle about its front, the way it would tip over it, where they circled about
// its shoulders' axis and took nothing that way. The rows' proofs are
// `ragdollBehaviourActsFalls.test.ts`'s. Lengths in metres, a frame one fixed step; its front -z,
// its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import type { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  angleOf,
  centreOf,
  made,
  minus,
  STEP,
  tipOf,
  turnAbout,
  UP,
  WAYS,
  withPerson,
} from './ragdollBehaviour.fixture.ts'
import {
  acrossOf,
  frontOf,
  jointOf,
  n,
  rankOf,
  swept,
  trunkOf,
} from './ragdollBehaviourBody.fixture.ts'
import { ledge, staged } from './ragdollBehaviourStand.fixture.ts'
import { evenedMasses, heard } from './ragdollReflexes.fixture.ts'
import { thenOf, turningOf } from './ragdollTurning.fixture.ts'
import type { Ragdoll, RagdollPerformParams } from './ragdollTypes.ts'

/** Higher than this over the ground every part's centre is in the air, m: nothing touches it. */
const AIR = 0.6
/** The most the whole body's turning about its centre of mass strays in the air from what it was
 *  let go with, N·m·s — its parts' own damping, and a capsule read as a rod —, where the arms'
 *  circling alone holds some 10. */
const KEPT = 2

/** `ragdoll`'s right hand's circling: the angle from its trunk (`trunkOf`) to its right forearm's
 *  tip about its right shoulder, about its front and about its right, read frame by frame
 *  (`read`), and how far each swept (`swept`). */
function circlingOf(ragdoll: Ragdoll) {
  const [shoulder, lower] = [rankOf(ragdoll, 'upperArm', 1), rankOf(ragdoll, 'lowerArm', 1)]
  const [front, right]: number[][] = [[], []]
  return {
    read() {
      const hand = minus(tipOf(ragdoll, lower), jointOf(ragdoll, shoulder))
      front.push(turnAbout(trunkOf(ragdoll), hand, frontOf(ragdoll)))
      right.push(turnAbout(trunkOf(ragdoll), hand, acrossOf(ragdoll)))
    },
    frames: () => front.length,
    swept: () => [Math.abs(swept(front)), Math.abs(swept(right))],
  }
}

/**
 * The high fall's windmill (`highFall`) shown with `params`, let go on its side from five heights
 * (1.35 s of fall): how long it was in the air, s; how far its trunk turned toward upright there,
 * rad; how far its hips turned about its trunk, rad — its twist —; how far its whole turning
 * strayed from what it was let go with, N·m·s.
 */
async function onItsSide(params: RagdollPerformParams) {
  const row = ragdollBehaviour('highFall')
  const drop = { kind: 'drop', height: 5, tilt: 1.57, toward: 'right' } as const
  const { world, ragdoll } = await staged({ ...row, needs: [{ kind: 'floor' }, drop] })
  const masses = evenedMasses(ragdoll.asset)
  const trunk = () => trunkOf(ragdoll)
  ragdoll.show('highFall', params)
  world.run(1)
  const from = angleOf(trunk(), UP)
  let [then, right] = [thenOf(ragdoll), acrossOf(ragdoll)]
  let [first, strayed, twisted, frames] = [null as Vector3 | null, 0, 0, 0]
  for (; frames < row.within / STEP; frames++) {
    world.run(1)
    if (ragdoll.asset.parts.some((_, k) => centreOf(ragdoll, k).y < AIR)) break
    const turning = turningOf(ragdoll, masses, then)
    first ??= turning
    strayed = Math.max(strayed, turning.distanceTo(first))
    then = thenOf(ragdoll)
    const now = acrossOf(ragdoll)
    twisted += turnAbout(right, now, trunk().normalize())
    right = now
  }
  return {
    air: frames * STEP,
    righted: from - angleOf(trunk(), UP),
    twisted: Math.abs(twisted),
    strayed,
  }
}

test('let go on its side high up, it twists about its length as a falling cat does and turns its trunk toward upright by its own limbs alone, where a body circling nothing does not: its whole turning stays what it was let go with', async () => {
  const [alive, plain] = [await onItsSide({}), await onItsSide({ weight: 0 })]
  const told = `${n(alive.air)} s in the air: righted ${n(alive.righted)} rad (with no windmill ${n(plain.righted)}), twisted ${n(alive.twisted)} rad (${n(plain.twisted)}); its turning strayed ${n(alive.strayed)} N·m·s`
  assert.ok(
    alive.twisted > 0.5 && alive.twisted > plain.twisted + 0.4,
    `it twisted about its length (${told})`,
  )
  assert.ok(alive.righted > plain.righted + 0.25, `its trunk turned toward upright (${told})`)
  assert.ok(alive.strayed < KEPT, `nothing turned it from outside (${told})`)
})

/** The platform's top and how far to its right its edge stands from its place, m: some 2 cm past
 *  the humanoid's right sole. */
const TOP = 2
const EDGE = 0.17

test('held back at an edge to its side, its arms circle about its front, the way it would tip over it — not about its shoulders’ axis, which takes nothing that way', async () => {
  const world = await ragdollWorld()
  ledge(world, TOP, WAYS.right, EDGE)
  const { ragdoll } = made(world, [0, TOP, 0], { asset: withPerson })
  ragdoll.mode = 'active'
  ragdoll.reflexes = { getUp: 0 }
  world.run(60)
  const told = heard(ragdoll)
  const circling = circlingOf(ragdoll)
  ragdoll.show('teeter', {}, { kind: 'tip', toward: 'right', past: 0.04 })
  for (let f = 0; f < 1.5 / STEP; f++) {
    world.run(1)
    if (ragdoll.is('teetering')) circling.read()
  }
  const [[aboutFront, aboutRight], held] = [circling.swept(), circling.frames() * STEP]
  const said = `teetered ${n(held)} s (told ${told.join(', ')}): its hand swept ${n(aboutFront)} rad about its front, ${n(aboutRight)} about its right`
  assert.ok(told.includes('teetering') && held > 0.3, `it teetered (${said})`)
  assert.ok(aboutFront > 2 * aboutRight, `its arms circled across its body (${said})`)
})
