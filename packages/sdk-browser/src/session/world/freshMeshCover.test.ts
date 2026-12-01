// A mesh made by code joins a running session with its cover packed in root pages
// (`../../geometry/runtime/runtimeCover.ts`, `PageRec.rootUnit`): the catalogue's census counts one
// streaming page a root page, the root region a grain each (`../../frame/prepare/rootCover.ts`,
// `rootRegionOf`). Let go with its last mesh (`../../placement/append/webgpuRelease.ts`), it gives
// them all back: the cover, the root pages, the census and the region stand as before its add, add
// after add. The engine's own session over the mock device (`engineWorld`). Mutants: the census
// forgets no page of a root page (`forgetPageSlots`) — the region stays two grains of 18 KB, where
// it stood at one of 372 bytes —; the pool's unit rule blind to the packing — 15 pages of a cover
// in 15 root pages, where one.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { freshMeshSession } from './freshMesh.fixture.ts'

/** What the session holds of root pages: its cover and root addresses, the streaming pages its
 *  census counts, the root region it asks, and the grains its pool lays out. */
function rootsHeld(rt: WebgpuPagesRuntime) {
  const { setup } = rt
  return {
    cover: setup.coverUrls.size,
    roots: setup.rootUrls.size,
    listed: setup.bootstrap.length,
    units: setup.census.unitWidths.size,
    region: { ...setup.rootRegion },
    grains: setup.geometryShape.rootPages,
  }
}

test('a mesh made by code joined with its cover in root pages and let go leaves the root region and its counts as they stood', async (t) => {
  const { world, rt, until } = await freshMeshSession(t)
  // A sphere whose cover is a root page of its coarsest levels, and one cut on one level, every
  // cluster a root, filling several.
  const shapes = [
    () => object.mesh(geometry.sphere(0.5, 64, 32), material.meshStandard()),
    () =>
      object.mesh(
        geometry.sphere(0.5, 64, 32),
        material.meshStandard({ transparent: true, opacity: 0.5 }),
      ),
  ]
  for (const [at, made] of shapes.entries()) {
    const before = rootsHeld(rt)
    const draws = rt.context.draws.length
    const mesh = made()
    world.scene.add(mesh)
    await until(() => world.draws(mesh), `mesh ${at} draws`)
    const pages = world.seatOf(mesh)!.batch.cut.runtime.primitive.pages.length
    const joined = rootsHeld(rt)
    const packed = joined.region.most - before.region.most
    assert.ok(joined.cover > before.cover, `mesh ${at}: its cover held`)
    assert.ok(
      packed >= 1 && packed < Math.max(2, (joined.cover - before.cover) / 4),
      `mesh ${at}: ${joined.cover - before.cover} pages of its cover in ${packed} root pages`,
    )
    assert.ok(joined.cover - before.cover <= pages)
    world.scene.remove(mesh)
    await until(() => rt.context.draws.length === draws, `mesh ${at} let go`)
    assert.deepEqual(rootsHeld(rt), before, `mesh ${at}: the root region as it stood`)
  }
})
