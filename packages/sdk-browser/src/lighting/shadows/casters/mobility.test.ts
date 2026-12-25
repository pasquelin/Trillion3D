// A placement turns moving at its first move; its word carries the bit the page cull splits a
// page's casters by, and the words of the placements whose mobility or casting changed are
// rewritten, them alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { MOBILITY_CACHE_STATIC, MOBILITY_MOVING, MOBILITY_SHADOWLESS } from '../mobilityBits.ts'
import { createShadowMobility } from './mobility.ts'
import { MOVE_MOVING, MOVE_NONE, MOVE_PROMOTED } from '../../../placement/update.ts'
import { rootRuns } from './rootWords.fixture.ts'
import { IDENTITY_MATRIX4 } from '../../../../../math/src/matrix/matrix4.ts'

/** Placements that say nothing of how they cast: the words hold their mobility alone. */
const none = () => 0

test('the first move promotes a placement and opens the static layer; its later moves do not', () => {
  const mobility = createShadowMobility()
  const origin = new Float64Array(16)
  mobility.ensure(3, () => origin)
  assert.equal(mobility.moves(1), false)
  assert.equal(mobility.move(1, origin, true), MOVE_PROMOTED)
  assert.equal(mobility.moves(1), true)
  assert.equal(
    mobility.move(1, origin, true),
    MOVE_MOVING,
    'already moving: only its moving casters stale',
  )
  const pushed: number[][] = []
  const push = (first: number, count: number) => pushed.push([first, count])
  mobility.writeRoots(push, { castFlags: none })
  assert.deepEqual(pushed, [[0, 3]], 'a new layout: every word once')
  assert.deepEqual([...mobility.words], [0, MOBILITY_MOVING, 0])
  pushed.length = 0
  mobility.move(2, origin, true)
  mobility.writeRoots(push, { castFlags: none })
  assert.deepEqual(pushed, [[2, 1]], "a promotion rewrites its placement's word alone")
  assert.deepEqual([...mobility.words], [0, MOBILITY_MOVING, MOBILITY_MOVING])
})

// A placement at rest past the threshold turns static, and only its word is written again — the
// touched placements, not the whole table.
test('a placement that settles rewrites its word alone', () => {
  const mobility = createShadowMobility()
  const origin = new Float64Array(16)
  mobility.ensure(4, () => origin)
  mobility.writeRoots(() => {}, { castFlags: none })
  mobility.move(1, origin, true)
  mobility.move(2, origin, true)
  mobility.move(3, origin, true)
  mobility.writeRoots(() => {}, { castFlags: none })
  assert.deepEqual([...mobility.words], [0, 1, 1, 1])
  for (let frame = 0; frame < 3; frame++) {
    mobility.move(2, origin, true)
    mobility.settle(1)
  }
  assert.deepEqual(
    [1, 2, 3].filter((rank) => !mobility.moves(rank)),
    [1, 3],
    'the resting ones only',
  )
  const pushed: number[][] = []
  mobility.writeRoots((first, count) => pushed.push([first, count]), { castFlags: none })
  assert.deepEqual(
    pushed,
    [
      [1, 1],
      [3, 1],
    ],
    'their two words, apart',
  )
  assert.deepEqual([...mobility.words], [0, 0, 1, 0])
})

// A placement that casts no shadow — `castShadow = false`, hidden, parked — carries
// the shadowless bit in its word, rewritten when it flips.
test('a placement touched as shadowless marks its word, and clears it when it casts again', () => {
  const mobility = createShadowMobility()
  mobility.ensure(2, () => new Float64Array(16))
  let off = false
  const write = () =>
    mobility.writeRoots(() => {}, {
      castFlags: (rank) => (off && rank === 1 ? MOBILITY_SHADOWLESS : 0),
    })
  write()
  assert.deepEqual([...mobility.words], [0, 0])
  off = true
  mobility.touch(1)
  write()
  assert.deepEqual([...mobility.words], [0, MOBILITY_SHADOWLESS])
  off = false
  mobility.touch(1)
  write()
  assert.deepEqual([...mobility.words], [0, 0])
})

// A write that leaves a placement where it stands — a pose copied again — opens no static layer; a
// row taken or parked, or a new pose, does.
test('a placement posed where it already stands does not move', () => {
  const mobility = createShadowMobility()
  const identity = Array.from(IDENTITY_MATRIX4)
  mobility.ensure(2, () => identity)
  mobility.move(0, identity)
  assert.equal(mobility.moves(0), false, 'same pose: still')
  mobility.move(0, identity, true)
  assert.equal(mobility.moves(0), true, 'taken or parked: moved')
  assert.equal(mobility.move(0, identity), MOVE_NONE, 'posed again where it was taken: no move')
  const shifted = identity.slice()
  shifted[12] = 1
  mobility.move(1, shifted)
  mobility.writeRoots(() => {}, { castFlags: none })
  assert.deepEqual([...mobility.words], [MOBILITY_MOVING, MOBILITY_MOVING], 'a new pose: moved')
})

test('sized: each placement the state is sized for, and none past them', () => {
  const mobility = createShadowMobility()
  assert.equal(mobility.sized(0), false, 'nothing sized yet')
  mobility.ensure(3, () => new Float64Array(16))
  assert.deepEqual([-1, 0, 2, 3, 4, NaN].map(mobility.sized), [
    false,
    true,
    true,
    false,
    false,
    false,
  ])
})

