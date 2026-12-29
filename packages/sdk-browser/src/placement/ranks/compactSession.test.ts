// A compaction of the session's ranks (`compactSession`): the roots let go for good dropped, the
// order kept, the layout's lists follow in place — the packed bases posted again, the instances
// indexed again, the worlds the host sent at their new ranks —, the catalogue leaves the records
// let go, every table that holds ranks hears the map, and the readers that keep what they read of
// the roots read them again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { session } from '../append/appendSession.fixture.ts'
import { releaseWebgpuPlacements } from '../append/webgpuRelease.ts'
import { pageAddress } from '../../geometry/rows/page/pageSlots.ts'
import { compactSession, compactionOf } from './compactSession.ts'
import { holdRanks, type RankMap } from './rankMap.ts'

test('the roots that stay take the first ranks, every list by rank following them in place', async () => {
  const world = await session(1)
  try {
    const { rt } = world
    const { layout, setup } = rt
    assert.equal((await world.join(1)).refused, undefined)
    const [opened, joined] = layout.selectionRoots
    releaseWebgpuPlacements(rt, rt.context.draws[0])
    assert.ok(opened.left && !joined.left)
    const roots = layout.selectionRoots,
      { ranksEpoch } = layout,
      sent = Array.from(layout.worldUpdates.subarray(16, 32))
    const heard: RankMap[] = []
    holdRanks(layout, 'heard', (map) => void heard.push(map))
    const map = compactionOf(rt, new Set([joined]))
    assert.deepEqual([map.roots.of(0), map.roots.of(1)], [-1, 0])
    compactSession(rt, map)
    assert.equal(heard[0], map, 'every table that holds ranks heard the map')
    assert.equal(layout.selectionRoots, roots, 'the same list')
    assert.deepEqual(layout.selectionRoots, [joined])
    assert.deepEqual(Array.from(layout.placement.baseOfRoot), [0], 'the packed bases posted again')
    assert.equal(layout.packedPages.length, joined.pages.length)
    const named: number[] = []
    layout.clusters.instances.eachPrimitive(
      pageAddress(joined.pages[0]),
      (page) => void named.push(page),
    )
    assert.deepEqual(named, [0], 'the instances indexed again: its page alone, at its new rank')
    assert.deepEqual(Array.from(layout.worldUpdates.subarray(0, 16)), sent, 'its world at its rank')
    assert.ok(!setup.allPages.some((rec) => rec.left), 'the catalogue without the records let go')
    assert.ok(![...setup.byUrl.values()].flat().some((rec) => rec.left), 'nor its requests')
    assert.equal(layout.ranksEpoch, ranksEpoch + 1, 'the readers of the roots read them again')
  } finally {
    world.dispose()
  }
})
