import test from 'node:test'
import assert from 'node:assert/strict'
import { createRootOffsets } from './rootOffsets.ts'
import { renumberingOf } from '../../placement/ranks/rankMap.ts'
import {
  PLACEMENT_CHANNELS_SHIFT,
  PLACEMENT_HOLDOUT,
  PLACEMENT_NO_MARKS,
  PLACEMENT_OBJECT_BITS,
} from '../../geometry/dag/info/placementInfoLayout.ts'
import {
  OBJECT_ONLY_OWNER_SEE,
  OBJECT_OWNER_NO_SEE,
  OBJECT_VIEW_BITS,
  objectBits,
  objectOffsetRow,
  switchesOfObject,
} from '../../geometry/rows/page/offsetRow.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { offsetSwitchEdits } from '../../../../sdk-core/src/world/object/offsetSwitches.ts'

const row = (bits: number, cache: 'auto' | 'always' = 'auto') => ({
  ...objectOffsetRow(undefined, [0, 0, 0]),
  cache,
  bits,
})

test('a row’s bits are the object’s switches in the placement’s own bits, the views’ two in none', () => {
  const node = object.mesh(geometry.box(1, 1, 1))
  assert.equal(objectBits(switchesOfObject(node)), 0, 'the defaults are none')
  node.holdout = true
  node.ownerNoSee = true
  node.lightGroups = { channel0: false, channel1: true, channel2: false }
  const placement = PLACEMENT_HOLDOUT | (3 << PLACEMENT_CHANNELS_SHIFT)
  const bits = objectBits(switchesOfObject(node))
  assert.equal(bits & PLACEMENT_OBJECT_BITS, placement)
  assert.equal(bits & OBJECT_VIEW_BITS, OBJECT_OWNER_NO_SEE)
  node.onlyOwnerSee = true
  const both = objectBits(switchesOfObject(node))
  assert.equal(both & PLACEMENT_OBJECT_BITS, placement)
  assert.equal(both & OBJECT_VIEW_BITS, OBJECT_OWNER_NO_SEE | OBJECT_ONLY_OWNER_SEE)
})

test('a body set on a group or a mesh is heard by the readers of the rows: what a body that moves carries takes no tyre mark', () => {
  const crate = object.group(),
    plank = object.mesh(geometry.box(1, 1, 1))
  crate.add(plank)
  const noMarks = () => objectOffsetRow(plank, [0, 0, 0]).bits & PLACEMENT_NO_MARKS
  assert.equal(noMarks(), 0, 'drawn while no body carries it')
  const before = offsetSwitchEdits()
  crate.physics = { type: 'dynamic', shape: { type: 'box', halfExtents: [1, 1, 1] } }
  assert.ok(offsetSwitchEdits() > before, 'heard as a switch is: the rows read again')
  assert.equal(noMarks(), PLACEMENT_NO_MARKS, 'its child takes no mark')
  const held = offsetSwitchEdits()
  plank.physics = 'kinematic'
  assert.ok(offsetSwitchEdits() > held, 'a mesh’s body heard too')
  const still = offsetSwitchEdits()
  plank.physics = 'dynamic'
  crate.physics = { type: 'kinematic', shape: { type: 'box', halfExtents: [1, 1, 1] } }
  assert.equal(offsetSwitchEdits(), still, 'a body that still moves: no row read again')
})

