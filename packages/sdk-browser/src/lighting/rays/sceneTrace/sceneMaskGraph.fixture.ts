import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import type { MaterialGraph } from '../../../../../sdk-core/src/world/material/graph/api.ts'
import type { Pin } from '../../../../../sdk-core/src/world/material/graph/graph.ts'

/** A red surface whose graph cuts it by the mask `mask` makes of it, as the rays' tests list a raster: `{ graph }`. */
export function maskedSurface(mask: (graph: MaterialGraph) => Pin) {
  const graph = material.graph('surface')
  graph.output('baseColor', graph.constant(1, 0, 0))
  graph.output('opacityMask', mask(graph))
  return { graph }
}

/** A red surface cut by a sine of the time at `rate`. */
export const cutting = (rate: number) => maskedSurface((graph) => graph.sine(graph.time(), rate))
