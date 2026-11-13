import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { programOf, type SurfaceProgram } from './surfaceProgram.ts'
import { graphClassKey } from './surfaceClasses.ts'

/** The class key of a surface whose `output` reads the world's time: its offset moves its vertices
 *  with that clock (`offsetClocksOf`), its colour moves none. */
export function classReadingTime(output: 'worldPositionOffset' | 'emissive') {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(1, 0, 0))
  g.output(output, g.multiply(g.time(), g.constant(1, 0, 0)))
  return graphClassKey(programOf({ graph: g }) as SurfaceProgram, 1)!
}
