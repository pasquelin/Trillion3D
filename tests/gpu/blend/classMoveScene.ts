// What the sessions of the class move proof share (`classMovePage.ts`): a quad placed by a row,
// as a world places its models' meshes (`partition/rows.ts`), over a red ground; the real engine on
// it, at an exposure of one; and one image drawn as a page draws it, in the page's animation frame,
// read back with the public counters a move is judged by.
import * as G from '../../../packages/sdk-browser/src/scene/host/graph/graph.fixture.ts'
import { Matrix4 } from '../../../packages/sdk-core/src/world/math/matrix4.ts'
import {
  placedMesh,
  sizeRows,
  takeRow,
  type PlacedMesh,
  type RowLink,
} from '../../../packages/sdk-browser/src/geometry/partition/rows.ts'
import type { Engine } from '../../../packages/sdk-browser/src/session/engine/types.ts'
import type { PageSurface } from '../../../packages/sdk-browser/src/geometry/pages/surface.ts'
import { createSceneLightStore } from '../../../packages/sdk-core/src/scene/light/store.ts'
import { batisseur, cameraFace, engine } from '../../kit/device/sharedSceneProof.ts'
import { colorAt } from '../../kit/device/sceneImageProof.ts'
import { animationFrame } from '../../kit/device/frame.ts'

/** Half-width of the quad. */
export const HALF = 0.4

/** A scene of `ground`, 4 m a side 2 m behind, and a quad of `surface`, `half` a side, drawn by the
 *  rows of one placed mesh sized for `rows`: the scene, the mesh and its rows' link. */
export function rowScene(ground: PageSurface, surface: PageSurface, half: number, rows: number) {
  const builder = batisseur()
  builder.place(ground, 'exact-clusters', 4, [0, 0, -2])
  const quad = builder.place(surface, 'exact-clusters', half)
  const scene = builder.fini()
  const link = scene.associations.get(quad) as RowLink
  const mesh = placedMesh([link], [quad])
  sizeRows(new Map([[0, mesh]]), new Map([[0, rows]]))
  return { scene, mesh, link }
}

/** A row of `mesh` taken and placed at `matrix`, written as a partition writes a node: its rank. */
export function placeRow(
  { mesh, link }: { mesh: PlacedMesh; link: RowLink },
  matrix: ArrayLike<number>,
) {
  const row = takeRow(mesh),
    rows = link.placements!
  rows.matrices.set(matrix, row * 16)
  rows.live[row] = 1
  return row
}

/** A red ground, and a quad in `surface` drawn by one row of a placed mesh. */
export function quadScene(surface: PageSurface) {
  const ground = G.basicSurface({ color: 0xff2020, side: G.DOUBLE_SIDE })
  const { scene, ...placed } = rowScene(ground, surface, HALF, 1)
  placeRow(placed, new Matrix4().elements)
  return { scene, surface }
}

/** The real engine on `scene`, at an exposure of one, with `options`. */
export function fixedEngine(
  scene: ReturnType<typeof quadScene>['scene'],
  device: GPUDevice,
  events: unknown[],
  options: Parameters<typeof engine>[3] = {},
) {
  const sceneLights = createSceneLightStore()
  sceneLights.setEnvironment({ exposure: 1 })
  return engine(scene, device, (e) => events.push(e), { sceneLights, ...options })
}

/** One image drawn as a page draws it, in an animation frame of the page — the device's answers
 *  land between two, and no compile is awaited —: its centre, the see-through meshes it drew, the
 *  images held empty so far and by the answer each waited for, and the compiles asked since the
 *  first image, the last by its label. A held image's capture is the last one read back; that of
 *  targets made again which no frame composed into yet reads the display before them, the one the
 *  canvas keeps showing (`shownDisplay`). */
export async function frame(backend: Engine, camera = cameraFace()) {
  await animationFrame()
  backend.render(camera)
  backend.cpuFrameEnd()
  await backend.flush()
  const pixels = await backend.capture()
  const metrics = backend.metrics()
  return {
    centre: colorAt(pixels, camera, 0, 0),
    blended: metrics.transparentMeshes ?? 0,
    heldEmpty: metrics.imagesHeldEmpty ?? 0,
    byAnswer: metrics.heldEmptyByAnswer ?? {},
    asked: metrics.programsAskedLate ?? 0,
    lastAsked: metrics.lastProgramAskedLate ?? null,
  }
}

/** The images held empty from census `from` to census `to`, by the answer each waited for. */
export const heldSince = (
  from: Readonly<Record<string, number | undefined>>,
  to: Readonly<Record<string, number | undefined>>,
) =>
  Object.fromEntries(
    Object.entries(to)
      .map(([answer, count]) => [answer, (count ?? 0) - (from[answer] ?? 0)] as const)
      .filter(([, count]) => count > 0),
  )
