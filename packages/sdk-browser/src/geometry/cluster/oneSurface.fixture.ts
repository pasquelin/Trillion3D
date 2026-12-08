import * as G from '../../scene/host/graph/graph.fixture.ts'
import { surfaceOf } from '../pages/surface.ts'
import { createResidentSurfaces } from './surfaces.ts'

/** Resident clusters of one surface, physical, of `parameters`. */
export function clustersOfOne(parameters: Parameters<typeof G.physicalSurface>[0]) {
  const surfaces = createResidentSurfaces()
  surfaces.set(0, surfaceOf(G.physicalSurface(parameters)))
  return { surfaces }
}
