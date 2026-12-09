// The beam (`ragdollActs.h` law 10, `act('beam')`) measured as a person's on the test humanoid: on
// its row's beam its feet come in line, a light shove is taken on it and a hard one takes it over
// the side; on a beam narrower than its soles no air beside it holds it up. Its row's proof is
// `ragdollBehaviourActsBalance.test.ts`'s. Lengths in metres, a frame one fixed step; its front
// -z, its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  block,
  centreOf,
  HUMANOID,
  lowestOf,
  made,
  once,
  withPerson,
} from './ragdollBehaviour.fixture.ts'
import { frames, n } from './ragdollBehaviourBody.fixture.ts'
import { needOf, solesHeight, solesOf, staged } from './ragdollBehaviourStand.fixture.ts'
import { heard, shove } from './ragdollReflexes.fixture.ts'
import { massOf } from './ragdollBehaviourObjects.fixture.ts'

/** The `beam` row's beam on the test humanoid: its width and its top's height, m. */
const BEAM = needOf(ragdollBehaviour('beam'), 'beam')
const [WIDTH, TOP] = [BEAM.width * HUMANOID.leg, BEAM.height * HUMANOID.height]

/** The humanoid on its feet on a beam: the `beam` row's (`staged`), whose top holds both its feet;
 *  or, `narrow` m wide, one as high laid along its front, the body standing first on a pad as wide
 *  as its feet stand apart, taken away once its feet are in line. */
async function beamUnder(narrow?: number) {
  if (narrow === undefined) return { ...(await staged(ragdollBehaviour('beam'))), pad: undefined }
  const world = await ragdollWorld()
  block(world, [narrow, TOP, 4], [0, TOP / 2, 0])
  const pad = block(world, [0.4, TOP, 0.4], [0, TOP / 2, 0])
  const { ragdoll } = made(world, [0, TOP, 0], { asset: withPerson })
  ragdoll.mode = 'active'
  world.run(30)
  return { world, ragdoll, pad }
}

/** The humanoid on a beam (`beamUnder`, its row's by default) shown `beam`, then shoved across at
 *  `speed` legs a second: when its feet were in line (-1: never), what it told from then on, and
 *  where its pelvis ended. One run a process for each speed and beam. */
const onBeam = once(async (speed: number, narrow?: number) => {
  const { world, ragdoll, pad } = await beamUnder(narrow)
  const [told, soles, ground] = [heard(ragdoll), solesOf(ragdoll), solesHeight(ragdoll)]
  const apart = () => Math.abs(centreOf(ragdoll, soles[0]).x - centreOf(ragdoll, soles[1]).x)
  ragdoll.show('beam')
  let lined = -1
  for (let f = 0; f < frames(4) && lined < 0; f++) {
    world.run(1)
    // In line, both feet down: no step on its way.
    if (apart() < 0.05 && soles.every((k) => lowestOf(ragdoll, k) - ground < 0.01)) lined = f
  }
  if (pad) world.scene.remove(pad)
  told.length = 0
  // Steady a second: its steps into line are over, and a new one is told.
  world.run(frames(1))
  shove(ragdoll, [1, 0, 0], speed * HUMANOID.leg * massOf(ragdoll))
  world.run(frames(3))
  return { lined, told, pelvis: ragdoll.parts[0].position }
})

test('on its row’s beam its feet come in line on it, a light shove across is taken on the beam, a hard one takes it over the side', async () => {
  const light = await onBeam(0.1)
  assert.ok(light.lined >= 0, 'its feet in line within 4 s')
  assert.ok(!light.told.includes('lostBalance'), `a light shove taken (${light.told})`)
  assert.ok(Math.abs(light.pelvis.x) < WIDTH / 2 && light.pelvis.y > TOP, 'still on the beam')
  // Its capture point carried 0.35 m across: past the beam's side, and past what it holds there.
  const hard = await onBeam(1.2)
  assert.ok(hard.told.includes('lostBalance'), `a hard shove took it off (${hard.told})`)
  const out = Math.abs(hard.pelvis.x)
  assert.ok(
    out > WIDTH / 2,
    `over the side: its pelvis ${n(out)} m across, the beam ${n(WIDTH / 2)}`,
  )
})

test('on a beam narrower than its soles its support is what stands under them: a shove its feet take on a wide beam makes it step there, or go over', async () => {
  const wide = await onBeam(0.1)
  const narrow = await onBeam(0.1, 0.06)
  assert.ok(wide.lined >= 0 && narrow.lined >= 0, 'its feet in line on both')
  assert.ok(!wide.told.includes('stumbled'), `the wide beam's taken by its feet (${wide.told})`)
  const stepped = narrow.told.includes('stumbled') || narrow.told.includes('lostBalance')
  assert.ok(stepped, `on the narrow one, no rim of its soles held it (${narrow.told})`)
})
