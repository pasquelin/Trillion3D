// A world HLOD whose cells share nothing, as the cook writes one (`hlod/chain/bundles.rs`: each
// cell a cover of its own), stated plainly for the test that cuts it by cell.
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { manifestCulling } from '../dag/culling.fixture.ts'
import { flatChain, worldPage } from './worldRootsPages.fixture.ts'
import {
  WORLD_ROOTS_ROW_BYTES,
  WORLD_ROOTS_VERSION,
} from '../../../../sdk-core/src/contracts/writtenFormats.ts'
import type { ClusterGroup } from '../../../../sdk-core/src/contracts/geometry.ts'
import type { WorldRootsCluster } from '../../../../sdk-core/src/manifest/worldRoots.ts'
import {
  noObjects,
  type WorldRootsSpec,
} from '../../../../sdk-core/src/manifest/worldRootsRecords.fixture.ts'

/** Each cell's sections: per actor, how many leaf clusters its root replaces, none for a lone
 *  root. Cell 1 has six actors, more than one node's children; cell 2 places rows alone; cell 3
 *  has no actor. */
const SECTIONS = [[2, 3], [0, 1, 0, 2, 0, 1], [], []]
/** The cell whose actor is rows, and how many. */
const [ROWS_CELL, ROWS] = [2, 5]

/** The world of `SECTIONS` in its cook ranks, the cells' clusters laid one cell after the other,
 *  or by turns when `mixed`: per cell a bundle of its actors' roots, then one of their leaves. */
export function cellWorld(mixed = false) {
  const { bytes: size } = worldPage(0).facts
  const chain = flatChain(SECTIONS.length)
  const made: (WorldRootsCluster & { key: string; children: string[] })[] = []
  const bundles: WorldRootsSpec['bundles'] = [],
    hlod: number[][] = SECTIONS.map(() => [])
  const bundleOf = (count: number, dependencies: number[], bytes = count * size) => {
    const offset = bundles.reduce((sum, bundle) => sum + bundle.bytes, 0),
      sha256 = String(bundles.length).padStart(64, 'c')
    return bundles.push({ offset, bytes, sha256, count, dependencies }) - 1
  }
  let actor = 0
  SECTIONS.forEach((sections, cell) => {
    if (!sections.length) return
    const leaves = sections.reduce((sum, n) => sum + n, 0)
    const [top, fine] = [bundleOf(sections.length, []), bundles.length]
    bundleOf(leaves, [top])
    hlod[cell].push(top)
    let leaf = 0
    sections.forEach((count, section) => {
      const x = 10 * cell + section,
        material = actor++
      const cluster = (level: number, bundle: number, at: number, k: number) => ({
        ...{ cluster: 0, level, material, bundle, hlod: cell, triangles: 1 + k },
        ...{ offset: at * size, page: { ...worldPage(at).facts, residentOffset: at } },
        ...{ lodError: level * 0.1, sphere: [x + 0.5, 0, k, 1], children: [] as string[] },
        ...{ parentError: level ? null : 0.1, parentSphere: level ? null : [x, 0, 0, 2] },
        ...{ min: [x, -1, k], max: [x + 1, 1, k + 1], key: `${bundle}:${at}` },
      })
      const own = Array.from({ length: count }, (_, k) => cluster(0, fine, leaf++, k))
      const root = cluster(1, top, section, 0)
      appendAll(made, [...own, { ...root, children: own.map(({ key }) => key) }])
    })
  })
  const rows = {
    bundle: new Int32Array(SECTIONS.length).fill(-1),
    count: new Uint32Array(SECTIONS.length),
  }
  rows.bundle[ROWS_CELL] = bundleOf(0, [], ROWS * WORLD_ROOTS_ROW_BYTES)
  rows.count[ROWS_CELL] = ROWS
  hlod[ROWS_CELL].push(rows.bundle[ROWS_CELL])
  // Cells by turns: a cell's records then lie in several runs.
  const turn = (at: number) => (at * 7) % made.length
  const ranked = mixed ? made.map((_, at) => made[turn(at)]) : made
  const rankOf = new Map(ranked.map(({ key }, rank) => [key, rank]))
  const groups: ClusterGroup[] = ranked.flatMap(({ key, children, sphere }) =>
    children.length
      ? [
          {
            ...{ level: 1, error: 0.1, sphere, outputs: [rankOf.get(key)!] },
            children: children.map((child) => rankOf.get(child)!),
          },
        ]
      : [],
  )
  const clusters: WorldRootsCluster[] = ranked.map(
    ({ key: _key, children: _children, ...cluster }, rank) => ({ ...cluster, cluster: rank }),
  )
  const inOrder = [...bundles.flatMap((_, b) => clusters.filter((c) => c.bundle === b))].sort(
    (a, b) => a.bundle - b.bundle || a.offset - b.offset,
  )
  const spec: WorldRootsSpec = {
    version: WORLD_ROOTS_VERSION,
    payload: {
      url: 'world-roots.bin',
      sha256: 'd'.repeat(64),
      bytes: bundles.reduce((sum, bundle) => sum + bundle.bytes, 0),
    },
    bundles,
    pages: inOrder.map(({ bundle, offset, level, lodError, page }) => ({
      ...{ bundle, offset, level, lodError, bytes: page.bytes },
    })),
    ...{ hlod, chain, rows, objects: noObjects(SECTIONS.length), worldActors: [] },
  }
  return { spec, clusters, groups, culling: manifestCulling(clusters) }
}
