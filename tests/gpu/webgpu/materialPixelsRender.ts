// Rendering one material fixture: the prepared scene and the engine image read point by point.
// Split from `materialPixelsPage.ts` (fixture run and readings) to keep each file under the line
// gate.
import * as G from '../../../packages/sdk-browser/src/scene/host/graph/graph.fixture.ts'
import type { Geometry } from '../../../packages/sdk-core/src/world/geometry/geometry.ts'
import type { Object3D } from '../../../packages/sdk-core/src/world/object/object3d.ts'
import type { Camera } from '../../../packages/sdk-core/src/world/camera/camera.ts'
import {
  batisseur,
  engine,
  release,
  type ScenePreparee,
} from '../../kit/device/sharedSceneProof.ts'
import { untilHeld } from '../../kit/device/sceneImageProof.ts'
import { SIZE, type Fixture } from './materialFixtureShape.ts'
import type { EngineDiagnostic } from '../../../packages/sdk-browser/src/diagnostic/events/types.ts'
import type { SceneLightStore } from '../../../packages/sdk-core/src/scene/light/store.ts'

/** Background the engine clears to, so an uncovered pixel is one colour. */
export const CLEAR_COLOR = 0x2a303c

/** The side of the fixture's square, and the side and depth of the square behind it. */
export const SQUARE_SIDE = 2,
  BEHIND = { side: 4, z: -1 }

/** The fixture's square: a lit one carries normals, a normal-mapped one its tangents. */
function square(fixture: Fixture): Geometry {
  const geometry = G.planeGeometry(SQUARE_SIDE, SQUARE_SIDE)
  if (fixture.tangents)
    geometry.setAttribute(
      'tangent',
      G.floatAttribute(Array.from({ length: 4 }, () => [1, 0, 0, 1]).flat(), 4),
    )
  return geometry
}

/** The prepared scene of one fixture: its square, what stands behind it, and the sun when lit. */
export function sceneOf(fixture: Fixture, sun: Object3D): ScenePreparee {
  const builder = batisseur()
  const material = fixture.material()
  const pass = material.transparent ? 'clustered-blend' : 'exact-clusters',
    turn = { x: fixture.tilt ?? 0, y: fixture.back ? Math.PI : 0 }
  builder.place(material, pass, SQUARE_SIDE / 2, [0, 0, 0], turn, square(fixture))
  if (fixture.behind !== undefined) {
    const behind = G.basicSurface({ color: fixture.behind }),
      plane = G.planeGeometry(BEHIND.side, BEHIND.side)
    builder.place(behind, 'exact-clusters', BEHIND.side / 2, [0, 0, BEHIND.z], {}, plane)
  }
  if (fixture.lit) builder.source.add(sun)
  return builder.fini()
}

/** RGB at `(x, y)` of a bottom-left RGBA image of `SIZE` columns. */
export const rgbAt = (pixels: ArrayLike<number>, [x, y]: number[]): number[] =>
  [0, 1, 2].map((k) => pixels[(y * SIZE + x) * 4 + k])

/** The engine image of a prepared scene, held when the engine holds it, the last rendered one
 *  otherwise; releases the scene. */
export async function engineImage(
  scene: ScenePreparee,
  device: GPUDevice,
  sceneLights: SceneLightStore,
  camera: Camera,
  events: EngineDiagnostic[],
): Promise<{ pixels: number[] }> {
  const { backend, canvas } = engine(scene, device, (e: EngineDiagnostic) => events.push(e), {
    clearColor: CLEAR_COLOR,
    sceneLights,
    // No dither of the display's steps (24 bits or more): the image is read pixel for pixel.
    quantizationDitheringBits: 32,
  })
  try {
    await backend.prepare()
    return { pixels: (await untilHeld(backend, camera)).settled }
  } finally {
    release(backend, canvas, scene)
  }
}
