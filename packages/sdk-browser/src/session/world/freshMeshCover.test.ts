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
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { webgpuPagesEngine } from '../../frame/backend/pages.ts'
import { createWebgpuPagesRuntime, type WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { pause } from '../../geometry/cluster/checked.ts'
import { engineWorld } from './engineWorld.fixture.ts'

/** A display frame's span, and the most frames a wait gives what it waits for. */
const FRAME_MS = 16
const MOST_FRAMES = 300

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
  const camera = new Camera('perspective')
  camera.position.set(0, 0.5, 4)
  camera.lookAt(0, 0, 0)
  const kept: { rt?: WebgpuPagesRuntime } = {}
  const world = engineWorld(t, undefined, BACKEND, {
    camera,
    given: {
      engine: (context) =>
        webgpuPagesEngine(context, (kept.rt = createWebgpuPagesRuntime(context))),
    },
  })
  const floor = object.mesh(geometry.box(4, 0.1, 4), material.meshStandard({ color: '#8a8f99' }))
  floor.position.y = -0.3
  world.scene.add(floor)
  assert.ok(await world.runtime.drawable(), 'a session runs')
  const frame = async () => {
    world.runtime.invalidate()
    world.runtime.render()
    await pause(FRAME_MS)
  }
  const until = async (done: () => boolean, what: string) => {
    for (let k = 0; k < MOST_FRAMES && !done(); k++) await frame()
    assert.ok(done(), `${what}, within ${MOST_FRAMES} frames`)
  }
  await until(() => world.draws(floor), 'the floor draws')
  const rt = kept.rt!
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
