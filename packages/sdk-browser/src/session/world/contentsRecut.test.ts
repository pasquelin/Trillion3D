// A static mesh whose vertices are written is cut again: new pages, a new resource, a new batch.
// The editor's terrain chunk under a stroke, or forty-three of them at once under its Mirror tool,
// keeps its old pages on screen until the session draws the new ones with every page resident —
// then the coarser levels its cut is refined into, the same way — and is drawn once in every
// frame, never nowhere (`seats.ts`, `handOver`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import '../../wasm/sdkWasm.fixture.ts'
import type { PlacementRows } from '../../placement/rows/rows.ts'
import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import type { Batch } from './batches.ts'
import { createWorldContents } from './contents.ts'
import type { ModelSession } from './models/modelJoin.ts'

/** A world of `count` terrain chunks, opened on them; its session draws the rows it opened with,
 *  and a joined row once told (`resident`); every batch it holds is listed (`batches`). */
async function terrain(count: number) {
  const scene = object.group()
  const paint = material.meshStandard()
  const chunks = Array.from({ length: count }, (_, k) => {
    const chunk = object.mesh(geometry.plane(4, 4, 20, 20), paint)
    chunk.position.set((k % 8) * 4, 0, Math.floor(k / 8) * 4)
    scene.add(chunk)
    return chunk
  })
  const contents = createWorldContents(scene, createWorldNotices())
  // A refined cut reads its meshes again, as the runtime asks (`runtime.ts`).
  contents.cuts.reread = (mesh) => contents.stale(mesh)
  contents.changed(scene)
  await contents.resolve()
  contents.seat()
  const batches = new Set<Batch>(contents.plan().batches)
  const resident = new Set<PlacementRows>([...batches].map((batch) => batch.rows!))
  const session: ModelSession = {
    growsInPlace: () => true,
    growPlacements() {},
    addPlacements: async (source) => void batches.add(source as Batch),
    sourceResident: (rows) => resident.has(rows),
  }
  /** A frame: what was written resolved and seated, every mesh handed over to what draws. */
  const frame = async () => {
    await contents.resolve()
    contents.seat(session)
    contents.handOver(session)
  }
  return { contents, chunks, batches, resident, frame }
}

/** The batches `mesh` is drawn from now, among `batches`. */
const drawnRows = (mesh: Mesh, batches: Iterable<Batch>) =>
  [...batches].filter((batch) => batch.rows?.live[batch.owners.indexOf(mesh)] === 1)

/** Their keys: what an assertion prints, never the batches and their rows. */
const keysOf = (batches: readonly Batch[]) => batches.map((batch) => batch.key)

/** Raises `chunk`'s vertex `v` to `z`: its content changes, it is cut again. */
function raise(chunk: Mesh, v: number, z: number) {
  const { position } = chunk.geometry.attributes
  position.setZ(v, z)
  position.needsUpdate = true
}

test('a chunk cut again is drawn from its old pages until its new ones are resident', async () => {
  const world = await terrain(1)
  const [chunk] = world.chunks
  const held = world.contents.seats.get(chunk)!
  raise(chunk, 40, 0.5)
  world.contents.stale(chunk)
  for (let frame = 0; frame < 4; frame++) {
    await world.frame()
    assert.ok(world.contents.seats.get(chunk) === held, `frame ${frame}: its old row`)
    const drawn = keysOf(drawnRows(chunk, world.batches))
    assert.deepEqual(drawn, [held.batch.key], `frame ${frame}: once`)
  }
  const recut = [...world.batches].find((batch) => batch !== held.batch && batch.wearers.has(chunk))
  assert.ok(recut, 'its new resource joined the session')
  assert.ok(recut.cut !== held.batch.cut, 'cut again')
  world.resident.add(recut.rows!)
  await world.frame()
  const drawn = keysOf(drawnRows(chunk, world.batches))
  assert.deepEqual(drawn, [recut.key], 'its new row, the old parked with it')
  world.contents.cuts.dispose()
})

test("forty-three chunks cut again at once each draw in every frame, until their levels' cut", async () => {
  const world = await terrain(43)
  world.chunks.forEach((chunk, k) => (raise(chunk, k + 10, 0.5), world.contents.stale(chunk)))
  for (let frame = 0; frame < 30; frame++) {
    await world.frame()
    for (const chunk of world.chunks) {
      const drawn = drawnRows(chunk, world.batches)
      assert.equal(drawn.length, 1, `frame ${frame}: drawn once`)
      assert.ok(world.resident.has(drawn[0].rows!), `frame ${frame}: from resident pages`)
    }
    // The session makes the pages it joined resident a few chunks a frame, out of order, and all
    // of them from frame 20 on.
    const waiting = [...world.batches].filter((b) => b.rows && !world.resident.has(b.rows))
    for (const batch of waiting.filter((_, k) => frame >= 20 || (k * 7 + frame) % 5 === 0))
      world.resident.add(batch.rows!)
    // Once the first cuts drew, each is refined into its levels: read again and moved once more.
    if (frame === 10) await world.contents.cuts.refined()
  }
  const cuts = new Set(world.chunks.map((chunk) => world.contents.seats.get(chunk)!.batch.cut))
  assert.equal(cuts.size, 43, 'each drawn from its own new resource')
  for (const cut of cuts) assert.match(cut.key, /\/levels$/, 'refined into its levels')
  world.contents.cuts.dispose()
})
