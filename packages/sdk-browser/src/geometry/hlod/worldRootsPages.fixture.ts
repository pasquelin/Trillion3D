import { CHAIN_ACTOR, type WorldRoots } from '../../../../sdk-core/src/manifest/worldRoots.ts'
import type { WorldRootsCluster } from '../../../../sdk-core/src/manifest/worldRootsDag.fixture.ts'
import type { ClusterGroup } from '../../../../sdk-core/src/contracts/geometry.ts'
import {
  encodeWorldRoots,
  noObjects,
  noRows,
  type WorldRootsSpec,
} from '../../../../sdk-core/src/manifest/worldRootsRecords.fixture.ts'
import { readWorldRoots } from '../../../../sdk-core/src/manifest/worldRootsTable.ts'
import { WORLD_ROOTS_VERSION } from '../../../../sdk-core/src/contracts/writtenFormats.ts'
import { encodePage } from '../codec/encodePage.fixture.ts'
import { inCullingOrder } from './worldCulling.fixture.ts'

/** One world page as the cook writes it, a geometry page: a triangle of three vertices, `x`
 *  its offset, with its facts (`WorldRootsPageFacts`). */
export function worldPage(x: number) {
  const array = Float32Array.of(x, 0, 0, x + 1, 0, 0, x, 1, 0)
  // The world DAG records the page's counts alone: its box (`min`, `max`) the page carries.
  const { data, vertexCount, indexCount, flags, uncompressedBytes, residentBytes } = encodePage(
    [0, 1, 2],
    { POSITION: { itemSize: 3, array } },
  )
  // Each page lies at the start of its streaming page's place in the pool.
  const facts = {
    ...{ bytes: data.byteLength, residentBytes, residentOffset: 0 },
    ...{ vertexCount, indexCount, flags, uncompressedBytes },
  }
  return { bytes: data as Uint8Array, facts }
}

/** `bundles`, each a list of pages, laid end to end in one binary, bundle after bundle, each
 *  needing `dependencies(at)`: the binary and its bundles, each digest named by `sha256`. */
export function packBundles(
  bundles: readonly (readonly Uint8Array[])[],
  sha256: (bytes: Uint8Array) => string,
  dependencies: (at: number) => number[] = () => [],
) {
  const all = bundles.flat()
  const bin = new Uint8Array(all.reduce((sum, page) => sum + page.byteLength, 0))
  let offset = 0
  const records = bundles.map((pages, at) => {
    const from = offset
    for (const page of pages) bin.set(page, (offset += page.byteLength) - page.byteLength)
    const bytes = bin.subarray(from, offset)
    return {
      offset: from,
      bytes: bytes.byteLength,
      sha256: sha256(bytes),
      count: pages.length,
      dependencies: dependencies(at),
    }
  })
  return { bin, bundles: records }
}

/** The world's HLOD 0 cells. */
const CELLS = 3

/** A chain of `count` HLOD 0 cells along x, one unit each, on the first HLOD grid, every one a top
 *  cell whose actor is built: always loaded (`WorldRoots.chain`). */
export function flatChain(count: number): WorldRoots['chain'] {
  const bounds = Float64Array.from({ length: 6 * count }, (_, at) => {
    const [cell, k] = [Math.floor(at / 6), at % 6]
    return k === 0 ? cell : k === 3 ? cell + 1 : k < 3 ? -1 : 1
  })
  return {
    parent: new Int32Array(count).fill(-1),
    level: new Uint8Array(count),
    actorLevel: new Uint16Array(count).fill(1),
    grid: new Uint16Array(count).fill(1),
    rung: new Uint8Array(count),
    actor: new Uint8Array(count).fill(CHAIN_ACTOR.built),
    bounds,
    content: bounds.slice(),
  }
}
/** The bundle holding HLOD 0 cell `cell`'s HLOD 1 root: cell 2's lies first in the binary. */
const rootBundle = (cell: number) => (cell + 1) % CELLS
/** The bundle holding cell `cell`'s level 0 page, behind every root: its own, as the cook writes
 *  it, or the one of the three cells. */
const childBundle = (cell: number, apart: boolean) => (apart ? CELLS + cell : CELLS)

