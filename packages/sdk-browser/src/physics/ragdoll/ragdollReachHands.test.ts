import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { OP } from '../../../../sdk-core/src/physics/layout.ts'
import {
  RAGDOLL_HAND,
  RAGDOLL_TARGET,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { engineIdOf } from '../simulatedIds.ts'
import { crate, placed } from './ragdollReach.fixture.ts'
import { ofOp, taken } from './ragdollWords.fixture.ts'

const { left, right, on, local } = RAGDOLL_HAND
const { aim, grab } = RAGDOLL_TARGET

test('aim: each arm at its own point, both at one point in one write (no module)', () => {
  const { ragdoll, asset, targets } = placed()
  ragdoll.aim({ x: -1, y: 1, z: 5 }, -1)
  ragdoll.aim({ x: 1, y: 1, z: 5 }, 1)
  // The left arm keeps its own point.
  assert.deepEqual(targets(), [
    [aim, left | on, NO_INDEX, -1, 1, 5, 0, 0],
    [aim, right | on, NO_INDEX, 1, 1, 5, 0, 0],
  ])
  // Both to the left one's point: the left one is there already.
  ragdoll.aim({ x: -1, y: 1, z: 5 })
  assert.deepEqual(targets(), [[aim, right | on, NO_INDEX, -1, 1, 5, 0, 0]])
  ragdoll.aim({ x: 0, y: 2, z: 5 })
  assert.deepEqual(targets(), [[aim, left | right | on, NO_INDEX, 0, 2, 5, 0, 0]])
  // Made again, each arm aims at its own point.
  ragdoll.aim({ x: 3, y: 1, z: 5 }, -1)
  ragdoll.setAsset(asset)
  assert.deepEqual(targets(), [
    [aim, left | on, NO_INDEX, 3, 1, 5, 0, 0],
    [aim, right | on, NO_INDEX, 0, 2, 5, 0, 0],
  ])
  ragdoll.aim(null, 1)
  assert.deepEqual(targets(), [[aim, right, NO_INDEX, 0, 0, 0, 0, 0]])
})

test('grab: each hand its own grip, both on one grip in one write, a remake sends each its own (no module)', () => {
  const { ragdoll, asset, targets } = placed()
  ragdoll.grab({ x: -0.5, y: 2, z: 0 }, { hands: -1, strength: 300 })
  ragdoll.grab({ x: 0.5, y: 2, z: 0 }, { hands: 1, pull: 0.5 })
  assert.deepEqual(targets(), [
    [grab, left | on, NO_INDEX, -0.5, 2, 0, 300, 0],
    [grab, right | on, NO_INDEX, 0.5, 2, 0, 0, 0.5],
  ])
  // The left hand to the right one's grip: its own grip changed, it is written.
  ragdoll.grab({ x: 0.5, y: 2, z: 0 }, { hands: -1, pull: 0.5 })
  assert.deepEqual(targets(), [[grab, left | on, NO_INDEX, 0.5, 2, 0, 0, 0.5]])
  // One grip in both hands: made again, it is sent once, for both.
  ragdoll.setAsset(asset)
  assert.deepEqual(targets(), [[grab, left | right | on, NO_INDEX, 0.5, 2, 0, 0, 0.5]])
  ragdoll.grab({ x: -0.5, y: 2, z: 0 }, { hands: -1 })
  targets()
  ragdoll.setAsset(asset)
  assert.deepEqual(targets(), [
    [grab, left | on, NO_INDEX, -0.5, 2, 0, 0, 0],
    [grab, right | on, NO_INDEX, 0.5, 2, 0, 0, 0.5],
  ])
  ragdoll.release(1)
  assert.deepEqual(targets(), [[grab, right, NO_INDEX, 0, 0, 0, 0, 0]])
})

test("grab: an object's body made again, the hand reaches for the new one (no module)", () => {
  const { page, ragdoll, targets } = placed()
  const held = crate(0.5, 1, 0, page)
  ragdoll.grab({ x: 0.6, y: 1, z: 0 }, { object: held, hands: 1 })
  const named = () => targets().map((target) => target.slice(0, 3))
  const body = () => engineIdOf(page.bodies, held)
  assert.deepEqual(named(), [[grab, right | on | local, body()]])
  assert.deepEqual(named(), [], 'held as written: nothing')
  page.scene.remove(held)
  assert.deepEqual(named(), [], 'its body gone: it waits')
  page.scene.add(held)
  assert.deepEqual(named(), [[grab, right | on | local, body()]], 'its new body')
})

test('grab asked each frame on a turned crate moving 1 cm a frame, at the point it carries: written once (no module)', () => {
  const { page, ragdoll, targets } = placed()
  const held = crate(0.5, 1, 0, page)
  held.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 6)
  // A handle on its side, in its frame: where the crate carries it, worked out each frame as a
  // page does, rounds differently from frame to frame.
  const handle = new Vector3(0.1, 0.05, -0.07)
  const points: number[][] = []
  for (let frame = 0; frame < 10; frame++) {
    held.position.x += 0.01
    held.updateWorldMatrix(true, false)
    ragdoll.grab(handle.clone().applyMatrix4(held.matrixWorld), { object: held, hands: 1 })
    for (const target of targets()) points.push(target.slice(3, 6))
  }
  assert.equal(points.length, 1, `${points.length} grab targets written over 10 frames`)
  // Written in the crate's frame: the handle itself, the crate's turn taken back.
  const at = handle.toArray()
  const off = Math.hypot(...points[0].map((v, i) => v - at[i]))
  assert.ok(
    off < 1e-6,
    `written at ${points[0].map((v) => v.toFixed(6))}, the handle at ${at.join(', ')}`,
  )
})

test('weapon: given what the hand holds already, nothing is written (no module)', () => {
  const { page, ragdoll } = placed()
  const gun = crate(0.5, 1, 0, page)
  const weapons = () => {
    page.frame()
    return ofOp(taken(page.writer), OP.ragdollWeapon).length
  }
  const muzzle = { x: 0, y: 0, z: 0.3 }
  ragdoll.weapon(1, { object: gun, muzzle })
  assert.equal(weapons(), 1)
  ragdoll.weapon(1, { object: gun, muzzle: { ...muzzle } })
  assert.equal(weapons(), 0, 'the same weapon')
  ragdoll.weapon(1, { object: gun, muzzle: { x: 0, y: 0, z: 0.4 } })
  assert.equal(weapons(), 1, 'its muzzle moved')
})
