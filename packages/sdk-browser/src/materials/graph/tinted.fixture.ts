// The graphs the material graph tests wear: one of each domain that compiles at once for the
// compiler's door tests (`graphCompiler.ts`), built with no compiler held — the tests that serve its
// family their own way (`servedFamily`) build them before it arrived —, programs of a text of their
// own a number gives, and the slabs of a closure tree.
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import type { MaterialDomain } from '../../../../sdk-core/src/contracts/volumeMaterial.ts'

/** A surface graph whose base colour is a parameter. */
export function tinted() {
  const graph = material.graph('surface')
  graph.output('baseColor', graph.vectorParameter('tint', [1, 0.5, 0.25, 1]) as never)
  return graph
}

/** A graph of `domain` whose `output` is the constant `value`, an orange unless given. */
export function constantGraph(domain: MaterialDomain, output: string, value = [1, 0.5, 0.25]) {
  const graph = material.graph(domain)
  graph.output(output as never, graph.constant(...value) as never)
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

/** A slab of `g` of red `r` and roughness `r / 10`, wiring a normal when `normal`. */
export const slabOf = (g: MaterialGraph, r: number, normal = false) =>
  g.slab({
    baseColor: g.constant(r, 0, 0),
    roughness: g.constant(r / 10),
    ...(normal && { normal: g.constant(0, 0, 1) }),
  })
