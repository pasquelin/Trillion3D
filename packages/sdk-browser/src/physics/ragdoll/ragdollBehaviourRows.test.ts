// Every row of the catalogue (`RAGDOLL_BEHAVIOURS`) is shown on the test humanoid as the row says
// — its scene built from `needs`, the body put in its `from` (`staged`), `ragdoll.show(id)` —, and
// does what the row says: its `events` told in order, and `ends` reached `within` seconds. One
// scene a need, one start a state, no case a row: what a page builds its lab from runs here first.
import test from 'node:test'
import assert from 'node:assert/strict'
import { joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import {
  RAGDOLL_BEHAVIOURS,
  type RagdollBehaviour,
  type RagdollBehaviourId,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { block, STEP, type World } from './ragdollBehaviour.fixture.ts'
import { n, reader } from './ragdollBehaviourBody.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'
import { heard } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** Whether `told` holds `events` in their order, others between. */
function inOrder(told: readonly string[], events: readonly string[]) {
  let from = 0
  for (const event of events) {
    const at = told.indexOf(event, from)
    if (at < 0) return false
    from = at + 1
  }
  return true
}

/** A joint's row is the page's to start: an object welded to the hand goes where the arm goes — a
 *  box put in the hand as it is welded, where the module holds it read from its poses. */
function held(world: World, ragdoll: Ragdoll) {
  const hand = ragdoll.part('hand', 1)
  const box = block(world, [0.1, 0.1, 0.1], hand.position.toArray(), 1)
  world.wanted.add(joint.fixed(hand, box, { collide: false }))
  world.touch()
  const run = reader(world, -1, [box])
  const gap = () => hand.position.distanceTo(run.poses[0].position)
  run.run(5)
  const before = gap()
  ragdoll.hit(hand.position, { x: 0, y: 0, z: -10 })
  run.run(30)
  assert.ok(Math.abs(gap() - before) < 0.02, `the box left its hand (${n(gap())} m, ${n(before)})`)
}

test("shown with a stimulus given in its row's place: none, it stands untouched; the row's own, it stumbles; one that is none is refused", async () => {
  const row = (RAGDOLL_BEHAVIOURS as readonly RagdollBehaviour[]).find((r) => r.id === 'balance')!
  const shown = async (stimulus?: Parameters<Ragdoll['show']>[2]) => {
    const { world, ragdoll } = await staged(row)
    const told = heard(ragdoll)
    ragdoll.show('balance', {}, stimulus)
    world.run(Math.ceil(row.within / STEP))
    return told
  }
  const still = await shown({ kind: 'none' })
  assert.ok(!still.includes('stumbled'), `no shove, no step (${still})`)
  assert.ok((await shown()).includes('stumbled'), 'its own shove steps it')
  const fell = await shown({ kind: 'shove', toward: 'back', speed: 3 })
  assert.ok(fell.includes('lostBalance'), `a shove of 3 legs a second fells it (${fell})`)
  const { ragdoll } = await staged(row)
  const refused = [
    { kind: 'kick' },
    { kind: 'shove', toward: 'up', speed: 1 },
    { kind: 'shove', toward: 'back', speed: -1 },
    { kind: 'tip', toward: 'back', past: NaN },
    { kind: 'hit', role: 'tail', toward: 'back', speed: 1 },
  ] as unknown as Parameters<Ragdoll['show']>[2][]
  for (const stimulus of refused)
    assert.throws(() => ragdoll.show('balance', {}, stimulus), RangeError, JSON.stringify(stimulus))
  assert.ok(!ragdoll.is('stumbling') && ragdoll.reflexes.balance === 1, 'left as it was')
})

for (const row of RAGDOLL_BEHAVIOURS as readonly RagdollBehaviour[])
  test(`${row.id}: shown as its row says, it tells ${row.events.join(', ') || 'nothing'} and is ${row.ends} within ${row.within} s`, async () => {
    const { world, ragdoll, object } = await staged(row)
    const told = heard(ragdoll),
      id = row.id as RagdollBehaviourId
    if (row.trigger.kind === 'joint') {
      assert.throws(() => ragdoll.show(id), RangeError, 'a joint is the page’s to add')
      held(world, ragdoll)
    } else ragdoll.show(id, object ? { object } : {})
    world.run(Math.ceil(row.within / STEP))
    assert.ok(inOrder(told, row.events), `it told ${told.join(', ') || 'nothing'}`)
    assert.ok(ragdoll.is(row.ends), `it is ${row.ends} (told ${told.join(', ') || 'nothing'})`)
  })
