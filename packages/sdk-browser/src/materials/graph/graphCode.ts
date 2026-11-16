import type { MaterialDomain } from '../../../../sdk-core/src/contracts/volumeMaterial.ts'
import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import type { GraphBlend } from '../../../../sdk-core/src/world/material/graph/outputs.ts'
import { COLOR_SAMPLE_WGSL } from '../virtual/wgsl.ts'
import { compileGraph, type CompileOptions } from './compile.ts'
import { GraphCheck, type GraphProblem } from './graphCheck.ts'
import { graphCost, type GraphCost } from './graphCost.ts'

export { parameterValue } from '../../../../sdk-core/src/world/material/graph/parameterValue.ts'
export { compileGraph } from './compile.ts'

/**
 * THE MATERIAL GRAPH'S COMPILER, the code of the `materialGraph` family
 * (`../../session/host/families.ts`): the compile the passes run through their one door
 * (`compileGraph`, read by `graphCompiler.ts`'s `compileHeld`), fetched by the first scene that
 * holds a graph; and the check and the cost of a graph, and the values its parameters take
 * (`parameterValue`), fetched by the first `material.check`, `material.cost` or
 * `material.parameterValue`: the graph compiled as the pass of its domain compiles it, so that what
 * a check finds is what a world refuses.
 */

/** How a graph is read where a surface wears it: how the surface blends and whether it is lit. */
export interface GraphReadingOptions {
  /** How the surface blends: `'opaque'` (the default), `'mask'` (cut by its `opacityMask`), or
   *  one of the modes the transparent pass draws: `'blend'`, reading its `opacity`,
   *  `'alphaComposite'`, which reads what `'blend'` reads, and `'alphaHoldout'`, which reads its
   *  opacity alone. A decal reads it as `'alphaComposite'` (no normal) or else `'blend'`; the
   *  other domains do not read it. */
  readonly blend?: GraphBlend
  /** Whether the surface is lit: an unlit one reads its emission, its opacity or mask and its
   *  offsets alone. True by default; read by a surface alone. */
  readonly lit?: boolean
}

/** The domains whose pass reads a texture's footprint from the screen's derivatives: the light
 *  function's atlas (`graphSlot.ts`), the image's pass (`postProgram.ts`) and the decals' pass
 *  (`decalProgram.ts`). */
const SCREEN_DOMAINS: readonly MaterialDomain[] = ['lightFunction', 'postProcess', 'deferredDecal']

/** What the pass of `domain` compiles a graph with, for `reading`: a surface as `programOf` does
 *  (`surfaceProgram.ts`: the transparent pass for a surface of a blended mode, the opaque resolve
 *  otherwise, both carrying the vertex colour), a decal as its pass does (`decalProgram.ts`), the
 *  image's pass with the vertex colour (`postProgram.ts`), a light function and a volume without
 *  (`graphSlot.ts`, `voxelGraph.ts`). */
function passOptions(domain: MaterialDomain, reading: GraphReadingOptions): CompileOptions {
  const blend = reading.blend ?? 'opaque'
  return {
    sample: COLOR_SAMPLE_WGSL,
    derivatives: SCREEN_DOMAINS.includes(domain) ? 'screen' : 'neighbours',
    blend,
    lit: reading.lit !== false,
    translucent: domain === 'surface' && blend !== 'opaque' && blend !== 'mask',
    vertexColor: domain === 'postProcess' || domain === 'surface',
  }
}

/** Every refusal compiling `graph` for `reading` meets (`GraphCheck`), by node rank: none where it
 *  compiles. */
export function checkGraph(graph: MaterialGraph, reading: GraphReadingOptions): GraphProblem[] {
  const check = new GraphCheck()
  try {
    compileGraph(graph, { ...passOptions(graph.domain, reading), check })
  } catch (error) {
    check.found(error)
  }
  return [...check.problems].sort((a, b) => a.node - b.node)
}

/** The cost of `graph` compiled for `reading` (`graphCost`); a graph that does not compile is
 *  refused, naming its node, as a world refuses it. */
export const costOfGraph = (graph: MaterialGraph, reading: GraphReadingOptions): GraphCost =>
  graphCost(compileGraph(graph, passOptions(graph.domain, reading)))
