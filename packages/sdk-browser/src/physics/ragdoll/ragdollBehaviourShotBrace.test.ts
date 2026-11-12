// A shot body's arms as it falls (`ragdollShot.cpp` armsWeight): the shot's arms yield to the
// brace as the impact nears, none once a hand is down. Realism: shot in the belly and thrown
// back, a person clutches the wound — and lets go of it to catch the fall.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { lowestOf, STEP } from './ragdollBehaviour.fixture.ts'
import { at, rankOf } from './ragdollBehaviourBody.fixture.ts'
import { after, BULLET, fire, shotBody } from './ragdollBehaviourShot.fixture.ts'
import { shove } from './ragdollReflexes.fixture.ts'

/** The belly's front, in the spine's bone frame; a bullet from in front. */
const SPINE_FRONT = [0, 0.1, -0.11]
const FROM_FRONT = [0, 0, BULLET]
/** The shove that throws it back as it is shot, N·s on its trunk; the seconds it is watched. */
const SHOVE = 180
const WATCHED = 2
/** The chest down: its lowest point this close over the ground, metres. */
const LANDED = 0.03
/** How much later than a bare shot's fall it may brace, s. */
const LATE = 0.1

/** Shot in the belly from in front with no reaction but `arms`, shoved back at once, its head's
 *  guard off: the frames from the bullet to its bracing and to its chest's landing. */
async function thrownBack(arms: 'wound' | 'none') {
  const body = await shotBody()
  const { ragdoll } = body
  ragdoll.reflexes = { getUp: 0, protectHead: 0 }
  after(body, 1)
  const [chest, shot] = [rankOf(ragdoll, 'chest'), body.run.frame]
  fire(body, rankOf(ragdoll, 'spine'), SPINE_FRONT, FROM_FRONT, {}, arms)
  shove(ragdoll, [0, 0, 1], SHOVE)
  let landed: number | undefined
  after(body, Math.round(WATCHED / STEP), (frame) => {
    if (landed === undefined && lowestOf(ragdoll, chest) <= LANDED) landed = frame
  })
  const braced = body.run.rose.get(S.braced)
  return { braced: braced === undefined ? undefined : braced - shot, landed }
}

test("arms 'wound' on a belly wound, thrown back: the hands leave it for the brace — braced before the chest lands, within 0.1 s of a bare shot's fall", async () => {
  const wound = await thrownBack('wound')
  const bare = await thrownBack('none')
  const told = `braced at ${at(wound.braced)}, its chest down at ${at(wound.landed)}; the bare shot's braced at ${at(bare.braced)}`
  assert.ok(wound.braced !== undefined && bare.braced !== undefined, told)
  assert.ok(wound.landed === undefined || wound.braced < wound.landed, told)
  assert.ok((wound.braced - bare.braced) * STEP <= LATE, told)
})
