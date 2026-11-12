// What a ragdoll tells of its grips (`ragdoll.ts` _told, `ragdollReach.ts` opened): each hand's
// grip is told by its own bit (`RAGDOLL_STATUS.leftGripping`, `rightGripping`); a hand whose grip
// the simulation opened — pulled past its strength — is asked again by the next grab of the same
// point, the other hand, still holding, is not — made again too, the opened one waits to be asked,
// unless it gripped again by itself; new bodies still reaching for a grip let go of none;
// a status the page cleared (taken out of the world, given back to the animation) opens none —; a
// grip a remake held is told on while the new bodies reach for it, and let go once they reach for
// none. Realism: a hand a jolt tore off a bar closes on it again while it is still asked to hold
// on, and a body made again that reaches for nothing holds nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { OP } from '../../../../sdk-core/src/physics/layout.ts'
import {
  RAGDOLL_HAND,
  RAGDOLL_STATUS,
  RAGDOLL_TARGET,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { ragdollPage } from './ragdoll.fixture.ts'
import { heard } from './ragdollReflexes.fixture.ts'
import { madeIn, ofOp, taken } from './ragdollWords.fixture.ts'

const { gripping, leftGripping, rightGripping, reaching } = RAGDOLL_STATUS
const { left, right, on } = RAGDOLL_HAND
/** A bar of the world over the body, and a grip of 100 N on it. */
const BAR = { x: 0, y: 2, z: 0 }
const GRIP = { strength: 100 }

/** An `'active'` ragdoll made on the page: `tick(status)` hands the page a state of its made
 *  ragdoll telling `status`; `remake()` swaps its asset and makes it again; `grabs()` runs a frame
 *  and reads the hands of each grab target it wrote. */
function gripper() {
  const page = ragdollPage()
  const { ragdoll, asset, model } = page.place()
  ragdoll.mode = 'active'
  let { id } = madeIn(page)
  return {
    page,
    model,
    asset,
    ragdoll,
    told: heard(ragdoll),
    tick: (status: number) => page.tick(id, ragdoll, status),
    remake() {
      ragdoll.setAsset(asset)
      id = madeIn(page).id
    },
    grabs() {
      page.frame()
      return ofOp(taken(page.writer), OP.ragdollTarget)
        .filter(({ words }) => words[2] === RAGDOLL_TARGET.grab)
        .map(({ words }) => words[3])
    },
  }
}

test('a grip pulled open is asked again by the next grab of the same point, hand by hand: the hand still holding is not (no module)', () => {
  const { ragdoll, told, tick, grabs } = gripper()
  ragdoll.grab(BAR, GRIP)
  assert.deepEqual(grabs(), [left | right | on], 'both hands on the bar in one write')
  tick(gripping | leftGripping | rightGripping)
  ragdoll.grab(BAR, GRIP)
  assert.deepEqual(grabs(), [], 'held already: nothing')
  // A jolt pulls the right hand's grip past its strength: the simulation lets go of its grab.
  tick(gripping | leftGripping)
  ragdoll.grab(BAR, GRIP)
  assert.deepEqual(grabs(), [right | on], 'the right hand reaches again, the left one holds')
  ragdoll.grab(BAR, GRIP)
  assert.deepEqual(grabs(), [], 'asked once more: written once')
  tick(0)
  ragdoll.grab(BAR, GRIP)
  assert.deepEqual(grabs(), [left | on], 'the left one opened too')
  assert.deepEqual(told, ['grabbed', 'released'])
})

test('made again while it grips, its new bodies reaching tell nothing; reaching for none, its grip is told let go (no module)', () => {
  const { ragdoll, told, tick, remake } = gripper()
  ragdoll.grab(BAR, { hands: 1 })
  tick(gripping | rightGripping)
  remake()
  tick(reaching)
  assert.deepEqual([told, ragdoll.gripping], [['grabbed'], true], 'its new bodies reach again')
  tick(gripping | rightGripping)
  assert.deepEqual(told, ['grabbed'], 'gripping again after the reach: not told again')
  tick(0)
  assert.deepEqual([told, ragdoll.gripping], [['grabbed', 'released'], false], 'none reaching')
  tick(reaching)
  tick(gripping | rightGripping)
  assert.deepEqual([told, ragdoll.gripping], [['grabbed', 'released', 'grabbed'], true])
})

test('made again, a hand whose grip the simulation opened reaches for it no more until asked again; the hand still holding takes its grip again (no module)', () => {
  const { ragdoll, asset, tick, grabs } = gripper()
  ragdoll.grab(BAR, GRIP)
  grabs()
  tick(gripping | leftGripping | rightGripping)
  // A jolt pulls the right hand's grip past its strength: the simulation lets go of its grab.
  tick(gripping | leftGripping)
  ragdoll.setAsset(asset)
  assert.deepEqual(grabs(), [left | on], 'the left one alone grips again')
  ragdoll.grab(BAR, GRIP)
  assert.deepEqual(grabs(), [right | on], 'asked again, the right one reaches anew')
})

test('made again, a hand whose grip opened and closed again by itself — its ends parted, its grab kept — takes its grip again with the other (no module)', () => {
  const { ragdoll, asset, tick, grabs } = gripper()
  ragdoll.grab(BAR, GRIP)
  grabs()
  tick(gripping | leftGripping | rightGripping)
  // The right grip's ends parted: the simulation opens it, its hand reaches on and grips again.
  tick(gripping | leftGripping)
  tick(gripping | leftGripping | rightGripping)
  ragdoll.setAsset(asset)
  assert.deepEqual(grabs(), [left | right | on], 'both hands grip again, in one write')
})

test('made again twice while its new bodies still reach for the grip the first held: both hands reach for it again, none taken for opened (no module)', () => {
  const { ragdoll, asset, tick, remake, grabs } = gripper()
  ragdoll.grab(BAR, GRIP)
  grabs()
  tick(gripping | leftGripping | rightGripping)
  remake()
  // Its new bodies reach for the bar: no grip taken yet, none let go.
  tick(reaching)
  ragdoll.setAsset(asset)
  assert.deepEqual(grabs(), [left | right | on], 'both hands on the bar again, in one write')
})

test('taken out of the world while it grips and put back, both hands reach for their grip again: a status cleared on the page opens no grip (no module)', () => {
  const { page, model, ragdoll, tick, grabs } = gripper()
  ragdoll.grab(BAR, GRIP)
  grabs()
  tick(gripping | leftGripping | rightGripping)
  page.scene.remove(model)
  page.frame()
  page.writer.take()
  page.scene.add(model)
  assert.deepEqual(grabs(), [left | right | on])
})

test('given back to the animation, a tick its bodies told before the module took the mode opens no grip: taken from it and made again, both hands reach for their grip (no module)', () => {
  const { ragdoll, asset, tick, grabs } = gripper()
  ragdoll.grab(BAR, GRIP)
  grabs()
  tick(gripping | leftGripping | rightGripping)
  ragdoll.mode = 'animated'
  // Read as none while it is the animation's: cleared on the page, not let go by the simulation.
  tick(gripping | leftGripping | rightGripping)
  ragdoll.mode = 'active'
  ragdoll.setAsset(asset)
  assert.deepEqual(grabs(), [left | right | on])
})
