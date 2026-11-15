// The history update run in JavaScript as a workgroup runs it (`resolveWgsl.ts`): every lane of a
// workgroup stores its share of the render texels the kernels read (`loadSpan`) before any lane reads
// them. A run in JavaScript cannot wait at the barrier, so the workgroup's loads are made first, each
// lane's as the entry makes it, then the lanes asked run their entry whole.
import type { WgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'

type Loads = {
  spanOf: (wg: number[]) => unknown
  loadSpan: (span: unknown, lane: number) => void
}

/**
 * The functions `names` of the update `program` over `scope`, the workgroup's memory added, and
 * `workgroup(wg, lanes)`, which runs the entry (`resolve`) of the lanes `lanes` of workgroup `wg` —
 * all of them unless told — once every one of its `size` lanes stored its share of the span. `later`
 * stands in for what the entries read past the loads (a test's own stubs, the loads' not).
 */
export function updateWorkgroup<T extends { resolve: (wg: number[], lane: number) => void }>(
  program: WgslSource,
  names: string[],
  scope: object,
  { size = 64, later = {} }: { size?: number; later?: object } = {},
) {
  const spanColor: unknown[] = [],
    spanWord: unknown[] = []
  const memory = { spanColor, spanWord, workgroupBarrier: () => {} }
  const loads = shaderRun<Loads>(program, ['spanOf', 'loadSpan'], { ...scope, ...memory })
  const run = shaderRun<T>(program, names, { ...scope, ...memory, ...later })
  const everyLane = Array.from({ length: size }, (_, lane) => lane)
  return {
    ...run,
    workgroup(wg: number[], lanes: Iterable<number> = everyLane) {
      // A workgroup's memory is its own: none of another's left in it.
      spanColor.length = 0
      spanWord.length = 0
      const span = loads.spanOf(wg.slice(0, 2))
      for (const lane of everyLane) loads.loadSpan(span, lane)
      for (const lane of lanes) run.resolve(wg, lane)
    },
  }
}
