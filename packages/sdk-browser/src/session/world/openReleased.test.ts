// A page needs no order with its world's opening: whatever it disposes, makes again on its own
// copied arrays or swaps between its meshes, at any stage of the opening, the session is handed no
// page that is gone, opens, and draws every mesh — and so does the next one. Where a mesh read again
// could wear a resource let go while its read awaited it — another mesh of the burst leaving it, or,
// before 257c226d3c, the first resource taking with it the refinement the mesh moved to —: the
// opening read a page gone (`HELD_PAGE_RELEASED`), failed, and every opening after it failed on the
// same page; the world stayed dead (#1286).
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import type { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Primitive } from '../../../../sdk-core/src/contracts/geometry.ts'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { served } from '../../geometry/streaming/served.ts'
import type { Batch } from './batches.ts'
import { Scene } from './scene.ts'
import { runtimeOf, sessionStandIn, type Open } from './runtime.fixture.ts'

/** A geometry made by hand on its own copy of `from`'s lists, as an editor makes one. */
const copied = (from: Geometry) =>
  geometry.createBuffer({
    position: new BufferAttribute(Float32Array.from(from.attributes.position.array), 3),
    normal: new BufferAttribute(Float32Array.from(from.attributes.normal.array), 3),
    index: new BufferAttribute(Uint32Array.from(from.index!.array), 1),
  })

/** Every page address of `primitives`: index pages and geometry pages. */
const urlsOf = (primitives: readonly Primitive[]) =>
  primitives.flatMap(({ pages }) => pages.flatMap((page) => [page.url, page.geometry!.url]))

/** The stages of an opening a page acts at: it waits for the device, its plan taken it waits for
 *  the session's code, the session reads its pages, the session opened before a frame seats. */
type Stage = 'device' | 'code' | 'pages' | 'opened'

/** A session stand-in that reads every page it is handed — those it opens on, as the engine's cover
 *  does, and those of each batch joining it — and lists each one gone; `at` is awaited at each
 *  stage of its opening. */
function readingOpen(at: (stage: Stage) => Promise<void> | undefined) {
  const gone: string[] = []
  let opens = 0
  const read = async (urls: readonly string[], each?: () => Promise<void>) => {
    for (const url of urls) {
      await served.read(url).catch(() => void gone.push(url))
      await each?.()
    }
  }
  const open = (async (_canvas: unknown, _options: unknown, source: { metadata: object }) => {
    const first = opens++ === 0
    if (first) await at('code')
    const urls = urlsOf((source.metadata as { primitives: Primitive[] }).primitives)
    let pages = 0
    await read(urls, async () => void (first && ++pages === 1 && (await at('pages'))))
    const { session } = sessionStandIn()
    return Object.assign(session, {
      growsInPlace: () => true,
      addPlacements: async (_batch: unknown, primitive: Primitive) =>
        void (await read(urlsOf([primitive]))),
      releasePlacements() {},
      sourceResident: () => true,
    })
  }) as unknown as Open
  return { open, gone, opens: () => opens }
}

/** The resources the scene's meshes are drawn from: each mesh's seat must hold a row, its
 *  resource live and every page of it served. Lists what is not. */
async function undrawn(scene: Scene) {
  const missing: string[] = []
  const link = scene._link!
  for (const mesh of scene.children as Mesh[]) {
    const seat = link.seat?.(mesh) as { batch: Batch; row: number } | null
    if (!seat) missing.push(`${mesh.name}: no row`)
    else if (seat.batch.cut.released) missing.push(`${mesh.name}: drawn from a resource let go`)
    else
      for (const url of seat.batch.cut.runtime.urls)
        await served.read(url).catch(() => void missing.push(`${mesh.name}: ${url} gone`))
  }
  return missing
}

/** How many primitives the world served pages for: one a cut, first or refined. */
function servedPrimitives() {
  const page = mock.method(served, 'page')
  return {
    count: () => new Set(page.mock.calls.map((call) => call.arguments[2])).size,
    restore: () => page.mock.restore(),
  }
}

/**
 * What the page does at a stage: three meshes pass their geometries round — each takes one already
 * read that another leaves, so whatever order they are read in, one takes a content whose last mesh
 * leaves it in the same burst —, three geometries are disposed and made again on their own copied
 * lists, and a mesh is taken out, its geometry disposed, and a mesh of a copy of it put in its place.
 */
function remake(scene: Scene, meshes: Mesh[]) {
  const [a, b, c, d, e, f, g] = meshes
  ;[a.geometry, b.geometry, c.geometry] = [b.geometry, c.geometry, a.geometry]
  for (const mesh of [d, e, f]) {
    const old = mesh.geometry
    mesh.geometry = copied(old)
    old.dispose()
  }
  scene.remove(g)
  const again = object.mesh(copied(g.geometry), g.material)
  again.name = g.name
  g.geometry.dispose()
  scene.add(again)
}

/** Seven meshes, each a sphere of its own size made by hand on its own copied lists, in `scene`. */
function sevenMeshes(scene: Scene) {
  const paint = material.meshStandard()
  const meshes = Array.from({ length: 7 }, (_, k) => {
    const mesh = object.mesh(copied(geometry.sphere(1 + k / 2, 24, 16)), paint)
    mesh.name = `mesh ${k}`
    mesh.position.set(3 * k, 0, 0)
    return mesh
  })
  for (const mesh of meshes) scene.add(mesh)
  return meshes
}

/** A world of seven meshes opened while the page remakes them at `stage` (`remake`), once the
 *  levels of every resource landed — a mesh read again then wears its refinement. */
async function openWhileRemaking(stage: Stage) {
  const failures: unknown[] = []
  const acted = createDeferred<void>()
  const scene = new Scene(() => Promise.reject(new Error('no loader')))
  const primitives = servedPrimitives()
  let meshes: Mesh[] = []
  const act = async () => {
    while (primitives.count() < 2 * meshes.length) await new Promise((r) => setTimeout(r, 2))
    remake(scene, meshes)
    acted.resolve()
  }
  const { open, gone, opens } = readingOpen((reached) => (reached === stage ? act() : undefined))
  // The device answers the scene's first resolution; the opening's once the page acted.
  let asked = 0
  const ready = () => {
    if (asked++ === 0 || stage !== 'device') return Promise.resolve()
    if (asked === 2) void act()
    return acted.promise
  }
  const opened = () => void (stage === 'opened' && act())
  const runtime = runtimeOf(
    scene,
    Promise.resolve(),
    (e) => failures.push(e),
    open,
    undefined,
    undefined,
    { ready, opened },
  )
  try {
    meshes = sevenMeshes(scene)
    await acted.promise
    // The session, then the next one the world opens.
    for (const session of ['first', 'next']) {
      if (session === 'next') runtime.renew('option')
      assert.ok(await runtime.drawable(), `${stage}: the ${session} session draws`)
      const opened = [failures.map(String), gone]
      assert.deepEqual(opened, [[], []], `${stage}: the ${session} opened on pages served`)
      assert.deepEqual(await undrawn(scene), [], `${stage}: every mesh drawn by the ${session}`)
    }
    assert.equal(opens(), 2)
  } finally {
    runtime.dispose()
    primitives.restore()
  }
}

const STAGES: Record<Stage, string> = {
  device: 'waits for the device',
  code: 'waits for the session',
  pages: 'reads its pages',
  opened: 'ends',
}
for (const [stage, when] of Object.entries(STAGES))
  test(`a page that passes round and makes again its geometries as the opening ${when}: no page handed is gone, every mesh drawn`, () =>
    openWhileRemaking(stage as Stage))
