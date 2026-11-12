// What the proofs of a chunk cut again share: a world of terrain chunks opened on a session
// stand-in that draws a joined row once told, lists every batch it holds and every source it let
// go, and the bytes the world holds its pages in (`served`).
import { mock } from 'node:test'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import '../../wasm/sdkWasm.fixture.ts'
import type { PlacementRows } from '../../placement/rows/rows.ts'
import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import { served } from '../../geometry/streaming/served.ts'
import type { Batch } from './batches.ts'
import { createWorldContents } from './contents.ts'
import type { ModelSession } from './models/modelJoin.ts'

/** The bytes the world holds pages in from now on (`served`), counted until `stop`: those of each
 *  address it gave, less those it released. */
export function heldPages() {
  const pages = mock.method(served, 'page'),
    releases = mock.method(served, 'release')
  const bytesOf = () => {
    const bytes = new Map<string, number>()
    for (const call of pages.mock.calls) bytes.set(call.result!.url, call.result!.bytes)
    return bytes
  }
  const released = () => new Set(releases.mock.calls.flatMap((call) => [...call.arguments[0]]))
  return {
    /** The bytes held now. */
    bytes() {
      const gone = released()
      let held = 0
      for (const [url, bytes] of bytesOf()) if (!gone.has(url)) held += bytes
      return held
    },
    /** The bytes of `urls`, held or not. */
    of: (urls: readonly string[]) => urls.reduce((sum, url) => sum + (bytesOf().get(url) ?? 0), 0),
    /** Whether every address of `urls` is held still. */
    holds: (urls: readonly string[]) => urls.every((url) => !released().has(url)),
    stop: () => (pages.mock.restore(), releases.mock.restore()),
  }
}

/** A world of `count` terrain chunks, opened on them; its session draws the rows it opened with,
 *  and a joined row once told (`resident`); every batch it holds is listed (`batches`), every
 *  source it let go too (`released`), `letGo` hearing each as it goes, and the rows of every row
 *  the world let go before its hand-over (`letGone`, `sourceLetGo`). */
export async function terrain(count: number, letGo: (source: Batch) => void = () => {}) {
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
  const released = new Set<Batch>()
  const letGone: PlacementRows[] = []
  const session: ModelSession = {
    growsInPlace: () => true,
    growPlacements() {},
    addPlacements: async (source) => void batches.add(source as Batch),
    releasePlacements: (source) => (letGo(source as Batch), void released.add(source as Batch)),
    sourceResident: (rows) => resident.has(rows),
    sourceLetGo: (rows) => void letGone.push(rows),
  }
  /** A frame: what was written resolved and seated, every mesh handed over to what draws. */
  const frame = async () => {
    await contents.resolve()
    contents.seat(session)
    contents.handOver(session)
  }
  return { contents, chunks, batches, resident, released, letGone, frame }
}

/** The batches `mesh` is drawn from now, among `batches`. */
export const drawnRows = (mesh: Mesh, batches: Iterable<Batch>) =>
  [...batches].filter((batch) => batch.rows?.live[batch.owners.indexOf(mesh)] === 1)

/** Their keys: what an assertion prints, never the batches and their rows. */
export const keysOf = (batches: readonly Batch[]) => batches.map((batch) => batch.key)

/** Raises `chunk`'s vertex `v` to `z`: its content changes, it is cut again. */
export function raise(chunk: Mesh, v: number, z: number) {
  const { position } = chunk.geometry.attributes
  position.setZ(v, z)
  position.needsUpdate = true
}
