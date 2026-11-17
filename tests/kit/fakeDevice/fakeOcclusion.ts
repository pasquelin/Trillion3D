// THE OCCLUSION QUERIES OF A FAKE RENDER PASS, begun and ended as WebGPU allows them: on a pass begun
// with an occlusion query set (`occlusionQuerySet`), one query open at a time, each query of the set
// once a pass, every query ended before the pass ends — a misuse thrown, as the kit throws what a
// device refuses. The samples a query counts are the GPU's and the kit draws none: a resolve of the
// set writes what a test laid in it (`stamp`), zero otherwise (`resolveStamped`).

/** The occlusion queries of a render pass begun with `desc`: its `beginOcclusionQuery` and
 *  `endOcclusionQuery`, and the check its `end` makes (`closed`). */
export function instanceOcclusionTests(desc: GPURenderPassDescriptor | undefined) {
  const set = desc?.occlusionQuerySet as { count?: number } | undefined
  const used = new Set<number>()
  let open: number | undefined
  return {
    begin(queryIndex: number) {
      if (!set) throw new Error('beginOcclusionQuery: the pass was begun with no occlusionQuerySet')
      if (open !== undefined) throw new Error(`beginOcclusionQuery: query ${open} is still open`)
      if (!(queryIndex >= 0 && queryIndex < (set.count ?? 0)))
        throw new Error(`beginOcclusionQuery: query ${queryIndex} past the set's ${set.count}`)
      if (used.has(queryIndex))
        throw new Error(`beginOcclusionQuery: query ${queryIndex} already used in this pass`)
      used.add(queryIndex)
      open = queryIndex
    },
    end() {
      if (open === undefined) throw new Error('endOcclusionQuery: no query is open')
      open = undefined
    },
    /** Refuses a pass ended with a query still open. */
    closed() {
      if (open !== undefined) throw new Error(`end: occlusion query ${open} is still open`)
    },
  }
}
