// A geometry whose pages are gone while the world's session opens — let go with it — is dropped
// from what the opening waits for, left out and said by name (`content-refused`): the session opens
// and draws the rest, and a mesh added later draws. Where one such page failed the whole opening,
// and every opening after it on the same page: the world stayed dead, the meshes added later never
// drawn (#1286). The engine's own opening on the mock device (`openMeasuredWorld`), not a stand-in.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Page } from '../../../../sdk-core/src/contracts/geometry.ts'
import { served } from '../../geometry/streaming/served.ts'
import { engineWorld } from './engineWorld.fixture.ts'

/**
 * A world of three boxes on the engine's own session over the mock device, whose first opening
 * finds the pages of its first geometry gone — let go as the opening reads the scene
 * (`HELD_PAGE_RELEASED`): what each opening failed with, every geometry the session left out
 * (`content-refused`), and the pages that went.
 */
function goneAtOpening(t: TestContext) {
  const gone = { pages: [] as Page[], opens: 0 }
  const world = engineWorld(t, (source) => {
    if (gone.opens++ > 0) return
    const [first] = source.metadata.primitives
    gone.pages = first.pages
    served.release(first.pages.flatMap((page) => [page.url, page.geometry!.url]))
  })
  const paint = material.meshStandard()
  for (const size of [1, 2, 3]) world.scene.add(object.mesh(geometry.box(size, size, size), paint))
  return { ...world, paint, gone }
}

/** The meshes of `world`'s scene that do not draw with every page of theirs resident, after up to
 *  twenty frames; each is named by whether its pages went (`gone`). */
async function undrawn({ scene, runtime, seatOf, draws, gone }: ReturnType<typeof goneAtOpening>) {
  const meshes = scene.children as Mesh[]
  for (let frame = 0; frame < 20 && !meshes.every(draws); frame++) {
    await runtime.drawable()
    runtime.render()
    await new Promise((settle) => setTimeout(settle, 5))
  }
  const went = (mesh: Mesh) => seatOf(mesh)?.batch.cut.runtime.primitive.pages === gone.pages
  return meshes.filter((mesh) => !draws(mesh)).map((mesh) => (went(mesh) ? 'gone' : 'kept'))
}

test('a geometry whose pages are gone at the opening is left out and said: the session opens and draws the rest', async (t) => {
  const world = goneAtOpening(t)
  const { runtime, said } = world
  assert.ok(await runtime.drawable(), 'a session draws')
  assert.deepEqual(said.failed, [], 'it opened')
  assert.equal(said.refused.length, 1, `the geometry left out said once: ${said.refused}`)
  assert.match(said.refused[0], /^the geometry of root page held:\d+.*HELD_PAGE_RELEASED/)
  assert.deepEqual(await undrawn(world), ['gone'], 'every other mesh draws')
  assert.equal(world.gone.opens, 1)
})

test('a world whose opening met a geometry gone is not left dead: a mesh added later draws', async (t) => {
  const world = goneAtOpening(t)
  const { scene, runtime, paint, said } = world
  await runtime.drawable()
  const later = object.mesh(geometry.sphere(1, 12, 8), paint)
  scene.add(later)
  await runtime.drawable()
  assert.ok(runtime.explorer, `a session is open: ${said.failed}`)
  const left = await undrawn(world)
  assert.ok(!left.includes('kept'), `the mesh added later draws, and every mesh kept: ${left}`)
})
