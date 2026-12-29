// A cut made beside the running one packs none of the roots let go for good (`grownCutStart.ts`,
// `makeCut`), at a room sized from those that stay: it lands with the ranks its adoption gives the
// session's, which lets the others' go before any root joins (`../ranks/compactSession.ts`) — the
// roots that stay take the first ranks, their worlds with them —, and it takes the poses of the
// running cut each at its new rank (`adoptCut`'s `ranks`). Such a cut is asked, no root joining,
// once the roots let go number at least those that stay and 64 (`compactionDue`); and the tables
// that name a rank of the session's beside the layout's follow every compaction (`holdRanks`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { session } from '../append/appendSession.fixture.ts'
import { releaseWebgpuPlacements } from '../append/webgpuRelease.ts'
import { askNodeRoom } from './growthOf.ts'
import { compactionDue, compactionRule, startGrownCut } from './grownCutStart.ts'
import { adoptGrownCut } from '../webgpuGrownCut.ts'
import { MATRIX_VALUES } from '../../../../math/src/batch/strides.ts'
import { ranksHeldBy, type Renumbering } from '../ranks/rankMap.ts'
import { rootBlended } from '../../geometry/selection/collectBlend.ts'
import * as G from '../../scene/host/graph/graph.fixture.ts'

test('a cut made beside packs the roots that stay alone, and its adoption gives them the first ranks', async () => {
  const world = await session(2)
  try {
    const { rt } = world
    assert.equal((await world.join(1)).refused, undefined)
    const roots = rt.layout.selectionRoots,
      joined = roots[2]
    // The opened source let go: its two roots hold their ranks until a cut is made beside.
    releaseWebgpuPlacements(rt, rt.context.draws[0])
    const running = rt.run.gpuSelection
    // A cut asked beside the running one, though no root joins: as a cut short of a node asks one.
    askNodeRoom(rt)
    assert.equal(startGrownCut(rt), false, 'made beside')
    await rt.growth?.making
    const ready = rt.growth!.ready!
    assert.equal(ready.roots, 1, 'packed over the root that stays alone')
    assert.equal(ready.map?.roots.of(2), 0, 'which takes the first rank at its adoption')
    const made = ready.cut,
      keep = made.keepPosesOf.bind(made)
    let heard: Renumbering | undefined
    made.keepPosesOf = (older, ranks) => {
      heard = ranks
      keep(older, ranks)
    }
    assert.ok(adoptGrownCut(rt), 'adopted')
    assert.equal(rt.run.gpuSelection, made)
    assert.notEqual(made, running)
    assert.deepEqual(roots, [joined], 'the roots let go out of the ranks')
    assert.equal(heard, ready.map?.roots, 'the poses of the running cut kept at their new ranks')
    assert.deepEqual(
      Array.from(rt.layout.worldUpdates.subarray(0, MATRIX_VALUES)),
      Array.from(Float32Array.from(joined.world.elements)),
      'its world at its rank',
    )
  } finally {
    await world.dispose()
  }
})

// No list of the layout keeps the roots the session opened with beside the ranks' own: one kept the
// transparent ones for the session's life, let go for good or not.
test('no list of the layout names an opened root a compaction let go', async () => {
  const glass = G.basicSurface({
    color: 0xff0000,
    side: G.DOUBLE_SIDE,
    transparent: true,
    opacity: 0.5,
  })
  const world = await session(2, undefined, glass)
  try {
    const { rt } = world
    assert.equal((await world.join(1)).refused, undefined)
    const opened = rt.layout.selectionRoots.filter((root) => rootBlended(root))
    assert.equal(opened.length, 2, 'opened blended')
    releaseWebgpuPlacements(rt, rt.context.draws[0])
    askNodeRoom(rt)
    startGrownCut(rt)
    await rt.growth?.making
    assert.ok(adoptGrownCut(rt), 'adopted')
    for (const [name, value] of Object.entries(rt.layout))
      if (Array.isArray(value))
        assert.ok(!opened.some((root) => (value as readonly unknown[]).includes(root)), name)
  } finally {
    await world.dispose()
  }
})