// The room the state holds past its placements (twice the three it was made for, once a fourth
// came) is no placement's: nothing there is sized, moved or written until the roots grow into it,
// and a placement that grows into it starts where its root stands.
test('the room past the placements is none of them until the roots grow into it', () => {
  const mobility = createShadowMobility()
  const at = (x: number) => Float64Array.from({ length: 16 }, (_, k) => (k === 12 ? x : 0))
  mobility.ensure(3, () => at(0))
  mobility.ensure(4, (rank) => at(rank))
  assert.deepEqual([3, 4, 5].map(mobility.sized), [true, false, false])
  const { pushed, write } = rootRuns(mobility, () => 1 << 8)
  write()
  assert.deepEqual(pushed.splice(0), [[0, 4]], 'the four placements alone')
  assert.equal(mobility.move(5, at(1), true), MOVE_PROMOTED, 'unsized: weighed as a move')
  mobility.touch(4)
  write()
  assert.deepEqual(pushed, [], 'nothing past them written')
  mobility.ensure(6, (rank) => at(rank))
  assert.deepEqual([4, 5].map(mobility.moves), [false, false], 'nothing held for them')
  assert.equal(mobility.move(5, at(5)), MOVE_NONE, 'it stands where its root stood')
  assert.equal(mobility.move(5, at(6)), MOVE_PROMOTED)
})

// The view is drawn while a mover settles (`settling`, the hold's `casterSettling`) because a view held
// before its threshold would show other shadows. A mover that casts no shadow into the maps, or pins
// its shadows to the cache, changes no page by settling: it keeps no image drawn, while it still
// moves for the other readers (`moves`); one that casts again from then on does.
test('a mover that casts no shadow, or pins its shadows, keeps no image drawn while it settles', () => {
  const mobility = createShadowMobility()
  const origin = new Float64Array(16)
  mobility.ensure(3, () => origin)
  const flags = [MOBILITY_SHADOWLESS, MOBILITY_CACHE_STATIC, 0]
  const write = () => mobility.writeRoots(() => {}, { castFlags: (rank) => flags[rank]! })
  write()
  assert.equal(mobility.settling, false, 'nothing moved')
  mobility.move(0, origin, true)
  mobility.move(1, origin, true)
  write()
  assert.deepEqual([0, 1].map(mobility.moves), [true, true], 'both moving for the other readers')
  assert.equal(mobility.settling, false, 'neither changes a page')
  mobility.move(2, origin, true)
  assert.equal(mobility.settling, true, 'a caster that moved')
  for (let frame = 0; frame < 2; frame++) mobility.settle(1)
  assert.deepEqual([0, 1, 2].map(mobility.moves), [false, false, false], 'all settled')
  assert.equal(mobility.settling, false, 'nothing left to settle')
  mobility.move(0, origin, true)
  assert.equal(mobility.settling, false, 'shadowless, moving again')
  flags[0] = 0
  mobility.touch(0)
  write()
  assert.equal(mobility.settling, true, 'it casts again while it moves')
})

// Mutant: the moves of a shadowless placement counted, red; those of a deformed one (`forced`) or of a slot's followers not, red.
test('each move of a caster is counted, whatever caches its shadow; a shadowless one’s never', () => {
  const mobility = createShadowMobility()
  const origin = new Float64Array(16)
  mobility.ensure(2, () => origin)
  mobility.writeRoots(() => {}, { castFlags: (rank) => (rank ? 0 : MOBILITY_SHADOWLESS) })
  mobility.move(0, origin, true)
  assert.equal(mobility.casterMoves, 0, 'it casts no shadow')
  mobility.move(1, origin)
  assert.equal(mobility.casterMoves, 0, 'posed where it stands')
  mobility.move(1, origin, true)
  mobility.invalidate(1)
  mobility.follow(1, 0)
  mobility.moveLead(0, [1])
  assert.equal(mobility.casterMoves, 3)
})

// Mutants, each red: a pinned caster's moves counted with the others; not counted at all; those of a slot whose followers are all pinned counted
// with the others.
test('the moves of a caster pinned to the static cache are counted apart, and it stays out of the dynamic layer', () => {
  const mobility = createShadowMobility()
  const origin = new Float64Array(16)
  mobility.ensure(2, () => origin)
  const cast = [MOBILITY_CACHE_STATIC, MOBILITY_CACHE_STATIC]
  const write = () => mobility.writeRoots(() => {}, { castFlags: (rank) => cast[rank] })
  write()
  assert.equal(mobility.invalidate(0), false)
  mobility.move(0, origin, true)
  mobility.follow(0, 0)
  mobility.follow(1, 0)
  mobility.moveLead(0, [0, 1])
  assert.deepEqual([mobility.casterMoves, mobility.pinnedMoves], [0, 3])
  cast[1] = 0
  mobility.touch(1)
  write()
  mobility.moveLead(0, [0, 1])
  assert.deepEqual([mobility.casterMoves, mobility.pinnedMoves], [1, 3], 'one is free')
})

// Mutants, each red: a slot's move always counted; the slot weighed once and for ever (`unweighSlot` doing nothing).
test('a parent slot counts its moves while one of its followers casts a shadow, and only then', () => {
  const mobility = createShadowMobility()
  mobility.ensure(3, () => new Float64Array(16))
  const cast = [MOBILITY_SHADOWLESS, MOBILITY_SHADOWLESS, 0]
  const write = () => mobility.writeRoots(() => {}, { castFlags: (rank) => cast[rank] })
  write()
  mobility.follow(0, 0)
  mobility.follow(1, 0)
  const counted = (ranks: number[]) => {
    const before = mobility.casterMoves
    mobility.moveLead(0, ranks)
    return mobility.casterMoves - before
  }
  assert.equal(counted([0, 1]), 0, 'no follower casts a shadow')
  cast[1] = 0
  mobility.touch(1)
  write()
  assert.equal(counted([0, 1]), 1, 'one casts again')
  mobility.follow(1, -1)
  assert.equal(counted([0]), 0, 'it left')
  mobility.follow(2, 0)
  assert.equal(counted([0, 2]), 1, 'another came')
})
