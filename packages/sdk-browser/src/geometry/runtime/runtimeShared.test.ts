import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { drawnTriangles } from '../../../../sdk-core/src/world/geometry/drawn.ts'
import '../../wasm/sdkWasm.fixture.ts'
import { cutDrawnTriangles, cutShareOf, sharesCut } from './runtimeCut.ts'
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
  assert.ok(sharesCut(drawn, true, false))
  const alone = said(await cutDrawnTriangles(drawn, true, false, true))
  const leader = await cutShareOf(drawn, true)
  assert.ok(leader, 'the module has the shared cut entries: build it again (pnpm run build:wasm)')
  const channels = [new MessageChannel(), new MessageChannel()]
  const helping = channels.map(async ({ port2 }) =>
    helpSharedCut(async (source) => (await cutShareOf(unpackDrawn(source).drawn, true))!, port2),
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
  const climb = (await cutShareOf(drawn, true))!
  assert.ok(climb.plan() > 0)
  await assert.rejects(climb.finish())
  climb.drop()
  const dropped = (await cutShareOf(drawn, true))!
  dropped.drop()
  dropped.drop()
})

/** A flat grid of `n` × `n` quads, two triangles each, facing up. */
function gridDrawn(n: number) {
  const row = n + 1
  const positions = new Float32Array(row * row * 3)
  const normals = new Float32Array(positions.length)
  for (let v = 0; v < row * row; v++) {
    positions.set([v % row, 0, Math.floor(v / row)], v * 3)
    normals[v * 3 + 1] = 1
  }
  const indices = new Uint32Array(n * n * 6)
  for (let q = 0; q < n * n; q++) {
    const a = Math.floor(q / n) * row + (q % n)
    indices.set([a, a + row, a + 1, a + 1, a + row, a + row + 1], q * 6)
  }
  return { positions, normals, uvs: null, colors: null, indices }
}

// A large static surface cut in one level — a sea its waves carry (`cutContent.ts`, `refinable`) —
// ran on one worker, its level 0 partition 1.3 to 2 s alone (#1677). Its spatial parts are now its
// one level's groups, each clustered by the worker dealt it.
test('a large cut in one level is spread over its helpers and is the cut of one worker, to the bit', async () => {
  const drawn = gridDrawn(182)
  const triangles = drawn.indices.length / 3
  assert.ok(triangles > 2 * 32_768, 'three spatial parts')
  assert.ok(sharesCut(drawn, true, false))
  const alone = await cutDrawnTriangles(drawn, true, false, false)
  const leader = (await cutShareOf(drawn, false))!
  let helped = 0
  const channels = [new MessageChannel(), new MessageChannel()]
  const helping = channels.map(async ({ port2 }) =>
    helpSharedCut(async (source) => {
      const climb = (await cutShareOf(unpackDrawn(source).drawn, false))!
      return { ...climb, reduce: (group: number) => (helped++, climb.reduce(group)) }
    }, port2),
  )
  const ports = channels.map(({ port1 }) => port1)
  handSource(ports, packDrawn(drawn, false, false))
  // The helpers begun and joined before the leader deals the parts.
  await new Promise((resolve) => setTimeout(resolve, 100))
  const shared = await leadSharedCut(leader, ports)
  await Promise.all(helping)
  assert.ok(helped > 0, 'a helper clustered a part')
  assert.equal(said(shared), said(alone))
  const cut = shared.pages.reduce((sum, page) => sum + page.index.length / 3, 0)
  assert.equal(cut, triangles, 'every triangle, once')
})
