// A cut made beside for a batch far larger than the session keeps an open's room past it
// (`grownCutStart.ts`, `grownCutCapacity`): the root that comes next joins in place, dense or not.
import test from 'node:test'
import assert from 'node:assert/strict'
import { session } from '../append/appendSession.fixture.ts'
import { dagRoots } from '../../session/engine/pagesEngine.fixture.ts'
import { rootPage } from '../../frame/backend/rootPages.fixture.ts'
import { startGrownCut } from './grownCutStart.ts'
import { adoptGrownCut } from '../webgpuGrownCut.ts'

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
    // A primitive of its own, of a few thousand pages, has its nodes and records there too.
    const page = rootPage('dense', [-1, -1, 0], [1, 1, 0]),
      dense = dagRoots(Array.from({ length: 2000 }, () => page))
    assert.ok(
      cut!.fitsRoots([{ ...rt.layout.selectionRoots[0], ...dense } as never]),
      'nor for a dense one',
    )
  } finally {
    await world.dispose()
  }
})
