// Gone limp at the end of its time on its knees, or knocked out on them or where it stands unshot
// (`ragdollReflexes.h` laws 4 and 11, `ragdollActs.cpp` actsBegin, actsMove and guardFrom,
// `ragdollRise.cpp` movesLying): what the page asked of it before — a crawl, a flail, a shiver, a
// guard, a crowd's press, its tiring, its muscles going over a while — keeps it from rest no more:
// it comes to rest and sleeps as its twin asked nothing does, its reflexes run no more
// (`restCost`).
// Realism: a body nothing poses lies still where it fell, and costs its world nothing but what
// moves it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { FRONT } from './ragdollBehaviour.fixture.ts'
import { REST_WITHIN, restCost, xyz } from './ragdollBehaviourAim.fixture.ts'
import { spentOn } from './ragdollBehaviourKneelLimp.fixture.ts'
import { shotBody, type StandingBody } from './ragdollBehaviourShot.fixture.ts'

/** Its front, the way a crawl and a guard are asked toward. */
const TOWARD_FRONT = xyz(FRONT)
/** Seconds it is asked to tire, or to go out, over (`fatigue`'s, `giveWay`'s value): four times
 *  the longest it is given to sleep, longer than all the test runs once it is asked — its fall
 *  on, `REST_WITHIN` s, the frames watched —: it tires on, or goes on going out, throughout. */
const TIRING = 4 * REST_WITHIN

/** What the page asks of a body before it is read (`restAfter`). */
type Asked = (body: StandingBody) => void

/** Every muscle of it gone at once (`giveWay` over 0 s): knocked out. */
const knockOut: Asked = ({ ragdoll }) => ragdoll.act('giveWay', { value: 0 })

/** Shot to its knees, `asked(body)` before its time there is up (`spentOn`), that time run out —
 *  or, `standing`, unshot where it stands, `asked(body)` then knocked out (`knockOut`) —: whether
 *  it then sleeps within `REST_WITHIN` s, and the reflex steps run over the frames after
 *  (`restCost`). */
async function restAfter(asked?: Asked, standing = false) {
  if (!standing) return restCost((await spentOn(false, {}, asked)).body)
  const body = await shotBody()
  asked?.(body)
  knockOut(body)
  return restCost(body)
}

/** Its twin asked nothing (`restAfter(undefined, standing)`), shot or `standing`: run once each,
 *  read by every test. */
const asleep = new Map<boolean, ReturnType<typeof restAfter>>()

/** Asserts its twin asked nothing sleeps and its reflexes run no more; then so does each body
 *  asked before its time on its knees was up — or, `standing`, before it was knocked out — what
 *  `asks` names. */
async function restsAsTwin(asks: Readonly<Record<string, Asked>>, standing = false) {
  const once = asleep.get(standing) ?? restAfter(undefined, standing)
  asleep.set(standing, once)
  const twin = await once
  assert.ok(twin.slept, `asked nothing, it never slept within ${REST_WITHIN} s`)
  assert.equal(twin.reflexes, 0, 'asked nothing, asleep, its reflexes ran')
  for (const [what, asked] of Object.entries(asks)) {
    const { slept, reflexes, watched } = await restAfter(asked, standing)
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

/** Asked to tire over `TIRING` s — and, when `out`, knocked out at once (`knockOut`) —:
 *  `restAfter`'s `asked`. */
function tiring(out: boolean): Asked {
  return (body) => {
    body.ragdoll.act('fatigue', { value: TIRING })
    if (out) knockOut(body)
  }
}

test('gone limp on its knees or knocked out there, tiring asked before: it sleeps', async () => {
  await restsAsTwin({ 'its tiring': tiring(false), 'its tiring, knocked out': tiring(true) })
})

test('gone limp on its knees, knocked out over a while asked before: it sleeps', async () => {
  await restsAsTwin({
    [`knocked out over ${TIRING} s`]: ({ ragdoll }) => ragdoll.act('giveWay', { value: TIRING }),
  })
})

// Unshot, nothing poses it for its muscles gone alone (`Acts::out`), never for a shot
// (`Shot::limp`).
test('knocked out where it stands, unshot, tiring asked before: it sleeps', async () => {
  await restsAsTwin({ 'its tiring': tiring(false) }, true)
})