/**
 * The world HLOD of three HLOD 0 cells over four bundles: bundles 1, 2 and 0 hold the HLOD 1 roots
 * of cells 0, 1 and 2, one page each; bundle 3 the three cells' level 0 pages, needing every root.
 * Cells 0 and 1 hold bundle 3 besides their root's, cell 2 its root's alone. Where `apart`, each
 * cell's level 0 page lies in a bundle of its own, needing its root's alone, as the cook writes a
 * world and the cut reads its actors: the binary is the same. `sha256` names each
 * bundle's digest, `table.payload` the binary. `spec` states it plainly, `bytes` are its records
 * (`world-roots.table`) and `table` reads them.
 */
export function worldRootsFixture(
  sha256: (bytes: Uint8Array) => string = () => '0',
  apart = false,
) {
  const children = apart ? [[3], [4], [5]] : [[3, 4, 5]]
  const pages = [[0], [1], [2], ...children].map((xs) => xs.map((x) => worldPage(x).bytes))
  const needs = (at: number) => (at < CELLS ? [] : apart ? [rootBundle(at - CELLS)] : [0, 1, 2])
  const { bin, bundles } = packBundles(pages, sha256, needs)
  const spec: WorldRootsSpec = {
    version: WORLD_ROOTS_VERSION,
    payload: { url: 'world-roots.bin', sha256: sha256(bin), bytes: bin.byteLength },
    bundles,
    pages: pages.flatMap((list, bundle) =>
      list.map((page, k) => ({
        bundle,
        offset: k * page.byteLength,
        bytes: page.byteLength,
        level: bundle < CELLS ? 1 : 0,
        lodError: bundle < CELLS ? 1 : 0,
      })),
    ),
    hlod: [[1, childBundle(0, apart)], [2, childBundle(1, apart)], [0]],
    chain: flatChain(CELLS),
    rows: noRows(CELLS),
    objects: noObjects(CELLS),
    worldActors: [],
  }
  const bytes = encodeWorldRoots(spec)
  return { spec, bytes, table: readWorldRoots(bytes), bin }
}

/** A world cluster (`WorldRootsCluster`) with the test-only `units`: the leaf unit span it
 *  covers, so a coverage check can run. */
type WorldRootsCookedCluster = WorldRootsCluster & { units: [number, number] }

/**
 * The world HLOD of three HLOD 0 cells along x, one unit each, as the cook publishes it
 * (`world-roots.dag`): per cell, its HLOD 1 merged from the cell's level 0 geometry
 * (`chain/builds.rs`) — a level 0 cluster at error 0, its page in the cell's second bundle, and the
 * root replacing it at level 1, its page alone in the cell's first (`worldRootsFixture`, `apart`) —, every
 * error the build's own — or, `merged`, built without a cluster DAG: both roots, in no group. `units` spans the leaf unit each cluster covers, so a coverage check can
 * read it.
 */
export function worldRootsDag(merged = false) {
  const leaves = CELLS,
    e1 = 0.05
  const clusters: WorldRootsCookedCluster[] = []
  const groups: ClusterGroup[] = []
  const box = (u: number) => ({ min: [u, -0.25, -0.25], max: [u + 1, 0.25, 0.25] })
  const sphere = (u: number) => [u + 0.5, 0, 0, 0.5]
  const layer = { material: 0, triangles: 1 }
  for (let u = 0; u < leaves; u++)
    clusters.push({
      cluster: u,
      level: 0,
      lodError: 0,
      sphere: sphere(u),
      parentError: merged ? null : e1,
      parentSphere: merged ? null : sphere(u),
      ...box(u),
      ...layer,
      bundle: childBundle(u, true),
      offset: 0,
      hlod: u,
      page: worldPage(CELLS + u).facts,
      units: [u, u + 1],
    })
  for (let u = 0; u < leaves; u++) {
    const cluster = clusters.length
    clusters.push({
      cluster,
      level: 1,
      lodError: e1,
      sphere: sphere(u),
      parentError: null,
      parentSphere: null,
      ...box(u),
      ...layer,
      bundle: rootBundle(u),
      offset: 0,
      hlod: u,
      page: worldPage(rootBundle(u)).facts,
      units: [u, u + 1],
    })
    if (!merged)
      groups.push({ level: 1, error: e1, sphere: sphere(u), children: [u], outputs: [cluster] })
  }
  return { ...inCullingOrder({ clusters, groups }), leaves }
}
