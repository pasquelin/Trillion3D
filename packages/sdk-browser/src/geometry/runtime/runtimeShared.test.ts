import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { drawnTriangles } from '../../../../sdk-core/src/world/geometry/drawn.ts'
import '../../wasm/sdkWasm.fixture.ts'
import { cutDrawnTriangles, cutShareOf, sharesLevels } from './runtimeCut.ts'
import { packDrawn, unpackDrawn } from './runtimePack.ts'
import { handSource, helpSharedCut, leadSharedCut } from '../work/sharedCut.ts'
import type { PageCutPayload } from '../../../../sdk-core/src/page/taskContracts.ts'

// A static surface's cut shared by the page workers (`cut_share_*`, `geometry-rust/src/wasm/shared.rs`)
// is the cut one worker makes (`runtime_cut`), to the bit: every page's bytes, every group, the
// culling hierarchy and the roots (#1677). Here the climbs share one module: each its own handle.

/** Everything a cut says but its views' buffers: every page's bytes and descriptor, its groups,
 *  its culling hierarchy and its roots. */
const said = ({ pages, groups, culling, roots }: PageCutPayload) =>
  JSON.stringify({
    pages: pages.map(({ index, geometry, ...page }) => ({
      ...page,
      index: Array.from(index),
      geometry: Array.from(geometry),
    })),
    groups,
    culling: Array.from(culling),
    roots: roots && {
      ...roots,
      drawn: Object.fromEntries(
        Object.entries(roots.drawn).map(([key, values]) => [key, values && Array.from(values)]),
      ),
    },
  })

test('a cut shared by a leader and its helpers is the cut of one worker, to the bit', async () => {
  const drawn = drawnTriangles(geometry.sphere(1, 96, 48), 'triangles')!
  assert.ok(sharesLevels(drawn, true, false, true))
  const alone = said(await cutDrawnTriangles(drawn, true, false, true))
  const leader = await cutShareOf(drawn)
  assert.ok(leader, 'the module has the shared cut entries: build it again (pnpm run build:wasm)')
  const channels = [new MessageChannel(), new MessageChannel()]
  const helping = channels.map(async ({ port2 }) =>
    helpSharedCut(async (source) => (await cutShareOf(unpackDrawn(source).drawn))!, port2),
  )
  handSource(
    channels.map(({ port1 }) => port1),
    packDrawn(drawn, false, true),
  )
  const shared = await leadSharedCut(
    leader,
    channels.map(({ port1 }) => port1),
  )
  await Promise.all(helping)
  assert.equal(said(shared), alone)
})

test('a climb let go unfinished, or finished before it climbed, frees its handle once', async () => {
  const drawn = drawnTriangles(geometry.sphere(1, 32, 16), 'triangles')!
  const climb = (await cutShareOf(drawn))!
  assert.ok(climb.plan() > 0)
  await assert.rejects(climb.finish())
  climb.drop()
  const dropped = (await cutShareOf(drawn))!
  dropped.drop()
  dropped.drop()
})
