// A compiled world read whole as a world reads it (`loadModel`) and placed as a world places it
// (`WorldModels.place`), its cells followed by the session's per-frame step
// (`createPartitionFrame`) on an engine stand-in that grows its rows in place (`growPlacements`),
// as the engine does; its cell records read from disk as the runtime reads them (`cellRecords`).
import { composeStandIn } from '../../packages/sdk-browser/src/geometry/partition/composeStandIn.fixture.ts'
import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Engine } from '../../packages/sdk-browser/src/session/engine/types.ts'
import { hostFramingCamera } from '../../packages/sdk-browser/src/scene/host/scan/graphObjects.ts'
import type { PlacementRows } from '../../packages/sdk-browser/src/placement/rows/rows.ts'
import { createPageCache } from '../../packages/sdk-browser/src/geometry/streaming/pageCache.ts'
import { createPageStreamer } from '../../packages/sdk-browser/src/geometry/streaming/pageStreamer.ts'
import type { LoadedModel } from '../../packages/sdk-browser/src/session/world/models/loadedModel.ts'
import { loadModel } from '../../packages/sdk-browser/src/session/world/models/modelLoad.ts'
import { createWorldModels } from '../../packages/sdk-browser/src/session/world/models/models.ts'
import { createWorldRanks } from '../../packages/sdk-browser/src/session/world/ranks.ts'
import { primePartitions } from '../../packages/sdk-browser/src/scene/drive/partitionFrame.ts'
import { frameOn } from '../../packages/sdk-browser/src/scene/drive/partitionFrame.fixture.ts'
import { readCellPage } from '../../packages/sdk-core/src/scene/core/tablePartition.ts'
import { DEFAULT_PARTITION_LOADING_RANGE } from '../../packages/sdk-core/src/contracts/compilerAbi.ts'
import { resolveWorldStreaming } from '../../packages/sdk-core/src/contracts/worldStreamingOptions.ts'
import { compiled, machine, type world } from './world-partition.fixture.ts'
import { readJson } from '../../scripts/git/repository-files.ts'

/** The session's streaming settings but for the cells loading at once: sixty-four, not four
 *  (`maxLoadingCells`), so that a world's worth of cells settles in a few dozen frames, not a
 *  thousand. */
export const loadingMany = () => ({ ...resolveWorldStreaming(), maxLoadingCells: 64 })

/** `gltf` compiled under a folder of its own named from `prefix`, served and read whole. */
export async function served(t: TestContext, prefix: string, gltf: ReturnType<typeof world>) {
  const root = await mkdtemp(join(tmpdir(), prefix))
  t.after(() => rm(root, { recursive: true, force: true }))
  const pointer = await compiled(root, gltf)
  machine(t, pointer)
  return loadModel(pointer.href, {
    scope: 'full',
    pageCache: createPageCache(),
  })
}

/** `model` placed in a world's models as a world places it before its session primes a cell
 *  (`WorldModels.place`): its cells read their core parents where it poses them — a page's move of
 *  its node is its own, never its file's graph's —; `models`, what its world's poses write it by.
 *  Then its cells, their streamer and a 60°, 300 m camera at `eye`, the cells within its reach
 *  primed as a session opened now primes them. */
export async function primed(model: LoadedModel, eye: readonly number[]) {
  const models = createWorldModels(createWorldRanks())
  assert.equal(models.place(model), undefined, 'the world places the model')
  const [cells] = model.record.scene.partitions
  const streamer = createPageStreamer(cells.pages, model.record.base, { cache: createPageCache() })
  const camera = hostFramingCamera(60, 16 / 9, 0.1, 300)
  camera.position.set(eye[0], eye[1], eye[2])
  camera.updateMatrixWorld()
  await primePartitions([cells], camera, streamer, true)
  return { cells, streamer, camera, models }
}

