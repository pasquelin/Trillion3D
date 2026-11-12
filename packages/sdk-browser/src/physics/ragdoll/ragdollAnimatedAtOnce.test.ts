// Given back to the animation — `mode = 'animated'`, or `recover()` — a ragdoll stands, neither
// fallen nor settled, read so at once, before its next frame; a tick its bodies told before the
// module took the mode changes none of it. Taken from the animation again before a frame sent it,
// it reads what its bodies told, and tells none of it a second time.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { ragdollPage } from './ragdoll.fixture.ts'
import { heard } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { madeIn } from './ragdollWords.fixture.ts'

const { asleep, fallen, gripping, leftGripping, lost, rested } = RAGDOLL_STATUS
/** What its bodies tell lying at rest after a fall. */
const DOWN = fallen | lost | rested | asleep

/** What `ragdoll` reads of its state: standing, fallen (`is`, then the getter), settled. */
const reads = (ragdoll: Ragdoll) => [
  ragdoll.is('standing'),
  ragdoll.is('fallen'),
  ragdoll.fallen,
  ragdoll.settled,
]

test('given back to the animation, by its mode or by a recovery, it stands at once, neither fallen nor settled, whatever a tick told since (no module)', () => {
  const gives = [
    ['mode', (ragdoll: Ragdoll) => void (ragdoll.mode = 'animated')],
    ['recover', (ragdoll: Ragdoll) => ragdoll.recover()],
  ] as const
  for (const [how, give] of gives) {
    const page = ragdollPage()
    const { ragdoll } = page.place()
    ragdoll.mode = 'limp'
    const { id } = madeIn(page)
    page.tick(id, ragdoll, DOWN)
    assert.deepEqual(reads(ragdoll), [false, true, true, true], `${how}: lying at rest`)
    give(ragdoll)
    assert.deepEqual(reads(ragdoll), [true, false, false, false], `${how}: at once`)
    // A tick its bodies told before the module took the mode.
    page.tick(id, ragdoll, DOWN)
    assert.deepEqual(reads(ragdoll), [true, false, false, false], `${how}: a tick told late`)
  }
})

test('given back to the animation and taken from it again before a frame sent it, it reads as it lay and tells nothing a second time (no module)', () => {
  const page = ragdollPage()
  const { ragdoll } = page.place()
  ragdoll.mode = 'limp'
  const { id } = madeIn(page)
  // Lying at rest after its fall, its left hand gripping.
  const lying = DOWN | gripping | leftGripping
  page.tick(id, ragdoll, lying)
  const told = heard(ragdoll)
  ragdoll.mode = 'animated'
  const now = () => [...reads(ragdoll), ragdoll.gripping]
  assert.deepEqual(now(), [true, false, false, false, false], 'at once, as the animation holds it')
  ragdoll.mode = 'limp'
  assert.deepEqual(now(), [false, true, true, true, true], 'limp again: as it lay')
  // Its bodies, never given back, tell what they told.
  page.tick(id, ragdoll, lying)
  assert.deepEqual(told, [], 'nothing told a second time')
})
