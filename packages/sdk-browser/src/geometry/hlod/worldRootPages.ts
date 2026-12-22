// The world stream's own code, a family on demand (`../../session/host/families.ts`): the world pages named at
// their address in the cook's rank. A scene opens without it; it imports no engine code, so the CDN
// bundle makes one chunk of it alone (`scripts/build/bundle-fold.ts`), and the engine's shapes stay the
// core's (`worldHlod.ts`).
//
// A world page (`world-roots.bin`, docs/FORMAT.md, World HLOD) is a `WGP3` geometry page: its
// vertices in world space, with the normals, texture coordinates and colour of the objects it
// merges, a slice of its bundle named where it lies in the binary (`geometryPageAddress`) and
// read by the one reader every page goes through (`worldRuns.ts`), in the shape the engine already
// uploads, binds and draws, no second draw stack and no second BVH (rule 7). The world matrix
// stays the identity: the positions are already in world space, never placed by a per-cluster
// pose.
import {
  CELL_CLUSTER,
  type WorldRootsCell,
} from '../../../../sdk-core/src/manifest/worldRootsCell.ts'
import {
  geometryPageAddress,
  streamBundleAddress,
} from '../../../../sdk-core/src/page/contracts.ts'
import { halfNearest } from '../../../../math/src/float/half.ts'
import { appendTo } from '../../../../math/src/sequence/counts.ts'

/** Cluster `rank` of `cell` as its columns state it (`CELL_CLUSTER`), its page's facts apart. */
function clusterOf({ clusters: { words, measures } }: WorldRootsCell, rank: number) {
  const C = CELL_CLUSTER,
    word = (at: number) => words[C.words * rank + at],
    from = C.measures * rank,
    list = (at: number, count: number) =>
      Array.from(measures.subarray(from + at, from + at + count))
  // Each error kept as the nearest half float, as a primitive's (`clusterErrorFields`).
  const parentError = measures[from + C.parentError],
    root = Number.isNaN(parentError)
  return {
    level: word(C.level),
    material: word(C.material),
    triangles: word(C.triangles),
    lodError: halfNearest(measures[from + C.lodError]),
    sphere: list(C.sphere, 4),
    parentError: root ? null : halfNearest(parentError),
    parentSphere: root ? null : list(C.parentSphere, 4),
    min: list(C.min, 3),
    max: list(C.max, 3),
    page: {
      bytes: word(C.page),
      vertexCount: word(C.page + 1),
      indexCount: word(C.page + 2),
      flags: word(C.page + 3),
      uncompressedBytes: word(C.page + 4),
      residentBytes: word(C.page + 5),
      residentOffset: word(C.page + 6),
    },
  }
}

/**
 * The clusters of one HLOD cell's actor (`cutWorldRoots`) in their cook rank, each the fields the
 * cut projects, the primitive it wears, its HLOD layer — the actor's HLOD level, `layer`, what the
 * HLOD view paints — and its page named in the binary at `url`, where its bundle lies, with its
 * facts; the clusters nothing replaces, the structure's `roots`; every cluster of one of the
 * actor's ROOT PAGES — the bundles its cell holds (`WorldRootsCell.roots`): its roots and the
 * coarsest groups the cook packed beside them, as many pages as its layer's always-resident size
 * asks (`compiler/pages/bundles.rs`, `root_pages`) — naming that bundle, by its rank in the world's
 * table, as its `holder` and `held` by it — its HLOD cell holds it while its actor is loaded,
 * joining the cover (`frame/prepare/worldRoot.ts`), in a grain of the pool's root region —; and
 * each cluster's bundle inside the cell (`bundleOf`), whose order a warm-up asks an actor's pages
 * in (`frame/prepare/hlodWarm.ts`). Every band is the cook's, the build's own error.
 */
export function worldRootPages(cell: WorldRootsCell, url: string, layer: number) {
  const roots: number[] = [],
    held = new Map<number, number[]>(),
    bundleOf = new Int32Array(cell.clusters.count),
    rootPages = new Set(cell.roots)
  const pages = Array.from(bundleOf, (_, rank) => {
    const at = CELL_CLUSTER.words * rank,
      bundle = cell.clusters.words[at + CELL_CLUSTER.bundle],
      offset = cell.clusters.words[at + CELL_CLUSTER.offset],
      { offset: from } = cell.bundles[bundle],
      holder = rootPages.has(bundle) ? cell.bundleRanks[bundle] : undefined
    const cluster = clusterOf(cell, rank)
    bundleOf[rank] = bundle
    if (cluster.parentError === null) roots.push(rank)
    if (holder !== undefined) appendTo(held, holder, rank)
    return {
      ...cluster,
      layer,
      url: geometryPageAddress(url, from + offset),
      // The streaming page it lies in, by its catalogue name (`worldRuns.ts`), and where.
      stream: { url: streamBundleAddress(url, from), offset },
      ...(holder !== undefined && { holder }),
    }
  })
  return { roots, held, pages, bundleOf }
}