/** The engine stand-in: the rows it draws, those of its open, each grown one in their place. */
function standIn(opened: Iterable<PlacementRows>) {
  const drawn = new Set(opened)
  const counts = { grown: 0 }
  const backend = {
    worldCells: () => undefined,
    // A session past its first image: no cell is weighed as a load blocked on slow streaming.
    initialLoad: () => false,
    updatePlacements() {},
    composePlacements: composeStandIn(),
    growsInPlace: () => true,
    growPlacements(from: PlacementRows, to: PlacementRows) {
      counts.grown++
      if (drawn.delete(from)) drawn.add(to)
    },
  } as Partial<Engine> as Engine
  return { backend, drawn, counts }
}

/**
 * `model`'s cells followed from a 60°, 300 m camera at `eye`, as a session opened now on them: it
 * draws the rows of every host mesh the cells place. `settle` draws frames until the view is
 * complete.
 */
export async function followed(model: LoadedModel, eye: readonly number[]) {
  const { cells, streamer, camera, models } = await primed(model, eye)
  // The engine opens on the rows primed.
  const atOpen = [...model.record.scene.associations.values()].flatMap(({ placements }) =>
    placements ? [placements] : [],
  )
  const engine = standIn(atOpen)
  const renewed = { count: 0 }
  const frame = frameOn([cells], {
    streamer,
    camera,
    engine: engine.backend,
    renew: () => void renewed.count++,
    budget: { admits: () => true, spend() {} },
    streaming: loadingMany,
  })!
  // Once the first image is shown the cells load a few at a time (`maxLoadingCells`): the frames
  // run until the partition asks for no more.
  const settle = async () => {
    for (let step = 0; step < 4096; step++) {
      frame()
      if (!(await frame.pending())) break
    }
    return cells.stats()
  }
  return { cells, camera, engine, renewed, settle, models }
}

/** Asserts every node of `cells` within the main grid's loading range of `camera`, on the ground,
 *  has a live row, at its compiled
 *  translation taken by `place` to where the page moved it, in rows the engine draws; returns how
 *  many there are. */
export async function assertNoneMissing(
  {
    cells,
    camera,
    engine,
  }: Pick<Awaited<ReturnType<typeof followed>>, 'cells' | 'camera'> & {
    engine: { drawn: Iterable<PlacementRows> }
  },
  place: (translation: readonly number[]) => readonly number[] = (translation) => translation,
) {
  const key = (x: number, z: number) => `${Math.round(x * 1e3)},${Math.round(z * 1e3)}`
  const drawn = new Set<string>()
  for (const rows of engine.drawn)
    for (let row = 0; row < rows.capacity; row++)
      if (rows.live[row]) drawn.add(key(rows.matrices[row * 16 + 12], rows.matrices[row * 16 + 14]))
  // The job names no grid (`compiled`): the main grid loads within its default range.
  const eye = camera.position,
    reach = DEFAULT_PARTITION_LOADING_RANGE
  let near = 0
  for (const { url } of await cellRecords(cells.pages)) {
    const body = readJson(fileURLToPath(url))
    for (const { translation } of body.nodes) {
      const [x, y, z] = place(translation)
      if (Math.hypot(x - eye.x, z - eye.z) > reach) continue
      near++
      assert.ok(drawn.has(key(x, z)), `the node at ${[x, y, z]} is drawn`)
    }
  }
  return near
}

/** Every cell record under the index pages among `files` — the files a partition's index names
 *  (`cells.pages`): its root's pages, the pages it opened, their cells —, once each, its address
 *  made whole: read from disk page by page as the runtime reads them (`readCellPage`). */
async function cellRecords(
  files: readonly { url: string }[],
): Promise<{ url: string; bytes: number; meshPages: readonly string[] }[]> {
  const pages = files.filter(({ url }) => url.includes('/scene-page-'))
  const lists = await Promise.all(
    pages.map(async ({ url }) => {
      const body = readCellPage(await readFile(fileURLToPath(url)), url)
      const whole = (name: string) => new URL(name, url).href
      if (body.pages) return cellRecords(body.pages.map(({ page }) => ({ url: whole(page.url) })))
      return body.cells.map((cell) => ({ ...cell, url: whole(cell.url) }))
    }),
  )
  return [...new Map(lists.flat().map((cell) => [cell.url, cell])).values()]
}
