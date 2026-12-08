// The graphs the material graph compiler's door tests wear (`graphCompiler.ts`): one of each domain
// that compiles at once, and one of a text of its own a seed gives, built with no compiler held — the tests that serve its family their own
// way (`servedFamily`) build them before it arrived.
import { material } from '../../../../sdk-core/src/world/material/index.ts'

/** A surface graph whose base colour is a parameter. */
export function tinted() {
  const graph = material.graph('surface')
  graph.output('baseColor', graph.vectorParameter('tint', [1, 0.5, 0.25, 1]) as never)
  return graph
}

/** A surface graph whose base colour is a noise of `scale`: a program of its own. */
export function noiseGraph(scale: number) {
  const graph = material.graph('surface')
  graph.output('baseColor', graph.noise({ scale }))
  return graph
}

/** A surface graph of its own text: a tint parameter times a noise of `seed`. */
export function tintedNoise(seed: number) {
  const g = material.graph('surface')
  const tint = g.channel(g.vectorParameter('tint', [1, 1, 1, 1]), 'rgb')
  g.output('baseColor', g.multiply(tint, g.noise({ scale: seed })))
  return g
}
