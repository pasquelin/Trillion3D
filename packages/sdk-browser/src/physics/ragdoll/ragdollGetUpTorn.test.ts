// A body that lost a limb (`ragdollGetUp.ts`, `ragdollMade.ts`, `ragdollMake.ts`,
// `ragdollTear.cpp`): with no clip for the side it lies on, a body whose forearm is torn off has
// no two arms to push up on — the module has none on that side —, so it is not asked to rise by its
// own muscles, which it would never do, but rises by the blend, its model set on the ground the
// rest of it lies on; the limb is drawn on its own body at any blend and through a recovery; let go
// of for good and made again, the limb is made whole on its parent. No module: its ticks are the
// page's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { OP } from '../../../../sdk-core/src/physics/layout.ts'
import {
  RAGDOLL_ACT,
  RAGDOLL_ACT_FLAG,
  RAGDOLL_PART_AT,
  RAGDOLL_PART_WORDS,
  RAGDOLL_STATUS as S,
  RAGDOLL_WORDS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { worldPoseOf } from '../bodies/bodyFrame.ts'
import { ragdollPage } from './ragdoll.fixture.ts'
import type { RagdollHandle } from './ragdoll.ts'
import type { PartControl } from './ragdollParts.ts'
import { madeIn, ofOp, taken } from './ragdollWords.fixture.ts'

test('lying at rest with a forearm torn off and no clip, it is not asked to rise by its own muscles: it rises by the blend', () => {
  const page = ragdollPage()
  const { ragdoll } = page.place()
  ragdoll.reflexes = { getUp: 1 }
  ragdoll.mode = 'active'
  page.frame()
  const id = ofOp(taken(page.writer), OP.ragdoll)[0].words[1]
  const handle = ragdoll as RagdollHandle
  page.tick(id, ragdoll, S.fallen | S.rested)
  // The module tells its right forearm torn off, as a tick with its torn word would.
  const forearm = ragdoll.part('lowerArm', 1)
  handle._told(S.fallen | S.rested, 0, 1 << forearm.index)
  assert.ok(forearm.torn, 'its right forearm torn off')
  page.frame()
  const rises = ofOp(taken(page.writer), OP.ragdollAct).filter(
    ({ words }) => words[2] === RAGDOLL_ACT.rise && (words[3] & RAGDOLL_ACT_FLAG.on) !== 0,
  )
  assert.equal(rises.length, 0, 'not asked to rise by its own muscles')
  assert.ok(handle._getUp.rising && !handle._getUp.unaided, 'it rises by the blend')
})

test('rising by the blend, its model is set on the ground the body lies on, never under a part torn off lying lower', () => {
  const page = ragdollPage()
  const { ragdoll, model } = page.place()
  ragdoll.reflexes = { getUp: 1 }
  ragdoll.mode = 'active'
  const { id } = madeIn(page)
  // The page's own part, whose place the tick hands back as its body's (`tick`).
  const forearm = ragdoll.part('lowerArm', 1) as PartControl
  // Its right forearm torn off and fallen 3 m under the ground the rest of it lies on.
  forearm.position.y -= 3
  page.tick(id, ragdoll, S.fallen | S.rested, undefined, 1 << forearm.index)
  page.frame()
  const { _getUp: getUp } = ragdoll as RagdollHandle
  assert.ok(getUp.rising && !getUp.unaided, 'it rises by the blend')
  assert.ok(
    model.position.y > -0.3,
    `its model set at ${model.position.y} m, on its own lowest point`,
  )
})

test('a part torn off is drawn on its own body at any blend and through a recovery, never slid back onto the body', () => {
  const page = ragdollPage()
  const { ragdoll, model } = page.place()
  const forearm = ragdoll.part('lowerArm', 1),
    bone = model.bone(forearm.bone)!
  const off = () => Math.abs(worldPoseOf(bone).position[1] - forearm.position.y)
  forearm.blend = 0
  ragdoll.mode = 'active'
  const { id } = madeIn(page)
  // Its right forearm torn off, every body 0.5 m under where the animation holds it.
  page.tick(id, ragdoll, S.torn, [0, -0.5, 0], 1 << forearm.index)
  page.frame()
  assert.ok(forearm.torn && off() < 1e-5, `at blend 0, drawn ${off()} m off its body`)
  ragdoll.recover(1)
  for (let f = 0; f < 30; f++) page.frame()
  assert.ok(!ragdoll.is('animated') && off() < 1e-5, `halfway through its recovery, ${off()} m off`)
  for (let f = 0; f < 40; f++) page.frame()
  assert.ok(ragdoll.is('animated') && off() < 1e-5, `recovered, ${off()} m off`)
})

test('let go of for good and made again, a part torn off is made whole on its parent, never where its free limb lay', () => {
  const page = ragdollPage()
  const { ragdoll, model } = page.place()
  ragdoll.mode = 'active'
  const { id } = madeIn(page)
  // The page's own part, whose place the tick hands back as its body's (`tick`).
  const forearm = ragdoll.part('lowerArm', 1) as PartControl
  // Its right forearm torn off, its body a metre aside of where it hung.
  forearm.position.x += 1
  page.tick(id, ragdoll, S.torn, undefined, 1 << forearm.index)
  page.frame()
  page.scene.remove(model)
  page.frame()
  assert.ok(!forearm.torn, 'its tears forgotten with its bodies')
  page.scene.add(model)
  page.frame()
  const { floats } = ofOp(taken(page.writer), OP.ragdoll).at(-1)!
  const word = (field: 'now' | 'target') =>
    RAGDOLL_WORDS + forearm.index * RAGDOLL_PART_WORDS + RAGDOLL_PART_AT[field]
  const gap = Math.hypot(
    ...[0, 1, 2].map((i) => floats[word('now') + i] - floats[word('target') + i]),
  )
  assert.ok(gap < 1e-4, `its new forearm made ${gap} m from where the animation holds it`)
})
