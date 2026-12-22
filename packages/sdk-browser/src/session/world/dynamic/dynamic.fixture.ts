import assert from 'node:assert/strict'
import type { VertexRange } from '../../../placement/engineSceneUpdates.ts'
import type { ExplorerSource } from '../../prepare.ts'
import type { DrawSource } from '../../../geometry/selection/drawSource.ts'
import type { Primitive } from '../../../../../sdk-core/src/contracts/geometry.ts'
import type { DeclaredSurface } from '../../../visibility/passes/shadeCensus.ts'
import type { MeasuredWorldOptions } from '../../options.ts'
import type { FrameMetrics } from '../../../../../sdk-core/src/contracts/metrics.ts'
import { Scene } from '../scene.ts'
import { mock } from 'node:test'
import { collectClusterPages } from '../../../geometry/selection/collect.ts'
import { served as held } from '../../../geometry/streaming/served.ts'
import { asIndices } from '../../../geometry/streaming/indexView.ts'
import type { PageRec } from '../../../geometry/selection/types.ts'
import { runtimeOf, sessionStandIn, type Open } from '../runtime.fixture.ts'
import '../../../wasm/sdkWasm.fixture.ts'

/** A world on a session stand-in that takes every rewrite and every source in place, `reaches` the reach each
 *  carried and `boxes` a copy of its pages' boxes; `served` counts its pages,
 *  `placed` the row ranges sent it (`updatePlacements`), `added` the sources joined to it and
 *  `primitives` the primitive each joined with, `opened` the options each session opened with and
 *  `declared` the surfaces declared to it as it opened (`MeasuredWorldOptions.declared`), `asked`
 *  the frames asked of it (`invalidate`).
 *  `frame` draws as a host's `render()` does, `loop` as the session's own loop: `beforeFrame`, the
 *  draw, then `afterDraw`, the `onFrame` a world opens its sessions with (`../world.ts`).
 *  `grows`: the stand-in grows a held batch's rows in place, as a WebGPU session does. */
export function dynamicWorld({ grows = false } = {}) {
  const added: DrawSource[] = [],
    primitives: Primitive[] = [],
    asked = { count: 0 }
  const { session } = sessionStandIn()
  if (grows) Object.assign(session, { growsInPlace: () => true, growPlacements() {} })
  const rewrites: VertexRange[][] = [],
    reaches: number[] = [],
    boxes: (Float64Array | undefined)[] = [],
    sources: ExplorerSource[] = [],
    opened: MeasuredWorldOptions[] = [],
    declared: (readonly DeclaredSurface[] | undefined)[] = [],
    placed = { count: 0 }
  Object.assign(session, {
    addPlacements: async (source: DrawSource, primitive: Primitive) =>
      void (added.push(source), primitives.push(primitive)),
    invalidate: () => void asked.count++,
    updatePlacements: () => void placed.count++,
    updatePlacementRuns: () => void placed.count++,
    updateVertices: (
      _: unknown,
      ranges: VertexRange[],
      __: unknown,
      reach: number,
      pages?: Float64Array,
    ) => (
      reaches.push(reach),
      boxes.push(pages && Float64Array.from(pages)),
      rewrites.push(ranges.map((r) => ({ ...r }))) > 0
    ),
  })
  const open = (async (_: unknown, options: MeasuredWorldOptions, source: ExplorerSource) => (
    opened.push(options),
    declared.push(options.declared?.surfaces),
    sources.push(source),
    session
  )) as unknown as Open
  const scene = new Scene(() => Promise.reject(new Error('no loader')))
  const runtime = runtimeOf(scene, Promise.resolve(), (error) => assert.fail(String(error)), open)
  // Every page held in memory is counted: a page cut is a page served.
  const page = mock.method(held, 'page')
  const served = {
    get count() {
      return page.mock.callCount()
    },
  }
  const frame = async () => (await runtime.settled(), runtime.render())
  const loop = async () => {
    await runtime.settled()
    runtime.beforeFrame()
    const metrics = session.render() as FrameMetrics
    runtime.afterDraw(metrics)
    return metrics
  }
  const end = () => (page.mock.restore(), runtime.dispose())
  return {
    ...{ scene, runtime, rewrites, reaches, boxes, sources, served, placed, added, primitives },
    ...{ asked, opened, declared },
    ...{ frame, loop, end },
  }
}

/** The roots and records a session opened on `source` collects (`collectClusterPages`), each
 *  record holding its page's corners. */
export async function collectedPages(source: ExplorerSource) {
  const { roots, allPages } = collectClusterPages(
    source.scene.source,
    source.scene.draws,
    source.metadata,
    new Map(),
    { allowMissing: true },
  )
  for (const rec of allPages) rec.array = asIndices(await held.read(rec.url))
  return { roots, records: allPages as (PageRec & { array: Uint32Array })[] }
}
