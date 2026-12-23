import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { isWaterGraph } from '../../../../sdk-core/src/world/material/graph/outputs.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Waves } from '../../../../sdk-core/src/fluids/waves.ts'
import { BOX_VALUES, boxTransform } from '../../../../math/src/geometry/box.ts'
import { frustumExcludesBox } from '../../../../math/src/geometry/frustum/box.ts'
import { FAR_PLANE_SLOT } from '../../../../math/src/geometry/frustum/frustum.ts'
import { createEngineCamera } from '../../camera/engineCamera.ts'
import { readCameraWorld, resolveCameraWorld, type ViewCamera } from '../../camera/world.ts'
import type { WaterSight } from '../../physics/engine.ts'
import { readHostBox } from '../../scene/host/world/bounds.ts'
import { rootedUnder } from '../../scene/host/world/rooted.ts'
import { copyWorldCamera } from './camera.ts'
import { viewAspect } from './raycast.ts'
import { drawnRect } from './viewRect.ts'
import type { ViewRect, ViewSight } from './views.ts'
import type { WorldSwitches } from './switches.ts'

/** What the sight of a world's water reads of it: its main view, those beside it, and its water's
 *  settings and module. */
type SightedWorld = {
  canvas: HTMLCanvasElement
  camera: () => Camera
  views: { mainRect(): ViewRect | undefined; sights(): readonly ViewSight[] }
  switches: Pick<WorldSwitches, 'families' | 'held'>
}

/** A far and a near plane no point fails. */
const ANY_DEPTH = [0, 0, 0, 1, 0, 0, 0, 1]

const isThinWater = (material: Material) => isWaterGraph(material.graph?.outputs)
const isThin = ({ material }: Mesh) =>
  Array.isArray(material) ? material.some(isThinWater) : isThinWater(material)

/** How far the waves carry a point from its place at rest, metres. */
function reachOf(waves: Waves) {
  let reach = 0
  for (let w = 0; w < waves.count; w++) reach += waves.amplitude[w] + waves.lateral[w]
  return reach
}

/** Reads the frustum planes a view is drawn with: `page`'s camera, over `rect` of `canvas`. Its own
 *  camera, engine camera and rectangle are rewritten by each view; it keeps nothing of the page's, so
 *  that a view or a camera removed since is not held here. */
function createViewPlanes() {
  const session: ViewCamera = new Camera('perspective'), // as a session's own: a page's is copied onto it
    eye = createEngineCamera(),
    picture: ViewRect = { x: 0, y: 0, width: 0, height: 0 },
    ownSet = session._viewSet
  return (page: Camera, canvas: HTMLCanvasElement, rect: ViewRect | undefined) => {
    copyWorldCamera(page, session, viewAspect(canvas, drawnRect(canvas, rect, page, picture)))
    const { planes } = readCameraWorld(eye, session)
    session.drawnFrom = undefined
    session._viewSet = eye.viewSet = ownSet
    // An orthographic view works out its depth range as it is drawn (`cutViewOrthoAutoPlanes`).
    if (page.projection === 'orthographic') planes.set(ANY_DEPTH, 4 * FAR_PLANE_SLOT)
    return planes
  }
}

/** The box of a mesh in the world, rewritten by each one asked. */
const box = new Float64Array(BOX_VALUES)

/** Whether the frustum `planes` meets the box of `mesh`, grown by `reach` metres each way, and by
 *  `floor` metres down. */
function meets(planes: Float64Array, mesh: Mesh, reach: number, floor: number) {
  const local = mesh.localBounds()
  if (!local) return false
  readHostBox(local, box, 0)
  boxTransform(box, 0, box, 0, resolveCameraWorld(mesh).matrixWorld.elements)
  for (let k = 0; k < BOX_VALUES; k++) box[k] += k < 3 ? -reach : reach
  box[1] -= floor
  return !frustumExcludesBox(planes, box[0], box[1], box[2], box[3], box[4], box[5])
}

/** How the water asked about moves its meshes: whether its waves do, whether a thin water moves, by
 *  them or by its ripples, how far the waves carry a point (`reachOf`), and how far under a thin
 *  water its light patterns reach (`thinWaterCausticsDepth`). Rewritten by each ask. */
const moved = { waved: false, thin: false, reach: 0, floor: 0 }

/** Whether the frustum `planes` meets a visible one of `meshes` that moves (`moved`). */
function shows(planes: Float64Array, meshes: ReadonlySet<Mesh>) {
  for (const mesh of meshes) {
    const thin = isThin(mesh)
    if (!(thin ? moved.thin : moved.waved) || !rootedUnder(mesh, null, true)) continue
    if (meets(planes, mesh, moved.reach, thin ? moved.floor : 0)) return true
  }
  return false
}

/**
 * WHETHER A VIEW SHOWS WATER THAT MOVES: what the water of a world runs and asks its frames by
 * (`../../physics/worldPhysics.ts`). A mesh that holds the water's surface moves by its waves, and
 * a thin water by its fine ripples too — the light patterns on its floor follow either —; a thin
 * water nothing draws, its module or its setting off, does not. It is seen where the frustum of the
 * main view, or of a view beside it, meets its box, grown by what the waves carry it and down to
 * the floor its light patterns fall on. Asked at each
 * frame of a world of water alone: a view's planes are read once, whatever its meshes, and what reads
 * them is made by the first ask.
 */
export function createWaterSight({ canvas, camera, views, switches }: SightedWorld): WaterSight {
  const { thinWater } = switches.families
  let planesOf: ReturnType<typeof createViewPlanes> | undefined
  const rippling = () =>
    thinWater.get('thinWaterRipples') &&
    thinWater.get('thinWaterRipplesStrength') > 0 &&
    thinWater.get('thinWaterRipplesSpeed') > 0
  const thinDrawn = () => switches.held.waterGate?.drawn !== false && thinWater.get('thinWater')
  return (meshes, { waveModel }) => {
    const waved = waveModel.crest > 0,
      thinMoves = thinDrawn() && (waved || rippling())
    if (!waved && !thinMoves) return false
    planesOf ??= createViewPlanes()
    moved.waved = waved
    moved.thin = thinMoves
    moved.reach = reachOf(waveModel)
    moved.floor = thinWater.get('thinWaterCaustics') ? thinWater.get('thinWaterCausticsDepth') : 0
    if (shows(planesOf(camera(), canvas, views.mainRect()), meshes)) return true
    for (const sight of views.sights())
      if (shows(planesOf(sight.camera, sight.canvas, sight.viewport), meshes)) return true
    return false
  }
}
