import './compilerHeld.fixture.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { programOf, type SurfaceProgram } from './surfaceProgram.ts'
import { graphClassKey } from './surfaceClasses.ts'

/** The class key of a surface whose `output` reads the world's time, times `(amplitude, 0, 0)`, over a
 *  constant lift: its offset moves its vertices with that clock (`offsetClocksOf`) — none at an
 *  amplitude of zero, whose product drops the clock, the offset still there —, its colour moves none. */
export function classReadingTime(output: 'worldPositionOffset' | 'emissive', amplitude = 1) {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(1, 0, 0))
  g.output(output, g.add(g.multiply(g.time(), g.constant(amplitude, 0, 0)), g.constant(0, 0.5, 0)))
  return graphClassKey(programOf({ graph: g }) as SurfaceProgram, 1)!
}
