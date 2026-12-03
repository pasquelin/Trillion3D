import test from 'node:test'
import assert from 'node:assert/strict'
import { joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import { JOINT_WORDS, OP } from '../../../../sdk-core/src/physics/layout.ts'
import {
  RAGDOLL_PART_WORDS,
  RAGDOLL_WORDS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { engineIdOf } from '../simulatedIds.ts'
import { ragdollPage } from './ragdoll.fixture.ts'
import { ofOp, taken } from './ragdollWords.fixture.ts'

/** A ragdoll on the page, its right forearm cuffed to a crate by a fixed joint that lets the two
 *  pass through each other, all made by one frame. */
function cuffed() {
  const page = ragdollPage()
  const placed = page.place()
  const forearm = placed.ragdoll.part('lowerArm', 1)
  const crate = new Mesh(box(0.2, 0.2, 0.2), new Material('meshStandard'))
  crate.position.set(0.7, 1.5, 0.1)
  crate.physics = 'dynamic'
  page.scene.add(crate)
  const cuff = joint.fixed(forearm, crate, { collide: false })
  page.wanted.add(cuff)
  return { page, ...placed, forearm, crate, cuff }
}

/** The ops of `written`, in order. */
const opsOf = (written: readonly { op: number }[]) => written.map(({ op }) => op)

test("a joint holds a ragdoll's part by its body's engine id and its frame, apart as asked", () => {
  const { page, forearm, crate } = cuffed()
  assert.equal(forearm._engine, -1, 'not made: no body')
  page.frame()
  const written = taken(page.writer),
    ops = opsOf(written)
  assert.ok(ops.indexOf(OP.ragdoll) < ops.indexOf(OP.joint), 'its ragdoll made first')
  const [made] = ofOp(written, OP.ragdoll),
    [held] = ofOp(written, OP.joint)
  assert.ok(forearm._engine >= 0)
  const at = RAGDOLL_WORDS + forearm.index * RAGDOLL_PART_WORDS
  assert.equal(made.words[at], forearm._engine, "its part's body")
  assert.deepEqual(
    [...held.words.subarray(3, 5)],
    [forearm._engine, engineIdOf(page.bodies, crate)],
  )
  assert.equal(held.floats[JOINT_WORDS - 1], 1, 'apart')
  // Anchored at the part's place, by default: there in its own frame, and in the crate's.
  const round = (v: number) => Math.round(v * 1e5) / 1e5
  assert.deepEqual([...held.floats.subarray(8, 11)].map(round), [0, 0, 0])
  const { x, y, z } = forearm.position
  const onCrate = [x - 0.7, y - 1.5, z - 0.1].map(round)
  assert.deepEqual([...held.floats.subarray(17, 20)].map(round), onCrate)
})

test('a joint on a part is made again with its ragdoll, and waits while it is not made', () => {
  const { page, ragdoll, model, asset, forearm } = cuffed()
  page.frame()
  const [first] = ofOp(taken(page.writer), OP.joint)
  const was = forearm._engine
  ragdoll.setAsset(asset)
  page.frame()
  const again = taken(page.writer),
    ops = opsOf(again)
  assert.ok(ops.indexOf(OP.ragdoll) < ops.indexOf(OP.unjoint), 'made again, then let go')
  assert.ok(ops.indexOf(OP.unjoint) < ops.indexOf(OP.joint), 'then held again')
  const [held] = ofOp(again, OP.joint)
  assert.notEqual(forearm._engine, was)
  assert.equal(held.words[3], forearm._engine, 'its new body')
  assert.deepEqual(
    [...held.floats.subarray(8, 26)],
    [...first.floats.subarray(8, 26)],
    'its frames',
  )
  page.scene.remove(model)
  page.frame()
  const gone = taken(page.writer)
  assert.deepEqual([ofOp(gone, OP.unjoint).length, ofOp(gone, OP.joint).length], [1, 0])
  assert.equal(forearm._engine, -1)
  page.scene.add(model)
  page.frame()
  assert.equal(ofOp(taken(page.writer), OP.joint)[0].words[3], forearm._engine, 'back: held')
})

test("collide left out or true: the joint's two bodies still collide", () => {
  const { page, forearm, crate } = cuffed()
  page.wanted.clear()
  page.wanted.add(joint.point(forearm, crate)).add(joint.hinge(crate, forearm, { collide: true }))
  page.frame()
  assert.deepEqual(
    ofOp(taken(page.writer), OP.joint).map((j) => j.floats[JOINT_WORDS - 1]),
    [0, 0],
  )
})
