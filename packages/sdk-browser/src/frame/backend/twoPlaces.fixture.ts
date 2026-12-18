import * as G from '../../scene/host/graph/graph.fixture.ts'

/** A camera at `(x, 0, z)` looking at `(x, 0, 0)`, of vertical field `fov` degrees. */
export function cameraAt(x: number, z: number, fov = 55) {
  return G.aimed(G.perspectiveCamera(fov, 1, 0.1, 100), [x, 0, z], [x, 0, 0])
}