test('a cut a large session makes beside keeps the ranks of the few roots let go, and one of the device’s refusal lets them go', async () => {
  const world = await session(1)
  try {
    const { rt } = world,
      { layout } = rt
    await world.join(200)
    await world.join(1)
    releaseWebgpuPlacements(rt, rt.context.draws.at(-1)!)
    const roots = [...layout.selectionRoots]
    askNodeRoom(rt)
    startGrownCut(rt)
    await rt.growth?.making
    assert.equal(rt.growth!.ready!.map, undefined, 'no rank moves')
    assert.ok(adoptGrownCut(rt), 'adopted')
    assert.deepEqual(
      [layout.selectionRoots.length, layout.rootsLeft, layout.ranksEpoch],
      [202, 1, 0],
    )
    assert.deepEqual(layout.selectionRoots, roots)
    rt.growth!.refusedRoom = { pages: 1 << 20, bytes: 0 }
    askNodeRoom(rt)
    startGrownCut(rt)
    await rt.growth?.making
    assert.ok(adoptGrownCut(rt), 'adopted')
    assert.deepEqual(
      [layout.selectionRoots.length, layout.rootsLeft, layout.ranksEpoch],
      [201, 0, 1],
    )
  } finally {
    await world.dispose()
  }
})

test('one root let go whose pages weigh among those that stay leaves its rank at the next cut', async () => {
  const world = await session(1)
  try {
    const { rt } = world,
      { layout } = rt
    await world.join(200)
    await world.join(1)
    releaseWebgpuPlacements(rt, rt.context.draws.at(-1)!)
    const gone = layout.selectionRoots.find(({ left }) => left)!
    Object.assign(gone, { pages: Array.from({ length: 50 }, () => gone.pages[0]) })
    askNodeRoom(rt)
    startGrownCut(rt)
    await rt.growth?.making
    assert.ok(rt.growth!.ready!.map, 'the ranks move')
  } finally {
    await world.dispose()
  }
})

test('the root that comes after a batch far larger than the session is taken in place, no cut made for it', async () => {
  const world = await session(1)
  try {
    const { rt } = world
    await world.join(9000)
    if (startGrownCut(rt)) adoptGrownCut(rt)
    await rt.growth?.making
    startGrownCut(rt)
    adoptGrownCut(rt)
    const cut = rt.run.gpuSelection
    assert.equal(rt.layout.selectionRoots.length, 9001)
    await world.join(1)
    assert.equal(rt.growth?.making, undefined, 'no cut beside')
    startGrownCut(rt)
    adoptGrownCut(rt)
    assert.equal(rt.run.gpuSelection, cut)
    assert.equal(rt.layout.selectionRoots.length, 9002)
  } finally {
    await world.dispose()
  }
})

test('the roots let go outnumbering those that stay, and 64 at least, ask a cut beside, no root joining', async () => {
  const world = await session(1)
  try {
    const { rt } = world
    /** A source of `count` rows joined, then let go for good. */
    const joinAndLeave = async (count: number) => {
      assert.equal((await world.join(count)).refused, undefined)
      releaseWebgpuPlacements(rt, rt.context.draws.at(-1)!)
    }
    await joinAndLeave(63)
    assert.equal(rt.layout.rootsLeft, 63)
    assert.equal(startGrownCut(rt), false)
    assert.equal(rt.growth?.making, undefined, 'fewer than 64 let go: no cut asked')
    await joinAndLeave(1)
    assert.equal(startGrownCut(rt), false)
    assert.ok(rt.growth?.making, 'a cut asked beside the running one')
    await rt.growth.making
    assert.ok(adoptGrownCut(rt), 'adopted')
    assert.equal(rt.layout.selectionRoots.length, 1, 'the opened root alone')
    assert.equal(rt.layout.rootsLeft, 0)
    assert.equal(startGrownCut(rt), false)
    assert.equal(rt.growth.making, undefined, 'none asked again')
  } finally {
    await world.dispose()
  }
})

// A cut the device refused waits for more roots let go before one is asked again
// (`GrowthInFlight.refusedLeft`); one it made since lifts that wait.
test('a cut the device made lifts the wait a refused one left', async () => {
  const world = await session(1)
  try {
    const { rt } = world
    assert.equal((await world.join(64)).refused, undefined)
    // A cut beside refused at 64 roots let go, before.
    rt.growth!.refusedLeft = 64
    // One the device makes, asked as a cut short of a node asks one.
    askNodeRoom(rt)
    assert.equal(startGrownCut(rt), false, 'made beside')
    await rt.growth!.making
    assert.ok(adoptGrownCut(rt), 'adopted')
    releaseWebgpuPlacements(rt, rt.context.draws.at(-1)!)
    assert.equal(rt.layout.rootsLeft, 64)
    assert.equal(startGrownCut(rt), false)
    assert.ok(rt.growth!.making, 'a cut asked beside the running one')
    await rt.growth!.making
  } finally {
    await world.dispose()
  }
})

