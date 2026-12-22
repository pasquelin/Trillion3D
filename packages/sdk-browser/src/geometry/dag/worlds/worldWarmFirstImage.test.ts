// No HLOD switch waits on a warm-up before the session's first image (`worldWarm.ts`, `initial`):
// the first image shows each cell as it loads, its actors drawn unwarmed, and never waits for a pass
// from HLOD to detail; from the first image on, a switch that draws an actor waits for its warm-up.
// Mutant: `initial` dropped from `ready`'s early answer, red: the first image waited on the warm-up.
import test from 'node:test'
import assert from 'node:assert/strict'
import { followed } from './worldFileSwap.fixture.ts'
import { CELL_TOLD } from './worldFollow.ts'
import type { ActorWarmth } from './worldWarm.ts'
import { CHAIN_ACTOR } from '../../../../../sdk-core/src/manifest/worldRoots.ts'

/** A warm-up that never ends. */
const endless: ActorWarmth = { warming: () => true, release() {} }

test('the first image waits on no warm-up; a switch after it does', () => {
  // Cell 2's actor, which asks a warm-up, lies in cell 0: cell 0 shows once it is warm.
  const f = followed((world) => {
    world.parent[2] = 0
    world.actor[2] |= CHAIN_ACTOR.warmup
  })
  f.follower.warmWith(endless)
  f.follower.placeInCell(0, 0, 0, 0, true)
  f.follower.show(0, 0, CELL_TOLD.wished | CELL_TOLD.placed)
  f.follower.sync()
  assert.equal(f.follower.visible(0, 0), true, 'cell 0 shows, the actor in it unwarmed')
  assert.equal(f.follower.warming, false, 'nothing warms')
  assert.equal(f.follower.shown, true, 'the first image waits for nothing more')
  // After the first image, cell 0 leaves and comes back: its switch now waits on the warm-up.
  f.follower.firstImageShown()
  f.follower.show(0, 0, CELL_TOLD.placed)
  f.follower.sync()
  f.follower.show(0, 0, CELL_TOLD.wished | CELL_TOLD.placed)
  f.follower.sync()
  assert.equal(f.follower.visible(0, 0), false, 'a switch waits on it now')
  assert.equal(f.follower.warming, true)
})
