// The graphs the material graph compiler's door tests wear (`graphCompiler.ts`): one of each domain
// that compiles at once, built with no compiler held — the tests that serve its family their own
// way (`servedFamily`) build them before it arrived.
import { material } from '../../../../sdk-core/src/world/material/index.ts'

/** A surface graph whose base colour is a parameter. */
export function tinted() {
  const graph = material.graph('surface')
  graph.output('baseColor', graph.vectorParameter('tint', [1, 0.5, 0.25, 1]) as never)
  return graph
}
