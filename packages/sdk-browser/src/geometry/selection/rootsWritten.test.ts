// What each write of a root leaves for its readers: the rank it named, read by any of them for as
// long as it is kept (the scan of every call is `rootsRevision.test.ts`'s).
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { createShadowMobility } from '../../lighting/shadows/casters/mobility.ts'
import { MOBILITY_OFTEN_MOVING } from '../../lighting/shadows/mobilityBits.ts'
import { followHostVisibility, settleRoot } from '../../placement/hidden.ts'
import { markCasting, SHADOWLESS_ROOT } from '../../visibility/shader/castingMark.ts'
import type { ClusterRoot } from './types.ts'
import { worldMoved } from './rootWorld.ts'
import { ANY_RANK, rootsRevision, rootWritten, writtenRank } from './rootsRevision.ts'

/** The rank the last write named. */
const named = () => writtenRank(rootsRevision() - 1)

test('a home names the rank it wrote, one that writes every rank none', () => {
  worldMoved({}, 5)
  assert.equal(named(), 5)
  worldMoved({})
  assert.equal(named(), ANY_RANK, 'a caller that knows no rank')
  markCasting({}, SHADOWLESS_ROOT, 7)
  assert.equal(named(), 7)
  settleRoot({ hidden: true } as ClusterRoot<never>, 3)
  assert.equal(named(), 3)
  const node = new Object3D()
  const drawn = { pages: [{ drawSource: { node } }] } as unknown as ClusterRoot<{
    drawSource: { node: Object3D }
  }>
  const other = { pages: [] } as unknown as typeof drawn
  node.visible = false
  followHostVisibility([other, other, drawn], { entries: [], sourceOf: () => undefined })
  assert.equal(named(), 2, 'its rank in the list')
  const world = new Float64Array(16)
  const mobility = createShadowMobility()
  mobility.ensure(4, () => world)
  assert.equal(named(), ANY_RANK, 'every placement')
  mobility.move(2, world, true)
  assert.equal(named(), 2)
  mobility.park(2)
  assert.equal(named(), 2)
  mobility.invalidate(1)
  assert.equal(named(), 1)
  mobility.settle(1)
  mobility.settle(1)
  assert.equal(named(), 1)
  mobility.follow(3, 0)
  mobility.moveLead(0, [3])
  assert.equal(named(), 3)
  mobility.rearrive()
  assert.equal(named(), ANY_RANK, 'every placement')
  mobility.writeRoots(() => undefined, { castFlags: () => MOBILITY_OFTEN_MOVING })
  assert.equal(named(), 3, 'the last that arrives')
  mobility.ensure(2, () => world)
  assert.equal(named(), ANY_RANK, 'every placement')
})

test('the roots that grow past the room held write none: each placement moves or not as it did', () => {
  const world = new Float64Array(16)
  const mobility = createShadowMobility()
  mobility.ensure(4, () => world)
  mobility.move(2, world, true)
  const written = rootsRevision()
  mobility.ensure(5, () => world)
  mobility.ensure(500, () => world)
  assert.equal(rootsRevision(), written)
  assert.deepEqual([mobility.moves(2), mobility.moves(3)], [true, false])
})

test('a write is read by any number of readers, until it is too old to be kept', () => {
  const first = rootsRevision()
  rootWritten(9)
  assert.equal(writtenRank(first), 9)
  assert.equal(writtenRank(first), 9, 'a read takes nothing')
  for (let k = 1; k < 65536; k++) rootWritten(k)
  assert.equal(writtenRank(first), 9, 'the oldest kept')
  rootWritten(1)
  assert.equal(writtenRank(first), ANY_RANK)
  assert.equal(writtenRank(first + 1), 1, 'the next one is still kept')
  rootWritten(4)
  assert.equal(writtenRank(rootsRevision() - 1), 4, 'one past the wrap of what is kept')
})

/** The ranks the writes of `write` named, each once, ascending. */
function namedBy(write: () => void) {
  const from = rootsRevision()
  write()
  const ranks = new Set<number>()
  for (let at = from; at < rootsRevision(); at++) ranks.add(writtenRank(at))
  return [...ranks].sort((a, b) => a - b)
}

test('a node followed names its own root alone: its mark, and its hiding while it still casts', () => {
  const node = new Object3D()
  node.castShadow = true
  node.castHiddenShadow = true
  const root = { pages: [{ drawSource: { node } }] } as unknown as ClusterRoot<{
    drawSource: { node: Object3D }
  }>
  const other = { pages: [] } as unknown as typeof root
  const follow = () =>
    followHostVisibility([other, root, other], { entries: [], sourceOf: () => undefined })
  assert.deepEqual(namedBy(follow), [1], 'its mark taken')
  node.visible = false
  assert.deepEqual(namedBy(follow), [1], 'hidden, not parked: it casts while hidden')
  assert.equal(root.hidden, true)
  assert.equal(root.parked, false)
})
