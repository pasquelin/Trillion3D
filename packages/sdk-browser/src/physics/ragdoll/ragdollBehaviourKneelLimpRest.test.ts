// Gone limp at the end of its time on its knees (`ragdollReflexes.h` laws 4 and 11,
// `ragdollActs.cpp` actsMove, `ragdollRise.cpp` movesLying): what the page asked of it before — a
// crawl, a flail, a shiver, a guard — keeps it from rest no more: it comes to rest and sleeps as
// its twin asked nothing does, its reflexes run no more (`restCost`). Realism: a body nothing
// poses lies still where it fell, and costs its world nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { FRONT } from './ragdollBehaviour.fixture.ts'
import { REST_WITHIN, restCost } from './ragdollBehaviourAim.fixture.ts'
import { spentOn } from './ragdollBehaviourKneelLimp.fixture.ts'
import type { StandingBody } from './ragdollBehaviourShot.fixture.ts'

/** Its front, the way a crawl and a guard are asked toward. */
const TOWARD_FRONT = new Vector3(FRONT[0], FRONT[1], FRONT[2])

/** Shot to its knees, `asked(body)` before its time there is up (`spentOn`), that time run out:
 *  whether it then sleeps within `REST_WITHIN` s, and the reflex steps run over the frames after
 *  (`restCost`). */
async function restAfter(asked?: (body: StandingBody) => void) {
  const { body } = await spentOn(false, {}, asked)
  return restCost(body)
}

/** Asserts its twin asked nothing sleeps and its reflexes run no more; then so does each body
 *  asked before its time on its knees was up what `asks` names. */
async function restsAsTwin(asks: Readonly<Record<string, (body: StandingBody) => void>>) {
  const twin = await restAfter()
  assert.ok(twin.slept, `asked nothing, it never slept within ${REST_WITHIN} s`)
  assert.equal(twin.reflexes, 0, 'asked nothing, asleep, its reflexes ran')
  for (const [what, asked] of Object.entries(asks)) {
    const { slept, reflexes, watched } = await restAfter(asked)
    assert.ok(slept, `${what} asked before, it never slept within ${REST_WITHIN} s`)
    assert.equal(reflexes, 0, `${what} asked before, asleep, its reflexes ran in ${watched} frames`)
  }
}

test('gone limp on its knees, a crawl asked before stirs it no more: it sleeps', async () => {
  await restsAsTwin({
    'a crawl': ({ ragdoll }) => ragdoll.act('crawl', { toward: TOWARD_FRONT }),
  })
})

test('gone limp on its knees, a flail, a shiver or a guard asked before: it sleeps', async () => {
  await restsAsTwin({
    'a flail': ({ ragdoll }) => ragdoll.act('flail'),
    'a shiver': ({ ragdoll }) => ragdoll.act('shiver'),
    'a guard': ({ ragdoll }) => ragdoll.act('guard', { toward: TOWARD_FRONT }),
  })
})
