import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { OP } from '../../../../sdk-core/src/physics/layout.ts'
import {
  RAGDOLL_HAND,
  RAGDOLL_TARGET,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { engineIdOf } from '../simulatedIds.ts'
import { crate, placed, targets } from './ragdollReach.fixture.ts'
import { ofOp, taken } from './ragdollWords.fixture.ts'

const { left, right, on, local } = RAGDOLL_HAND

test('lookAt: after the drive, written once a change, off for null; held unmade, written as made', () => {
  const { page, ragdoll, asset } = placed({ unmade: true })
  ragdoll.lookAt({ x: 1, y: 2, z: 3 })
  page.frame()
  const all = taken(page.writer),
    order = all.map(({ op }) => op)
  assert.ok(order.indexOf(OP.ragdollDrive) < order.indexOf(OP.ragdollTarget), 'after the drive')
  const look = [RAGDOLL_TARGET.look, on, NO_INDEX, 1, 2, 3, 0, 0]
  assert.deepEqual(
    ofOp(all, OP.ragdollTarget).map((t) => [
      ...t.words.subarray(2, 5),
      ...t.floats.subarray(5, 10),
    ]),
    [look],
  )
  ragdoll.lookAt({ x: 1, y: 2, z: 3 })
  assert.deepEqual(targets(page), [], 'the same point: nothing')
  ragdoll.setAsset(asset)
  assert.deepEqual(targets(page), [look], 'made again: written again')
  ragdoll.lookAt(null)
  assert.deepEqual(targets(page), [[RAGDOLL_TARGET.look, 0, NO_INDEX, 1, 2, 3, 0, 0]])
  ragdoll.lookAt(null)
  assert.deepEqual(targets(page), [])
  assert.throws(() => ragdoll.lookAt({ x: Number.NaN, y: 0, z: 0 }), RangeError)
})

test('aim: the hands named aim at the point, null lets those go, a side none refused', () => {
  const { page, ragdoll } = placed()
  ragdoll.aim({ x: 0, y: 1, z: 5 }, -1)
  assert.deepEqual(targets(page), [[RAGDOLL_TARGET.aim, left | on, NO_INDEX, 0, 1, 5, 0, 0]])
  ragdoll.aim({ x: 1, y: 1, z: 5 }, 1)
  ragdoll.aim({ x: 1, y: 1, z: 5 }, 1)
  assert.deepEqual(targets(page), [[RAGDOLL_TARGET.aim, right | on, NO_INDEX, 1, 1, 5, 0, 0]])
  // A let-go names no point.
  ragdoll.aim(null, -1)
  assert.deepEqual(targets(page), [[RAGDOLL_TARGET.aim, left, NO_INDEX, 0, 0, 0, 0, 0]])
  // Both asked then one let go in a frame: the other alone aims.
  ragdoll.aim(null)
  ragdoll.aim({ x: 2, y: 1, z: 5 })
  ragdoll.aim(null, 1)
  assert.deepEqual(targets(page), [
    [RAGDOLL_TARGET.aim, right, NO_INDEX, 0, 0, 0, 0, 0],
    [RAGDOLL_TARGET.aim, left | on, NO_INDEX, 2, 1, 5, 0, 0],
  ])
  assert.throws(() => ragdoll.aim({ x: 0, y: 0, z: 0 }, 2 as never), /on side -1, 0 or 1, not 2/)
})

test("grab: an object's point waits for its body, written in its frame wherever it stands; release lets the hands go", () => {
  const { page, ragdoll } = placed()
  const held = crate(0.5, 1, 0)
  ragdoll.grab({ x: 0.6, y: 1, z: 0 }, { object: held, hands: 1, strength: 300, pull: 0.5 })
  assert.deepEqual(targets(page), [], 'no body yet: it waits')
  held.position.x = 1
  page.scene.add(held)
  const body = () => engineIdOf(page.bodies, held)
  const [grab] = targets(page)
  assert.ok(body() >= 0)
  assert.deepEqual(grab.slice(0, 3), [RAGDOLL_TARGET.grab, right | on | local, body()])
  // 0.1 m along the crate's x, where it stood as the grab was asked and where it stands now.
  assert.deepEqual(
    grab.slice(3).map((v) => Math.round(v * 1e5) / 1e5),
    [0.1, 0, 0, 300, 0.5],
  )
  assert.equal(ragdoll.gripping, false, 'gripping is what the simulation tells')
  ragdoll.release(-1)
  assert.deepEqual(targets(page), [], 'the left one grabbed nothing')
  ragdoll.release()
  assert.deepEqual(
    targets(page).map((t) => t.slice(0, 3)),
    [[RAGDOLL_TARGET.grab, right, NO_INDEX]],
  )
  ragdoll.grab({ x: 0, y: 2, z: 0 })
  assert.deepEqual(targets(page), [
    [RAGDOLL_TARGET.grab, left | right | on, NO_INDEX, 0, 2, 0, 0, 0],
  ])
  const at = { x: 0, y: 0, z: 0 }
  // A value that is no number is refused, never read as one.
  const coerced = [
    { x: '1', y: 0, z: 0 },
    { x: 0, y: null, z: 0 },
    { x: 0, y: 0, z: true },
    { x: [5], y: 0, z: 0 },
  ]
  for (const point of coerced)
    assert.throws(() => ragdoll.grab(point as never), /three finite numbers/, JSON.stringify(point))
  assert.throws(() => ragdoll.grab(at, { strength: -1 }), /grip's strength/)
  assert.throws(() => ragdoll.grab(at, { strength: 5001 }), /from 0 to 5000/)
  assert.throws(() => ragdoll.grab(at, { pull: 2 }), /grip's pull/)
  assert.throws(() => ragdoll.grab(at, { hands: 3 as never }), RangeError)
  assert.throws(() => ragdoll.release(2 as never), RangeError)
})

test('weapon: its body, muzzle, unit direction and support, waiting for its body and again for a new one', () => {
  const { page, ragdoll } = placed()
  const gun = crate(0.6, 1.4, 0)
  const weapons = () => {
    page.frame()
    // Its side and body, its line and support as floats, then whether supported, a word.
    return ofOp(taken(page.writer), OP.ragdollWeapon).map(({ words, floats }) => [
      ...words.subarray(2, 4),
      ...floats.subarray(4, 13),
      words[13],
    ])
  }
  const muzzle = { x: 0, y: 0, z: 0.3 },
    support = { x: 0, y: 0.1, z: 0.2 }
  ragdoll.weapon(1, { object: gun, muzzle, direction: { x: 0, y: 0, z: 2 }, support })
  assert.deepEqual(weapons(), [], 'no body yet: it waits')
  page.scene.add(gun)
  const line = [0, 0, 0.3, 0, 0, 1, 0, 0.1, 0.2, 1].map(Math.fround)
  assert.deepEqual(weapons(), [[1, engineIdOf(page.bodies, gun), ...line]])
  assert.deepEqual(weapons(), [], 'nothing changed')
  page.scene.remove(gun)
  assert.deepEqual(weapons(), [], 'its body gone: it waits')
  page.scene.add(gun)
  assert.deepEqual(weapons(), [[1, engineIdOf(page.bodies, gun), ...line]], 'its new body')
  ragdoll.weapon(1, null)
  assert.deepEqual(weapons(), [[1, NO_INDEX, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0]], 'a bare hand')
  ragdoll.weapon(-1, null)
  assert.deepEqual(weapons(), [], 'bare already')
  assert.throws(() => ragdoll.weapon(0 as never, null), /in hand -1 or 1/)
  const still = { object: gun, direction: { x: 0, y: 0, z: 0 } }
  assert.throws(() => ragdoll.weapon(-1, still), /points no way/)
})
