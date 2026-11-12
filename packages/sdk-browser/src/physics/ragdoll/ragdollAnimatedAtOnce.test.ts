// Given back to the animation — `mode = 'animated'`, or `recover()` — a ragdoll stands, neither
// fallen nor settled, read so at once, before its next frame; a tick its bodies told before the
// module took the mode changes none of it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { ragdollPage } from './ragdoll.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { madeIn } from './ragdollWords.fixture.ts'

const { asleep, fallen, lost, rested } = RAGDOLL_STATUS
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
