import * as G from '../../scene/host/graph/graph.fixture.ts'

/** A camera at `(x, 0, z)` looking at `(x, 0, 0)`. */
export function cameraAt(x: number, z: number) {
  return G.aimed(G.perspectiveCamera(55, 1, 0.1, 100), [x, 0, z], [x, 0, 0])
}