test('a body that stops moving is heard as one that starts: what it carried takes tyre marks again; a static body is heard by none', () => {
  const crate = object.group(),
    plank = object.mesh(geometry.box(1, 1, 1))
  crate.add(plank)
  const noMarks = () => objectOffsetRow(plank, [0, 0, 0]).bits & PLACEMENT_NO_MARKS
  const shape = { type: 'box', halfExtents: [1, 1, 1] } as const
  const quiet = offsetSwitchEdits()
  crate.physics = { type: 'static', shape }
  assert.equal(offsetSwitchEdits(), quiet, 'a static group body: no row read again')
  assert.equal(noMarks(), 0, 'a static body takes marks')
  crate.physics = { type: 'dynamic', shape }
  assert.equal(noMarks(), PLACEMENT_NO_MARKS)
  const moving = offsetSwitchEdits()
  crate.physics = { type: 'static', shape }
  assert.ok(offsetSwitchEdits() > moving, 'a moving body turned static: the rows read again')
  assert.equal(noMarks(), 0, 'its child takes marks again')
  crate.physics = { type: 'kinematic', shape }
  const carried = offsetSwitchEdits()
  crate.physics = null
  assert.ok(offsetSwitchEdits() > carried, 'a moving body gone: the rows read again')
  assert.equal(noMarks(), 0)
  plank.physics = 'dynamic'
  const own = offsetSwitchEdits()
  plank.physics = null
  assert.ok(offsetSwitchEdits() > own, 'a mesh’s moving body gone heard too')
  assert.equal(noMarks(), 0)
})

test('a soft body set by the page moves, as a cooked one does: it and what it carries take no tyre mark', () => {
  const plank = object.mesh(geometry.box(1, 1, 1)),
    tag = object.mesh(geometry.box(1, 1, 1))
  plank.add(tag)
  const noMarks = (node: typeof plank) => objectOffsetRow(node, [0, 0, 0]).bits & PLACEMENT_NO_MARKS
  const before = offsetSwitchEdits()
  plank.physics = { type: 'volume' }
  assert.ok(offsetSwitchEdits() > before, 'heard as a moving body is: the rows read again')
  assert.equal(noMarks(plank), PLACEMENT_NO_MARKS, 'the soft body takes no mark')
  assert.equal(noMarks(tag), PLACEMENT_NO_MARKS, 'nor its child')
  const soft = offsetSwitchEdits()
  plank.physics = 'dynamic'
  assert.equal(
    offsetSwitchEdits(),
    soft,
    'a soft body turned dynamic still moves: no row read again',
  )
  plank.physics = 'static'
  assert.ok(offsetSwitchEdits() > soft, 'turned static: the rows read again')
  assert.equal(noMarks(plank), 0)
})

test('a held row says what changed: nothing, or any word of the row', () => {
  const held = createRootOffsets()
  assert.equal(held.hold(0, row(PLACEMENT_HOLDOUT)), true, 'a first row')
  assert.equal(held.hold(0, row(PLACEMENT_HOLDOUT)), false, 'the same row')
  assert.equal(held.hold(0, row(0)), true, 'other bits')
  assert.equal(held.hold(0, { ...row(0), most: 2 }), true, 'another word')
  assert.equal(held.hold(0, undefined), true, 'a row dropped')
  assert.equal(held.hold(0, undefined), false, 'none held')
})

test('the channelled count follows the rows, and the roots that ask `always` are the ones listed', () => {
  const held = createRootOffsets()
  held.hold(0, row(3 << PLACEMENT_CHANNELS_SHIFT))
  held.hold(1, row(0, 'always'))
  held.hold(2, row(PLACEMENT_HOLDOUT, 'always'))
  assert.equal(held.channelled(), 1)
  assert.deepEqual(held.always(), [1, 2])
  held.hold(1, row(0))
  assert.deepEqual(held.always(), [2], 'a root that stops asking leaves the list')
  held.hold(0, row(0))
  assert.equal(held.channelled(), 0)
})

test('a session that holds fewer roots keeps no row of those it lost', () => {
  const held = createRootOffsets()
  const bits = (3 << PLACEMENT_CHANNELS_SHIFT) | PLACEMENT_HOLDOUT
  for (let rank = 0; rank < 4; rank++) held.hold(rank, row(bits, 'always'))
  assert.equal(held.channelled(), 4)
  held.shrink(2)
  assert.equal(held.channelled(), 2, 'the lost roots count no more')
  assert.deepEqual(held.always(), [0, 1])
  assert.equal(held.rowOf(3), undefined)
  assert.equal(held.rowOf(1)?.bits, bits)
  held.shrink(0)
  assert.equal(held.channelled(), 0)
})

