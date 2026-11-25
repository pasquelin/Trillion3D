// Gone limp at the end of its time on its knees, or knocked out on them (`ragdollReflexes.h` laws
// 4 and 11, `ragdollActs.cpp` actsBegin, actsMove and guardFrom, `ragdollRise.cpp` movesLying):
// what the page asked of it before — a crawl, a flail, a shiver, a guard, a crowd's press, its
// tiring — keeps it from rest no more: it comes to rest and sleeps as its twin asked nothing does,
// its reflexes run no more (`restCost`).
// Realism: a body nothing poses lies still where it fell, and costs its world nothing but what
// moves it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { FRONT } from './ragdollBehaviour.fixture.ts'
import { REST_WITHIN, restCost, xyz } from './ragdollBehaviourAim.fixture.ts'
import { spentOn } from './ragdollBehaviourKneelLimp.fixture.ts'
import type { StandingBody } from './ragdollBehaviourShot.fixture.ts'

/** Its front, the way a crawl and a guard are asked toward. */
const TOWARD_FRONT = xyz(FRONT)
/** Seconds it is asked to tire over (`fatigue`'s value): longer than all the test runs once it is
 *  asked — its fall on, `REST_WITHIN` s, the frames watched —: it tires on throughout. */
const TIRING = 30

/** Shot to its knees, `asked(body)` before its time there is up (`spentOn`), that time run out:
 *  whether it then sleeps within `REST_WITHIN` s, and the reflex steps run over the frames after
 *  (`restCost`). */
async function restAfter(asked?: (body: StandingBody) => void) {
  const { body } = await spentOn(false, {}, asked)
  return restCost(body)
}

/** Its twin asked nothing (`restAfter()`): run once, read by every test. */
let asleep: ReturnType<typeof restAfter> | undefined

/** Asserts its twin asked nothing sleeps and its reflexes run no more; then so does each body
 *  asked before its time on its knees was up what `asks` names. */
async function restsAsTwin(asks: Readonly<Record<string, (body: StandingBody) => void>>) {
  const twin = await (asleep ??= restAfter())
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

test('gone limp on its knees, pressed in a crowd before: it guards its head no more', async () => {
  await restsAsTwin({ 'a crowd': ({ ragdoll }) => ragdoll.act('crowd') })
})

/** Asked to tire over `TIRING` s — and, when `out`, knocked out at once, every muscle gone
 *  (`giveWay` over 0 s) —: `restAfter`'s `asked`. */
function tiring(out: boolean) {
  return ({ ragdoll }: StandingBody) => {
    ragdoll.act('fatigue', { value: TIRING })
    if (out) ragdoll.act('giveWay', { value: 0 })
  }
}

test('gone limp on its knees or knocked out there, tiring asked before: it sleeps', async () => {
  await restsAsTwin({ 'its tiring': tiring(false), 'its tiring, knocked out': tiring(true) })
})