// The double of a world of 48 000 copies was past the tables' share, and its own size never asked:
// the roots that joined after waited for good, their objects gone from the image (#1606).
test('a cut the device refuses at twice its roots is made at their own size, and that room not asked again', async () => {
  const world = await session(1)
  try {
    const { rt } = world
    assert.equal((await world.join(64)).refused, undefined)
    const device = rt.gpu.device!,
      make = device.createBuffer.bind(device),
      asks: number[] = []
    // The device holds the roots' own size alone: every room before it is refused.
    let refusals = 3
    device.createBuffer = (asked) => {
      if (asked.label?.startsWith('Trillion3D DAG work')) {
        asks.push(asked.size)
        if (refusals-- > 0) throw new Error('GPU_CUT_TABLES_PAST_SHARE')
      }
      return make(asked)
    }
    const cut = async () => {
      asks.length = 0
      askNodeRoom(rt)
      assert.equal(startGrownCut(rt), false, 'made beside')
      await rt.growth!.making
      return rt.growth!.ready
    }
    assert.equal((await cut())?.roots, 65, 'every root in the cut')
    assert.equal(asks.length, 4, 'each room asked, the roots’ own last')
    assert.ok(asks[3] < asks[1], 'smaller than the double')
    const double = asks[1]
    assert.ok(adoptGrownCut(rt), 'adopted: they draw')
    assert.equal((await cut())?.roots, 65)
    assert.equal(asks.length, 1, 'the refused rooms not asked again')
    assert.ok(adoptGrownCut(rt), 'adopted')
    // Another content let go since: a cut made at its own size for good had no room for a join.
    rt.growth!.refusedRoom!.bytes = Infinity
    assert.equal((await cut())?.roots, 65)
    assert.equal(asks.length, 1, 'the double asked again, and given')
    assert.ok(asks[0] >= double, 'at twice the roots')
  } finally {
    await world.dispose()
  }
})

// After a refusal, roots let go one at a time ask no whole cut each: one is asked again once 64
// more are let go than the refused one was asked at.
test('a refused cut is asked again 64 roots let go later, not at each one', () => {
  const layout = { rootsLeft: 100, selectionRoots: { length: 120 } }
  const due = (refusedLeft?: number) => compactionDue({ layout, growth: { refusedLeft } } as never)
  assert.equal(due(), true, 'none refused: asked')
  assert.equal(due(99), false, 'one more let go since the refusal')
  assert.equal(due(37), false, '63 more')
  assert.equal(due(36), true, '64 more')
})

// The rule the content churn proof measures (`compactionRule`): its default is 64 and one per root
// that stays; another asks a cut at its own count, and the default put back asks as before.
test('the compaction asks a cut at the rule’s count, 64 and one per root kept by default', () => {
  const layout = { rootsLeft: 20, selectionRoots: { length: 30 } }
  const due = () => compactionDue({ layout, growth: {} } as never)
  assert.deepEqual(compactionRule, { leftMin: 64, perKept: 1 })
  assert.equal(due(), false, '20 let go, 10 kept: under 64')
  compactionRule.leftMin = 16
  try {
    assert.equal(due(), true, 'at least 16 and the 10 kept')
    compactionRule.perKept = 3
    assert.equal(due(), false, 'under three per root kept')
  } finally {
    Object.assign(compactionRule, { leftMin: 64, perKept: 1 })
  }
  assert.equal(due(), false, 'the default put back')
})

test('the roots’ offset rows, the streaming’s readbacks and the descents’ requests follow every compaction', async () => {
  const world = await session(1)
  try {
    const held = ranksHeldBy(world.rt.layout)
    for (const name of ['rootOffsets', 'readbacks', 'descentRequests'])
      assert.ok(held.includes(name), `${name} among ${held}`)
  } finally {
    await world.dispose()
  }
})