test('the roots whose objects ask for the marked depth are listed, and the count moves only when the set does', () => {
  const offsets = createRootOffsets()
  const asks = { ...row(0), markedDepth: 1 << 16 }
  assert.equal(offsets.markedDepthRevision(), 0)
  offsets.hold(2, asks)
  offsets.hold(3, row(0))
  assert.deepEqual([...offsets.askingMarkedDepth()], [2])
  assert.equal(offsets.markedDepthRevision(), 1)
  // Another stencil value is the same request: the set did not move.
  offsets.hold(2, { ...asks, markedDepth: (1 << 16) | 5 })
  assert.equal(offsets.markedDepthRevision(), 1)
  offsets.hold(2, row(0))
  assert.equal(offsets.askingMarkedDepth().size, 0)
  assert.equal(offsets.markedDepthRevision(), 2)
  offsets.hold(4, asks)
  offsets.clear()
  assert.equal(offsets.askingMarkedDepth().size, 0)
})

test('the channels revision moves with the light groups of a row and a clear, and stands still otherwise', () => {
  const offsets = createRootOffsets()
  const channels = (mask: number) => mask << PLACEMENT_CHANNELS_SHIFT
  const at = offsets.channelsRevision()
  offsets.hold(0, row(PLACEMENT_HOLDOUT))
  assert.equal(offsets.channelsRevision(), at, 'a row in the default channels')
  offsets.hold(0, row(PLACEMENT_HOLDOUT | channels(2)))
  const moved = offsets.channelsRevision()
  assert.notEqual(moved, at, 'its channels changed')
  offsets.hold(0, row(channels(2)))
  assert.equal(offsets.channelsRevision(), moved, 'another switch, the same channels')
  offsets.hold(0, row(channels(5)))
  assert.notEqual(offsets.channelsRevision(), moved, 'other channels')
  const before = offsets.channelsRevision()
  offsets.shrink(0)
  assert.notEqual(offsets.channelsRevision(), before, 'a channelled row lost')
  const cleared = offsets.channelsRevision()
  offsets.clear()
  assert.notEqual(offsets.channelsRevision(), cleared)
})

test('the rows follow a compaction of the ranks: each at its root’s new rank, those let go dropped', () => {
  const offsets = createRootOffsets()
  const channels = 3 << PLACEMENT_CHANNELS_SHIFT,
    asks = { ...row(0), markedDepth: 1 << 16 }
  offsets.hold(0, row(channels, 'always'))
  offsets.hold(1, row(PLACEMENT_HOLDOUT))
  offsets.hold(2, asks)
  offsets.hold(3, row(channels, 'always'))
  const revisions = [offsets.channelsRevision(), offsets.markedDepthRevision()]
  // The first root and the second let go: the third and the fourth take ranks 0 and 1.
  offsets.renumber(renumberingOf(4, (old) => old >= 2))
  assert.equal(offsets.rowOf(0)?.markedDepth, asks.markedDepth, 'the third root’s row at its rank')
  assert.equal(offsets.rowOf(1)?.bits, channels, 'the fourth’s')
  assert.equal(offsets.rowOf(2), undefined, 'no row past the roots that stay')
  assert.deepEqual(offsets.always(), [1])
  assert.deepEqual([...offsets.askingMarkedDepth()], [0])
  assert.equal(offsets.channelled(), 1, 'the channelled root let go counts no more')
  const [channelsAt, askedAt] = revisions
  assert.notEqual(
    offsets.channelsRevision(),
    channelsAt,
    'what reads the channels by rank reads again',
  )
  assert.notEqual(offsets.markedDepthRevision(), askedAt, 'and the marked depth')
})
